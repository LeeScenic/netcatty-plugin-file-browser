import {
  base64ToBytes,
  decodeUtf8,
  formatBytes,
  imageMimeForName,
  isHtmlName,
  isImageName,
  isKnownTextName,
  isMarkdownName,
  languageForName,
  looksBinary,
} from "./fileTypes.js";
import {
  basenameRemotePath,
  normalizeRemotePath,
  resolveRemoteReference,
} from "./paths.js";
import { decodeImageBytes } from "../renderers/imageDecoder.js";
import { createImageMosaic } from "../renderers/imageMosaic.js";
import { renderMarkdownToHtml } from "../renderers/markdown.js";
import { prepareSafeHtml } from "../renderers/safeHtml.js";

const UTF8_ENCODER = new TextEncoder();
const MAX_EDITOR_CHARS = 320_000;
const MAX_WIDGET_PROPS_CHARS = 768_000;
const MAX_EDITOR_BATCH_BYTES = 850_000;
const EDITOR_BATCH_FIXED_OVERHEAD_BYTES = 16 * 1024;
const CODE_EDITOR_PREVIEW_HEIGHT = "100%";
const MAX_HTML_IMAGES_BYTES = 2 * 1024 * 1024;
const MAX_MARKDOWN_PREVIEW_CHARS = 512_000;

function magicMime(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "application/pdf";
  return null;
}

function parseDataImageUrl(src) {
  const match = /^data:([^;,]+)((?:;[^,]*)*?),(.*)$/isu.exec(src);
  if (!match) throw new Error("图片 data URL 格式无效");
  const mimeType = match[1].toLowerCase();
  const parameters = match[2].toLowerCase();
  const payload = match[3];
  if (!mimeType.startsWith("image/")) throw new Error("data URL 不是图片类型");
  let bytes;
  if (/;\s*base64(?:\s*;|$)/u.test(parameters)) {
    const compact = payload.replace(/\s+/gu, "");
    if (Math.floor((compact.length * 3) / 4) > MAX_HTML_IMAGES_BYTES + 3) {
      throw new Error("内嵌图片超过 2 MiB 预览上限");
    }
    try {
      bytes = base64ToBytes(compact);
    } catch {
      throw new Error("图片 data URL 的 base64 数据无效");
    }
  } else {
    bytes = decodePercentEncodedData(payload);
  }
  if (bytes.length > MAX_HTML_IMAGES_BYTES) throw new Error("内嵌图片超过 2 MiB 预览上限");
  return { mimeType, bytes };
}

function decodePercentEncodedData(payload) {
  if (payload.length > MAX_HTML_IMAGES_BYTES * 3) {
    throw new Error("内嵌图片超过 2 MiB 预览上限");
  }
  const chunks = [];
  let total = 0;
  let literalStart = 0;
  const append = (chunk) => {
    if (chunk.length === 0) return;
    total += chunk.length;
    if (total > MAX_HTML_IMAGES_BYTES) throw new Error("内嵌图片超过 2 MiB 预览上限");
    chunks.push(chunk);
  };
  for (let index = 0; index < payload.length;) {
    if (payload.charCodeAt(index) !== 0x25) {
      index += 1;
      continue;
    }
    append(UTF8_ENCODER.encode(payload.slice(literalStart, index)));
    const hex = payload.slice(index + 1, index + 3);
    if (!/^[0-9a-f]{2}$/iu.test(hex)) {
      throw new Error("图片 data URL 的百分号编码无效");
    }
    append(Uint8Array.of(Number.parseInt(hex, 16)));
    index += 3;
    literalStart = index;
  }
  append(UTF8_ENCODER.encode(payload.slice(literalStart)));
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function previewFromImage(bytes, name, mimeType, meta = {}) {
  const decoded = decodeImageBytes(bytes, mimeType);
  const mosaic = createImageMosaic(decoded);
  return {
    kind: "image",
    mimeType,
    mosaic,
    sourceNote: [
      meta.sourceNote,
      decoded.frames > 1 ? "GIF 显示首帧" : "",
      meta.truncated ? "文件超过 2 MiB，仅预览已读取部分" : "",
    ].filter(Boolean).join(" · "),
    originalName: name ?? "",
  };
}

export function buildCodeEditorWidgetProps({
  value,
  language = "plaintext",
  height = CODE_EDITOR_PREVIEW_HEIGHT,
}) {
  return JSON.stringify({
    value: typeof value === "string" ? value : "",
    language: language || "plaintext",
    readOnly: true,
    lineNumbers: "on",
    minimap: false,
    wordWrap: "on",
    height,
  });
}

function editorBatchBytes(serialized) {
  const node = {
    id: "editor-widget",
    type: 1,
    element: "div",
    attributes: {
      "data-plugin-widget": "code-editor",
      "data-plugin-widget-props": serialized,
    },
    children: [],
  };
  return UTF8_ENCODER.encode(JSON.stringify([0, "editor-parent", node, 0])).byteLength
    + EDITOR_BATCH_FIXED_OVERHEAD_BYTES;
}

function editorWidgetFits(value, language, height) {
  const serialized = buildCodeEditorWidgetProps({ value, language, height });
  return serialized.length <= MAX_WIDGET_PROPS_CHARS
    && editorBatchBytes(serialized) <= MAX_EDITOR_BATCH_BYTES;
}

function safeTextEnd(text, end) {
  const bounded = Math.max(0, Math.min(text.length, end));
  if (bounded === 0 || bounded === text.length) return bounded;
  const code = text.charCodeAt(bounded - 1);
  return code >= 0xd800 && code <= 0xdbff ? bounded - 1 : bounded;
}

function takeMarkdownPreviewSource(source) {
  const end = safeTextEnd(source, MAX_MARKDOWN_PREVIEW_CHARS);
  return {
    content: source.slice(0, end),
    truncated: end < source.length,
  };
}

export function sliceEditorTextForWidget(text, {
  language = "plaintext",
  height = CODE_EDITOR_PREVIEW_HEIGHT,
} = {}) {
  const source = typeof text === "string" ? text : "";
  if (source.length <= MAX_EDITOR_CHARS && editorWidgetFits(source, language, height)) {
    return { content: source, truncated: false };
  }
  let low = 0;
  let high = Math.min(source.length, MAX_EDITOR_CHARS);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const end = safeTextEnd(source, middle);
    if (editorWidgetFits(source.slice(0, end), language, height)) low = middle;
    else high = middle - 1;
  }
  let end = safeTextEnd(source, low);
  while (end > 0 && !editorWidgetFits(source.slice(0, end), language, height)) {
    end = safeTextEnd(source, end - 1);
  }
  return { content: source.slice(0, end), truncated: end < source.length };
}

function textPreview(text, name, extra = {}) {
  const language = languageForName(name);
  const editor = sliceEditorTextForWidget(text, { language });
  return {
    kind: "text",
    language,
    content: editor.content,
    totalChars: text.length,
    truncatedEditor: editor.truncated,
    ...extra,
  };
}

function unsupportedPreview(name, mimeType, bytes, reason) {
  return {
    kind: "unsupported",
    title: reason,
    message: `文件：${name || "未命名"}${mimeType ? ` · 类型：${mimeType}` : ""}${bytes ? ` · ${formatBytes(bytes.byteLength)}` : ""}`,
  };
}

function documentImageLoader({ documentPath, remote, readRemoteFile, local }) {
  const cache = new Map();
  return async (src) => {
    if (cache.has(src)) return cache.get(src);
    const promise = (async () => {
      if (/^data:/iu.test(src)) {
        const { mimeType, bytes } = parseDataImageUrl(src);
        if (mimeType === "image/svg+xml" || mimeType === "image/webp" || mimeType === "image/avif") {
          return { ok: false, message: `${mimeType} 不在安全像素解码支持范围内` };
        }
        const decoded = decodeImageBytes(bytes, mimeType);
        return {
          ok: true,
          mosaic: createImageMosaic(decoded),
          sourceNote: "data URL",
        };
      }
      if (!remote || typeof readRemoteFile !== "function") {
        return { ok: false, message: local ? "本地文档无法枚举同目录资源，请使用内嵌 data URL 图片" : "同目录图片不可用" };
      }
      const target = resolveRemoteReference(documentPath, src);
      if (!target) return { ok: false, message: "仅支持同目录相对图片或 data URL" };
      const lower = target.toLowerCase();
      if (lower.endsWith(".svg") || lower.endsWith(".webp") || lower.endsWith(".avif")) {
        return { ok: false, message: "该图片格式不在安全像素解码支持范围内" };
      }
      try {
        const file = await readRemoteFile(target);
        if (file.source?.startsWith("data:")) return { ok: false, message: "不支持的资源路径" };
        const mime = imageMimeForName(target) || magicMime(file.bytes);
        if (!mime || !mime.startsWith("image/")) return { ok: false, message: "引用的文件不是可解码图片" };
        const decoded = decodeImageBytes(file.bytes, mime);
        return {
          ok: true,
          mosaic: createImageMosaic(decoded),
          sourceNote: basenameRemotePath(target),
        };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : "同目录图片读取失败" };
      }
    })();
    cache.set(src, promise);
    return promise;
  };
}

export async function createFilePreview({
  bytes,
  name,
  path,
  size,
  truncated = false,
  remote = false,
  readRemoteFile,
}) {
  if (!(bytes instanceof Uint8Array)) {
    return unsupportedPreview(name, "", null, "无法读取文件内容");
  }
  const detectedMime = magicMime(bytes);
  const extMime = imageMimeForName(name);

  if (detectedMime === "application/pdf") {
    return unsupportedPreview(name, "application/pdf", bytes, "PDF 不在插件安全预览支持范围内");
  }
  if ((detectedMime && detectedMime.startsWith("image/")) || (isImageName(name) && (extMime || imageMimeForName(name)))) {
    const mime = detectedMime || extMime || "";
    if (mime === "image/webp" || mime === "image/svg+xml" || mime === "image/avif" || mime === "image/tiff") {
      return unsupportedPreview(name, mime, bytes, "该图片格式暂无法在插件中安全渲染");
    }
    try {
      return previewFromImage(bytes, name, mime, { truncated });
    } catch (error) {
      return {
        kind: "unsupported",
        title: "图片解码失败",
        message: error instanceof Error ? error.message : "图片无法解码",
      };
    }
  }
  if (extMime === "image/svg+xml") {
    return textPreview(decodeUtf8(bytes), name, { truncatedInput: truncated });
  }
  if (extMime === "image/webp" || extMime === "image/avif" || extMime === "image/tiff" || extMime === "image/x-icon") {
    return unsupportedPreview(name, extMime, bytes, "该图片格式暂无法在插件中安全渲染");
  }

  if (isHtmlName(name)) {
    const source = decodeUtf8(bytes);
    let document = null;
    let previewError = "";
    try {
      document = await prepareSafeHtml(source, {
        loadImage: documentImageLoader({
          documentPath: normalizeRemotePath(path || name),
          remote,
          readRemoteFile,
          local: !remote,
        }),
      });
    } catch (error) {
      previewError = error instanceof Error ? error.message : "HTML 安全转换失败";
    }
    const editor = sliceEditorTextForWidget(source, { language: "html" });
    return {
      kind: "html",
      language: "html",
      content: editor.content,
      totalChars: source.length,
      truncatedEditor: editor.truncated,
      truncatedInput: truncated,
      sourcePreview: document,
      flags: document?.flags ?? null,
      previewError,
    };
  }

  if (isMarkdownName(name)) {
    const source = decodeUtf8(bytes);
    const previewInput = takeMarkdownPreviewSource(source);
    let document = null;
    let previewError = "";
    try {
      const html = renderMarkdownToHtml(previewInput.content);
      document = await prepareSafeHtml(html, {
        loadImage: documentImageLoader({
          documentPath: normalizeRemotePath(path || name),
          remote,
          readRemoteFile,
          local: !remote,
        }),
      });
    } catch (error) {
      previewError = error instanceof Error ? error.message : "Markdown 安全转换失败";
    }
    const editor = sliceEditorTextForWidget(source, { language: "markdown" });
    return {
      kind: "markdown",
      language: "markdown",
      content: editor.content,
      totalChars: source.length,
      truncatedEditor: editor.truncated,
      truncatedInput: truncated,
      previewSourceTruncated: previewInput.truncated,
      previewSourceLimit: MAX_MARKDOWN_PREVIEW_CHARS,
      sourcePreview: document,
      flags: document?.flags ?? null,
      previewError,
    };
  }

  if (isKnownTextName(name) || !looksBinary(bytes, name)) {
    const text = decodeUtf8(bytes);
    if (text.includes("\u0000")) {
      return unsupportedPreview(name, detectedMime || "application/octet-stream", bytes, "文件包含二进制内容");
    }
    return textPreview(text, name, { truncatedInput: truncated });
  }
  return unsupportedPreview(name, detectedMime || extMime || "application/octet-stream", bytes, "二进制文件不在插件预览支持范围内");
}

export { magicMime };
