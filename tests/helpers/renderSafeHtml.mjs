import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const pluginRoot = fileURLToPath(new URL("../../", import.meta.url));

export async function loadSafeHtmlRenderer() {
  const directory = await mkdtemp(path.join(tmpdir(), "nex-safe-html-"));
  const output = path.join(directory, "renderer.cjs");
  try {
    await build({
      stdin: {
        contents: [
          'const React = require("react");',
          'const { renderToStaticMarkup } = require("react-dom/server");',
          'const { SafeHtmlView } = require("./src/renderers/SafeHtmlView.jsx");',
          'module.exports = { render: (document) => renderToStaticMarkup(React.createElement(SafeHtmlView, { document })) };',
        ].join("\n"),
        resolveDir: pluginRoot,
        loader: "jsx",
      },
      bundle: true,
      format: "cjs",
      platform: "node",
      outfile: output,
      logLevel: "silent",
    });
    const render = require(output).render;
    return {
      render,
      cleanup: () => rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
