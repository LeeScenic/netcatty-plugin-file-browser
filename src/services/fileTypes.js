const languageByExtension = new Map(Object.entries({
  bash: "shell",
  c: "c",
  cc: "cpp",
  conf: "ini",
  cpp: "cpp",
  cs: "csharp",
  css: "css",
  csv: "plaintext",
  cxx: "cpp",
  dockerfile: "dockerfile",
  env: "ini",
  go: "go",
  gql: "graphql",
  graphql: "graphql",
  h: "c",
  hpp: "cpp",
  htm: "html",
  html: "html",
  ini: "ini",
  java: "java",
  js: "javascript",
  json: "json",
  jsonc: "json",
  jsx: "javascript",
  kt: "kotlin",
  kts: "kotlin",
  less: "less",
  log: "plaintext",
  lua: "lua",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  mjs: "javascript",
  php: "php",
  properties: "ini",
  ps1: "powershell",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sass: "scss",
  scss: "scss",
  sh: "shell",
  sql: "sql",
  svelte: "html",
  swift: "swift",
  toml: "ini",
  ts: "typescript",
  tsx: "typescript",
  txt: "plaintext",
  vue: "html",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
  zsh: "shell",
}));

const textExtensions = new Set([
  "", "adoc", "bat", "cfg", "cmake", "crt", "diff", "editorconfig", "fish", "gitignore",
  "gradle", "hcl", "http", "ktm", "lock", "makefile", "nim", "nix", "patch", "pem",
  "pl", "proto", "pub", "r", "rst", "service", "socket", "tf", "tfvars", "tmpl", "tsv",
  "svg", "vim", "wxml", "xhtml", "xsd", "xsl", "xslt",
]);

const imageExtensions = new Set(["png", "jpg", "jpeg", "gif", "bmp"]);
const imageMimeByExtension = new Map(Object.entries({
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  avif: "image/avif",
  tif: "image/tiff",
  tiff: "image/tiff",
}));

export function fileExtension(name) {
  const clean = String(name ?? "").split(/[\\/]/).pop() ?? "";
  const lower = clean.toLowerCase();
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) return "dockerfile";
  if (lower === "makefile" || lower === "gnumakefile") return "makefile";
  const index = lower.lastIndexOf(".");
  if (index <= 0 || index === lower.length - 1) return "";
  return lower.slice(index + 1);
}

export function isHtmlName(name) {
  const ext = fileExtension(name);
  return ext === "html" || ext === "htm" || ext === "xhtml";
}

export function isMarkdownName(name) {
  const ext = fileExtension(name);
  return ext === "md" || ext === "mdx" || ext === "markdown";
}

export function isImageName(name) {
  return imageExtensions.has(fileExtension(name)) || fileExtension(name) === "webp";
}

export function isKnownTextName(name) {
  const ext = fileExtension(name);
  return languageByExtension.has(ext) || textExtensions.has(ext);
}

export function isLikelyBinaryByName(name) {
  const ext = fileExtension(name);
  return new Set([
    "7z", "a", "avi", "bin", "class", "db", "dll", "dmg", "doc", "docx", "eot", "exe",
    "flac", "gz", "ico", "iso", "jar", "jpeg", "jpg", "m4a", "mkv", "mov", "mp3", "mp4",
    "o", "ogg", "otf", "pdf", "png", "so", "sqlite", "sqlite3", "tar", "tgz", "ttf",
    "wasm", "wav", "webm", "webp", "woff", "woff2", "xls", "xlsx", "xz", "zip", "avif", "tif", "tiff", "ico",
  ]).has(ext);
}

export function imageMimeForName(name) {
  return imageMimeByExtension.get(fileExtension(name)) ?? null;
}

export function languageForName(name) {
  const ext = fileExtension(name);
  if (languageByExtension.has(ext)) return languageByExtension.get(ext);
  if (ext === "svg") return "xml";
  if (ext === "gitignore" || ext === "env") return "plaintext";
  return "plaintext";
}

export function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = bytes;
  let unit = -1;
  do {
    amount /= 1024;
    unit += 1;
  } while (amount >= 1024 && unit < units.length - 1);
  const digits = amount >= 100 ? 0 : amount >= 10 ? 1 : 2;
  return `${amount.toFixed(digits)} ${units[unit]}`;
}

export function formatTimestamp(seconds) {
  const number = Number(seconds);
  if (!Number.isFinite(number) || number <= 0) return "";
  const date = new Date(number * 1000);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function decodeUtf8(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("utf-8").decode(bytes);
    } catch {
      return "";
    }
  }
}

export function looksBinary(bytes, name = "") {
  if (!(bytes instanceof Uint8Array)) return false;
  if (isLikelyBinaryByName(name)) return true;
  const sampleLength = Math.min(bytes.length, 8192);
  if (sampleLength === 0) return false;
  let control = 0;
  let nul = 0;
  let high = 0;
  for (let index = 0; index < sampleLength; index += 1) {
    const byte = bytes[index];
    if (byte === 0) nul += 1;
    if (byte < 7 || (byte > 13 && byte < 32)) control += 1;
    if (byte >= 128) high += 1;
  }
  if (nul > 0) return true;
  return control / sampleLength > 0.08 && high / sampleLength < 0.25;
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunk)));
  }
  return btoa(binary);
}
