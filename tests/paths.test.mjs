import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeRemotePath,
  parentRemotePath,
  resolveRemoteDirectoryInput,
} from "../src/services/paths.js";

test("resolves home, absolute, and root-relative directory input", () => {
  assert.equal(resolveRemoteDirectoryInput("~", "/srv/app"), ".");
  assert.equal(resolveRemoteDirectoryInput("~/projects//demo", "/srv/app"), "projects/demo");
  assert.equal(resolveRemoteDirectoryInput("/srv/a/../b", "projects/a"), "/srv/b");
  assert.equal(resolveRemoteDirectoryInput("src", "projects/a"), "projects/a/src");
  assert.equal(resolveRemoteDirectoryInput("../b", "projects/a"), "projects/b");
  assert.equal(resolveRemoteDirectoryInput("..\\shared", "projects/a"), "projects/shared");
  assert.equal(resolveRemoteDirectoryInput(".", "projects/a"), "projects/a");
  assert.equal(resolveRemoteDirectoryInput("~user", "projects/a"), "projects/a/~user");
  assert.equal(normalizeRemotePath(""), ".");
});

test("keeps repeated parent components when moving above the remote home", () => {
  assert.equal(parentRemotePath(".."), "../..");
  assert.equal(parentRemotePath("../.."), "../../..");
  assert.equal(parentRemotePath("../../project"), "../..");
  assert.equal(parentRemotePath("."), ".");
  assert.equal(parentRemotePath("/"), "/");
});

test("rejects empty, control-character, and oversized directory input", () => {
  assert.throws(() => resolveRemoteDirectoryInput("   ", "."), /请输入远程目录/u);
  assert.throws(() => resolveRemoteDirectoryInput("bad\0path", "."), /控制字符/u);
  assert.throws(
    () => resolveRemoteDirectoryInput(`/${"a".repeat(4096)}`, "."),
    /4096 字节/u,
  );
});
