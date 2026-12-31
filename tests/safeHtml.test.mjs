import assert from "node:assert/strict";
import test from "node:test";
import { prepareSafeHtml } from "../src/renderers/safeHtml.js";
import { hostStylePolicy } from "./helpers/hostPolicy.mjs";

test("bounds aggregate element styles across the whole safe HTML preview", async () => {
  const longValue = "a".repeat(7_900);
  const heavyStyle = Array.from({ length: 4 }, (_, index) => (
    `--plugin-block-${index}:${longValue}`
  )).join(";");
  const html = Array.from({ length: 24 }, (_, index) => (
    `<div id="item-${index}" style="${heavyStyle}">item ${index}</div>`
  )).join("");

  const document = await prepareSafeHtml(html);
  const elements = document.children.filter((child) => child.kind === "element");
  assert.equal(elements.length, 24);
  assert.ok(document.flags.stylesOmitted > 0);
  assert.equal(document.flags.truncated, true);
  assert.ok(elements[0].styleObject);
  assert.equal(elements.at(-1).styleObject, undefined);

  const aggregateStyleChars = elements.reduce(
    (total, element) => total + (element.style?.length ?? 0),
    0,
  );
  assert.ok(aggregateStyleChars <= 500_000);
  for (const element of elements) {
    if (element.style) {
      assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(element.style));
    }
  }
});

test("bounds escaped attributes and only keeps valid direction tokens", async () => {
  const title = "\\".repeat(512);
  const html = [
    `<div id="bad-dir" dir="sideways" title="ok">x</div>`,
    ...Array.from({ length: 800 }, () => (
      `<div title="${title}" dir="rtl"></div>`
    )),
  ].join("");

  const document = await prepareSafeHtml(html);
  assert.equal(document.children[0].attributes.dir, undefined);
  assert.equal(document.children[0].attributes.title, "ok");
  assert.equal(document.children[1].attributes.dir, "rtl");
  assert.equal(document.flags.truncated, true);

  let attributeChars = 0;
  for (const child of document.children) {
    if (child.kind !== "element") continue;
    for (const [name, value] of Object.entries(child.attributes ?? {})) {
      attributeChars += name.length + String(value).length;
    }
  }
  assert.ok(attributeChars < 350_000);
});

test("applies the transport budget to escaped control-character text", async () => {
  const heavyStyle = Array.from({ length: 4 }, (_, index) => (
    `--plugin-block-${index}:${"a".repeat(7_900)}`
  )).join(";");
  const html = [
    ...Array.from({ length: 16 }, () => `<div style="${heavyStyle}"></div>`),
    `<p>${"\u0001".repeat(120_000)}</p>`,
  ].join("");

  const document = await prepareSafeHtml(html);
  assert.equal(document.flags.truncated, true);
  const text = document.children
    .filter((child) => child.kind === "element" && child.tag === "p")
    .flatMap((child) => child.children)
    .filter((child) => child.kind === "text")
    .map((child) => child.text)
    .join("");
  assert.ok(text.length > 0);
  assert.ok(text.length < 50_000);
});
