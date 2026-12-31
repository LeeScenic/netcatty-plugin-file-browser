import { joinRemotePath, normalizeRemotePath } from "./paths.js";

const MAX_TREE_DEPTH = 64;

function entryPath(parentPath, entry) {
  if (typeof entry?.path === "string" && entry.path) {
    return normalizeRemotePath(entry.path);
  }
  return normalizeRemotePath(joinRemotePath(parentPath, entry?.name ?? ""));
}

function placeholderFor(path, depth, loadingPaths, directoryErrors) {
  if (directoryErrors[path]) {
    return {
      kind: "placeholder",
      state: "error",
      path,
      depth,
      message: directoryErrors[path],
    };
  }
  if (loadingPaths[path]) {
    return {
      kind: "placeholder",
      state: "loading",
      path,
      depth,
    };
  }
  return null;
}

/**
 * Flatten loaded directories into the visible rows of an in-place explorer tree.
 * A filter searches only already-loaded directories and temporarily reveals
 * matching descendants without discarding the user's collapsed state.
 */
export function buildTreeRows({
  rootPath,
  directories,
  expandedPaths,
  loadingPaths = {},
  directoryErrors = {},
  filter = "",
}) {
  const root = normalizeRemotePath(rootPath);
  const needle = String(filter ?? "").trim().toLowerCase();

  const visitDirectory = (path, childDepth, forcedExpansion = false) => {
    const directory = directories?.[path];
    if (!directory || childDepth > MAX_TREE_DEPTH) return { rows: [], matches: 0 };

    const rows = [];
    let matches = 0;
    for (const entry of directory.entries ?? []) {
      const pathForEntry = entryPath(path, entry);
      const ownMatch = !needle || String(entry?.name ?? "").toLowerCase().includes(needle);
      let descendants = [];
      let descendantMatches = 0;
      let descendantsExpanded = false;

      if (entry?.type === "directory") {
        const loaded = Boolean(directories?.[pathForEntry]);
        const expanded = Boolean(expandedPaths?.[pathForEntry]);
        const shouldVisit = Boolean(forcedExpansion || expanded || (needle && loaded));

        if (shouldVisit && childDepth < MAX_TREE_DEPTH) {
          if (loaded) {
            const childResult = visitDirectory(
              pathForEntry,
              childDepth + 1,
              forcedExpansion || Boolean(needle),
            );
            descendants = childResult.rows;
            descendantMatches = childResult.matches;
            if (!needle && descendants.length === 0) {
              descendants = [{
                kind: "placeholder",
                state: "empty",
                path: pathForEntry,
                depth: childDepth + 1,
              }];
            }
          } else {
            const placeholder = placeholderFor(
              pathForEntry,
              childDepth + 1,
              loadingPaths,
              directoryErrors,
            );
            if (placeholder) descendants = [placeholder];
          }
        }
        descendantsExpanded = expanded || (Boolean(needle) && descendants.length > 0);
      }

      if (!ownMatch && descendantMatches === 0) continue;
      rows.push({
        kind: "entry",
        path: pathForEntry,
        depth: childDepth,
        entry,
        expanded: entry?.type === "directory" ? descendantsExpanded : false,
        loaded: entry?.type === "directory" && Boolean(directories?.[pathForEntry]),
      });
      rows.push(...descendants);
      if (ownMatch) matches += 1;
      matches += descendantMatches;
    }
    return { rows, matches };
  };

  if (!directories?.[root]) {
    return { rows: [], matches: 0 };
  }
  return visitDirectory(root, 1);
}

export const TREE_STATE_LIMITS = Object.freeze({
  maxDepth: MAX_TREE_DEPTH,
});
