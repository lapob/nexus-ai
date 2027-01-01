import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/server/index.js";

// File a sé: lo stato del servizio resta in cache 10 secondi nel modulo, qui parte pulito.
const context = { waitUntil() {}, passThroughOnException() {} };
const env = { ASSETS: { fetch: async () => new Response("Missing", { status: 404 }) } };

test("AI paused from Control reads as paused, not as an outage", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ status: "paused" }, { status: 503 });
  try {
    const response = await worker.fetch(new Request("https://nexusnxs.com/api/status"), env, context);
    const body = await response.json();
    assert.equal(body.online, false);
    assert.equal(body.paused, true);
    const page = await (await worker.fetch(new Request("https://nexusnxs.com/status", { headers: { accept: "text/html" } }), env, context)).text();
    assert.match(page, /Non disponibile/);
    assert.match(page, /Raggiungibile/, "the public tunnel still answers while only the AI engine is off");
  } finally { globalThis.fetch = originalFetch; }
});
