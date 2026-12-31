import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const fixtureRoot = fileURLToPath(
  new URL("../fixtures/hostPolicies/", import.meta.url),
);

export const hostTreePolicy = require(path.join(fixtureRoot, "pluginRemoteTreePolicy.cjs"));
export const hostStylePolicy = require(path.join(fixtureRoot, "pluginViewStylePolicy.cjs"));
export const JSDOM = require("jsdom").JSDOM;

export function styleObjectToCss(styleObject) {
  return Object.entries(styleObject ?? {})
    .map(([property, value]) => {
      const cssProperty = property.startsWith("--")
        ? property
        : property.replace(/[A-Z]/gu, (character) => `-${character.toLowerCase()}`);
      return `${cssProperty}:${value}`;
    })
    .join(";");
}

function normalizeChromiumColor(token) {
  if (token.startsWith("#")) {
    const value = Number.parseInt(token.slice(1), 16);
    return `rgb(${(value >>> 16) & 0xff}, ${(value >>> 8) & 0xff}, ${value & 0xff})`;
  }
  const match = /^rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)$/u.exec(token);
  if (!match) return token;
  return `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${match[4]})`;
}

/**
 * Models the Chromium CSSOM serialization that Netcatty validates on the
 * host side. Chromium expands two-position gradient stops into two stops,
 * normalizes colors, and inserts spaces after commas.
 */
export function chromiumSerializedMosaicCss(mosaic) {
  const style = mosaic.style ?? mosaic;
  const layers = style.backgroundImage
    .split(/,(?=linear-gradient\(90deg, )/u)
    .map((layer) => {
      const prefix = "linear-gradient(90deg, ";
      const inner = layer.startsWith(prefix) && layer.endsWith(")")
        ? layer.slice(prefix.length, -1)
        : layer;
      const stops = inner.matchAll(
        /(?:#[0-9a-f]{6}|rgba\([^)]*\))\s+-?\d+(?:\.\d+)?%\s+-?\d+(?:\.\d+)?%/giu,
      );
      const expandedStops = [];
      for (const stop of stops) {
        const match = /^((?:#[0-9a-f]{6}|rgba\([^)]*\)))\s+(-?\d+(?:\.\d+)?%)\s+(-?\d+(?:\.\d+)?%)$/iu.exec(stop[0]);
        if (!match) throw new Error(`Unexpected mosaic stop: ${stop[0]}`);
        const color = normalizeChromiumColor(match[1]);
        expandedStops.push(`${color} ${match[2]}`, `${color} ${match[3]}`);
      }
      return `${prefix}${expandedStops.join(", ")})`;
    });
  const positions = style.backgroundPosition
    .split(",")
    .map((position) => position.replace(/^0\s+/u, "0px "))
    .join(", ");
  const declarations = [];
  for (const property of ["position", "top", "height", "aspect-ratio"]) {
    const camelProperty = property.replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase());
    const value = style[camelProperty];
    if (value !== undefined) declarations.push(`${property}: ${value}`);
  }
  declarations.push(
    `background-image: ${layers.join(", ")}`,
    `background-position: ${positions}`,
    `background-size: ${style.backgroundSize}`,
    `background-repeat: ${style.backgroundRepeat}`,
  );
  return `${declarations.join("; ")};`;
}

export function serializeHtmlToHostTree(html, wrapperCount = 0) {
  const wrapped = `${"<div>".repeat(wrapperCount)}${html}${"</div>".repeat(wrapperCount)}`;
  const dom = new JSDOM(`<body>${wrapped}</body>`);
  let counter = 0;
  const visit = (node) => {
    const id = `n${++counter}`;
    if (node.nodeType === 3) return { id, type: 3, data: node.data };
    const attributes = {};
    for (const attribute of node.attributes) attributes[attribute.name] = attribute.value;
    return {
      id,
      type: 1,
      element: node.tagName.toLowerCase(),
      attributes,
      children: [...node.childNodes].map(visit),
    };
  };
  return {
    children: [...dom.window.document.body.childNodes].map(visit),
    dom,
  };
}
