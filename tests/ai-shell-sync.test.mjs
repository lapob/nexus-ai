import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

// The edge serves its own copy of the AI app while the PC is offline. It must be the exact build the PC serves
// online, so the interface is identical in both states (offline only disables what needs the server).
const require = createRequire(import.meta.url);
const sourceRoot = fileURLToPath(new URL("../../.AI/", import.meta.url));

test("the offline edge copy of the AI app is the same build the PC serves online", async (t) => {
  try { await access(new URL("../../.AI/web-dist/index.html", import.meta.url)); }
  catch { t.skip("AI source tree not available (CI): checked on the workstation before every release"); return; }
  const { PUBLIC_AI_HTML, PUBLIC_AI_BUILT } = require(`${sourceRoot}src/remote/remote-session-gateway.js`);
  assert.equal(PUBLIC_AI_BUILT, true, "build the AI web app first (npm run build:web in .AI)");
  const shell = await readFile(new URL("../worker/public-ai-shell.ts", import.meta.url), "utf8");
  const edgeHtml = JSON.parse(/export const publicAiShell = (".*");\n/.exec(shell)?.[1] ?? '""');
  assert.equal(edgeHtml, PUBLIC_AI_HTML, "offline shell differs from the PC build: run node scripts/sync-ai-shell.mjs");
  const [edgeAssets, webAssets] = await Promise.all([
    readdir(new URL("../public/ai-assets/", import.meta.url)),
    readdir(new URL("../../.AI/web-dist/assets/", import.meta.url)),
  ]);
  const shipped = (name) => /^[A-Za-z0-9._-]+\.(?:js|css|woff2|png)$/.test(name);
  assert.deepEqual(edgeAssets.filter(shipped).sort(), webAssets.filter(shipped).sort(), "edge assets must be exactly the PC build");
});
