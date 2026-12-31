import { parse } from "parse5";
import {
  computeElementStyle,
  extractSimpleStyleRules,
} from "./styleSafety.js";

const MAX_DOM_NODES = 800;
const MAX_TEXT_CHARS = 120_000;
const MAX_TEXT_NODE_CHARS = 100_000;
const MAX_DEPTH = 22;
const MAX_IMAGES = 4;
const MAX_STYLE_WIRE_BYTES = 500_000;
const MAX_OUTPUT_WIRE_BYTES = 650_000;
const NODE_WIRE_BYTES = 96;
const MAX_STYLE_CHARS = 160_000;
const utf8Encoder = new TextEncoder();

function jsonEncodedUtf8Bytes(value) {
  return utf8Encoder.encode(JSON.stringify(value)).byteLength - 2;
}

function jsonEncodedCodePointBytes(codePoint) {
  if (codePoint === 0x22 || codePoint === 0x5c) return 2;
  if (codePoint === 0x08 || codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0c || codePoint === 0x0d) return 2;
  if (codePoint <= 0x1f) return 6;
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return 6;
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

function takeJsonEncodedPrefix(source, start, maxChars, maxBytes) {
  let offset = start;
  let chars = 0;
  let bytes = 0;
  while (offset < source.length && chars < maxChars) {
    const codePoint = source.codePointAt(offset);
    const width = codePoint > 0xffff ? 2 : 1;
    if (chars + width > maxChars) break;
    const cost = jsonEncodedCodePointBytes(codePoint);
    if (bytes + cost > maxBytes) break;
    offset += width;
    chars += width;
    bytes += cost;
  }
  return { end: offset, chars, bytes };
}

function estimateStyleWireBytes(styleObject) {
  return utf8Encoder.encode(JSON.stringify(styleObject)).byteLength + 64;
}

const ALLOWED_TAGS = new Set([
  "div", "span", "p", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article",
  "header", "footer", "main", "aside", "nav", "ul", "ol", "li", "dl", "dt", "dd",
  "strong", "em", "small", "b", "i", "code", "pre", "blockquote", "br", "hr",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "details", "summary",
]);

const TAG_REMAP = new Map(Object.entries({
  html: "div",
  body: "div",
  figure: "section",
  figcaption: "div",
  center: "div",
  address: "div",
  mark: "span",
  del: "span",
  ins: "span",
  s: "span",
  u: "span",
  sub: "span",
  sup: "span",
  abbr: "span",
  cite: "span",
  q: "span",
  time: "span",
  data: "span",
  kbd: "code",
  samp: "code",
  var: "code",
  font: "span",
  caption: "div",
  tbody: "tbody",
}));

const DROP_WITH_PLACEHOLDER = new Map(Object.entries({
  iframe: "已安全移除 iframe 嵌入内容",
  frame: "已安全移除 frame 嵌入内容",
  frameset: "已安全移除 frameset 内容",
  object: "已安全移除 object 嵌入对象",
  embed: "已安全移除 embed 嵌入对象",
  applet: "已安全移除 applet 内容",
  video: "视频标签不在静态预览支持范围内",
  audio: "音频标签不在静态预览支持范围内",
  canvas: "canvas 脚本绘图不在静态预览支持范围内",
  map: "交互式图像映射不在静态预览支持范围内",
}));

const DROP_SILENTLY = new Set([
  "script", "noscript", "style", "link", "meta", "base", "title", "head",
  "source", "track", "param", "template", "slot", "portal", "dialog",
]);

const CONTROLS = new Set([
  "form", "input", "button", "select", "option", "optgroup", "textarea", "fieldset", "legend", "datalist", "output", "meter", "progress",
]);

function attributesOf(node) {
  const attributes = new Map();
  for (const attribute of node.attrs ?? []) {
    attributes.set(attribute.name.toLowerCase(), attribute.value);
  }
  return attributes;
}

function classList(attributes) {
  return (attributes.get("class") ?? "").split(/\s+/u).filter(Boolean);
}

function findElements(node, tagName, output = []) {
  if (node?.tagName?.toLowerCase() === tagName) output.push(node);
  for (const child of node?.childNodes ?? []) findElements(child, tagName, output);
  if (node?.content) findElements(node.content, tagName, output);
  return output;
}

function firstElement(node, tagName) {
  if (!node) return null;
  if (node.tagName?.toLowerCase() === tagName) return node;
  for (const child of node.childNodes ?? []) {
    const found = firstElement(child, tagName);
    if (found) return found;
  }
  return null;
}

function textContent(node) {
  if (!node) return "";
  if (node.nodeName === "#text") return node.value ?? "";
  let result = "";
  for (const child of node.childNodes ?? []) result += textContent(child);
  return result;
}

function sanitizeAttributes(tag, attributes, flags) {
  const output = {};
  const allowed = {
    colspan: ["th", "td"],
    rowspan: ["th", "td"],
    scope: ["th"],
    open: ["details"],
    dir: null,
    title: null,
  };
  for (const [attribute, tags] of Object.entries(allowed)) {
    if (!attributes.has(attribute) || (tags && !tags.includes(tag))) continue;
    if (attribute === "open") output.open = true;
    else if (attribute === "colspan" || attribute === "rowspan") {
      const value = Number.parseInt(attributes.get(attribute), 10);
      if (Number.isFinite(value) && value >= 1 && value <= 1000) output[attribute] = value;
    } else if (attribute === "dir") {
      const value = attributes.get(attribute).trim().toLowerCase();
      if (["ltr", "rtl", "auto"].includes(value)) output.dir = value;
    } else {
      output[attribute] = attributes.get(attribute).slice(0, 512);
    }
  }
  return output;
}

function moodForNode(tag, styleDeclarations) {
  const classes = [`nex-html-${tag}`];
  if (tag === "pre") classes.push("nex-html-pre");
  if (tag === "code") classes.push("nex-html-code");
  if (tag === "table") classes.push("nex-html-table");
  if (tag === "blockquote") classes.push("nex-html-blockquote");
  return classes.join(" ");
}

function extractStyleSheets(root, flags) {
  let combined = "";
  for (const styleNode of findElements(root, "style")) {
    const type = attributesOf(styleNode).get("type");
    if (type && type.toLowerCase() !== "text/css") {
      flags.linkedStylesIgnored += 1;
      continue;
    }
    const css = textContent(styleNode);
    const separator = combined ? "\n" : "";
    if (combined.length + separator.length + css.length > MAX_STYLE_CHARS) {
      const remaining = Math.max(0, MAX_STYLE_CHARS - combined.length - separator.length);
      combined += separator + css.slice(0, remaining);
      flags.truncated = true;
      break;
    }
    combined += separator + css;
  }
  for (const link of findElements(root, "link")) {
    const attributes = attributesOf(link);
    if ((attributes.get("rel") ?? "").toLowerCase().split(/\s+/u).includes("stylesheet")) {
      flags.linkedStylesIgnored += 1;
    }
  }
  return combined;
}

function isDataImageUrl(src) {
  return /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/iu.test(src);
}

function isRemoteUrl(src) {
  return /^(?:https?:)?\/\//iu.test(src) || /^(?:ftp|file):/iu.test(src);
}

function hasUrlScheme(src) {
  return /^[a-z][a-z0-9+.-]*:/iu.test(src);
}

function createDocumentRoot(html) {
  const document = parse(html, {
    scriptingEnabled: false,
    sourceCodeLocationInfo: false,
  });
  const htmlElement = firstElement(document, "html");
  const body = firstElement(htmlElement, "body") ?? firstElement(document, "body");
  return { document, htmlElement, body };
}

function estimateMosaicWireBytes(mosaic) {
  return estimateStyleWireBytes({
    ...(mosaic?.style ?? {}),
    aspectRatio: `${mosaic.width} / ${mosaic.height}`,
  });
}

/**
 * Converts untrusted HTML into a bounded, host-safe semantic tree.
 * Scripts, frames, active controls, event handlers, external assets, and
 * unsupported CSS are removed. Static simple CSS selectors are applied inline.
 */
export async function prepareSafeHtml(html, { loadImage } = {}) {
  const source = typeof html === "string" ? html : "";
  const flags = {
    scriptsRemoved: 0,
    eventHandlersIgnored: 0,
    linkedStylesIgnored: 0,
    cssRulesApplied: 0,
    cssDeclarationsDropped: 0,
    controlsRemoved: 0,
    externalImagesBlocked: 0,
    imagesLoaded: 0,
    imagesFailed: 0,
    stylesOmitted: 0,
    truncated: false,
  };
  const { htmlElement, body } = createDocumentRoot(source);
  const styleSource = extractStyleSheets(htmlElement ?? body, flags);
  for (const _script of findElements(htmlElement ?? body, "script")) {
    flags.scriptsRemoved += 1;
  }
  const extractedCss = extractSimpleStyleRules(styleSource);
  if (extractedCss.dropped) flags.cssDeclarationsDropped += 1;
  const rules = extractedCss.rules;
  flags.cssRulesApplied = rules.length;

  const htmlAttributes = attributesOf(htmlElement ?? {});
  const htmlInfo = {
    tag: "html",
    id: htmlAttributes.get("id") ?? "",
    classes: classList(htmlAttributes),
  };
  const htmlStyle = computeElementStyle({
    ...htmlInfo,
    ancestors: [],
    inherited: {},
    inlineStyle: htmlAttributes.get("style") ?? "",
    rules,
  });
  if (htmlStyle.dropped) flags.cssDeclarationsDropped += 1;

  const bodyAttributes = attributesOf(body ?? {});
  const bodyInfo = {
    tag: "body",
    id: bodyAttributes.get("id") ?? "",
    classes: classList(bodyAttributes),
  };
  const bodyStyle = computeElementStyle({
    ...bodyInfo,
    ancestors: [htmlInfo],
    inherited: htmlStyle.inheritedOut,
    inlineStyle: bodyAttributes.get("style") ?? "",
    rules,
  });
  if (bodyStyle.dropped) flags.cssDeclarationsDropped += 1;

  let builtNodes = 0;
  let textChars = 0;
  let emittedStyleBytes = 0;
  let emittedOutputBytes = 256;
  const pendingImages = [];

  const allocate = (amount = 1, extraBytes = 0) => {
    const cost = amount * NODE_WIRE_BYTES + extraBytes;
    if (builtNodes + amount > MAX_DOM_NODES || emittedOutputBytes + cost > MAX_OUTPUT_WIRE_BYTES) {
      flags.truncated = true;
      return false;
    }
    builtNodes += amount;
    emittedOutputBytes += cost;
    return true;
  };

  const pushNotice = (children, text) => {
    if (allocate(2, jsonEncodedUtf8Bytes(text))) children.push({ kind: "notice", text });
  };

  const applyComputedStyle = (target, computed) => {
    if (!computed.cssText) return;
    const styleBytes = estimateStyleWireBytes(computed.styleObject);
    if (
      emittedStyleBytes + styleBytes > MAX_STYLE_WIRE_BYTES
      || emittedOutputBytes + styleBytes > MAX_OUTPUT_WIRE_BYTES
    ) {
      flags.stylesOmitted += 1;
      flags.truncated = true;
      return;
    }
    emittedStyleBytes += styleBytes;
    emittedOutputBytes += styleBytes;
    target.style = computed.cssText;
    target.styleObject = computed.styleObject;
  };

  const bindAttributes = (sourceAttributes) => {
    const bounded = {};
    for (const [name, rawValue] of Object.entries(sourceAttributes)) {
      const nameBytes = jsonEncodedUtf8Bytes(name);
      if (typeof rawValue !== "string") {
        const valueBytes = utf8Encoder.encode(String(rawValue)).byteLength;
        const cost = nameBytes + valueBytes + 8;
        if (emittedOutputBytes + cost <= MAX_OUTPUT_WIRE_BYTES) {
          bounded[name] = rawValue;
          emittedOutputBytes += cost;
        } else {
          flags.truncated = true;
        }
        continue;
      }
      const availableBytes = MAX_OUTPUT_WIRE_BYTES - emittedOutputBytes - nameBytes - 8;
      if (availableBytes <= 0) {
        flags.truncated = true;
        continue;
      }
      const fitted = takeJsonEncodedPrefix(rawValue, 0, rawValue.length, availableBytes);
      if (fitted.chars === 0) {
        flags.truncated = true;
        continue;
      }
      if (fitted.end < rawValue.length) flags.truncated = true;
      bounded[name] = rawValue.slice(0, fitted.end);
      emittedOutputBytes += nameBytes + fitted.bytes + 8;
    }
    return bounded;
  };

  const visitChildren = (children, node, ancestors, inherited, depth, preserveWhitespace = false) => {
    if ((node?.childNodes?.length ?? 0) > 0 && depth >= MAX_DEPTH) {
      flags.truncated = true;
      return;
    }
    for (const child of node?.childNodes ?? []) {
      if (builtNodes >= MAX_DOM_NODES || emittedOutputBytes + NODE_WIRE_BYTES > MAX_OUTPUT_WIRE_BYTES) {
        flags.truncated = true;
        break;
      }
      visit(child, children, ancestors, inherited, depth + 1, preserveWhitespace);
    }
  };

  const visit = (node, children, ancestors, inherited, depth, parentPreservesWhitespace) => {
    if (
      builtNodes >= MAX_DOM_NODES
      || depth > MAX_DEPTH
      || emittedOutputBytes + NODE_WIRE_BYTES > MAX_OUTPUT_WIRE_BYTES
    ) {
      flags.truncated = true;
      return;
    }
    if (node.nodeName === "#text") {
      const raw = node.value ?? "";
      if (!raw) return;
      if (!parentPreservesWhitespace && /^\s+$/u.test(raw)) return;
      let offset = 0;
      while (offset < raw.length && textChars < MAX_TEXT_CHARS) {
        const maxChars = Math.min(MAX_TEXT_NODE_CHARS, MAX_TEXT_CHARS - textChars, raw.length - offset);
        const availableBytes = MAX_OUTPUT_WIRE_BYTES - emittedOutputBytes - NODE_WIRE_BYTES;
        if (availableBytes <= 0) {
          flags.truncated = true;
          return;
        }
        const fitted = takeJsonEncodedPrefix(raw, offset, maxChars, availableBytes);
        if (fitted.chars === 0) {
          flags.truncated = true;
          return;
        }
        if (!allocate(1, fitted.bytes)) return;
        children.push({ kind: "text", text: raw.slice(offset, fitted.end) });
        textChars += fitted.chars;
        offset = fitted.end;
        if (fitted.chars < maxChars) {
          flags.truncated = true;
          return;
        }
      }
      if (offset < raw.length) flags.truncated = true;
      return;
    }
    if (!node.tagName) return;
    const originalTag = node.tagName.toLowerCase();
    if (originalTag === "script") {
      return;
    }
    if (originalTag === "svg" || originalTag === "math") {
      pushNotice(children, originalTag === "svg" ? "内嵌 SVG 图形不在安全静态预览范围内" : "MathML 不在安全静态预览范围内");
      return;
    }
    if (DROP_SILENTLY.has(originalTag)) {
      if (originalTag === "noscript") flags.scriptsRemoved += 1;
      return;
    }
    if (DROP_WITH_PLACEHOLDER.has(originalTag)) {
      pushNotice(children, DROP_WITH_PLACEHOLDER.get(originalTag));
      return;
    }
    if (CONTROLS.has(originalTag)) {
      flags.controlsRemoved += 1;
      const label = originalTag === "form" ? "表单" : originalTag === "button" ? textContent(node).trim() || "按钮" : originalTag;
      if (originalTag === "form" || originalTag === "button") pushNotice(children, `交互控件已禁用：${label.slice(0, 120)}`);
      return;
    }
    const attributes = attributesOf(node);
    for (const name of attributes.keys()) {
      if (name.startsWith("on")) flags.eventHandlersIgnored += 1;
    }
    if (originalTag === "a") {
      const href = attributes.get("href") ?? "";
      const unsafeHref = /^(?:javascript|data|vbscript):/iu.test(href.trim());
      const mappedTag = "span";
      if (!allocate()) return;
      const anchorAttributes = href && !unsafeHref ? bindAttributes({ title: href.slice(0, 512) }) : {};
      const element = {
        kind: "element",
        tag: mappedTag,
        className: "nex-html-a",
        ...(Object.keys(anchorAttributes).length > 0 ? { attributes: anchorAttributes } : {}),
        children: [],
      };
      const info = { tag: originalTag, id: attributes.get("id") ?? "", classes: classList(attributes) };
      const computed = computeElementStyle({
        ...info,
        ancestors,
        inherited,
        inlineStyle: attributes.get("style") ?? "",
        rules,
      });
      if (computed.dropped) flags.cssDeclarationsDropped += 1;
      applyComputedStyle(element, computed);
      children.push(element);
      visitChildren(element.children, node, [...ancestors, info], computed.inheritedOut, depth, false);
      if (href && textContent(node).trim() && !unsafeHref) {
        const linkText = ` (${href.slice(0, 180)})`;
        if (allocate(1, jsonEncodedUtf8Bytes(linkText))) {
          element.children.push({
            kind: "text",
            text: linkText,
          });
        }
      }
      return;
    }
    if (originalTag === "img") {
      const src = (attributes.get("src") ?? "").trim();
      const alt = (attributes.get("alt") ?? "").slice(0, 300);
      if (!src) return;
      if (!allocate(7, jsonEncodedUtf8Bytes(alt) * 2)) return;
      if (isRemoteUrl(src)) {
        flags.externalImagesBlocked += 1;
        children.push({ kind: "image", alt, src, error: "外部网络图片已由宿主安全策略阻止" });
        return;
      }
      if (hasUrlScheme(src) && !isDataImageUrl(src)) {
        flags.externalImagesBlocked += 1;
        children.push({ kind: "image", alt, src, error: "仅支持嵌入 data URL 或相对图片路径" });
        return;
      }
      if (pendingImages.length >= MAX_IMAGES) {
        flags.externalImagesBlocked += 1;
        children.push({ kind: "image", alt, src, error: "单页最多安全解码 4 张图片" });
        return;
      }
      const imageNode = { kind: "image", alt, src };
      pendingImages.push(imageNode);
      children.push(imageNode);
      return;
    }
    const mapped = TAG_REMAP.get(originalTag) ?? originalTag;
    const tag = ALLOWED_TAGS.has(mapped) ? mapped : TAG_REMAP.get(mapped);
    if (!tag) {
      visitChildren(children, node, ancestors, inherited, depth, parentPreservesWhitespace);
      return;
    }
    if (!allocate()) return;
    const info = { tag: originalTag, id: attributes.get("id") ?? "", classes: classList(attributes) };
    const computed = computeElementStyle({
      ...info,
      ancestors,
      inherited,
      inlineStyle: attributes.get("style") ?? "",
      rules,
    });
    if (computed.dropped) flags.cssDeclarationsDropped += 1;
    const element = {
      kind: "element",
      tag,
      className: moodForNode(tag),
      attributes: bindAttributes(sanitizeAttributes(tag, attributes, flags)),
      children: [],
    };
    applyComputedStyle(element, computed);
    children.push(element);
    const preservesWhitespace = tag === "pre" || parentPreservesWhitespace && tag === "code";
    visitChildren(element.children, node, [...ancestors, info], computed.inheritedOut, depth, preservesWhitespace);
  };

  const children = [];
  const initialAncestors = [htmlInfo, bodyInfo];
  const rootDocument = {};
  applyComputedStyle(rootDocument, bodyStyle);
  for (const child of body?.childNodes ?? []) {
    if (builtNodes >= MAX_DOM_NODES || emittedOutputBytes + NODE_WIRE_BYTES > MAX_OUTPUT_WIRE_BYTES) {
      flags.truncated = true;
      break;
    }
    visit(child, children, initialAncestors, bodyStyle.inheritedOut, 1, false);
  }

  const resolveImage = async (node) => {
    if (node.error || typeof loadImage !== "function") return;
    try {
      const result = await loadImage(node.src, { alt: node.alt ?? "" });
      if (!result?.ok || !result?.mosaic) {
        const message = typeof result?.message === "string" ? result.message : "图片无法在当前宿主视图中显示";
        node.error = message.slice(0, 400);
        flags.imagesFailed += 1;
        return;
      }
      node.pendingMosaic = result.mosaic;
      node.pendingSourceNote = result.sourceNote;
      node.pendingTruncatedInput = result.truncatedInput === true;
    } catch (error) {
      node.error = (error instanceof Error ? error.message : "图片解码失败").slice(0, 400);
      flags.imagesFailed += 1;
    }
  };

  let nextImage = 0;
  const workers = Array.from({ length: Math.min(3, pendingImages.length) }, async () => {
    while (nextImage < pendingImages.length) {
      const index = nextImage;
      nextImage += 1;
      await resolveImage(pendingImages[index]);
    }
  });
  await Promise.all(workers);

  for (const node of pendingImages) {
    if (!node.pendingMosaic) continue;
    const styleBytes = estimateMosaicWireBytes(node.pendingMosaic);
    const sourceNote = typeof node.pendingSourceNote === "string"
      ? node.pendingSourceNote.slice(0, 255)
      : "";
    const outputBytes = styleBytes + jsonEncodedUtf8Bytes(sourceNote);
    if (
      emittedStyleBytes + styleBytes > MAX_STYLE_WIRE_BYTES
      || emittedOutputBytes + outputBytes > MAX_OUTPUT_WIRE_BYTES
    ) {
      node.error = "多张图片超出安全预览体积预算，已跳过该图片";
      flags.imagesFailed += 1;
      delete node.pendingMosaic;
      delete node.pendingSourceNote;
      delete node.pendingTruncatedInput;
      continue;
    }
    emittedStyleBytes += styleBytes;
    emittedOutputBytes += outputBytes;
    node.mosaic = node.pendingMosaic;
    node.sourceNote = sourceNote;
    node.truncatedInput = node.pendingTruncatedInput === true;
    delete node.pendingMosaic;
    delete node.pendingSourceNote;
    delete node.pendingTruncatedInput;
    delete node.error;
    flags.imagesLoaded += 1;
  }

  return {
    kind: "document",
    style: rootDocument.style,
    styleObject: rootDocument.styleObject,
    children,
    flags,
  };
}
