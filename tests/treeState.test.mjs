import assert from "node:assert/strict";
import test from "node:test";
import { buildTreeRows } from "../src/services/treeState.js";

const directories = {
  ".": {
    entries: [
      { name: "assets", type: "directory", size: 0 },
      { name: "README.md", type: "file", size: 20 },
    ],
  },
  assets: {
    entries: [
      { name: "images", type: "directory", size: 0 },
      { name: "logo.png", type: "file", size: 100 },
    ],
  },
  "assets/images": {
    entries: [
      { name: "hero.png", type: "file", size: 200 },
    ],
  },
};

test("keeps folder children inline and collapsed until their parent is expanded", () => {
  const collapsed = buildTreeRows({
    rootPath: ".",
    directories,
    expandedPaths: { ".": true },
  });
  assert.deepEqual(
    collapsed.rows.map((row) => [row.kind, row.path, row.depth]),
    [
      ["entry", "assets", 1],
      ["entry", "README.md", 1],
    ],
  );
  assert.equal(collapsed.rows[0].expanded, false);

  const expanded = buildTreeRows({
    rootPath: ".",
    directories,
    expandedPaths: { ".": true, assets: true, "assets/images": true },
  });
  assert.deepEqual(
    expanded.rows.map((row) => [row.kind, row.path, row.depth]),
    [
      ["entry", "assets", 1],
      ["entry", "assets/images", 2],
      ["entry", "assets/images/hero.png", 3],
      ["entry", "assets/logo.png", 2],
      ["entry", "README.md", 1],
    ],
  );
});

test("filter reveals matching loaded descendants while keeping their ancestors", () => {
  const filtered = buildTreeRows({
    rootPath: ".",
    directories,
    expandedPaths: { ".": true },
    filter: "hero",
  });
  assert.deepEqual(
    filtered.rows.map((row) => row.path),
    ["assets", "assets/images", "assets/images/hero.png"],
  );
  assert.equal(filtered.matches, 1);
  assert.equal(filtered.rows[0].expanded, true);
  assert.equal(filtered.rows[1].expanded, true);

  const emptyDirectory = buildTreeRows({
    rootPath: ".",
    directories: {
      ".": { entries: [{ name: "empty", type: "directory" }] },
      empty: { entries: [] },
    },
    expandedPaths: { ".": true },
    filter: "empty",
  });
  assert.deepEqual(emptyDirectory.rows.map((row) => row.path), ["empty"]);
  assert.equal(emptyDirectory.rows[0].expanded, false);
});

test("shows loading, error, and empty placeholders under expanded folders", () => {
  const loading = buildTreeRows({
    rootPath: ".",
    directories: { ".": { entries: [{ name: "logs", type: "directory" }] } },
    expandedPaths: { ".": true, logs: true },
    loadingPaths: { logs: true },
  });
  assert.deepEqual(loading.rows[1], {
    kind: "placeholder",
    state: "loading",
    path: "logs",
    depth: 2,
  });

  const error = buildTreeRows({
    rootPath: ".",
    directories: { ".": { entries: [{ name: "logs", type: "directory" }] } },
    expandedPaths: { ".": true, logs: true },
    directoryErrors: { logs: "permission denied" },
  });
  assert.equal(error.rows[1].state, "error");
  assert.equal(error.rows[1].message, "permission denied");

  const empty = buildTreeRows({
    rootPath: ".",
    directories: {
      ".": { entries: [{ name: "empty", type: "directory" }] },
      empty: { entries: [] },
    },
    expandedPaths: { ".": true, empty: true },
  });
  assert.equal(empty.rows[1].state, "empty");
});
