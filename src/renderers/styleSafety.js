import * as csstree from "css-tree";

const ALLOWED_FUNCTIONS = new Set([
  "var", "calc", "min", "max", "clamp", "abs", "sign", "round", "mod", "rem", "hypot", "pow", "sqrt", "log", "exp", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
  "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "color-mix", "light-dark",
  "linear-gradient", "radial-gradient", "conic-gradient", "repeating-linear-gradient", "repeating-radial-gradient", "repeating-conic-gradient",
  "translate", "translatex", "translatey", "translatez", "translate3d", "scale", "scalex", "scaley", "scalez", "scale3d", "rotate", "rotatex", "rotatey", "rotatez", "rotate3d", "skew", "skewx", "skewy", "matrix", "matrix3d", "perspective",
  "blur", "brightness", "contrast", "grayscale", "hue-rotate", "invert", "opacity", "saturate", "sepia", "drop-shadow",
  "cubic-bezier", "steps", "linear", "minmax", "repeat", "fit-content", "env", "counter", "counters", "symbols",
]);

const HOST_TOKENS = new Set([
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground",
  "--primary", "--primary-foreground", "--secondary", "--secondary-foreground", "--muted", "--muted-foreground",
  "--accent", "--accent-foreground", "--destructive", "--destructive-foreground", "--border", "--input",
  "--ring", "--radius", "--font-sans", "--font-mono",
]);

const SAFE_PROPERTIES = new Set([
  "color", "font", "font-family", "font-size", "font-style", "font-variant", "font-weight",
  "line-height", "letter-spacing", "word-spacing", "text-align", "text-decoration",
  "text-decoration-color", "text-decoration-line", "text-decoration-style", "text-indent",
  "text-transform", "white-space", "word-break", "overflow-wrap", "word-wrap", "vertical-align",
  "background", "background-color", "background-position", "background-size", "background-repeat",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left",
  "border-width", "border-style", "border-color", "border-top-color", "border-right-color",
  "border-bottom-color", "border-left-color", "border-radius", "border-top-left-radius",
  "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
  "outline", "outline-offset", "box-shadow", "box-sizing",
  "width", "min-width", "max-width", "height", "min-height", "max-height", "aspect-ratio",
  "overflow", "overflow-x", "overflow-y", "display",
  "flex", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis",
  "justify-content", "justify-items", "justify-self", "align-items", "align-content", "align-self",
  "gap", "row-gap", "column-gap", "order",
  "grid", "grid-template", "grid-template-columns", "grid-template-rows", "grid-auto-flow",
  "grid-auto-columns", "grid-auto-rows", "grid-column", "grid-row",
  "object-fit", "object-position", "opacity", "visibility", "position", "top", "right", "bottom", "left", "z-index",
  "list-style", "list-style-type", "list-style-position",
  "border-collapse", "border-spacing", "table-layout", "column-count", "column-gap", "column-width",
]);

const DENIED_PROPERTIES = new Set([
  "behavior", "-moz-binding", "-webkit-app-region", "app-region", "content", "cursor", "pointer-events",
]);

const MAX_INLINE_VALUE_CHARS = 8_192;
const MAX_INLINE_DECLARATIONS = 256;
const MAX_INLINE_STYLE_CHARS = 32_768;
const MAX_VALUE_AST_NODES = 2_048;

function decodedName(name) {
  return csstree.ident.decode(name).toLowerCase();
}

function valueIsSafe(valueNode) {
  let safe = true;
  let nodeCount = 0;
  csstree.walk(valueNode, (node) => {
    if (!safe) return;
    nodeCount += 1;
    if (nodeCount > MAX_VALUE_AST_NODES) {
      safe = false;
      return;
    }
    if (node.type === "Raw" || node.type === "Url") {
      safe = false;
      return;
    }
    if (node.type === "Function") {
      const name = decodedName(node.name);
      if (!ALLOWED_FUNCTIONS.has(name)) {
        safe = false;
        return;
      }
      if (name === "url" || name === "image-set" || name === "expression") {
        safe = false;
        return;
      }
      if (name === "var") {
        const first = node.children?.first;
        const variable = first?.type === "Identifier" ? csstree.ident.decode(first.name) : "";
        if (!variable.startsWith("--plugin-") && !HOST_TOKENS.has(variable)) {
          safe = false;
          return;
        }
      }
    }
    if (node.type === "String" && /(?:javascript|vbscript|data):/i.test(node.value ?? "")) {
      safe = false;
    }
  });
  return safe;
}

function sanitizeDeclarationNode(node) {
  if (node.type !== "Declaration") return null;
  const property = decodedName(node.property);
  if (property.startsWith("--")) {
    if (!property.startsWith("--plugin-")) return null;
    if (!valueIsSafe(node.value)) return null;
    const value = csstree.generate(node.value);
    if (!value || value.length > MAX_INLINE_VALUE_CHARS) return null;
    return { property, value };
  }
  if (DENIED_PROPERTIES.has(property) || !SAFE_PROPERTIES.has(property)) return null;
  if (property === "position") {
    const first = node.value?.children?.first;
    if (!first || first.type !== "Identifier" || !["static", "relative", "sticky"].includes(decodedName(first.name))) {
      return null;
    }
    if (node.value.children.size !== 1) return null;
  }
  if (property === "display") {
    const first = node.value?.children?.first;
    if (!first || first.type !== "Identifier") return null;
    if (!["block", "inline", "inline-block", "flex", "inline-flex", "grid", "inline-grid", "none", "table", "table-row", "table-cell", "table-header-group", "table-row-group", "flow-root", "contents"].includes(decodedName(first.name))) {
      return null;
    }
    if (node.value.children.size !== 1) return null;
  }
  if (!valueIsSafe(node.value)) return null;
  const value = csstree.generate(node.value);
  if (!value || value.length > MAX_INLINE_VALUE_CHARS) return null;
  return { property, value };
}

function reactStyleKey(property) {
  if (property.startsWith("--")) return property;
  return property.replace(/-([a-z])/gu, (_, character) => character.toUpperCase());
}

function boundDeclarations(declarations) {
  const accepted = [];
  let cssLength = 0;
  let dropped = false;
  for (const declaration of declarations) {
    if (accepted.length >= MAX_INLINE_DECLARATIONS) {
      dropped = true;
      continue;
    }
    const separatorLength = accepted.length > 0 ? 1 : 0;
    const addition = separatorLength + declaration.property.length + 1 + declaration.value.length;
    if (cssLength + addition > MAX_INLINE_STYLE_CHARS) {
      dropped = true;
      continue;
    }
    accepted.push(declaration);
    cssLength += addition;
  }
  return { declarations: accepted, dropped };
}

function styleOutput(declarations) {
  const styleObject = {};
  for (const { property, value } of declarations) {
    styleObject[reactStyleKey(property)] = value;
  }
  return {
    cssText: declarations.map(({ property, value }) => `${property}:${value}`).join(";"),
    styleObject,
  };
}

/** Parse and validate an inline declaration list using the same CSS parser family as the host. */
export function sanitizeInlineDeclarations(source) {
  if (typeof source !== "string" || !source.trim() || source.length > MAX_INLINE_STYLE_CHARS || source.includes("\0")) {
    return {
      declarations: [],
      cssText: "",
      styleObject: {},
      dropped: typeof source === "string" && Boolean(source.trim()),
    };
  }
  let ast;
  try {
    ast = csstree.parse(source, { context: "declarationList", parseCustomProperty: true, positions: false });
  } catch {
    return { declarations: [], cssText: "", styleObject: {}, dropped: true };
  }
  const candidates = [];
  let dropped = false;
  for (const node of ast.children ?? []) {
    if (node.type !== "Declaration") {
      dropped = true;
      continue;
    }
    const declaration = sanitizeDeclarationNode(node);
    if (declaration) candidates.push(declaration);
    else dropped = true;
  }
  const bounded = boundDeclarations(candidates);
  const output = styleOutput(bounded.declarations);
  return {
    declarations: bounded.declarations,
    cssText: output.cssText,
    styleObject: output.styleObject,
    dropped: dropped || bounded.dropped,
  };
}

/**
 * Extract static top-level CSS rules with simple tag/id/class selectors.
 * Pseudo states, attribute selectors, sibling combinators, at-rules and
 * external URLs are deliberately skipped.
 */
export function extractSimpleStyleRules(cssText) {
  if (typeof cssText !== "string" || !cssText.trim()) {
    return { rules: [], dropped: false };
  }
  const bounded = cssText.slice(0, 160_000);
  let ast;
  try {
    ast = csstree.parse(bounded, { parseCustomProperty: true, positions: false });
  } catch {
    return { rules: [], dropped: true };
  }
  const rules = [];
  let dropped = bounded.length < cssText.length;
  let order = 0;
  for (const node of ast.children ?? []) {
    if (node.type !== "Rule" || node.prelude?.type !== "SelectorList") {
      if (node.type === "Atrule" || node.type === "Rule") dropped = true;
      continue;
    }
    const selectorText = csstree.generate(node.prelude);
    const selectors = parseSupportedSelectors(selectorText);
    if (selectors.length === 0) {
      dropped = true;
      continue;
    }
    const candidates = [];
    let ruleDropped = false;
    for (const declaration of node.block?.children ?? []) {
      if (declaration.type !== "Declaration") {
        if (declaration.type === "Atrule") ruleDropped = true;
        continue;
      }
      const sanitized = sanitizeDeclarationNode(declaration);
      if (!sanitized) {
        ruleDropped = true;
        continue;
      }
      candidates.push(sanitized);
    }
    const bounded = boundDeclarations(candidates);
    const declarations = bounded.declarations;
    if (ruleDropped || bounded.dropped) dropped = true;
    if (declarations.length === 0) continue;
    for (const selector of selectors) {
      rules.push({
        selector,
        declarations,
        specificity: selector.specificity,
        order,
      });
      order += 1;
    }
  }
  return { rules, dropped };
}

function parseCompound(raw) {
  if (!raw || raw === "*") {
    return raw === "*" ? { tag: "*", id: null, classes: [], specificity: 0 } : null;
  }
  const match = /^([a-zA-Z][a-zA-Z0-9_-]*|\*)?((?:[.#][a-zA-Z0-9_-]+)*)$/u.exec(raw);
  if (!match) return null;
  const tag = match[1] && match[1] !== "*" ? match[1].toLowerCase() : match[1] === "*" ? "*" : null;
  const classes = [];
  let id = null;
  const suffix = match[2] ?? "";
  const parts = suffix.match(/[.#][a-zA-Z0-9_-]+/gu) ?? [];
  for (const part of parts) {
    if (part[0] === ".") classes.push(part.slice(1));
    else {
      if (id) return null;
      id = part.slice(1);
    }
  }
  return {
    tag,
    id,
    classes,
    specificity: (id ? 100 : 0) + classes.length * 10 + (tag && tag !== "*" ? 1 : 0),
  };
}

function parseSingleSelector(raw) {
  const source = raw.trim();
  if (!source || /[:[\]()+~]/u.test(source)) return null;
  const tokenPattern = /\s+|>|[^\s>]+/gu;
  const chain = [];
  let pendingCombinator = null;
  let sawWhitespace = false;
  let previousWasCompound = false;
  for (const match of source.matchAll(tokenPattern)) {
    const token = match[0];
    if (/^\s+$/u.test(token)) {
      sawWhitespace = true;
      continue;
    }
    if (token === ">") {
      if (!previousWasCompound || pendingCombinator === ">") return null;
      pendingCombinator = ">";
      sawWhitespace = false;
      continue;
    }
    const compound = parseCompound(token);
    if (!compound) return null;
    if (chain.length > 0) {
      chain[chain.length - 1].combinator = pendingCombinator
        ?? (sawWhitespace ? " " : null);
      if (!chain[chain.length - 1].combinator) return null;
    }
    chain.push({ ...compound, combinator: null });
    pendingCombinator = null;
    sawWhitespace = false;
    previousWasCompound = true;
  }
  if (chain.length === 0 || pendingCombinator || chain.some((part, index) => index < chain.length - 1 && !part.combinator)) {
    return null;
  }
  return {
    chain,
    specificity: chain.reduce((sum, part) => sum + part.specificity, 0),
  };
}

function splitSelectorList(source) {
  const parts = [];
  let current = "";
  let quote = "";
  let depth = 0;
  for (const char of source) {
    if (quote) {
      current += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

export function parseSupportedSelectors(selectorText) {
  const result = [];
  for (const raw of splitSelectorList(selectorText)) {
    const parsed = parseSingleSelector(raw);
    if (parsed) result.push(parsed);
  }
  return result;
}

function compoundMatches(compound, element) {
  if (compound.tag && compound.tag !== "*" && compound.tag !== element.tag) return false;
  if (compound.id && compound.id !== element.id) return false;
  if (compound.classes.some((name) => !element.classes.includes(name))) return false;
  return true;
}

export function selectorMatches(selector, element, ancestors) {
  const { chain } = selector;
  if (!compoundMatches(chain[chain.length - 1], element)) return false;
  let ancestorIndex = ancestors.length - 1;
  for (let partIndex = chain.length - 2; partIndex >= 0; partIndex -= 1) {
    const part = chain[partIndex];
    const combinator = chain[partIndex].combinator;
    if (combinator === ">") {
      if (ancestorIndex < 0 || !compoundMatches(part, ancestors[ancestorIndex])) return false;
      ancestorIndex -= 1;
    } else {
      let found = false;
      while (ancestorIndex >= 0) {
        if (compoundMatches(part, ancestors[ancestorIndex])) {
          found = true;
          ancestorIndex -= 1;
          break;
        }
        ancestorIndex -= 1;
      }
      if (!found) return false;
    }
  }
  return true;
}

const INHERITED_PROPERTIES = new Set([
  "color", "font", "font-family", "font-size", "font-style", "font-variant", "font-weight",
  "line-height", "letter-spacing", "word-spacing", "text-align", "text-indent", "text-transform",
  "white-space", "word-break", "overflow-wrap", "word-wrap", "visibility", "list-style",
  "list-style-type", "list-style-position", "border-collapse", "border-spacing",
]);

export function computeElementStyle({ tag, id = "", classes = [], ancestors = [], inherited = {}, inlineStyle = "", rules = [] }) {
  const element = { tag, id, classes };
  const cascade = new Map();
  let declarationOrder = 0;
  for (const [property, value] of Object.entries(inherited)) {
    if (INHERITED_PROPERTIES.has(property)) cascade.set(property, { value, priority: -1e9, order: -1 });
  }
  for (const rule of rules) {
    if (!selectorMatches(rule.selector, element, ancestors)) continue;
    for (const declaration of rule.declarations) {
      declarationOrder += 1;
      const priority = rule.specificity * 1_000_000 + declarationOrder;
      const current = cascade.get(declaration.property);
      if (!current || priority >= current.priority) {
        cascade.set(declaration.property, { value: declaration.value, priority, order: declarationOrder });
      }
    }
  }
  const inline = sanitizeInlineDeclarations(inlineStyle);
  for (const declaration of inline.declarations) {
    cascade.set(declaration.property, { value: declaration.value, priority: 10_000_000_000, order: Number.MAX_SAFE_INTEGER });
  }
  const declarations = [];
  const inheritedOut = {};
  const sorted = [...cascade.entries()].sort((left, right) => left[1].priority - right[1].priority || left[1].order - right[1].order);
  const candidates = sorted.map(([property, entry]) => ({ property, value: entry.value }));
  const bounded = boundDeclarations(candidates);
  for (const declaration of bounded.declarations) {
    declarations.push(declaration);
    if (INHERITED_PROPERTIES.has(declaration.property)) inheritedOut[declaration.property] = declaration.value;
  }
  const output = styleOutput(declarations);
  return {
    cssText: output.cssText,
    styleObject: output.styleObject,
    inheritedOut,
    droppedInline: inline.dropped,
    dropped: inline.dropped || bounded.dropped,
  };
}

export function validateStylesForHost(cssText) {
  if (typeof cssText !== "string" || cssText.length > MAX_INLINE_STYLE_CHARS) return false;
  const sanitized = sanitizeInlineDeclarations(cssText);
  return !sanitized.dropped && sanitized.cssText.length <= MAX_INLINE_STYLE_CHARS;
}

export {
  HOST_TOKENS,
  MAX_INLINE_DECLARATIONS,
  MAX_INLINE_STYLE_CHARS,
  MAX_INLINE_VALUE_CHARS,
};
