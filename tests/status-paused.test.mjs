import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/server/index.js";

// File a sé: lo stato del servizio resta in cache 10 secondi nel modulo, qui parte pulito.
const context = { waitUntil() {}, passThroughOnException() {} };
const env = { ASSETS: { fetch: async () => new Response("Missing", { status: 404 }) } };

test("an AI that is off or private is only unavailable, with no clue about why", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ status: "paused" }, { status: 503 });
  try {
    const response = await worker.fetch(new Request("https://nexusnxs.com/api/status"), env, context);
    const body = await response.json();
    assert.equal(body.online, false);
    assert.deepEqual(Object.keys(body).sort(), ["checkedAt", "online"]);
    const page = await (await worker.fetch(new Request("https://nexusnxs.com/status", { headers: { accept: "text/html" } }), env, context)).text();
    assert.match(page, /Non disponibile/);
    const words = page.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(words, /in pausa|spent[ao]|server|\d ms/i);
  } finally { globalThis.fetch = originalFetch; }
});
