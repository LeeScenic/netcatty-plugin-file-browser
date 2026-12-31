import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PluginSplitPane } from "@netcatty/plugin-sdk/host-react";
import {
  base64ToBytes,
  fileExtension,
  formatBytes,
  formatTimestamp,
  isMarkdownName,
} from "./services/fileTypes.js";
import {
  basenameRemotePath,
  displayRemotePath,
  joinRemotePath,
  normalizeRemotePath,
  parentRemotePath,
  resolveRemoteDirectoryInput,
} from "./services/paths.js";
import { buildCodeEditorWidgetProps, createFilePreview } from "./services/previewService.js";
import { buildTreeRows } from "./services/treeState.js";
import { ImageMosaicView } from "./renderers/ImageMosaicView.jsx";
import { SafeHtmlView } from "./renderers/SafeHtmlView.jsx";

const STORAGE_KEYS = {
  hosts: "explorer.hosts.v1",
  lastHost: "explorer.last-host.v1",
  paths: "explorer.paths.v1",
  layout: "explorer.layout.v1",
};
const DEFAULT_PATH = ".";
const SFTP_MAX_BYTES = 2 * 1024 * 1024;
const LOCAL_MAX_BYTES = 16 * 1024 * 1024;
const INITIAL_VISIBLE_ENTRIES = 180;
const ENTRY_PAGE_SIZE = 180;
const DEFAULT_TREE_WIDTH = 300;
const MIN_TREE_WIDTH = 180;
const MAX_TREE_WIDTH = 640;
const DEFAULT_TREE_LAYOUT = {
  treeWidth: DEFAULT_TREE_WIDTH,
  treeCollapsed: false,
};
// Every file row expands to several host-tree nodes. Keep enough room below
// the host's 4096-node view limit for an HTML/image preview to stay mounted.
const MAX_VISIBLE_ENTRIES = 360;

function asErrorMessage(error) {
  if (error instanceof Error) {
    const message = error.message || "操作失败";
    if (/permission/i.test(message)) return `${message}。请在「设置 → 插件」中检查资源管理器权限。`;
    return message;
  }
  return typeof error === "string" ? error : "操作失败";
}

function hostFromSelection(item) {
  const token = item?.hostBindingToken;
  if (typeof token !== "string" || token.length < 8) return null;
  const metadata = item.metadata ?? {};
  return {
    token,
    label: metadata.label || metadata.hostname || "已保存主机",
    hostname: metadata.hostname || "",
    username: metadata.username || "",
    port: Number.isFinite(metadata.port) ? metadata.port : null,
    protocol: metadata.protocol || "ssh",
    group: metadata.group || "",
    tags: Array.isArray(metadata.tags) ? metadata.tags.filter((tag) => typeof tag === "string").slice(0, 32) : [],
  };
}

function sanitizeStoredHosts(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  const seen = new Set();
  for (const item of value.slice(0, 128)) {
    if (!item || typeof item !== "object" || typeof item.token !== "string" || seen.has(item.token)) continue;
    seen.add(item.token);
    result.push({
      token: item.token,
      label: typeof item.label === "string" ? item.label.slice(0, 256) : "已保存主机",
      hostname: typeof item.hostname === "string" ? item.hostname.slice(0, 512) : "",
      username: typeof item.username === "string" ? item.username.slice(0, 256) : "",
      port: Number.isFinite(item.port) ? item.port : null,
      protocol: typeof item.protocol === "string" ? item.protocol.slice(0, 32) : "ssh",
      group: typeof item.group === "string" ? item.group.slice(0, 256) : "",
      tags: Array.isArray(item.tags) ? item.tags.filter((tag) => typeof tag === "string").slice(0, 32) : [],
    });
  }
  return result;
}

function sanitizeStoredPaths(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result = {};
  for (const [token, path] of Object.entries(value).slice(0, 256)) {
    if (typeof path === "string" && path.length <= 4096) result[token] = normalizeRemotePath(path);
  }
  return result;
}

function clampTreeWidth(value) {
  return Math.max(MIN_TREE_WIDTH, Math.min(MAX_TREE_WIDTH, Math.round(value)));
}

function sanitizeStoredLayout(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_TREE_LAYOUT };
  }
  const width = typeof value.treeWidth === "number" && Number.isFinite(value.treeWidth)
    ? clampTreeWidth(value.treeWidth)
    : DEFAULT_TREE_WIDTH;
  return {
    treeWidth: width,
    treeCollapsed: value.treeCollapsed === true,
  };
}

function withoutKey(object, key) {
  if (!Object.hasOwn(object, key)) return object;
  const next = { ...object };
  delete next[key];
  return next;
}

function entryRank(entry) {
  if (entry.type === "directory") return 0;
  if (entry.type === "file") return 1;
  return 2;
}

function sortEntries(entries) {
  return [...entries].sort((left, right) => {
    const rank = entryRank(left) - entryRank(right);
    if (rank !== 0) return rank;
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
  });
}

function glyphForEntry(entry) {
  if (entry.type === "directory") return { text: "DIR", className: "nex-glyph-dir" };
  if (entry.type === "symlink" || entry.type === "other") return { text: "LNK", className: "nex-glyph-other" };
  const ext = fileExtension(entry.name);
  if (["png", "jpg", "jpeg", "gif", "bmp", "webp", "svg", "ico", "avif"].includes(ext)) {
    return { text: "IMG", className: "nex-glyph-image" };
  }
  if (ext === "html" || ext === "htm" || ext === "xhtml") return { text: "<>", className: "nex-glyph-html" };
  if (isMarkdownName(entry.name)) return { text: "MD", className: "nex-glyph-markdown" };
  if (["js", "jsx", "ts", "tsx", "mjs", "cjs"].includes(ext)) return { text: "JS", className: "nex-glyph-code" };
  if (["py", "go", "rs", "rb", "php", "java", "kt", "swift", "c", "cpp", "cc", "h", "hpp", "cs", "lua"].includes(ext)) {
    return { text: "CODE", className: "nex-glyph-code" };
  }
  if (ext === "json" || ext === "yaml" || ext === "yml" || ext === "toml" || ext === "ini" || ext === "conf") {
    return { text: "CFG", className: "nex-glyph-config" };
  }
  if (ext === "txt" || ext === "log") return { text: "TXT", className: "nex-glyph-text" };
  if (["zip", "gz", "tgz", "tar", "xz", "7z", "rar"].includes(ext)) return { text: "ZIP", className: "nex-glyph-archive" };
  if (["mp3", "wav", "ogg", "flac", "mp4", "mkv", "mov", "avi", "webm"].includes(ext)) {
    return { text: "MEDIA", className: "nex-glyph-media" };
  }
  return { text: ext ? ext.slice(0, 4).toUpperCase() : "FILE", className: "nex-glyph-file" };
}

function Banner({ banner, onDismiss }) {
  if (!banner) return null;
  return (
    <div className={`nex-banner nex-banner-${banner.tone || "info"}`} role="status">
      <span>{banner.text}</span>
      <button type="button" className="nex-icon-btn nex-banner-close" onClick={onDismiss} title="关闭提示">×</button>
    </div>
  );
}

function FileGlyph({ entry }) {
  const glyph = glyphForEntry(entry);
  return <span className={`nex-file-glyph ${glyph.className}`}>{glyph.text}</span>;
}

function EmptyPreview({ hasHost }) {
  return (
    <div className="nex-empty">
      <div className="nex-empty-art" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <strong>选择一个文件开始预览</strong>
      <p>
        {hasHost
          ? "支持文本与代码、Markdown、PNG/JPEG/GIF/BMP 图片，以及静态 HTML 安全预览。"
          : "点击上方「选择主机」，把已保存的 SSH 主机添加到资源管理器。"}
      </p>
    </div>
  );
}

export function ExplorerApp({ context }) {
  const [bootReady, setBootReady] = useState(false);
  const [bootError, setBootError] = useState("");
  const [hosts, setHosts] = useState([]);
  const [selectedToken, setSelectedToken] = useState(null);
  const [choosingHost, setChoosingHost] = useState(false);
  const [banner, setBanner] = useState(null);
  const [treeRoot, setTreeRoot] = useState(DEFAULT_PATH);
  const [pathDraft, setPathDraft] = useState(displayRemotePath(DEFAULT_PATH));
  const [directories, setDirectories] = useState({});
  const [expandedPaths, setExpandedPaths] = useState({});
  const [loadingPaths, setLoadingPaths] = useState({});
  const [directoryErrors, setDirectoryErrors] = useState({});
  const [truncatedPaths, setTruncatedPaths] = useState({});
  const [rootLoading, setRootLoading] = useState(false);
  const [rootError, setRootError] = useState("");
  const [filter, setFilter] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ENTRIES);
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState({ status: "idle" });
  const [documentMode, setDocumentMode] = useState("preview");
  const [localFile, setLocalFile] = useState(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [openingSftp, setOpeningSftp] = useState(false);
  const [savingLocal, setSavingLocal] = useState(false);
  const [treeLayout, setTreeLayout] = useState(DEFAULT_TREE_LAYOUT);

  const hostsRef = useRef([]);
  const selectedTokenRef = useRef(null);
  const selectedHostRef = useRef(null);
  const pathsRef = useRef({});
  const treeRootRef = useRef(DEFAULT_PATH);
  const directoriesRef = useRef({});
  const expandedPathsRef = useRef({});
  const loadingPathsRef = useRef({});
  const treeGenerationRef = useRef(0);
  const directoryRequestsRef = useRef(new Map());
  const previewRequestRef = useRef(0);
  const selectedFileRef = useRef(null);
  const previewStatusRef = useRef("idle");
  const treeLayoutRef = useRef(DEFAULT_TREE_LAYOUT);

  const selectedHost = hosts.find((host) => host.token === selectedToken) ?? null;
  hostsRef.current = hosts;
  selectedTokenRef.current = selectedToken;
  selectedHostRef.current = selectedHost;
  treeRootRef.current = treeRoot;
  directoriesRef.current = directories;
  expandedPathsRef.current = expandedPaths;
  loadingPathsRef.current = loadingPaths;
  selectedFileRef.current = selectedFile;
  previewStatusRef.current = preview.status;

  const showBanner = useCallback((tone, text) => {
    setBanner({ tone, text, at: Date.now() });
  }, []);

  const commitTreeLayout = useCallback((next) => {
    const current = treeLayoutRef.current;
    if (current.treeWidth === next.treeWidth && current.treeCollapsed === next.treeCollapsed) return;
    treeLayoutRef.current = next;
    setTreeLayout(next);
    void context.storage.set(STORAGE_KEYS.layout, next).catch(() => {});
  }, [context]);

  const handleWorkspaceResizeEnd = useCallback((detail) => {
    const current = treeLayoutRef.current;
    const width = typeof detail?.size === "number" && Number.isFinite(detail.size) && detail.size > 0
      ? clampTreeWidth(detail.size)
      : current.treeWidth;
    const collapsed = typeof detail?.collapsed === "boolean"
      ? detail.collapsed
      : current.treeCollapsed;
    commitTreeLayout({ treeWidth: width, treeCollapsed: collapsed });
  }, [commitTreeLayout]);

  const toggleTreeCollapsed = useCallback(() => {
    const current = treeLayoutRef.current;
    commitTreeLayout({ ...current, treeCollapsed: !current.treeCollapsed });
  }, [commitTreeLayout]);

  useEffect(() => {
    if (!banner || banner.tone !== "success") return undefined;
    const timer = setTimeout(() => {
      setBanner((current) => (current?.at === banner.at ? null : current));
    }, 4500);
    return () => clearTimeout(timer);
  }, [banner]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [
          rawHosts,
          rawLastHost,
          rawPaths,
          rawLayout,
        ] = await Promise.all([
          context.storage.get(STORAGE_KEYS.hosts).catch(() => undefined),
          context.storage.get(STORAGE_KEYS.lastHost).catch(() => undefined),
          context.storage.get(STORAGE_KEYS.paths).catch(() => undefined),
          context.storage.get(STORAGE_KEYS.layout).catch(() => undefined),
        ]);
        if (cancelled) return;
        let resolvedHosts = sanitizeStoredHosts(rawHosts);
        pathsRef.current = sanitizeStoredPaths(rawPaths);
        if (resolvedHosts.length > 0 && typeof context.vault.resolveHostBindings === "function") {
          try {
            const resolved = await context.vault.resolveHostBindings({
              hostBindingTokens: resolvedHosts.slice(0, 100).map((host) => host.token),
            });
            const byToken = new Map(resolved.hosts.map((item) => [item.hostBindingToken, item]));
            const next = [];
            for (const host of resolvedHosts) {
              const binding = byToken.get(host.token);
              if (!binding || binding.status === "available") {
                const updated = binding?.status === "available"
                  ? hostFromSelection({ hostBindingToken: host.token, metadata: binding.metadata })
                  : host;
                if (updated) next.push(updated);
              }
            }
            resolvedHosts = next;
          } catch {
            // Keep stored opaque tokens if metadata refresh is temporarily unavailable.
          }
        }
        if (cancelled) return;
        hostsRef.current = resolvedHosts;
        setHosts(resolvedHosts);
        const nextTreeLayout = sanitizeStoredLayout(rawLayout);
        treeLayoutRef.current = nextTreeLayout;
        setTreeLayout(nextTreeLayout);
        const storedToken = typeof rawLastHost === "string" && resolvedHosts.some((host) => host.token === rawLastHost)
          ? rawLastHost
          : resolvedHosts[0]?.token ?? null;
        setSelectedToken(storedToken);
        setBootReady(true);
        if (rawHosts !== undefined && resolvedHosts.length !== sanitizeStoredHosts(rawHosts).length) {
          void context.storage.set(STORAGE_KEYS.hosts, resolvedHosts).catch(() => {});
        }
      } catch (error) {
        if (!cancelled) {
          setBootError(asErrorMessage(error));
          setBootReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [context]);

  useEffect(() => {
    if (!bootReady) return;
    void context.storage.set(STORAGE_KEYS.lastHost, selectedToken ?? "").catch(() => {});
  }, [context, bootReady, selectedToken]);

  const rememberPath = useCallback((hostToken, path) => {
    pathsRef.current = { ...pathsRef.current, [hostToken]: normalizeRemotePath(path) };
    void context.storage.set(STORAGE_KEYS.paths, pathsRef.current).catch(() => {});
  }, [context]);

  const readRemoteBytes = useCallback(async (host, targetPath) => {
    const result = await context.vault.sftp.readFile({
      hostBindingToken: host.token,
      path: targetPath,
      encoding: "base64",
      maxBytes: SFTP_MAX_BYTES,
    });
    return {
      bytes: base64ToBytes(result.data),
      truncated: result.truncated === true,
      size: result.bytes,
    };
  }, [context]);

  const readDirectory = useCallback(async (host, requestedPath) => {
    const targetPath = normalizeRemotePath(requestedPath);
    const result = await context.vault.sftp.listDir({
      hostBindingToken: host.token,
      path: targetPath,
    });
    return {
      entries: sortEntries(Array.isArray(result.entries) ? result.entries : []),
      truncated: result.truncated === true,
    };
  }, [context]);

  const loadDirectory = useCallback(async (host, requestedPath) => {
    const targetPath = normalizeRemotePath(requestedPath);
    const generation = treeGenerationRef.current;
    const requestToken = Symbol(targetPath);
    directoryRequestsRef.current.set(targetPath, requestToken);
    setLoadingPaths((current) => {
      const next = { ...current, [targetPath]: true };
      loadingPathsRef.current = next;
      return next;
    });
    setDirectoryErrors((current) => withoutKey(current, targetPath));
    try {
      const result = await readDirectory(host, targetPath);
      if (
        generation !== treeGenerationRef.current
        || directoryRequestsRef.current.get(targetPath) !== requestToken
      ) return false;
      setDirectories((current) => {
        const next = { ...current, [targetPath]: result };
        directoriesRef.current = next;
        return next;
      });
      setTruncatedPaths((current) => {
        if (result.truncated) return { ...current, [targetPath]: true };
        return withoutKey(current, targetPath);
      });
      setDirectoryErrors((current) => withoutKey(current, targetPath));
      if (targetPath === treeRootRef.current) {
        setRootError("");
        setRootLoading(false);
      }
      return true;
    } catch (error) {
      if (
        generation !== treeGenerationRef.current
        || directoryRequestsRef.current.get(targetPath) !== requestToken
      ) return false;
      setDirectoryErrors((current) => ({
        ...current,
        [targetPath]: asErrorMessage(error),
      }));
      return false;
    } finally {
      if (directoryRequestsRef.current.get(targetPath) === requestToken) {
        directoryRequestsRef.current.delete(targetPath);
        setLoadingPaths((current) => {
          const next = withoutKey(current, targetPath);
          loadingPathsRef.current = next;
          return next;
        });
      }
    }
  }, [readDirectory]);

  const initializeTree = useCallback(async (host, requestedPath, generation) => {
    const normalized = normalizeRemotePath(requestedPath);
    const candidates = [];
    const addCandidate = (path) => {
      const value = normalizeRemotePath(path);
      if (!candidates.includes(value)) candidates.push(value);
    };
    addCandidate(normalized);
    if (normalized !== DEFAULT_PATH && normalized !== "/") {
      addCandidate(parentRemotePath(normalized));
    }
    addCandidate(DEFAULT_PATH);
    addCandidate("/");

    let lastError = null;
    for (const candidate of candidates) {
      if (generation !== treeGenerationRef.current) return false;
      try {
        const result = await readDirectory(host, candidate);
        if (generation !== treeGenerationRef.current) return false;
        const nextDirectories = { [candidate]: result };
        const nextExpanded = { [candidate]: true };
        directoriesRef.current = nextDirectories;
        expandedPathsRef.current = nextExpanded;
        loadingPathsRef.current = {};
        treeRootRef.current = candidate;
        setTreeRoot(candidate);
        setDirectories(nextDirectories);
        setExpandedPaths(nextExpanded);
        setLoadingPaths({});
        setDirectoryErrors({});
        setTruncatedPaths(result.truncated ? { [candidate]: true } : {});
        setRootLoading(false);
        setRootError("");
        rememberPath(host.token, candidate);
        return true;
      } catch (error) {
        lastError = error;
      }
    }

    if (generation === treeGenerationRef.current) {
      setTreeRoot(normalized);
      treeRootRef.current = normalized;
      setDirectories({});
      directoriesRef.current = {};
      const failedExpansion = { [normalized]: true };
      expandedPathsRef.current = failedExpansion;
      setExpandedPaths(failedExpansion);
      setLoadingPaths({});
      loadingPathsRef.current = {};
      setDirectoryErrors({});
      setTruncatedPaths({});
      setRootLoading(false);
      setRootError(asErrorMessage(lastError));
    }
    return false;
  }, [readDirectory, rememberPath]);

  const resetTree = useCallback((host, requestedPath = DEFAULT_PATH, clearPreview = true) => {
    const generation = ++treeGenerationRef.current;
    directoryRequestsRef.current.clear();
    loadingPathsRef.current = {};
    directoriesRef.current = {};
    const targetPath = normalizeRemotePath(requestedPath);
    const initialExpansion = host ? { [targetPath]: true } : {};
    treeRootRef.current = targetPath;
    expandedPathsRef.current = initialExpansion;
    setTreeRoot(targetPath);
    setDirectories({});
    setExpandedPaths(initialExpansion);
    setLoadingPaths({});
    setDirectoryErrors({});
    setTruncatedPaths({});
    setRootError("");
    setFilter("");
    setVisibleLimit(INITIAL_VISIBLE_ENTRIES);
    if (clearPreview) {
      previewRequestRef.current += 1;
      setSelectedFile(null);
      setPreview({ status: "idle" });
      setLocalFile(null);
      setDocumentMode("preview");
    }
    if (!host) {
      setRootLoading(false);
      return;
    }
    setRootLoading(true);
    void initializeTree(host, targetPath, generation);
  }, [initializeTree]);

  useEffect(() => {
    setPathDraft(displayRemotePath(treeRoot));
  }, [selectedToken, treeRoot]);

  const openRootStrict = useCallback(async (requestedPath, announce = true) => {
    const host = selectedHostRef.current;
    if (!host) return false;
    const targetPath = normalizeRemotePath(requestedPath);
    const generation = ++treeGenerationRef.current;
    directoryRequestsRef.current.clear();
    loadingPathsRef.current = {};
    setLoadingPaths({});
    setRootError("");
    setRootLoading(true);
    try {
      const result = await readDirectory(host, targetPath);
      if (generation !== treeGenerationRef.current) return false;
      const nextDirectories = { [targetPath]: result };
      const nextExpanded = { [targetPath]: true };
      directoriesRef.current = nextDirectories;
      expandedPathsRef.current = nextExpanded;
      treeRootRef.current = targetPath;
      setTreeRoot(targetPath);
      setDirectories(nextDirectories);
      setExpandedPaths(nextExpanded);
      setLoadingPaths({});
      setDirectoryErrors({});
      setTruncatedPaths(result.truncated ? { [targetPath]: true } : {});
      setRootLoading(false);
      setFilter("");
      setVisibleLimit(INITIAL_VISIBLE_ENTRIES);
      previewRequestRef.current += 1;
      selectedFileRef.current = null;
      previewStatusRef.current = "idle";
      setSelectedFile(null);
      setPreview({ status: "idle" });
      setLocalFile(null);
      setDocumentMode("preview");
      rememberPath(host.token, targetPath);
      if (announce) showBanner("success", `浏览根已切换为 ${displayRemotePath(targetPath)}`);
      return true;
    } catch (error) {
      if (generation !== treeGenerationRef.current) return false;
      loadingPathsRef.current = {};
      setLoadingPaths({});
      setRootLoading(false);
      if (announce) {
        showBanner("error", `无法打开目录 ${displayRemotePath(targetPath)}：${asErrorMessage(error)}`);
      }
      return false;
    }
  }, [readDirectory, rememberPath, showBanner]);

  useEffect(() => {
    treeGenerationRef.current += 1;
    directoryRequestsRef.current.clear();
    previewRequestRef.current += 1;
    const initialHost = selectedHostRef.current;
    if (!bootReady || !initialHost) {
      resetTree(null, DEFAULT_PATH);
      return undefined;
    }
    const savedPath = pathsRef.current[initialHost.token] || DEFAULT_PATH;
    resetTree(initialHost, savedPath);
    return () => {
      treeGenerationRef.current += 1;
      directoryRequestsRef.current.clear();
      previewRequestRef.current += 1;
    };
  }, [bootReady, resetTree, selectedHost?.token]);

  const persistHosts = useCallback(async (next) => {
    hostsRef.current = next;
    setHosts(next);
    await context.storage.set(STORAGE_KEYS.hosts, next).catch(() => {});
  }, [context]);

  const chooseHosts = useCallback(async () => {
    if (choosingHost) return;
    setChoosingHost(true);
    try {
      const result = await context.vault.selectHosts({
        title: "选择资源管理器要浏览的 SSH 主机",
        durable: true,
      });
      if (result.cancelled) return;
      const added = result.hosts.map(hostFromSelection).filter(Boolean);
      if (added.length === 0) {
        showBanner("error", "没有获得可用的主机绑定，请重新选择已保存的 SSH 主机。");
        return;
      }
      const merged = [...hostsRef.current];
      for (const host of added) {
        const existing = merged.findIndex((candidate) => candidate.token === host.token);
        if (existing >= 0) merged[existing] = host;
        else merged.push(host);
      }
      const limitedMerged = merged.slice(0, 128);
      await persistHosts(limitedMerged);
      const target = added[0];
      setSelectedToken(target.token);
      setLocalFile(null);
      setSelectedFile(null);
      setPreview({ status: "idle" });
      if (target.token === selectedTokenRef.current) {
        const saved = pathsRef.current[target.token] || DEFAULT_PATH;
        resetTree(target, saved);
      }
      showBanner("success", `已关联主机：${target.label}`);
    } catch (error) {
      showBanner("error", asErrorMessage(error));
    } finally {
      setChoosingHost(false);
    }
  }, [
    choosingHost,
    context,
    persistHosts,
    resetTree,
    showBanner,
  ]);

  const handleManualHostChange = useCallback((event) => {
    const token = event.target.value;
    if (!token) return;
    const host = hostsRef.current.find((item) => item.token === token);
    if (!host) return;
    setSelectedToken(token);
    if (token === selectedTokenRef.current) {
      resetTree(host, pathsRef.current[token] || DEFAULT_PATH);
    }
  }, [resetTree]);

  const retryPreview = useCallback(() => {
    const file = selectedFileRef.current;
    if (!file?.remote || !selectedHostRef.current) return;
    const basePath = file.basePath || parentRemotePath(file.path);
    if (selectedFileRef.current) {
      void openRemoteFileRef.current(selectedHostRef.current, file, basePath, true);
    }
  }, []);

  const openRemoteFile = useCallback(async (host, entry, basePath, force = false) => {
    const filePath = entry.path || joinRemotePath(basePath, entry.name);
    const existing = selectedFileRef.current;
    if (
      !force
      && existing?.remote
      && existing.path === filePath
      && previewStatusRef.current !== "error"
    ) return;
    const file = {
      ...entry,
      name: entry.name,
      path: filePath,
      basePath: normalizeRemotePath(basePath),
      remote: true,
      hostToken: host.token,
    };
    const requestId = ++previewRequestRef.current;
    selectedFileRef.current = file;
    previewStatusRef.current = "loading";
    setSelectedFile(file);
    setPreview({ status: "loading" });
    setDocumentMode("preview");
    try {
      const { bytes, truncated } = await readRemoteBytes(host, filePath);
      if (requestId !== previewRequestRef.current) return;
      const remoteReader = async (target) => {
        try {
          return await readRemoteBytes(host, normalizeRemotePath(target));
        } catch (error) {
          throw error;
        }
      };
      const result = await createFilePreview({
        bytes,
        name: file.name,
        path: filePath,
        size: file.size,
        truncated,
        remote: true,
        readRemoteFile: remoteReader,
      });
      if (requestId !== previewRequestRef.current) return;
      previewStatusRef.current = "ready";
      setPreview({ status: "ready", data: result, sourceBytes: bytes, sourceTruncated: truncated });
    } catch (error) {
      if (requestId !== previewRequestRef.current) return;
      previewStatusRef.current = "error";
      setPreview({ status: "error", message: asErrorMessage(error) });
    }
  }, [readRemoteBytes]);
  const openRemoteFileRef = useRef(openRemoteFile);
  openRemoteFileRef.current = openRemoteFile;

  const toggleDirectory = useCallback((requestedPath) => {
    const host = selectedHostRef.current;
    if (!host) return;
    const directoryPath = normalizeRemotePath(requestedPath);
    const current = expandedPathsRef.current;
    if (current[directoryPath]) {
      const next = withoutKey(current, directoryPath);
      expandedPathsRef.current = next;
      setExpandedPaths(next);
      return;
    }
    const next = { ...current, [directoryPath]: true };
    expandedPathsRef.current = next;
    setExpandedPaths(next);
    if (!directoriesRef.current[directoryPath] && !loadingPathsRef.current[directoryPath]) {
      void loadDirectory(host, directoryPath);
    }
  }, [loadDirectory]);

  const retryDirectory = useCallback((requestedPath) => {
    const host = selectedHostRef.current;
    const directoryPath = normalizeRemotePath(requestedPath);
    if (!host || loadingPathsRef.current[directoryPath]) return;
    void loadDirectory(host, directoryPath);
  }, [loadDirectory]);

  const handleEntryOpen = useCallback((entry, parentPath) => {
    const host = selectedHostRef.current;
    if (!host) return;
    const targetPath = entry.path || joinRemotePath(parentPath, entry.name);
    if (entry.type === "directory") {
      setPathDraft(displayRemotePath(targetPath));
      toggleDirectory(targetPath);
    } else {
      void openRemoteFile(host, entry, parentPath);
    }
  }, [openRemoteFile, toggleDirectory]);

  const collapseAll = useCallback(() => {
    expandedPathsRef.current = {};
    setExpandedPaths({});
    setFilter("");
    setVisibleLimit(INITIAL_VISIBLE_ENTRIES);
  }, []);

  const handleRootSubmit = useCallback(async (event) => {
    event.preventDefault();
    const host = selectedHostRef.current;
    if (!host || rootLoading) return;
    try {
      const targetPath = resolveRemoteDirectoryInput(pathDraft, treeRootRef.current);
      const opened = await openRootStrict(targetPath);
      setPathDraft(displayRemotePath(opened ? targetPath : treeRootRef.current));
    } catch (error) {
      setPathDraft(displayRemotePath(treeRootRef.current));
      showBanner("error", asErrorMessage(error));
    }
  }, [openRootStrict, pathDraft, rootLoading, showBanner]);

  const resetPathDraft = useCallback(() => {
    setPathDraft(displayRemotePath(treeRootRef.current));
  }, []);

  const goParent = useCallback(async () => {
    const host = selectedHostRef.current;
    const parentPath = parentRemotePath(treeRootRef.current);
    if (!host || rootLoading || parentPath === treeRootRef.current) return;
    const opened = await openRootStrict(parentPath);
    setPathDraft(displayRemotePath(opened ? parentPath : treeRootRef.current));
  }, [openRootStrict, rootLoading]);

  const goHome = useCallback(async () => {
    const host = selectedHostRef.current;
    if (!host || rootLoading || treeRootRef.current === DEFAULT_PATH) return;
    const opened = await openRootStrict(DEFAULT_PATH);
    setPathDraft(displayRemotePath(opened ? DEFAULT_PATH : treeRootRef.current));
  }, [openRootStrict, rootLoading]);

  const refreshRoot = useCallback(() => {
    const host = selectedHostRef.current;
    if (!host || rootLoading) return;
    resetTree(host, treeRootRef.current, false);
  }, [resetTree, rootLoading]);

  const openLocalFile = useCallback(async () => {
    if (localBusy) return;
    setLocalBusy(true);
    try {
      const result = await context.ui.openFile({
        title: "选择要在资源管理器中查看的本地文件",
        readAs: "bytes",
        maxBytes: LOCAL_MAX_BYTES,
      });
      if (result.cancelled) return;
      try {
        await context.ui.closeFileHandle?.(result.handleId);
      } catch {
        // Handle cleanup is best-effort after data has been materialized.
      }
      const bytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
      const requestId = ++previewRequestRef.current;
      const file = { name: result.name, path: result.name, size: result.size, remote: false, type: "file" };
      setLocalFile({ name: result.name, size: result.size });
      setSelectedFile(file);
      setPreview({ status: "loading" });
      setDocumentMode("preview");
      setVisibleLimit(INITIAL_VISIBLE_ENTRIES);
      const data = await createFilePreview({
        bytes,
        name: result.name,
        path: result.name,
        size: result.size,
        truncated: false,
        remote: false,
      });
      if (requestId !== previewRequestRef.current) return;
      setPreview({
        status: "ready",
        data,
        sourceBytes: bytes,
        sourceTruncated: false,
      });
    } catch (error) {
      showBanner("error", asErrorMessage(error));
    } finally {
      setLocalBusy(false);
    }
  }, [context, localBusy, showBanner]);

  const closeLocalFile = useCallback(() => {
    previewRequestRef.current += 1;
    setLocalFile(null);
    setSelectedFile(null);
    setPreview({ status: "idle" });
    setDocumentMode("preview");
  }, []);

  const openBuiltInSftp = useCallback(async () => {
    const host = selectedHostRef.current;
    if (!host || openingSftp) return;
    setOpeningSftp(true);
    try {
      const result = await context.vault.requestConnect({
        hostBindingToken: host.token,
        mode: "sftp",
      });
      if (!result.cancelled) showBanner("success", `正在 Netcatty 内置 SFTP 中打开 ${host.label}`);
    } catch (error) {
      showBanner("error", asErrorMessage(error));
    } finally {
      setOpeningSftp(false);
    }
  }, [context, openingSftp, showBanner]);

  const saveCurrentFile = useCallback(async () => {
    if (
      savingLocal
      || !selectedFile?.remote
      || preview.status !== "ready"
      || preview.sourceTruncated
      || !(preview.sourceBytes instanceof Uint8Array)
      || !["image", "html", "markdown"].includes(preview.data?.kind)
      || typeof context.ui.saveFile !== "function"
    ) {
      return;
    }
    setSavingLocal(true);
    try {
      const extension = fileExtension(selectedFile.name);
      const filters = extension
        ? [{ name: `${extension.toUpperCase()} 文件`, extensions: [extension] }]
        : undefined;
      const result = await context.ui.saveFile({
        title: "保存文件到本地",
        defaultName: selectedFile.name,
        data: preview.sourceBytes,
        ...(filters ? { filters } : {}),
      });
      if (result.cancelled) return;
      try {
        await context.ui.closeFileHandle?.(result.handleId);
      } catch {
        // Saved files remain on disk; only the temporary handle is released.
      }
      const resourceNote = preview.data.kind === "html"
        ? " HTML 引用的外部相对资源不会随主文件一起保存。"
        : preview.data.kind === "markdown"
          ? " Markdown 引用的相对图片不会随主文件一起保存。"
          : "";
      showBanner(
        "success",
        `已保存 ${result.name}，请在文件管理器中双击以使用系统默认程序打开。${resourceNote}`,
      );
    } catch (error) {
      showBanner("error", asErrorMessage(error));
    } finally {
      setSavingLocal(false);
    }
  }, [context, preview, savingLocal, selectedFile, showBanner]);

  const rootFolderName = !selectedHost
    ? ""
    : treeRoot === DEFAULT_PATH || treeRoot === "/"
      ? selectedHost.label
      : basenameRemotePath(treeRoot);
  const parentRootPath = parentRemotePath(treeRoot);

  const treeView = useMemo(() => buildTreeRows({
    rootPath: treeRoot,
    directories,
    expandedPaths,
    loadingPaths,
    directoryErrors,
    filter,
  }), [directoryErrors, directories, expandedPaths, filter, loadingPaths, treeRoot]);
  const visibleTreeRows = treeView.rows.slice(0, visibleLimit);
  const rootExpanded = Boolean(expandedPaths[treeRoot]);
  const rootDirectory = directories[treeRoot];
  const treeTruncated = Object.values(truncatedPaths).some(Boolean);
  const hasTreeData = Object.keys(directories).length > 0;
  const localMeta = localFile ? formatBytes(localFile.size) : "";
  const canOpenSftp = Boolean(selectedHost && !localFile);
  const canSaveLocal = Boolean(
    selectedFile?.remote
    && preview.status === "ready"
    && !preview.sourceTruncated
    && ["image", "html", "markdown"].includes(preview.data?.kind)
    && typeof context.ui.saveFile === "function",
  );

  return (
    <div className="nex-root">
      <header className="nex-topbar">
        <div className="nex-brand">
          <span className="nex-brand-mark" aria-hidden="true" />
          <div className="nex-brand-text">
            <strong>资源管理器</strong>
            <span>SFTP · 代码 · Markdown · HTML</span>
          </div>
        </div>
        <div className="nex-top-actions">
          {hosts.length > 0 && (
            <select
              className="nex-host-select"
              value={selectedToken ?? ""}
              onChange={handleManualHostChange}
              disabled={choosingHost}
              title="切换要手动浏览的 Vault 主机"
            >
              {!selectedToken && <option value="">未关联主机</option>}
              {hosts.map((host) => (
                <option key={host.token} value={host.token}>{host.label}</option>
              ))}
            </select>
          )}
          <button type="button" className="nex-btn nex-btn-subtle" onClick={() => void openLocalFile()} disabled={localBusy} title="用系统文件选择器打开单个本地文件">
            {localBusy ? "打开中…" : "本地文件"}
          </button>
          <button type="button" className="nex-btn nex-btn-primary" onClick={() => void chooseHosts()} disabled={choosingHost} title="从 Vault 选择已保存的 SSH 主机">
            {choosingHost ? "等待选择…" : hosts.length > 0 ? "选择主机" : "＋ 选择主机"}
          </button>
        </div>
      </header>

      <Banner banner={banner} onDismiss={() => setBanner(null)} />
      {bootError && <div className="nex-banner nex-banner-error">{bootError}</div>}

      {localFile && (
        <div className="nex-local-strip">
          <span className="nex-local-badge">本地单文件</span>
          <strong title={localFile.name}>{localFile.name}</strong>
          <span className="nex-muted">{localMeta}</span>
          <span className="nex-strip-spacer" />
          <button type="button" className="nex-btn nex-btn-subtle" onClick={closeLocalFile}>返回远程</button>
        </div>
      )}

      {!bootReady ? (
        <div className="nex-center-state"><span className="nex-spinner" /> 正在读取资源管理器状态…</div>
      ) : localFile ? (
        <main className="nex-local-main">
          <PreviewSurface
            selectedFile={selectedFile}
            preview={preview}
            documentMode={documentMode}
            setDocumentMode={setDocumentMode}
            onRetry={retryPreview}
            onOpenSftp={openBuiltInSftp}
            openingSftp={openingSftp}
            canOpenSftp={false}
            onSaveLocal={saveCurrentFile}
            savingLocal={savingLocal}
            canSaveLocal={false}
            remoteHost={null}
          />
        </main>
      ) : !selectedHost ? (
        <main className="nex-onboarding">
          <div className="nex-onboarding-card">
            <span className="nex-onboarding-mark" aria-hidden="true" />
            <h2>把资源管理器接到你的 SSH 连接</h2>
            <p>首次使用时，请从 Netcatty Vault 选择一个已保存的 SSH 主机。之后可在顶部手动切换主机，并在导航栏输入目录设为浏览根，在左侧浏览 SFTP 文件。</p>
            <div className="nex-onboarding-steps">
              <span><b>1</b> 选择已保存主机</span>
              <span><b>2</b> 允许所需权限</span>
              <span><b>3</b> 浏览目录与预览</span>
            </div>
            <button type="button" className="nex-btn nex-btn-primary nex-btn-large" onClick={() => void chooseHosts()} disabled={choosingHost}>
              {choosingHost ? "等待 Vault 选择…" : "选择 Vault SSH 主机"}
            </button>
            <p className="nex-onboarding-note">也可以先用右上角「本地文件」打开单个本地文件。普通安装版不提供本地目录枚举接口。</p>
          </div>
        </main>
      ) : (
        <>
          <div className="nex-navbar">
            <div className="nex-nav-buttons">
              <button
                type="button"
                className="nex-icon-btn nex-tree-toggle"
                onClick={toggleTreeCollapsed}
                title={treeLayout.treeCollapsed ? "展开文件树" : "收起文件树"}
                aria-label={treeLayout.treeCollapsed ? "展开文件树" : "收起文件树"}
                aria-controls="nex-file-pane"
                aria-expanded={!treeLayout.treeCollapsed}
              >
                {treeLayout.treeCollapsed ? "»" : "«"}
              </button>
              <button type="button" className="nex-icon-btn" onClick={collapseAll} disabled={(Object.keys(expandedPaths).length === 0 && !filter) || rootLoading} title="折叠全部">⇤</button>
              <button type="button" className="nex-icon-btn" onClick={goParent} disabled={parentRootPath === treeRoot || rootLoading} title="上级目录">↑</button>
              <button type="button" className="nex-icon-btn" onClick={goHome} disabled={treeRoot === DEFAULT_PATH || rootLoading} title="主目录（~）">⌂</button>
            </div>
            <form
              className="nex-root-form"
              onSubmit={handleRootSubmit}
              title={`${selectedHost.label} · 输入目录并按 Enter 设为浏览根`}
            >
              <input
                className="nex-root-input"
                type="text"
                value={pathDraft}
                onChange={(event) => setPathDraft(event.target.value.slice(0, 4096))}
                onKeyDown={(event) => {
                  if (event.key === "Escape") resetPathDraft();
                }}
                placeholder="输入目录并设为根"
                aria-label={`${selectedHost.label} 的远程浏览根目录`}
                disabled={rootLoading}
                maxLength={4096}
              />
              <button type="submit" className="nex-btn nex-btn-subtle nex-btn-small nex-root-submit" disabled={rootLoading || !pathDraft.trim()}>设根</button>
            </form>
            <button type="button" className="nex-icon-btn" onClick={refreshRoot} disabled={rootLoading} title="刷新文件树">↻</button>
          </div>

          <PluginSplitPane
            className="nex-workspace"
            direction="horizontal"
            initialSize={treeLayout.treeWidth}
            minSize={MIN_TREE_WIDTH}
            maxSize={MAX_TREE_WIDTH}
            collapsible
            collapsed={treeLayout.treeCollapsed}
            onResizeEnd={handleWorkspaceResizeEnd}
          >
            <aside id="nex-file-pane" className="nex-file-pane">
              <div className="nex-file-tools">
                <div className="nex-search-wrap">
                  <span className="nex-search-icon" aria-hidden="true">⌕</span>
                  <input
                    className="nex-search"
                    type="search"
                    value={filter}
                    onChange={(event) => { setFilter(event.target.value.slice(0, 128)); setVisibleLimit(INITIAL_VISIBLE_ENTRIES); }}
                    placeholder="筛选已加载的文件…"
                    disabled={!hasTreeData}
                  />
                </div>
                <span className="nex-count" title={`${treeView.matches} 项`}>{treeView.matches}</span>
              </div>
              <div className="nex-file-list nex-tree-list" role="tree" aria-label="远程文件树">
                <button
                  type="button"
                  className="nex-tree-row nex-tree-root"
                  style={{ paddingLeft: "4px" }}
                  onClick={() => {
                    setPathDraft(displayRemotePath(treeRoot));
                    if (rootError) void refreshRoot();
                    else toggleDirectory(treeRoot);
                  }}
                  disabled={rootLoading}
                  role="treeitem"
                  aria-expanded={rootExpanded}
                  title={`${selectedHost.label} · ${displayRemotePath(treeRoot)}`}
                >
                  <span className="nex-tree-twisty" aria-hidden="true">{rootExpanded ? "▾" : "▸"}</span>
                  <span className="nex-file-glyph nex-glyph-dir">DIR</span>
                  <span className="nex-tree-name">{rootFolderName}</span>
                  <span className="nex-tree-meta">{displayRemotePath(treeRoot)}</span>
                </button>

                {rootLoading && (
                  <div className="nex-tree-state" style={{ paddingLeft: "18px" }}>
                    <span className="nex-spinner" /> 正在读取 {displayRemotePath(treeRoot)}…
                  </div>
                )}
                {!rootLoading && rootError && (
                  <div className="nex-tree-error" style={{ paddingLeft: "18px" }}>
                    <span>{rootError}</span>
                    <button type="button" className="nex-btn nex-btn-subtle nex-btn-small" onClick={refreshRoot}>重试</button>
                  </div>
                )}
                {rootExpanded && !rootLoading && !rootError && rootDirectory && visibleTreeRows.length === 0 && (
                  <div className="nex-tree-state" style={{ paddingLeft: "18px" }}>
                    {filter.trim() ? "没有匹配的文件或目录" : "这个目录是空的"}
                  </div>
                )}
                {rootExpanded && !rootLoading && !rootError && visibleTreeRows.map((row) => {
                  const rowStyle = { paddingLeft: `${4 + row.depth * 14}px` };
                  if (row.kind === "placeholder") {
                    if (row.state === "loading") {
                      return (
                        <div key={`loading:${row.path}`} className="nex-tree-state" style={rowStyle}>
                          <span className="nex-spinner" /> 正在读取…
                        </div>
                      );
                    }
                    if (row.state === "error") {
                      return (
                        <div key={`error:${row.path}`} className="nex-tree-error" style={rowStyle}>
                          <span title={row.message}>{row.message}</span>
                          <button
                            type="button"
                            className="nex-btn nex-btn-subtle nex-btn-small"
                            onClick={() => retryDirectory(row.path)}
                          >
                            重试
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div key={`empty:${row.path}`} className="nex-tree-state" style={rowStyle}>
                        空文件夹
                      </div>
                    );
                  }
                  const active = selectedFile?.remote && selectedFile?.path === row.path;
                  const isDirectory = row.entry.type === "directory";
                  const parentPath = parentRemotePath(row.path);
                  return (
                    <button
                      key={row.path}
                      type="button"
                      className={`nex-tree-row ${isDirectory ? "is-directory" : ""} ${active ? "is-active" : ""}`}
                      style={rowStyle}
                      onClick={() => handleEntryOpen(row.entry, parentPath)}
                      role="treeitem"
                      aria-expanded={isDirectory ? row.expanded : undefined}
                      title={`${row.entry.name}${isDirectory ? " · 目录" : ` · ${formatBytes(row.entry.size)}${row.entry.mtime ? ` · ${formatTimestamp(row.entry.mtime)}` : ""}`}`}
                    >
                      <span className="nex-tree-twisty" aria-hidden="true">
                        {isDirectory ? (row.expanded ? "▾" : "▸") : ""}
                      </span>
                      <FileGlyph entry={row.entry} />
                      <span className="nex-tree-name">{row.entry.name}</span>
                      <span className="nex-tree-meta">
                        {isDirectory
                          ? (row.loaded ? String(directories[row.path]?.entries.length ?? 0) : "")
                          : formatBytes(row.entry.size)}
                      </span>
                    </button>
                  );
                })}
                {rootExpanded && !rootLoading && !rootError && treeView.rows.length > visibleTreeRows.length && visibleLimit < MAX_VISIBLE_ENTRIES && (
                  <button type="button" className="nex-load-more" onClick={() => setVisibleLimit((value) => Math.min(MAX_VISIBLE_ENTRIES, value + ENTRY_PAGE_SIZE))}>
                    显示更多（剩余 {treeView.rows.length - visibleTreeRows.length} 项）
                  </button>
                )}
                {rootExpanded && !rootLoading && !rootError && treeView.rows.length > visibleLimit && visibleLimit >= MAX_VISIBLE_ENTRIES && (
                  <div className="nex-list-footnote">当前仅显示前 {MAX_VISIBLE_ENTRIES} 项，请用筛选缩小范围。</div>
                )}
                {rootExpanded && treeTruncated && <div className="nex-list-footnote">部分目录超过 2000 项，宿主已截断列表。</div>}
              </div>
              <div className="nex-file-foot">
                <span className="nex-path-mini" title={displayRemotePath(selectedFile?.remote ? selectedFile.path : treeRoot)}>
                  {displayRemotePath(selectedFile?.remote ? selectedFile.path : treeRoot)}
                </span>
                <span>{selectedHost.label}</span>
              </div>
            </aside>

            <section className="nex-preview-pane">
              <PreviewSurface
                selectedFile={selectedFile}
                preview={preview}
                documentMode={documentMode}
                setDocumentMode={setDocumentMode}
                onRetry={retryPreview}
                onOpenSftp={openBuiltInSftp}
                openingSftp={openingSftp}
                canOpenSftp={canOpenSftp}
                onSaveLocal={saveCurrentFile}
                savingLocal={savingLocal}
                canSaveLocal={canSaveLocal}
                remoteHost={selectedHost}
              />
            </section>
          </PluginSplitPane>
        </>
      )}
    </div>
  );
}

function PreviewSurface({
  selectedFile,
  preview,
  documentMode,
  setDocumentMode,
  onRetry,
  onOpenSftp,
  openingSftp,
  canOpenSftp,
  onSaveLocal,
  savingLocal,
  canSaveLocal,
  remoteHost,
}) {
  if (!selectedFile) {
    return <EmptyPreview hasHost={Boolean(remoteHost)} />;
  }
  const data = preview.status === "ready" ? preview.data : null;
  const glyph = glyphForEntry(selectedFile.type === "directory" ? selectedFile : { ...selectedFile, type: "file" });
  return (
    <div className="nex-preview">
      <div className="nex-preview-head">
        <div className={`nex-file-glyph nex-preview-glyph ${glyph.className}`}>{glyph.text}</div>
        <div className="nex-preview-title">
          <strong title={selectedFile.name}>{selectedFile.name}</strong>
          <span title={selectedFile.path || selectedFile.name}>
            {selectedFile.remote ? displayRemotePath(selectedFile.path) : "本地单文件"}
            {selectedFile.size !== undefined ? ` · ${formatBytes(selectedFile.size)}` : ""}
          </span>
        </div>
        <div className="nex-preview-actions">
          {["html", "markdown"].includes(data?.kind) && (
            <div
              className="nex-segment"
              role="group"
              aria-label={`${data.kind === "markdown" ? "Markdown" : "HTML"} 查看模式`}
            >
              <button type="button" className={documentMode === "preview" ? "is-active" : ""} onClick={() => setDocumentMode("preview")}>安全预览</button>
              <button type="button" className={documentMode === "source" ? "is-active" : ""} onClick={() => setDocumentMode("source")}>源码</button>
            </div>
          )}
          {canSaveLocal && (
            <button
              type="button"
              className="nex-btn nex-btn-subtle nex-btn-small"
              onClick={() => void onSaveLocal()}
              disabled={savingLocal}
              title="先保存到本地；Netcatty 1.2.4 插件 API 不允许直接调用系统默认程序，保存后可双击打开"
            >
              {savingLocal ? "保存中…" : "另存到本地…"}
            </button>
          )}
          {canOpenSftp && (
            <button type="button" className="nex-btn nex-btn-subtle nex-btn-small" onClick={() => void onOpenSftp()} disabled={openingSftp} title="在内置 SFTP 中打开此主机的完整文件浏览与原生预览；其中的文件可用系统默认程序打开">
              {openingSftp ? "打开中…" : "内置 SFTP ↗"}
            </button>
          )}
        </div>
      </div>
      <div className="nex-preview-body">
        {preview.status === "loading" && (
          <div className="nex-center-state"><span className="nex-spinner" /> 正在读取并生成预览…</div>
        )}
        {preview.status === "error" && (
          <div className="nex-error-card">
            <strong>预览失败</strong>
            <span>{preview.message}</span>
            {selectedFile.remote && <button type="button" className="nex-btn nex-btn-subtle" onClick={onRetry}>重试</button>}
          </div>
        )}
        {data?.kind === "text" && <TextPreview data={data} file={selectedFile} />}
        {["html", "markdown"].includes(data?.kind) && (
          documentMode === "source"
            ? <TextPreview data={data} file={selectedFile} />
            : <SafeDocumentPreview data={data} />
        )}
        {data?.kind === "image" && <ImagePreview data={data} file={selectedFile} />}
        {data?.kind === "unsupported" && <UnsupportedPreview data={data} file={selectedFile} canOpenSftp={canOpenSftp} onOpenSftp={onOpenSftp} />}
      </div>
    </div>
  );
}

function EditorField({ content, language, height = "100%" }) {
  const serialized = useMemo(
    () => buildCodeEditorWidgetProps({
      value: content,
      language: language || "plaintext",
      height,
    }),
    [content, language, height],
  );
  return (
    <div className="nex-editor-shell">
      <div
        data-plugin-widget="code-editor"
        data-plugin-widget-props={serialized}
      />
    </div>
  );
}

function PreviewNotes({ data, file }) {
  const notes = [];
  if (data.truncatedInput) notes.push(file?.remote ? "远程文件超过 2 MiB，仅读取了前 2 MiB。" : "文件超过本地预览上限，内容已截断。");
  if (data.truncatedEditor) notes.push(`文件共 ${data.totalChars.toLocaleString()} 个字符，编辑器展示前 ${data.content.length.toLocaleString()} 个字符。`);
  if (notes.length === 0) return null;
  return <div className="nex-preview-note">{notes.join(" ")}</div>;
}

function TextPreview({ data, file }) {
  return (
    <div className="nex-text-preview">
      <PreviewNotes data={data} file={file} />
      <EditorField content={data.content} language={data.language} />
    </div>
  );
}

function SafeDocumentPreview({ data }) {
  const isMarkdown = data.kind === "markdown";
  const flags = data.flags;
  const removed = [];
  if (flags?.scriptsRemoved) removed.push(`${flags.scriptsRemoved} 个脚本`);
  if (flags?.eventHandlersIgnored) removed.push(`${flags.eventHandlersIgnored} 个事件属性`);
  if (flags?.linkedStylesIgnored) removed.push(`${flags.linkedStylesIgnored} 个外部样式`);
  if (flags?.controlsRemoved) removed.push(`${flags.controlsRemoved} 个交互控件`);
  if (flags?.externalImagesBlocked) removed.push(`${flags.externalImagesBlocked} 个外部/受限图片`);
  if (flags?.cssDeclarationsDropped) removed.push(`${flags.cssDeclarationsDropped} 条不安全或不支持 CSS`);
  if (flags?.stylesOmitted) removed.push(`${flags.stylesOmitted} 个超出样式体积预算的元素样式`);
  return (
    <div className={`nex-html-preview ${isMarkdown ? "nex-markdown-preview" : ""}`}>
      <div className="nex-html-safety">
        <div>
          <strong>{isMarkdown ? "Markdown 安全预览" : "安全静态预览"}</strong>
          <span>
            {isMarkdown
              ? "标题、列表、表格、引用、代码与常见 GFM 语法已映射到宿主。原始 HTML 会经过安全清洗，脚本、表单、iframe、事件处理器、外链资源以及 MDX 组件均不会执行或加载。可使用右上角「另存到本地…」后再用系统默认程序打开。"
              : "静态结构、常见安全内联样式与简单 CSS 选择器已映射到宿主；JavaScript、表单、iframe、外链资源不会执行或加载。可使用右上角「另存到本地…」后再用系统默认程序打开，或在「内置 SFTP ↗」中打开完整文件。"}
          </span>
        </div>
        {removed.length > 0 && <div className="nex-html-removed">已清理：{removed.join("、")}</div>}
        {data.truncatedInput && (
          <div className="nex-preview-note">
            {isMarkdown ? "Markdown" : "HTML"} 超过 2 MiB，安全预览基于已读取的前 2 MiB。
          </div>
        )}
        {data.previewSourceTruncated && (
          <div className="nex-preview-note">
            Markdown 文档超过 {Number(data.previewSourceLimit || 512_000).toLocaleString()} 个字符，安全预览仅处理了前面的内容。
          </div>
        )}
        {data.previewError && <div className="nex-preview-note">安全转换出错：{data.previewError}</div>}
        {flags?.truncated && <div className="nex-preview-note">页面内容或样式过大，预览已按宿主的体积与结构上限截断。</div>}
      </div>
      {data.sourcePreview?.children?.length > 0 ? (
        <SafeHtmlView document={data.sourcePreview} />
      ) : (
        <div className="nex-empty nex-empty-compact">
          <strong>静态预览为空</strong>
          <p>
            {isMarkdown
              ? "文档为空，或内容全部被安全策略移除。切换到「源码」查看原始 Markdown。"
              : "页面可能主要依赖 JavaScript 或外部样式。切换到「源码」查看原始 HTML。"}
          </p>
        </div>
      )}
    </div>
  );
}

function ImagePreview({ data, file }) {
  const mosaic = data.mosaic;
  return (
    <div className="nex-image-preview">
      <div className="nex-image-stage">
        <div className="nex-image-checker">
          <ImageMosaicView
            mosaic={mosaic}
            label={`${file.name} 的托管像素预览`}
          />
        </div>
      </div>
      <div className="nex-image-info">
        <div>
          <strong>{data.mimeType || "image"}</strong>
          <span>
            原图 {mosaic.originalWidth}×{mosaic.originalHeight} · 分片 CSS 像素预览 {mosaic.width}×{mosaic.height}
          </span>
        </div>
        {data.sourceNote && <span className="nex-image-note">{data.sourceNote}</span>}
        <p>Netcatty 1.2.4 的宿主策略不接受动态图片 URL、canvas 或 SVG，因此插件会把原图解码后在视图预算内分片生成 CSS 像素预览；复杂图片仍可能低于原图分辨率。可用「另存到本地…」保存原始字节后用系统默认程序打开，或在「内置 SFTP ↗」中打开完整原图。</p>
      </div>
    </div>
  );
}

function UnsupportedPreview({ data, file, canOpenSftp, onOpenSftp }) {
  return (
    <div className="nex-unsupported">
      <span className="nex-unsupported-mark" aria-hidden="true">FILE</span>
      <strong>{data.title}</strong>
      <span>{data.message}</span>
      {file.remote && <p>远程单文件读取上限为 2 MiB。对于 PDF、Office、压缩包、音视频或更大文件，请使用内置 SFTP。</p>}
      {!file.remote && <p>本地文件可通过原生选择器打开单个文件；如需浏览目录、PDF 或原生图片，请使用 Netcatty 内置文件功能。</p>}
      {file.remote && canOpenSftp && (
        <button type="button" className="nex-btn nex-btn-primary" onClick={() => void onOpenSftp()}>在 Netcatty 内置 SFTP 中打开</button>
      )}
    </div>
  );
}
