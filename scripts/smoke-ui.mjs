import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { encode as encodePng } from "fast-png";

const require = createRequire(import.meta.url);
const fixtureRoot = fileURLToPath(
  new URL("../tests/fixtures/hostPolicies/", import.meta.url),
);
const { JSDOM } = require("jsdom");
const {
  validatePluginMutationBatch,
  validatePluginRemoteTree,
} = require(path.join(fixtureRoot, "pluginRemoteTreePolicy.cjs"));
const {
  validatePluginStylesheet,
} = require(path.join(fixtureRoot, "pluginViewStylePolicy.cjs"));
const { RemoteReceiver } = require("@remote-dom/core/receivers");

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://localhost/",
});
const { window } = dom;
const globals = {
  window,
  document: window.document,
  navigator: window.navigator,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  Text: window.Text,
  Comment: window.Comment,
  DocumentFragment: window.DocumentFragment,
  MutationObserver: window.MutationObserver,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  HTMLSelectElement: window.HTMLSelectElement,
  HTMLOptionElement: window.HTMLOptionElement,
  HTMLFormElement: window.HTMLFormElement,
  HTMLButtonElement: window.HTMLButtonElement,
  Event: window.Event,
  CustomEvent: window.CustomEvent,
  MouseEvent: window.MouseEvent,
  KeyboardEvent: window.KeyboardEvent,
  FocusEvent: window.FocusEvent,
  CompositionEvent: window.CompositionEvent,
  PointerEvent: window.PointerEvent,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  getComputedStyle: window.getComputedStyle.bind(window),
};
for (const [name, value] of Object.entries(globals)) {
  if (value !== undefined) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const pluginModule = await import(
  `${pathToFileURL(fileURLToPath(new URL("../dist/package/dist/index.js", import.meta.url))).href}?t=${Date.now()}`
);
const plugin = pluginModule.default;

let receive = null;
const updates = [];
let liveRendering = false;
const storage = new Map();
const subscriptions = [];
const savedFiles = [];
const closedFileHandles = [];
const views = {
  onDidReceiveMessage(viewId, callback) {
    assert.equal(viewId, "com.netcatty.resource-explorer.sidebar");
    receive = callback;
    return { dispose() {} };
  },
  postMessage(viewId, message) {
    updates.push(message);
  },
};
const context = {
  subscriptions: { add(disposable) { subscriptions.push(disposable); } },
  views,
  storage: {
    async get(key) { return storage.get(key); },
    async set(key, value) { storage.set(key, value); },
  },
  vault: {
    async selectHosts() {
      return {
        cancelled: false,
        hosts: [{
          target: {
            kind: "host.selection",
            scope: "metadata",
            handle: "lab-handle",
            revision: "rev-1",
            expiresAt: Date.now() + 60_000,
          },
          metadata: {
            label: "Lab",
            hostname: "lab.example",
            username: "alice",
            protocol: "ssh",
            group: "Servers",
            tags: ["smoke"],
          },
          hostBindingToken: "lab-token-123456",
        }, {
          target: {
            kind: "host.selection",
            scope: "metadata",
            handle: "lab-b-handle",
            revision: "rev-1",
            expiresAt: Date.now() + 60_000,
          },
          metadata: {
            label: "Lab B",
            hostname: "lab-b.example",
            username: "bob",
            protocol: "ssh",
            group: "Servers",
            tags: ["smoke"],
          },
          hostBindingToken: "lab-b-token-654321",
        }],
        groups: [],
      };
    },
    async resolveHostBindings({ hostBindingTokens }) {
      return {
        hosts: hostBindingTokens.map((hostBindingToken) => (
          hostBindingToken === "lab-b-token-654321"
            ? {
              hostBindingToken,
              status: "available",
              metadata: { label: "Lab B", hostname: "lab-b.example", username: "bob", protocol: "ssh", group: "Servers", tags: ["smoke"] },
            }
            : {
              hostBindingToken,
              status: "available",
              metadata: { label: "Lab", hostname: "lab.example", username: "alice", protocol: "ssh", group: "Servers", tags: ["smoke"] },
            }
        )),
      };
    },
    sftp: {
      async listDir({ hostBindingToken, path: targetPath }) {
        assert.ok(["lab-token-123456", "lab-b-token-654321"].includes(hostBindingToken));
        if (targetPath === "000-folder") {
          return {
            path: targetPath,
            entries: [
              { name: "nested.txt", type: "file", size: 15, mtime: 1_700_000_000 },
            ],
            truncated: false,
          };
        }
        if (targetPath === "/definitely-missing") {
          throw new Error("No such directory");
        }
        assert.equal(targetPath, ".");
        return {
          path: ".",
          entries: [
            { name: "000-folder", type: "directory", size: 0, mtime: 1_700_000_000 },
            { name: "000-index.html", type: "file", size: 500, mtime: 1_700_000_001 },
            { name: "000-readme.md", type: "file", size: 520, mtime: 1_700_000_001 },
            { name: "001-notes.txt", type: "file", size: 11, mtime: 1_700_000_000 },
            { name: "002-photo.png", type: "file", size: 90, mtime: 1_700_000_002 },
            { name: "003-large.png", type: "file", size: largePngBytes.length, mtime: 1_700_000_003 },
            ...Array.from({ length: 500 }, (_, index) => ({
              name: `file-${String(index).padStart(4, "0")}.txt`,
              type: "file",
              size: index,
              mtime: 1_700_000_003,
            })),
          ],
          truncated: false,
        };
      },
      async readFile({ path: targetPath, encoding, maxBytes }) {
        assert.equal(encoding, "base64");
        assert.equal(maxBytes, 2 * 1024 * 1024);
        const bytes = fileContents[targetPath]
          ?? (targetPath.startsWith("file-") ? new TextEncoder().encode(`content of ${targetPath}`) : null);
        assert.ok(bytes, `unexpected SFTP read: ${targetPath}`);
        return {
          data: Buffer.from(bytes).toString("base64"),
          encoding: "base64",
          bytes: bytes.length,
          truncated: false,
        };
      },
    },
    async requestConnect() { return { cancelled: true }; },
  },
  ui: {
    async openFile() { return { cancelled: true }; },
    async saveFile(options) {
      const bytes = options.data instanceof Uint8Array ? options.data : new Uint8Array(options.data);
      savedFiles.push({ name: options.defaultName, bytes: Uint8Array.from(bytes), filters: options.filters });
      return { cancelled: false, name: options.defaultName, size: bytes.length, handleId: "save-handle-1" };
    },
    async closeFileHandle(handleId) { closedFileHandles.push(handleId); },
  },
};

const pngBytes = encodePng({
  width: 2,
  height: 2,
  data: new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 255, 255, 255, 255, 0, 255,
  ]),
});
const pngBase64 = Buffer.from(pngBytes).toString("base64");
const largeWidth = 1440;
const largeHeight = 900;
const largeRgba = new Uint8Array(largeWidth * largeHeight * 4);
for (let y = 0; y < largeHeight; y += 1) {
  for (let x = 0; x < largeWidth; x += 1) {
    const band = Math.floor(x / 60);
    const offset = (y * largeWidth + x) * 4;
    largeRgba[offset] = (band * 37 + y * 3) & 0xff;
    largeRgba[offset + 1] = (band * 17 + Math.floor(y / 6) * 5) & 0xff;
    largeRgba[offset + 2] = (band * 71 + y * 7) & 0xff;
    largeRgba[offset + 3] = 255;
  }
}
const largePngBytes = encodePng({
  width: largeWidth,
  height: largeHeight,
  data: largeRgba,
});
const fileContents = {
  "000-folder/nested.txt": new TextEncoder().encode("nested\ncontent"),
  "001-notes.txt": new TextEncoder().encode("hello\nworld"),
  "002-photo.png": pngBytes,
  "003-large.png": largePngBytes,
  "000-index.html": new TextEncoder().encode(
    `<!doctype html><html><head><style>
      .card { color: rgb(10, 20, 30); background-color: #eef; padding: 8px; }
      .card h1 { font-size: 24px; margin: 0 0 8px; }
    </style></head><body>
      <div class="card"><h1>Hello Explorer</h1><p>Safe static preview</p>
      <script>window.evil = true</script>
      <img alt="dot" src="data:image/png;base64,${pngBase64}">
      <img alt="relative dot" src="002-photo.png"></div>
    </body></html>`,
  ),
  "000-readme.md": new TextEncoder().encode(
    `# Hello Markdown

Safe **preview** with [Docs](https://example.com/docs) and [bad](javascript:alert(1)).

- [x] done
- [ ] todo

| Name | Value |
| --- | ---: |
| mode | safe |

\`\`\`js
const markdown = 1 < 2;
\`\`\`

<script>window.markdownEvil = true</script>

![relative dot](002-photo.png)

![inline dot](data:image/png;base64,${pngBase64})`,
  ),
};

plugin.activate(context);
assert.equal(typeof receive, "function", "plugin did not register its sidebar view");
receive({ kind: "host-ui.open", instanceId: "smoke-view" });

async function waitFor(predicate, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (liveRendering) processUpdates();
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

await waitFor(
  () => updates.some((message) => message.css && message.mutations?.length > 0),
  "initial host-ui.update",
);
await new Promise((resolve) => setTimeout(resolve, 120));

let cssValidated = false;
let deliveredCss = "";
let totalMutations = 0;
let processedUpdates = 0;
let maxBatchBytes = 0;
let maxTreeNodes = 0;
let maxTreeDataChars = 0;
const receiver = new RemoteReceiver();
const project = (node) => {
  if (node.type === 3 || node.type === 8) {
    return { id: node.id, type: node.type, data: node.data ?? "" };
  }
  return {
    id: node.id,
    type: 1,
    element: node.element ?? "",
    attributes: Object.fromEntries(Object.entries(node.attributes ?? {}).filter(([, value]) => value !== null)),
    children: (node.children ?? []).map(project),
  };
};
function processUpdates() {
  while (processedUpdates < updates.length) {
    const index = processedUpdates;
    const message = updates[processedUpdates++];
    if (typeof message.css === "string" && message.css.length > 0) {
      deliveredCss = message.css;
      if (!cssValidated) {
        validatePluginStylesheet(message.css);
        cssValidated = true;
      }
    }
    assert.ok(Array.isArray(message.mutations), `update ${index} has no mutation array`);
    validatePluginMutationBatch(message.mutations);
    maxBatchBytes = Math.max(
      maxBatchBytes,
      new TextEncoder().encode(JSON.stringify(message.mutations)).byteLength,
    );
    const batch = message.mutations.map((record) => (
      record[0] === 3 && record.length === 4 ? [...record, 2] : record
    ));
    receiver.connection.mutate(batch);
    const currentTree = { children: receiver.root.children.map(project) };
    validatePluginRemoteTree(currentTree);
    const treeMetrics = measureTree(currentTree);
    maxTreeNodes = Math.max(maxTreeNodes, treeMetrics.nodes);
    maxTreeDataChars = Math.max(maxTreeDataChars, treeMetrics.dataChars);
    totalMutations += message.mutations.length;
  }
}

function measureTree(root) {
  let nodes = 0;
  let dataChars = 0;
  const visit = (node) => {
    nodes += 1;
    if (node.type === 3 || node.type === 8) {
      dataChars += (node.data ?? "").length;
      return;
    }
    for (const [name, value] of Object.entries(node.attributes ?? {})) {
      dataChars += name.length + String(value ?? "").length;
    }
    for (const child of node.children ?? []) visit(child);
  };
  for (const child of root.children) visit(child);
  return { nodes, dataChars };
}

function findRemoteNode(predicate, node = receiver.root) {
  for (const child of node.children ?? []) {
    if (child.type === 1 && predicate(child)) return child;
    const nested = findRemoteNode(predicate, child);
    if (nested) return nested;
  }
  return null;
}

processUpdates();
liveRendering = true;
assert.equal(cssValidated, true, "initial stylesheet was not sent");
assert.ok(totalMutations > 0, "initial view tree was not delivered");
assert.ok(window.document.querySelector(".nex-onboarding"), "initial onboarding view is missing");
assert.match(window.document.body.textContent, /资源管理器/);
assert.match(window.document.body.textContent, /选择主机/);
assert.match(deliveredCss, /\[data-split-handle\]::after/, "split handle hit target style is missing");
assert.match(deliveredCss, /cursor:\s*col-resize/, "split handle resize cursor is missing");

const buttonByText = (text) => [...window.document.querySelectorAll("button")]
  .find((button) => button.textContent.includes(text));
const splitPane = () => window.document.querySelector('[data-plugin-widget="split-pane"]');
const splitPaneProps = () => JSON.parse(splitPane()?.getAttribute("data-plugin-widget-props") ?? "{}");
const treeToggle = () => window.document.querySelector(".nex-tree-toggle");
let smokeEventId = 1000;
const sendHostEvent = (event) => {
  receive({
    kind: "host-ui.event",
    instanceId: "smoke-view",
    event: { eventId: ++smokeEventId, ...event },
  });
};
const sendSplitResize = (detail) => {
  const node = findRemoteNode((candidate) => candidate.attributes?.["data-plugin-widget"] === "split-pane");
  assert.ok(node, "split pane widget is missing from the remote tree");
  sendHostEvent({
    type: "widget",
    nodeId: node.id,
    widgetEvent: "resizeEnd",
    detail,
  });
};
const setInputValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
};

buttonByText("选择 Vault SSH 主机").click();
await waitFor(() => buttonByText("001-notes.txt"), "saved host directory listing");
await new Promise((resolve) => setTimeout(resolve, 80));
processUpdates();
assert.match(window.document.body.textContent, /001-notes\.txt/);

assert.ok(splitPane(), "resource explorer split pane was not rendered");
assert.ok(splitPane().classList.contains("nex-workspace"));
assert.deepEqual(splitPaneProps(), {
  direction: "horizontal",
  initialSize: 300,
  minSize: 180,
  maxSize: 640,
  collapsible: true,
  collapsed: false,
});
assert.equal(storage.get("explorer.layout.v1"), undefined, "layout was persisted before user interaction");
assert.ok(treeToggle(), "tree collapse button was not rendered");
assert.equal(treeToggle().getAttribute("aria-expanded"), "true");
assert.equal(treeToggle().getAttribute("aria-controls"), "nex-file-pane");
assert.match(treeToggle().getAttribute("title"), /收起文件树/);
assert.ok(window.document.querySelector("#nex-file-pane.nex-file-pane"));
assert.ok(window.document.querySelector(".nex-preview-pane"));

sendSplitResize({ size: 420, collapsed: false });
await waitFor(() => splitPaneProps().initialSize === 420, "tree resize persistence");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 420, treeCollapsed: false });

treeToggle().click();
await waitFor(() => splitPaneProps().collapsed === true, "tree collapse via toolbar");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 420, treeCollapsed: true });
assert.equal(treeToggle().getAttribute("aria-expanded"), "false");
assert.match(treeToggle().getAttribute("title"), /展开文件树/);

treeToggle().click();
await waitFor(() => splitPaneProps().collapsed === false, "tree expand via toolbar");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 420, treeCollapsed: false });

sendSplitResize({ size: 0, collapsed: true });
await waitFor(() => splitPaneProps().collapsed === true, "host divider collapse event");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 420, treeCollapsed: true });

treeToggle().click();
await waitFor(() => splitPaneProps().collapsed === false, "tree expand after host collapse");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 420, treeCollapsed: false });

sendSplitResize({ size: 900, collapsed: false });
await waitFor(() => splitPaneProps().initialSize === 640, "maximum tree width clamp");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 640, treeCollapsed: false });

sendSplitResize({ size: 50, collapsed: false });
await waitFor(() => splitPaneProps().initialSize === 180, "minimum tree width clamp");
assert.deepEqual(storage.get("explorer.layout.v1"), { treeWidth: 180, treeCollapsed: false });

const folderRow = buttonByText("000-folder");
assert.ok(folderRow, "root folder row was not rendered");
assert.equal(folderRow.getAttribute("aria-expanded"), "false");
folderRow.click();
await waitFor(() => buttonByText("nested.txt"), "lazy folder expansion");
await new Promise((resolve) => setTimeout(resolve, 80));
processUpdates();
const expandedFolderRow = buttonByText("000-folder");
assert.equal(expandedFolderRow.getAttribute("aria-expanded"), "true");
assert.equal(window.document.querySelector(".nex-host-select")?.value, "lab-token-123456");
assert.match(window.document.body.textContent, /001-notes\.txt/);

buttonByText("nested.txt").click();
await waitFor(
  () => window.document.querySelector('[data-plugin-widget="code-editor"]')
    ?.getAttribute("data-plugin-widget-props")?.includes("nested\\ncontent"),
  "nested file preview",
);
await new Promise((resolve) => setTimeout(resolve, 80));
processUpdates();
buttonByText("000-folder").click();
await waitFor(() => !buttonByText("nested.txt"), "folder collapse");
await new Promise((resolve) => setTimeout(resolve, 80));
processUpdates();

buttonByText("001-notes.txt").click();
await waitFor(
  () => window.document.querySelector('[data-plugin-widget="code-editor"]')
    ?.getAttribute("data-plugin-widget-props")?.includes("hello\\nworld"),
  "text preview",
);
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();
const textEditorProps = JSON.parse(
  window.document.querySelector('[data-plugin-widget="code-editor"]')
    ?.getAttribute("data-plugin-widget-props") ?? "{}",
);
assert.equal(textEditorProps.height, "100%", "text preview editor did not request full height");
assert.ok(
  window.document.querySelector(".nex-preview-body > .nex-text-preview > .nex-editor-shell"),
  "text preview full-height container chain is missing",
);
assert.match(
  deliveredCss,
  /\.nex-preview-body\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/u,
  "preview body does not establish a vertical flex layout",
);
assert.match(
  deliveredCss,
  /\.nex-text-preview\s*\{[^}]*flex:\s*1 1 0/u,
  "text preview does not fill the preview body",
);
assert.match(
  deliveredCss,
  /\.nex-editor-shell\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/u,
  "editor shell does not fill the text preview",
);

buttonByText("002-photo.png").click();
await waitFor(() => window.document.body.textContent.includes("分片 CSS 像素预览"), "image preview");
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();
const mosaicTiles = [...window.document.querySelectorAll(".nex-image-preview .nex-image-mosaic-tile")];
assert.ok(mosaicTiles.length >= 1, "image mosaic tiles were not rendered");
assert.ok(
  mosaicTiles.some((tile) => (tile.getAttribute("style") ?? "").includes("linear-gradient")),
  "image mosaic tile style missing",
);

buttonByText("另存到本地…").click();
await waitFor(() => savedFiles.length === 1, "image save dialog bridge");
await waitFor(() => closedFileHandles.length === 1, "saved handle cleanup");
assert.equal(savedFiles[0].name, "002-photo.png");
assert.deepEqual(savedFiles[0].bytes, Uint8Array.from(pngBytes));

buttonByText("003-large.png").click();
await waitFor(() => window.document.body.textContent.includes("原图 1440×900"), "large image preview");
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();
const largeMosaicTiles = [...window.document.querySelectorAll(".nex-image-preview .nex-image-mosaic-tile")];
assert.ok(largeMosaicTiles.length >= 2, "large image mosaic was not split into tiles");
assert.ok(largeMosaicTiles.length <= 12, `large image used ${largeMosaicTiles.length} tiles`);
const largeTileStyles = largeMosaicTiles.map((tile) => tile.getAttribute("style") ?? "");
assert.ok(largeTileStyles.every((style) => style.includes("linear-gradient")), "large image tile style missing");
assert.ok(
  largeTileStyles.every((style) => style.includes("position: absolute") && /height:\s*calc\(.+ \+ 1px\)/u.test(style)),
  "large image tiles lack absolute seam overlap positioning",
);
assert.match(
  window.document.querySelector(".nex-image-preview .nex-image-mosaic-stack")?.getAttribute("style") ?? "",
  /aspect-ratio:/u,
  "image mosaic stack lost its fixed aspect ratio",
);
assert.ok(
  largeTileStyles.every((style) => style.length <= 128 * 1024),
  "large image tile exceeded the per-style host budget",
);
const largeTileStyleLength = largeTileStyles.reduce((total, style) => total + style.length, 0);
assert.ok(
  largeTileStyleLength <= 730_000,
  `large image tile styles were ${largeTileStyleLength} characters`,
);

buttonByText("显示更多").click();
await waitFor(
  () => window.document.querySelectorAll(".nex-tree-row:not(.nex-tree-root)").length === 360,
  "360 visible file rows alongside the large image preview",
);
await new Promise((resolve) => setTimeout(resolve, 150));
processUpdates();
assert.equal(window.document.querySelectorAll(".nex-tree-row:not(.nex-tree-root)").length, 360);
assert.ok(window.document.querySelector(".nex-image-preview .nex-image-mosaic-tile"), "large image preview stayed mounted");

buttonByText("000-index.html").click();
await waitFor(() => window.document.body.textContent.includes("Hello Explorer"), "HTML safe preview");
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();
const safeHtmlDocument = window.document.querySelector(".nex-html-doc");
assert.ok(safeHtmlDocument, "safe HTML document was not rendered");
assert.equal(window.document.body.textContent.includes("window.evil"), false, "script text leaked into preview");
assert.equal(
  window.document.querySelectorAll(".nex-html-figure .nex-image-mosaic-tile").length,
  2,
  "inline data and bare relative images were not rendered",
);

buttonByText("另存到本地…").click();
await waitFor(() => savedFiles.length === 2, "HTML save dialog bridge");
await waitFor(() => closedFileHandles.length === 2, "HTML saved handle cleanup");
assert.equal(savedFiles[1].name, "000-index.html");
assert.deepEqual(savedFiles[1].bytes, Uint8Array.from(fileContents["000-index.html"]));
assert.deepEqual(savedFiles[1].filters, [{ name: "HTML 文件", extensions: ["html"] }]);
await waitFor(
  () => window.document.body.textContent.includes("HTML 引用的外部相对资源不会随主文件一起保存"),
  "HTML save warning banner",
);

await new Promise((resolve) => setTimeout(resolve, 150));
processUpdates();
assert.equal(window.document.querySelectorAll(".nex-tree-row:not(.nex-tree-root)").length, 360);
assert.ok(window.document.querySelector(".nex-html-doc .nex-image-mosaic-tile"), "HTML preview stayed mounted");

buttonByText("源码").click();
await waitFor(
  () => window.document.querySelector(".nex-preview-body > .nex-text-preview [data-plugin-widget=\"code-editor\"]")
    ?.getAttribute("data-plugin-widget-props")?.includes("Hello Explorer"),
  "HTML source preview",
);
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();
const htmlSourceEditorProps = JSON.parse(
  window.document.querySelector('[data-plugin-widget="code-editor"]')
    ?.getAttribute("data-plugin-widget-props") ?? "{}",
);
assert.equal(htmlSourceEditorProps.height, "100%", "HTML source editor did not request full height");
assert.ok(
  window.document.querySelector(".nex-preview-body > .nex-text-preview > .nex-editor-shell"),
  "HTML source preview full-height container chain is missing",
);
buttonByText("安全预览").click();
await waitFor(() => window.document.querySelector(".nex-html-doc"), "HTML safe preview restore");
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();

buttonByText("000-readme.md").click();
await waitFor(
  () => window.document.querySelector(".nex-markdown-preview .nex-html-doc")
    && window.document.body.textContent.includes("Hello Markdown"),
  "Markdown safe preview",
);
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();
const markdownPreview = window.document.querySelector(".nex-markdown-preview");
assert.ok(markdownPreview, "Markdown safe preview wrapper is missing");
assert.ok(markdownPreview.querySelector(".nex-html-doc"), "Markdown safe document is missing");
assert.match(markdownPreview.textContent, /☑ done/u);
assert.match(markdownPreview.textContent, /☐ todo/u);
assert.match(markdownPreview.textContent, /const markdown = 1 < 2;/u);
assert.equal(markdownPreview.querySelector("script, iframe, input, button"), null);
assert.equal(window.markdownEvil, undefined, "Markdown raw script executed");
assert.equal(markdownPreview.textContent.includes("window.markdownEvil"), false, "Markdown script leaked into preview");
assert.equal(
  markdownPreview.querySelectorAll(".nex-html-figure .nex-image-mosaic-tile").length,
  2,
  "Markdown relative and inline images were not rendered",
);
assert.ok(
  window.document.querySelector('.nex-segment[aria-label="Markdown 查看模式"]'),
  "Markdown preview/source mode switch is missing",
);
assert.equal(window.document.querySelectorAll(".nex-tree-row:not(.nex-tree-root)").length, 360);

buttonByText("另存到本地…").click();
await waitFor(() => savedFiles.length === 3, "Markdown save dialog bridge");
await waitFor(() => closedFileHandles.length === 3, "Markdown saved handle cleanup");
assert.equal(savedFiles[2].name, "000-readme.md");
assert.deepEqual(savedFiles[2].bytes, Uint8Array.from(fileContents["000-readme.md"]));
assert.deepEqual(savedFiles[2].filters, [{ name: "MD 文件", extensions: ["md"] }]);
await waitFor(
  () => window.document.body.textContent.includes("Markdown 引用的相对图片不会随主文件一起保存"),
  "Markdown save warning banner",
);

buttonByText("源码").click();
await waitFor(
  () => window.document.querySelector(".nex-preview-body > .nex-text-preview [data-plugin-widget=\"code-editor\"]")
    ?.getAttribute("data-plugin-widget-props")?.includes("Hello Markdown"),
  "Markdown source preview",
);
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();
const markdownSourceEditorProps = JSON.parse(
  window.document.querySelector('[data-plugin-widget="code-editor"]')
    ?.getAttribute("data-plugin-widget-props") ?? "{}",
);
assert.equal(markdownSourceEditorProps.language, "markdown", "Markdown source editor language is wrong");
assert.equal(markdownSourceEditorProps.height, "100%", "Markdown source editor did not request full height");
assert.ok(
  window.document.querySelector(".nex-preview-body > .nex-text-preview > .nex-editor-shell"),
  "Markdown source preview full-height container chain is missing",
);
assert.match(markdownSourceEditorProps.value, /<script>window\.markdownEvil = true<\/script>/u);
assert.match(markdownSourceEditorProps.value, /\[bad\]\(javascript:alert\(1\)\)/u);

buttonByText("安全预览").click();
await waitFor(
  () => window.document.querySelector(".nex-markdown-preview .nex-html-doc")
    && window.document.body.textContent.includes("Hello Markdown"),
  "Markdown safe preview restore",
);
await new Promise((resolve) => setTimeout(resolve, 120));
processUpdates();
assert.equal(window.markdownEvil, undefined, "Markdown raw script executed after restoring preview");

const rootInput = window.document.querySelector(".nex-root-input");
assert.ok(rootInput, "editable remote root input was not rendered");
rootInput.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
await waitFor(() => rootInput.value === "~", "escape resets root input to current root");
buttonByText("000-folder").click();
await waitFor(() => rootInput.value === "~/000-folder", "folder selection fills root input");

setInputValue(rootInput, "/definitely-missing");
await waitFor(() => !buttonByText("设根")?.disabled, "invalid root input submit state");
buttonByText("设根").click();
await waitFor(
  () => window.document.body.textContent.includes("无法打开目录 /definitely-missing"),
  "invalid remote root error banner",
);
processUpdates();
assert.ok(buttonByText("001-notes.txt"), "invalid remote root replaced the existing tree");
assert.equal(rootInput.value, "~", "failed root submission did not restore the active root");

setInputValue(rootInput, "~/000-folder");
await waitFor(() => !buttonByText("设根")?.disabled, "valid root input submit state");
buttonByText("设根").click();
await waitFor(
  () => window.document.querySelector(".nex-tree-root .nex-tree-name")?.textContent === "000-folder",
  "directory set as browsing root",
);
await waitFor(() => buttonByText("nested.txt"), "strict root directory listing");
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();
assert.equal(buttonByText("001-notes.txt"), undefined, "root tree still included sibling files");
assert.equal(storage.get("explorer.paths.v1")?.["lab-token-123456"], "000-folder");

buttonByText("⌂").click();
await waitFor(() => buttonByText("001-notes.txt"), "home directory navigation");
await waitFor(() => rootInput.value === "~", "root input resets after home navigation");
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();
assert.equal(window.document.querySelector(".nex-tree-root .nex-tree-name")?.textContent, "Lab");

setInputValue(rootInput, "~/000-folder");
await waitFor(() => !buttonByText("设根")?.disabled, "second root input submit state");
buttonByText("设根").click();
await waitFor(() => buttonByText("nested.txt"), "second strict root directory listing");
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();

buttonByText("↑").click();
await waitFor(() => buttonByText("001-notes.txt"), "parent directory navigation");
await waitFor(() => rootInput.value === "~", "root input resets after parent navigation");
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();
assert.equal(window.document.querySelector(".nex-tree-root .nex-tree-name")?.textContent, "Lab");

const hostSelect = window.document.querySelector(".nex-host-select");
assert.equal(hostSelect?.value, "lab-token-123456");
for (const selector of [
  ".nex-session-strip",
  ".nex-follow-toggle",
  ".nex-workspace-session-select",
  ".nex-match-hint",
  ".nex-pill",
  ".nex-status-dot",
]) {
  assert.equal(window.document.querySelector(selector), null, `${selector} should not be rendered`);
}
assert.equal(storage.get("explorer.follow-active.v1"), undefined);
assert.equal(storage.get("explorer.workspace-sessions.v1"), undefined);
assert.equal(storage.get("explorer.session-hosts.v1"), undefined);
assert.equal(window.document.body.textContent.includes("跟随终端"), false);
assert.equal(window.document.body.textContent.includes("切换终端时会自动跟随"), false);

hostSelect.value = "lab-b-token-654321";
hostSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
await waitFor(
  () => window.document.querySelector(".nex-host-select")?.value === "lab-b-token-654321"
    && window.document.querySelector(".nex-tree-root .nex-tree-name")?.textContent === "Lab B"
    && storage.get("explorer.last-host.v1") === "lab-b-token-654321",
  "manual host switch",
);
await waitFor(() => buttonByText("001-notes.txt"), "manually selected host listing");
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();
assert.match(window.document.body.textContent, /Lab B/);
assert.equal(window.document.body.textContent.includes("跟随终端"), false);

const labBRootInput = window.document.querySelector(".nex-root-input");
setInputValue(labBRootInput, "~/000-folder");
await waitFor(() => !buttonByText("设根")?.disabled, "manual host root input submit state");
buttonByText("设根").click();
await waitFor(
  () => window.document.querySelector(".nex-tree-root .nex-tree-name")?.textContent === "000-folder"
    && buttonByText("nested.txt"),
  "set root on manually selected host",
);
assert.equal(storage.get("explorer.paths.v1")?.["lab-b-token-654321"], "000-folder");

const hostSelectAfterRoot = window.document.querySelector(".nex-host-select");
hostSelectAfterRoot.value = "lab-token-123456";
hostSelectAfterRoot.dispatchEvent(new window.Event("change", { bubbles: true }));
await waitFor(
  () => window.document.querySelector(".nex-host-select")?.value === "lab-token-123456"
    && window.document.querySelector(".nex-tree-root .nex-tree-name")?.textContent === "Lab"
    && storage.get("explorer.last-host.v1") === "lab-token-123456"
    && buttonByText("001-notes.txt"),
  "manual switch back restores per-host root",
);
await new Promise((resolve) => setTimeout(resolve, 100));
processUpdates();

console.log(JSON.stringify({
  ok: true,
  updates: updates.length,
  totalMutations,
  maxBatchBytes,
  maxTreeNodes,
  maxTreeDataChars,
  largeTileStyleLength,
  text: window.document.body.textContent.replace(/\s+/gu, " ").slice(-240),
}, null, 2));
for (const disposable of subscriptions.reverse()) {
  try { disposable?.dispose?.(); } catch { /* best effort */ }
}
dom.window.close();
process.exit(0);
