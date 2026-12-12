import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

const origin = "http://127.0.0.1:41797";
// A cold local Workers runtime on Windows sometimes needs more than a minute to
// come up. Only the start-up is retried; every assertion below runs once.
const STARTUP_DEADLINE_MS = 90_000;
const STARTUP_ATTEMPTS = 2;

function startRuntime() {
  const child = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--config", "dist/server/wrangler.json", "--local", "--ip", "127.0.0.1", "--port", "41797"], {
    cwd: new URL("..", import.meta.url), windowsHide: true,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => process.stdout.write(chunk));
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  return child;
}

async function stopRuntime(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await once(child, "exit");
}

async function waitForReady(child) {
  const deadline = Date.now() + STARTUP_DEADLINE_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return { error: `Worker runtime exited ${child.exitCode}` };
    try {
      const response = await fetch(origin, { signal: AbortSignal.timeout(2_000) });
      if (response.status === 200) return { response };
    } catch { /* Runtime may still be starting. */ }
    await new Promise((done) => setTimeout(done, 250));
  }
  return { error: `Worker runtime not ready within ${STARTUP_DEADLINE_MS / 1000} s` };
}

let child;
let response;
for (let attempt = 1; attempt <= STARTUP_ATTEMPTS && !response; attempt += 1) {
  child = startRuntime();
  const ready = await waitForReady(child);
  if (ready.response) { response = ready.response; break; }
  await stopRuntime(child);
  if (attempt === STARTUP_ATTEMPTS) throw new Error(ready.error);
  console.warn(`${ready.error}; restarting the local runtime once.`);
}

try {
  assert.equal(response.status, 200, "Actual Workers runtime must serve SSR");
  const html = await response.text();
  assert.match(html, /hero-product-name/);
  const data = JSON.parse(/id="nexus-site-state"[^>]*>([\s\S]*?)<\/script>/.exec(html)[1]);
  assert.ok(response.headers.get("content-security-policy").includes(`'nonce-${data.nonce}'`));
  for (const asset of [data.assets.script, ...data.assets.styles, "/nexus-icon.png"]) {
    const result = await fetch(origin + asset, { signal: AbortSignal.timeout(15_000) });
    assert.equal(result.status, 200, asset);
    assert.ok((await result.arrayBuffer()).byteLength > 0);
    assert.ok(result.headers.get("content-security-policy"), "Assets pass through the securing Worker");
  }
  const disclosure = await fetch(`${origin}/.well-known/security.txt`, { signal: AbortSignal.timeout(15_000) });
  assert.equal(disclosure.status, 200);
  assert.match(await disclosure.text(), /security@nexusnxs.com/);
  const unknown = await fetch(`${origin}/not-a-page`, { signal: AbortSignal.timeout(15_000) });
  assert.equal(unknown.status, 404);
  assert.match(await unknown.text(), /Pagina non trovata/);
  console.log("Actual local Cloudflare Workers SSR, assets, nonce, security route and 404: PASS");
} finally {
  await stopRuntime(child);
}
