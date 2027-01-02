import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const json = async (file) => JSON.parse(await readFile(new URL(`../app/data/${file}`, import.meta.url), "utf8"));

test("le foto dell'app sono della versione pubblicata", async () => {
  const [photos, release] = await Promise.all([json("product-photos.json"), json("public-release.json")]);
  assert.equal(photos.version, release.windows.version, "foto di un'altra versione: eseguire npm run photos dopo release:sync");
});

test("ogni foto pubblicata è usata e ha le dimensioni dichiarate", async () => {
  const photos = await json("product-photos.json");
  const component = await readFile(new URL("../app/components/ProductPhoto.tsx", import.meta.url), "utf8");
  const folder = new URL("../public/products/", import.meta.url), files = await readdir(folder);
  assert.deepEqual(files.sort(), ["code", "conversation", "home", "search"].flatMap((view) => [`desktop-${view}-en.webp`, `desktop-${view}.webp`]));
  for (const file of files) {
    assert.ok(component.includes(`${file.slice(8, -5).replace(/-en$/, "")}: "`), file);
    const bytes = await readFile(new URL(file, folder));
    // WebP esteso (VP8X): larghezza e altezza, meno uno, dal byte 24. Le foto sono scattate a doppia densità.
    assert.equal(bytes.toString("latin1", 12, 16), "VP8X", file);
    assert.equal(bytes.readUIntLE(24, 3) + 1, photos.width * 2, file);
    assert.equal(bytes.readUIntLE(27, 3) + 1, photos.height * 2, file);
  }
});

test("the mark on every page is the clean one, never the older starry drawing", async () => {
  const { default: sharp } = await import("sharp");
  const pixels = await sharp("public/nexus-mark.webp").ensureAlpha().raw().toBuffer();
  let full = 0, soft = 0;
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at] > 250) full += 1; else if (pixels[at] > 0) soft += 1;
  assert.ok(full > 0 && soft / full < 0.3, `${soft} soft pixels against ${full}`);
});
