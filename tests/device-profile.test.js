const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = () => import('../web/src/device-profile.ts');

test('profilo prestazioni: la scelta dell’utente vince, «auto» legge processore, memoria, risparmio dati e batteria', async () => {
  const { pickPerformance } = await load();
  const strong = { cores: 16, memory: 8, saveData: false, battery: { charging: true, level: 0.1 } };
  assert.deepEqual(pickPerformance('max', { cores: 2, memory: 1, saveData: true }), { lite: false, reason: 'scelta' });
  assert.deepEqual(pickPerformance('saver', strong), { lite: true, reason: 'scelta' });
  assert.deepEqual(pickPerformance('auto', strong), { lite: false, reason: 'auto' });
  assert.equal(pickPerformance('auto', { ...strong, cores: 4 }).reason, 'processore');
  assert.equal(pickPerformance('auto', { ...strong, memory: 4 }).reason, 'memoria');
  assert.equal(pickPerformance('auto', { ...strong, saveData: true }).reason, 'risparmio-dati');
  assert.equal(pickPerformance('auto', { ...strong, battery: { charging: false, level: 0.15 } }).reason, 'batteria');
  assert.equal(pickPerformance('auto', { ...strong, battery: { charging: false, level: 0.5 } }).lite, false);
  // Indizi assenti (browser che non li espongono): profilo pieno.
  assert.deepEqual(pickPerformance(undefined, {}), { lite: false, reason: 'auto' });
});

test('installer: immagini NSIS presenti e BMP 24 bit, lingue Chromium ridotte a italiano e inglese', () => {
  const root = path.join(__dirname, '..');
  const build = require('../package.json').build;
  assert.deepEqual(build.electronLanguages, ['it', 'en-US']);
  for (const [key, width, height] of [['installerSidebar', 164, 314], ['installerHeader', 150, 57]]) {
    const file = fs.readFileSync(path.join(root, build.nsis[key]));
    assert.equal(file.toString('latin1', 0, 2), 'BM', key);
    assert.equal(file.readInt32LE(18), width, key);
    assert.equal(file.readInt32LE(22), height, key);
    assert.equal(file.readUInt16LE(28), 24, `${key} a 24 bit`);
  }
});

test('la fluidità misurata alleggerisce solo in Auto e ignora le pause', async () => {
  const { isSlowWindow, pickPerformance } = await load();
  assert.equal(isSlowWindow(Array(60).fill(8)), false);
  assert.equal(isSlowWindow(Array(60).fill(16.7)), false);
  assert.equal(isSlowWindow(Array(60).fill(40)), true);
  assert.equal(isSlowWindow(Array(60).fill(33.3)), true, '30 al secondo non sono fluidi');
  assert.equal(isSlowWindow(Array.from({ length: 60 }, (_, i) => i % 2 ? 8.3 : 16.7)), true, 'uno schermo a 120 Hz che ne perde uno su due');
  assert.equal(isSlowWindow([...Array(55).fill(16.7), 2_000, 900, 700, 3_000, 5_000]), false);
  assert.equal(pickPerformance('auto', { cores: 8, memory: 8, struggling: true }).lite, true);
  assert.equal(pickPerformance('max', { struggling: true }).lite, false);
});

test('il nucleo tiene alti i fotogrammi: cala la densità fino a un limite, il ritmo solo per ultimo, poi risale', async () => {
  const { adaptQuality, QUALITY_FLOOR } = await import('../web/src/adaptive-quality.ts');
  let state = { quality: 1, throttle: false };
  state = adaptQuality(state, 22, 16.7);
  assert.deepEqual(state, { quality: 0.8, throttle: false });
  for (let step = 0; step < 10; step += 1) state = adaptQuality(state, 22, 16.7);
  assert.deepEqual(state, { quality: QUALITY_FLOOR, throttle: false }, 'mai sotto il limite, ritmo pieno');
  state = adaptQuality(state, 34, 33);
  assert.deepEqual(state, { quality: QUALITY_FLOOR, throttle: true });
  state = adaptQuality(state, 16.7, 16.7);
  assert.equal(state.throttle, false);
  for (let step = 0; step < 12; step += 1) state = adaptQuality(state, 16.7, 16.7);
  assert.equal(state.quality, 1);
  assert.equal(adaptQuality({ quality: 1, throttle: false }, 8.4, 8.3).quality, 1);
});
