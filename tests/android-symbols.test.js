const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateManifest, render } = require('../scripts/generate-android-symbols');
const root = path.resolve(__dirname, '..');
const manifest = require('../config/android-symbols.json');

function controlSymbols() {
  const control = fs.readFileSync(path.join(root, 'android/NexusConsole/app/src/main/java/local/nexus/console/ui/NexusGlyphDrawable.java'), 'utf8');
  const mapping = control.split('private String symbolName(String value) {')[1].split('@Override public void draw')[0];
  return new Set([...mapping.matchAll(/return "([A-Za-z]+)"/g)].map(([, name]) => name));
}

test('Control icons are generated from the pinned offline symbol catalog', () => {
  assert.doesNotThrow(() => validateManifest(manifest));
  for (const [file, content] of render(manifest)) assert.equal(fs.readFileSync(file, 'utf8'), content);
  for (const name of controlSymbols()) assert.ok(manifest.icons[name], `Unknown Control symbol ${name}`);
});

test('the symbol catalog carries only vectors that Control draws', () => {
  const used = controlSymbols();
  const unused = Object.keys(manifest.icons).filter((name) => !used.has(name));
  assert.deepEqual(unused, [], `Unused symbols in config/android-symbols.json: ${unused.join(', ')}`);
});

test('tampered symbol paths, unpinned origins and invalid vector syntax fail offline verification', () => {
  for (const mutate of [m => { m.revision = 'master'; }, m => { m.source = 'https://evil.invalid'; },
    m => { m.icons.Power.path += 'M0 0'; }, m => { m.icons.Power.path = '<script/>'; }]) {
    const value = structuredClone(manifest); mutate(value); assert.throws(() => validateManifest(value));
  }
});
