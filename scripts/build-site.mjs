import { build } from "vite";
import { createHash } from "node:crypto";
import { readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { SITE_UPDATES } from "../app/lib/site-updates.ts";

const latest = { __NEXUS_LATEST_UPDATES__: JSON.stringify(SITE_UPDATES.slice(0, 2)) };

await build({ define: latest, build: { outDir: "dist/client", manifest: true, rolldownOptions: { input: "app/entry-client.tsx", output: { codeSplitting: { groups: [{ name: "shared", minShareCount: 2, test: (id) => !id.includes("site-updates") }] } } } } });
const manifest = JSON.parse(await readFile("dist/client/.vite/manifest.json", "utf8"));
const entry = manifest["app/entry-client.tsx"];
if (!entry?.isEntry || !entry.file) throw new Error("Missing site client entry");
const styles = new Set();
const visited = new Set();
function collect(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  for (const imported of chunk.imports ?? []) collect(imported);
  for (const css of chunk.css ?? []) styles.add(`/${css}`);
}
collect("app/entry-client.tsx");
// Per ogni pagina tutti i pezzi oltre all'avvio: il server li annuncia prima che servano.
function chunksOf(key, found = new Set()) {
  if (key === "app/entry-client.tsx" || found.has(key)) return found;
  found.add(key);
  for (const imported of manifest[key].imports ?? []) chunksOf(imported, found);
  return found;
}
// Un file per lingua, con l’inglese sotto: dove manca una parola si legge quella.
const dictionary = async (code) => JSON.parse(await readFile(`i18n/lang/${code}.json`, "utf8"));
const { legal, ...english } = await dictionary("en");
const languages = {};
for (const name of (await readdir("i18n/lang")).sort()) {
  const code = name.replace(/\.json$/, "");
  const text = JSON.stringify({ ...english, ...legal, ...(code === "en" ? {} : await dictionary(code)) });
  const file = `assets/lang-${code}-${createHash("sha256").update(text).digest("hex").slice(0, 8)}.json`;
  await writeFile(`dist/client/${file}`, text);
  languages[code] = `/${file}`;
}
const common = (entry.imports ?? []).flatMap((key) => [...chunksOf(key)]);
const files = (keys) => [...new Set(keys)].map((key) => `/${manifest[key].file}`);
const pages = {};
for (const key of entry.dynamicImports ?? []) {
  const page = /^app\/(?:(.+)\/)?page\.tsx$/.exec(key);
  if (page) pages[`/${page[1] ?? ""}`] = files([...common, ...chunksOf(key)]);
}
if (Object.keys(pages).length !== 9) throw new Error("Missing site page chunks");
await unlink("dist/client/.vite/manifest.json");
await build({
  publicDir: false,
  define: { ...latest, __NEXUS_SITE_ASSETS__: JSON.stringify({ script: `/${entry.file}`, styles: [...styles], pages, common: files(common), languages }) },
  ssr: { target: "webworker", noExternal: true },
  build: { ssr: "worker/index.ts", outDir: "dist/server", rollupOptions: { output: { entryFileNames: "index.js" } } },
});
const config = JSON.parse(await readFile("wrangler.jsonc", "utf8"));
delete config.$schema;
config.main = "index.js";
config.assets = { ...config.assets, directory: "../client", run_worker_first: true };
await writeFile("dist/server/wrangler.json", `${JSON.stringify(config, null, 2)}\n`);
