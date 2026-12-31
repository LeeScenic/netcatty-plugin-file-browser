import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_INLINE_DECLARATIONS,
  MAX_INLINE_STYLE_CHARS,
  computeElementStyle,
  extractSimpleStyleRules,
  parseSupportedSelectors,
  sanitizeInlineDeclarations,
  validateStylesForHost,
} from "../src/renderers/styleSafety.js";
import { hostStylePolicy, styleObjectToCss } from "./helpers/hostPolicy.mjs";

test("sanitizes safe inline declarations and rejects active or unsupported CSS", () => {
  const result = sanitizeInlineDeclarations([
    "color: red",
    "background-color: rgb(1, 2, 3)",
    "border-color: var(--border)",
    "--plugin-accent: #fff",
    "--not-plugin: red",
    "cursor: pointer",
    "position: absolute",
    "background: url(javascript:alert(1))",
    "width: expression(1)",
    "color: var(--unknown)",
    "--plugin-bad: var(--unknown)",
  ].join(";"));

  assert.equal(result.dropped, true);
  assert.deepEqual(result.declarations, [
    { property: "color", value: "red" },
    { property: "background-color", value: "rgb(1,2,3)" },
    { property: "border-color", value: "var(--border)" },
    { property: "--plugin-accent", value: "#fff" },
  ]);
  assert.deepEqual(result.styleObject, {
    color: "red",
    backgroundColor: "rgb(1,2,3)",
    borderColor: "var(--border)",
    "--plugin-accent": "#fff",
  });
  assert.equal(validateStylesForHost(result.cssText), true);
  assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(result.cssText));
});

test("drops inline values, declaration counts, and aggregates beyond host budgets", () => {
  const longValue = sanitizeInlineDeclarations(`font-family:${"x".repeat(9_000)}`);
  assert.equal(longValue.dropped, true);
  assert.equal(longValue.cssText, "");

  const many = Array.from({ length: MAX_INLINE_DECLARATIONS + 20 }, (_, index) => (
    `--plugin-item-${index}:red`
  )).join(";");
  const manyResult = sanitizeInlineDeclarations(many);
  assert.equal(manyResult.declarations.length, MAX_INLINE_DECLARATIONS);
  assert.equal(manyResult.dropped, true);
  assert.ok(manyResult.cssText.length <= MAX_INLINE_STYLE_CHARS);
  assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(manyResult.cssText));

  const large = Array.from({ length: 100 }, (_, index) => (
    `--plugin-large-${index}:${"a".repeat(500)}`
  )).join(";");
  const largeResult = sanitizeInlineDeclarations(large);
  assert.equal(largeResult.dropped, true);
  assert.ok(largeResult.cssText.length <= MAX_INLINE_STYLE_CHARS);
  assert.ok(Object.keys(largeResult.styleObject).length < 100);
  assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(largeResult.cssText));

  assert.equal(validateStylesForHost("background:url(https://example.test/a.png)"), false);
  assert.equal(validateStylesForHost(`color:${"a".repeat(MAX_INLINE_STYLE_CHARS)}`), false);
});

test("parses simple selectors, specificity, and child/descendant matching", () => {
  const selectors = parseSupportedSelectors("div.card > span, #hero .title, a:hover, [data-x]");
  assert.equal(selectors.length, 2);
  assert.equal(selectors[0].specificity, 12);
  assert.equal(selectors[1].specificity, 110);

  const extracted = extractSimpleStyleRules(`
    body { color: #222; margin: 0 }
    .card > span { color: blue; position: absolute; background: url(x.png) }
    @media (min-width: 1px) { .card { color: red } }
    .card:hover { color: pink }
    #hero .title { font-size: 18px }
  `);
  assert.equal(extracted.dropped, true);
  assert.equal(extracted.rules.length, 3);
  const spanRule = extracted.rules.find((rule) => rule.selector.chain.length === 2);
  assert.deepEqual(spanRule.declarations, [{ property: "color", value: "blue" }]);
});

test("computes cascade, inheritance, inline precedence, and host-safe style objects", () => {
  const extracted = extractSimpleStyleRules(`
    .parent .child { color: blue; font-size: 14px }
    .child { color: red }
    #target { color: green }
  `);
  const htmlInfo = { tag: "html", id: "", classes: [] };
  const bodyInfo = { tag: "body", id: "", classes: [] };
  const parentInfo = { tag: "div", id: "", classes: ["parent"] };
  const result = computeElementStyle({
    tag: "span",
    id: "target",
    classes: ["child"],
    ancestors: [htmlInfo, bodyInfo, parentInfo],
    inherited: { "letter-spacing": "1px" },
    inlineStyle: "color: purple; background-color: white",
    rules: extracted.rules,
  });

  assert.equal(result.styleObject.color, "purple");
  assert.equal(result.styleObject.backgroundColor, "white");
  assert.equal(result.styleObject.letterSpacing, "1px");
  assert.equal(result.inheritedOut.color, "purple");
  assert.equal(result.dropped, false);
  assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(result.cssText));

  const withoutInline = computeElementStyle({
    tag: "span",
    id: "target",
    classes: ["child"],
    ancestors: [htmlInfo, bodyInfo, parentInfo],
    rules: extracted.rules,
  });
  assert.equal(withoutInline.styleObject.color, "green");
  assert.equal(withoutInline.styleObject.fontSize, "14px");

  const bounded = computeElementStyle({
    tag: "div",
    inlineStyle: Array.from({ length: MAX_INLINE_DECLARATIONS + 10 }, (_, index) => (
      `--plugin-computed-${index}:red`
    )).join(";"),
  });
  assert.equal(bounded.dropped, true);
  assert.equal(Object.keys(bounded.styleObject).length, MAX_INLINE_DECLARATIONS);
  assert.ok(bounded.cssText.length <= MAX_INLINE_STYLE_CHARS);
  assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(bounded.cssText));
  assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(styleObjectToCss(bounded.styleObject)));
});
