const REMOTE_HOME = ".";
const MAX_REMOTE_PATH_BYTES = 4096;

export function normalizeRemotePath(input) {
  if (typeof input !== "string") return REMOTE_HOME;
  let value = input.trim().replaceAll("\\", "/");
  if (!value) return REMOTE_HOME;

  const absolute = value.startsWith("/");
  const parts = [];
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") {
        parts.pop();
      } else if (!absolute) {
        parts.push("..");
      }
      continue;
    }
    parts.push(part);
  }

  if (absolute) return `/${parts.join("/")}`;
  return parts.length > 0 ? parts.join("/") : REMOTE_HOME;
}

export function joinRemotePath(base, name) {
  if (!name) return normalizeRemotePath(base);
  if (name.startsWith("/")) return normalizeRemotePath(name);
  const normalizedBase = normalizeRemotePath(base);
  if (normalizedBase === REMOTE_HOME) return normalizeRemotePath(name);
  return normalizeRemotePath(`${normalizedBase}/${name}`);
}

export function parentRemotePath(path) {
  const normalized = normalizeRemotePath(path);
  if (normalized === REMOTE_HOME || normalized === "/") return normalized;
  if (normalized.startsWith("/")) {
    const index = normalized.lastIndexOf("/");
    return index === 0 ? "/" : normalized.slice(0, index);
  }
  const parts = normalized.split("/");
  if (parts.every((part) => part === "..")) return `${normalized}/..`;
  parts.pop();
  return parts.length > 0 ? parts.join("/") : REMOTE_HOME;
}

export function displayRemotePath(path) {
  const normalized = normalizeRemotePath(path);
  if (normalized === REMOTE_HOME || normalized === ".") return "~";
  if (normalized === "/") return "/";
  if (normalized.startsWith("/")) return normalized;
  return `~/${normalized}`;
}

/**
 * Resolve a path typed by the user. `~` is the SFTP home, absolute paths stay
 * absolute, and plain/relative paths are resolved from the current browsing
 * root. Invalid input fails loudly so a typo never silently changes the root.
 */
export function resolveRemoteDirectoryInput(input, currentRoot = REMOTE_HOME) {
  if (typeof input !== "string") {
    throw new Error("请输入远程目录");
  }
  if (/[\u0000-\u001f\u007f]/u.test(input)) {
    throw new Error("远程目录不能包含控制字符");
  }
  const value = input.trim().replaceAll("\\", "/");
  if (!value) {
    throw new Error("请输入远程目录");
  }

  let target;
  if (value === "~") {
    target = REMOTE_HOME;
  } else if (value.startsWith("~/")) {
    target = normalizeRemotePath(value.slice(2));
  } else if (value.startsWith("/")) {
    target = normalizeRemotePath(value);
  } else {
    target = normalizeRemotePath(joinRemotePath(currentRoot, value));
  }

  if (new TextEncoder().encode(target).length > MAX_REMOTE_PATH_BYTES) {
    throw new Error("远程目录超过 4096 字节上限");
  }
  return target;
}

export function remotePathSegments(path) {
  const normalized = normalizeRemotePath(path);
  const segments = [];
  if (normalized === REMOTE_HOME) {
    return [{ label: "~", path: "." }];
  }
  if (normalized.startsWith("/")) {
    segments.push({ label: "/", path: "/" });
  } else {
    segments.push({ label: "~", path: "." });
  }
  let current = normalized.startsWith("/") ? "/" : REMOTE_HOME;
  for (const part of normalized.split("/").filter(Boolean)) {
    current = joinRemotePath(current, part);
    segments.push({ label: part, path: current });
  }
  return segments;
}

export function dirnameRemotePath(path) {
  return parentRemotePath(path);
}

export function basenameRemotePath(path) {
  const normalized = normalizeRemotePath(path);
  if (normalized === REMOTE_HOME || normalized === "/") return normalized;
  const index = normalized.lastIndexOf("/");
  return index < 0 ? normalized : normalized.slice(index + 1);
}

export function isAbsoluteRemotePath(path) {
  return normalizeRemotePath(path).startsWith("/");
}

export function resolveRemoteReference(baseFilePath, reference) {
  if (typeof reference !== "string") return null;
  const value = reference.trim();
  if (!value || value.startsWith("#") || value.startsWith("//")) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return null;
  const withoutFragment = value.split("#", 1)[0].split("?", 1)[0];
  let decoded;
  try {
    decoded = decodeURIComponent(withoutFragment);
  } catch {
    decoded = withoutFragment;
  }
  if (!decoded) return null;
  if (decoded.startsWith("/")) return normalizeRemotePath(decoded);
  return joinRemotePath(dirnameRemotePath(baseFilePath), decoded);
}
