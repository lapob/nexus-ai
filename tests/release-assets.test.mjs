import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bridgeBuild, carryAssets, keepBuild, promoteKept } from "../scripts/release-assets.mjs";

async function build(root, name, files) {
  for (const [path, text] of Object.entries({ "server/wrangler.json": "{}", "server/index.js": name, ...files })) {
    await mkdir(join(root, name, path, ".."), { recursive: true });
    await writeFile(join(root, name, path), text);
  }
  return join(root, name);
}

test("a release never leaves an old or new page without its files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "nxs-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const live = await build(root, "live", { "client/assets/entry-old.js": "old", "client/assets/shared-1.js": "same", "client/ai-assets/index-old.js": "old", "client/sw.js": "sw-old" });
  const next = await build(root, "next", { "client/assets/entry-new.js": "new", "client/assets/shared-1.js": "same", "client/ai-assets/index-new.js": "new", "client/sw.js": "sw-new" });
  const kept = join(root, "kept"), bridge = join(root, "bridge");
  await keepBuild(next, kept);

  // First step: the live code, unchanged, already answers for the files about to arrive.
  assert.deepEqual(await bridgeBuild(live, next, bridge), ["/ai-assets/index-new.js", "/assets/entry-new.js"]);
  assert.equal(await readFile(join(bridge, "server/index.js"), "utf8"), "live");
  assert.equal(await readFile(join(bridge, "client/sw.js"), "utf8"), "sw-old");

  // Second step: the new code still answers for the previous files, and never replaces one of its own.
  assert.deepEqual(await carryAssets(live, next), ["/ai-assets/index-old.js", "/assets/entry-old.js"]);
  assert.equal(await readFile(join(next, "client/sw.js"), "utf8"), "sw-new");

  // Only one previous version travels along: the kept copy is taken before inheriting.
  await promoteKept(kept, live);
  assert.deepEqual(await readdir(join(live, "client/assets")), ["entry-new.js", "shared-1.js"]);
});

test("without a kept build, or without new files, there is nothing to bridge", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "nxs-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const live = await build(root, "live", { "client/assets/a-1.js": "a" });
  assert.equal(await bridgeBuild(join(root, "missing"), live, join(root, "bridge")), null);
  assert.equal(await bridgeBuild(live, live, join(root, "bridge")), null);
});