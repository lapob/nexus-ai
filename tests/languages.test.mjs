import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { pickLanguage } from "../i18n/pick.ts";

const known = (await readdir(new URL("../i18n/lang/", import.meta.url))).map((name) => name.replace(/\.json$/, ""));
const words = async (code) => JSON.parse(await readFile(new URL(`../i18n/lang/${code}.json`, import.meta.url), "utf8"));
const holes = (text) => (text.match(/\{\d\}/g) ?? []).sort().join();
const { default: worker } = await import("../dist/server/index.js");
const files = { fetch: async (request) => {
  const body = await readFile(new URL(`../dist/client${new URL(request.url).pathname}`, import.meta.url)).catch(() => null);
  return new Response(body, { status: body ? 200 : 404 });
} };
const page = (path, asked) => worker.fetch(new Request(`http://localhost${path}`, { headers: { accept: "text/html", ...(asked ? { "accept-language": asked } : {}) } }), { ASSETS: files }, { waitUntil() {} });

test("picks the device language, its closest relative, or English", () => {
  const some = ["en", "de", "pt-BR", "pt", "nb", "zh", "zh-Hant"];
  for (const [asked, expected] of [["de-AT,de;q=0.9,en;q=0.8", "de"], ["pt-BR", "pt-BR"], ["pt-PT", "pt"], ["no", "nb"], ["zh-TW", "zh-Hant"], ["zh-Hant-HK", "zh-Hant"], ["zh-CN", "zh"], ["it-CH", "it"], ["tlh", "en"], ["en;q=0.1,de", "de"], [null, "it"], ["<script>", "it"]]) assert.equal(pickLanguage(asked, some), expected, String(asked));
});

test("every dictionary follows the English one and keeps its values", async () => {
  const { legal, ...english } = await words("en");
  for (const code of known.filter((name) => name !== "en")) for (const [source, text] of Object.entries(await words(code))) {
    assert.ok(source in english, `${code}: ${source}`);
    assert.equal(holes(text), holes(source), `${code}: ${source}`);
  }
  for (const [source, text] of Object.entries({ ...english, ...legal })) assert.equal(holes(text), holes(source), source);
});

test("no Italian is left on the English pages", async () => {
  const italian = /\b(il|gli|della|delle|degli|dei|con|che|sono|anche|nella|questo|questa|tuo|una|senza|alla)\b|[àèìòù]/i;
  for (const path of ["/", "/desktop", "/downloads", "/security", "/status", "/privacy", "/terms", "/novita", "/maintenance", "/nowhere"]) {
    const answer = await page(path, "en-GB,en;q=0.9"), html = await answer.text();
    assert.match(html, /<html lang="en">/);
    assert.equal(answer.headers.get("vary"), "Accept-Language");
    const visible = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "");
    const texts = [...visible.matchAll(/>([^<]+)</g), ...visible.matchAll(/(?:aria-label|title|alt|placeholder|content)="([^"]+)"/g)].map((found) => found[1]);
    assert.deepEqual(texts.filter((text) => italian.test(text)), [], path);
  }
});

test("two visits at once never mix their languages", async () => {
  const [english, italian] = await Promise.all([page("/", "en"), page("/", "it")].map(async (answer) => (await answer).text()));
  assert.match(english, /The open source AI assistant/);
  assert.match(italian, /L’assistente AI open source/);
});
