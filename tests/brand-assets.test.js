const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pngDimensions, sha256 } = require('../scripts/sync-brand-assets');

const root = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config', 'brand-assets.json'), 'utf8'));

test('canonical public icon has the declared dimensions', () => {
  const canonical = fs.readFileSync(path.resolve(root, config.canonical));
  assert.deepEqual(pngDimensions(canonical), { width: 1024, height: 1024 });
});

for (const [source, relative] of [...config.exactCopies.map((copy) => [config.canonical, copy]), ...config.fullBleedCopies.map((copy) => [config.fullBleed, copy])]) {
  const destination = path.resolve(root, relative);
  const external = path.relative(root, destination).startsWith(`..${path.sep}`);
  const externalRoot = path.resolve(root, '..', relative.split('/')[1]);
  test(`public brand copy matches its source: ${relative}`, {
    skip: external && !fs.existsSync(externalRoot) ? 'Separate website checkout is not present; brand:check remains required for workstation releases.' : false,
  }, () => {
    const expected = sha256(fs.readFileSync(path.resolve(root, source)));
    assert.equal(sha256(fs.readFileSync(path.resolve(root, relative))), expected, relative);
  });
}

test('il marchio è il nucleo coi suoi due bracci, uguale su Android e altrove', async () => {
  const { brandShapes, outline } = await import('../scripts/generate-brand.mjs');
  const { arms: [one, two], core } = brandShapes();
  const far = ([x, y]) => Math.hypot(x, y);
  assert.ok([...one, ...two].every((point) => far(point) > core + 0.05), 'il nucleo resta staccato dai bracci');
  assert.ok(one.every(([x, y], i) => two[i][0] === -x && two[i][1] === -y), 'girato di mezzo giro è lo stesso segno');
  const drawable = (name) => fs.readFileSync(path.join(root, 'android/shared-console/src/main/res/drawable', name), 'utf8');
  // Sull'icona il segno sta comodo in ogni forma: i telefoni garantiscono solo il cerchio centrale di 66 su 108.
  const launcher = [...drawable('ic_control_foreground.xml').matchAll(/pathData="(M[^"a]+)"/g)].map((match) => match[1]).join('');
  const reach = [...launcher.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(([, x, y]) => Math.hypot(x - 54, y - 54));
  assert.ok(reach.length > 100 && Math.max(...reach) < 27.5, 'il segno resta lontano dalla cornice');
  const [arm] = brandShapes({ core: 0.235, gap: 0.36, wide: 0.205 }).arms;
  assert.ok(drawable('ic_control_monochrome.xml').includes(outline(arm, 12, 12, 9.2)), 'esegui node scripts/generate-brand.mjs');
});

test('platform variants exist at their declared dimensions', () => {
  for (const variant of config.platformVariants) {
    const candidate = path.resolve(root, variant.path);
    assert.equal(fs.existsSync(candidate), true, variant.path);
    if (variant.width || variant.height) {
      assert.deepEqual(pngDimensions(fs.readFileSync(candidate)), {
        width: variant.width,
        height: variant.height
      });
    }
  }
});
