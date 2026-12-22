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
  assert.equal(isSlowWindow([...Array(55).fill(16.7), 2_000, 900, 700, 3_000, 5_000]), false);
  assert.equal(pickPerformance('auto', { cores: 8, memory: 8, struggling: true }).lite, true);
  assert.equal(pickPerformance('max', { struggling: true }).lite, false);
});
