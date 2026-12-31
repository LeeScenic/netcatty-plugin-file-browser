import assert from "node:assert/strict";
import test from "node:test";
import { createFilePreview } from "../src/services/previewService.js";
import { makePng } from "./helpers/imageFixtures.mjs";
import {
  hostStylePolicy,
  hostTreePolicy,
  serializeHtmlToHostTree,
  styleObjectToCss,
} from "./helpers/hostPolicy.mjs";
import { loadSafeHtmlRenderer } from "./helpers/renderSafeHtml.mjs";

const encoder = new TextEncoder();
const pngBytes = makePng({
  width: 2,
  height: 2,
  pixels: new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 255, 255, 255, 255, 0, 255,
  ]),
});
const pngDataUrl = `data:image/png;base64,${Buffer.from(pngBytes).toString("base64")}`;

function visitNode(node, callback) {
  callback(node);
  for (const child of node.children ?? []) visitNode(child, callback);
}

function collectNodes(document, predicate) {
  const result = [];
  for (const child of document?.children ?? []) {
    visitNode(child, (node) => {
      if (predicate(node)) result.push(node);
    });
  }
  return result;
}

function textContent(node) {
  if (node.kind === "text") return node.text ?? "";
  return (node.children ?? []).map(textContent).join("");
}

async function previewMarkdown(source, {
  name = "README.md",
  path = "docs/README.md",
  remote = true,
  readRemoteFile = async () => {
    throw new Error("unexpected remote read");
  },
  truncated = false,
} = {}) {
  return createFilePreview({
    bytes: encoder.encode(source),
    name,
    path,
    size: encoder.encode(source).byteLength,
    truncated,
    remote,
    readRemoteFile,
  });
}

test("renders common GFM Markdown with source preserved", async () => {
  const markdown = [
    "# Explorer Guide",
    "",
    "Hello **bold**, *italic*, ~~old~~, and `inline code`.",
    "",
    "> Quoted text",
    "",
    "1. First",
    "2. Second",
    "",
    "- [x] done",
    "- [ ] todo",
    "",
    "| Left | Right |",
    "| :--- | ---: |",
    "| A | B |",
    "",
    "```js",
    "const ok = 1 < 2;",
    "```",
    "",
    "---",
    "",
    "<details><summary>More</summary>Safe raw HTML</details>",
    "",
    "[Docs](https://example.com/docs)",
  ].join("\n");

  for (const name of ["README.md", "README.mdx", "README.markdown"]) {
    const preview = await previewMarkdown(markdown, { name });
    assert.equal(preview.kind, "markdown");
    assert.equal(preview.language, "markdown");
    assert.equal(preview.content, markdown);
    assert.equal(preview.totalChars, markdown.length);
    assert.equal(preview.previewSourceTruncated, false);
    assert.equal(preview.sourcePreview?.kind, "document");

    const elements = collectNodes(preview.sourcePreview, (node) => node.kind === "element");
    const tags = new Set(elements.map((node) => node.tag));
    for (const tag of [
      "h1", "p", "strong", "em", "blockquote", "ol", "ul", "li", "table",
      "thead", "tbody", "tr", "th", "td", "pre", "code", "hr", "details", "summary",
    ]) {
      assert.ok(tags.has(tag), `${name} did not render <${tag}>`);
    }

    const documentText = preview.sourcePreview.children.map(textContent).join("");
    assert.match(documentText, /Explorer Guide/u);
    assert.match(documentText, /☑ done/u);
    assert.match(documentText, /☐ todo/u);
    assert.match(documentText, /const ok = 1 < 2;/u);
    assert.match(documentText, /Safe raw HTML/u);

    const rightHeader = elements.find((node) => node.tag === "th" && textContent(node) === "Right");
    assert.equal(rightHeader?.styleObject?.textAlign, "right");

    const link = elements.find((node) => node.className?.includes("nex-html-a"));
    assert.equal(link?.attributes?.title, "https://example.com/docs");
    assert.match(textContent(link), /\(https:\/\/example\.com\/docs\)/u);
    assert.equal(elements.some((node) => node.tag === "a"), false);
  }
});

test("sanitizes raw HTML, dangerous links, forms, and MDX-like content", async () => {
  const markdown = [
    "# Safe Markdown",
    "",
    "<script>window.markdownEvil = true</script>",
    "",
    "<iframe src=\"https://example.com/frame\"></iframe>",
    "",
    "<form><input value=\"x\"><button>go</button></form>",
    "",
    "<div onclick=\"evil()\">raw content</div>",
    "",
    "<Component prop={value} />",
    "",
    "import Example from \"./Example.jsx\"",
    "",
    "[bad](javascript:alert(1))",
    "",
    "[upper](JAVASCRIPT:alert(2))",
    "",
    "[data](data:text/html,hi)",
    "",
    "![remote](https://example.com/tracker.png)",
  ].join("\n");

  const preview = await previewMarkdown(markdown);
  const elements = collectNodes(preview.sourcePreview, (node) => node.kind === "element");
  const allNodes = collectNodes(preview.sourcePreview, () => true);

  for (const tag of ["script", "iframe", "form", "input", "button", "a", "component"]) {
    assert.equal(elements.some((node) => node.tag === tag), false, `<${tag}> should not survive`);
  }
  assert.equal(
    allNodes.some((node) => Object.keys(node.attributes ?? {}).some((name) => name.startsWith("on"))),
    false,
    "event handler attributes should not survive",
  );
  assert.equal(elements.some((node) => "href" in (node.attributes ?? {})), false);

  const documentText = preview.sourcePreview.children.map(textContent).join("");
  assert.match(documentText, /raw content/u);
  assert.match(documentText, /import Example/u);
  assert.doesNotMatch(documentText, /window\.markdownEvil/u);
  assert.doesNotMatch(documentText, /javascript:/iu);
  assert.doesNotMatch(documentText, /data:text\/html/iu);

  assert.ok(preview.flags.scriptsRemoved >= 1);
  assert.ok(preview.flags.eventHandlersIgnored >= 1);
  assert.ok(preview.flags.controlsRemoved >= 1);
  assert.ok(preview.flags.externalImagesBlocked >= 1);
  assert.ok(
    preview.sourcePreview.children.some((node) => node.kind === "notice" && /iframe/u.test(node.text)),
  );
  assert.ok(
    preview.sourcePreview.children.some((node) => node.kind === "notice" && /交互控件已禁用/u.test(node.text)),
  );
});

test("loads same-directory and data images while blocking external images", async () => {
  const markdown = [
    "![relative](002-photo.png)",
    "",
    `![inline](${pngDataUrl})`,
    "",
    "![remote](https://example.com/blocked.png)",
  ].join("\n");
  const requestedPaths = [];
  const preview = await previewMarkdown(markdown, {
    path: "docs/README.md",
    readRemoteFile: async (target) => {
      requestedPaths.push(target);
      return { bytes: pngBytes, truncated: false, size: pngBytes.length };
    },
  });

  assert.deepEqual(requestedPaths, ["docs/002-photo.png"]);
  assert.equal(preview.flags.imagesLoaded, 2);
  assert.equal(preview.flags.externalImagesBlocked, 1);

  const images = collectNodes(preview.sourcePreview, (node) => node.kind === "image");
  assert.equal(images.length, 3);
  assert.equal(images.filter((node) => node.mosaic).length, 2);
  assert.match(images.find((node) => node.error)?.error ?? "", /外部网络图片/u);
});

test("caps Markdown images and explains unavailable local relative images", async () => {
  const fiveImages = Array.from(
    { length: 5 },
    (_, index) => `![image ${index}](${pngDataUrl})`,
  ).join("\n\n");
  const capped = await previewMarkdown(fiveImages, { remote: false });
  assert.equal(capped.flags.imagesLoaded, 4);
  assert.ok(capped.flags.externalImagesBlocked >= 1);
  assert.equal(
    collectNodes(capped.sourcePreview, (node) => node.kind === "image" && node.mosaic).length,
    4,
  );

  const local = await previewMarkdown(
    `![local](photo.png)\n\n![inline](${pngDataUrl})`,
    { remote: false },
  );
  assert.equal(local.flags.imagesLoaded, 1);
  assert.equal(local.flags.imagesFailed, 1);
  const failed = collectNodes(local.sourcePreview, (node) => node.kind === "image" && node.error);
  assert.match(failed[0]?.error ?? "", /本地文档无法枚举同目录资源/u);
});

test("bounds oversized Markdown and keeps the safe tree inside host limits", async () => {
  const oversized = `# Long\n\n${"a".repeat(512_100)}`;
  const truncated = await previewMarkdown(oversized);
  assert.equal(truncated.previewSourceTruncated, true);
  assert.equal(truncated.previewSourceLimit, 512_000);
  assert.equal(truncated.flags.truncated, true);

  const manyBlocks = Array.from({ length: 900 }, (_, index) => `## Item ${index}`).join("\n\n");
  const budgeted = await previewMarkdown(manyBlocks);
  assert.equal(budgeted.flags.truncated, true);

  const renderer = await loadSafeHtmlRenderer();
  try {
    const rendered = renderer.render(budgeted.sourcePreview);
    const hostTree = serializeHtmlToHostTree(rendered);
    assert.doesNotThrow(() => hostTreePolicy.validatePluginRemoteTree({
      children: hostTree.children,
    }));
    hostTree.dom.window.close();

    const styled = collectNodes(
      budgeted.sourcePreview,
      (node) => node.kind === "element" && node.styleObject,
    );
    for (const node of styled) {
      assert.doesNotThrow(() => hostStylePolicy.validatePluginInlineStyle(
        styleObjectToCss(node.styleObject),
      ));
    }
  } finally {
    await renderer.cleanup();
  }
});
