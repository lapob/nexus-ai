/**
 * @module tests/web-appearance
 * @description Aspetto scelto sul dispositivo: valori convalidati campo per campo, archivio rotto innocuo, attributi su <html>.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../web/src/appearance.ts');
const store = (value) => ({ getItem: () => value });

test('legge l’aspetto salvato e scarta valori sconosciuti o archivio rotto', async () => {
  const { readAppearance, DEFAULT_APPEARANCE } = await load();
  assert.deepEqual(readAppearance(store(null)), DEFAULT_APPEARANCE);
  assert.deepEqual(readAppearance(store('{rotto')), DEFAULT_APPEARANCE);
  assert.deepEqual(readAppearance(store(JSON.stringify({ accent: 'violet', motion: 'reduced', text: 'enorme', density: 'compact', extra: 1 }))),
    { accent: 'violet', motion: 'reduced', text: 'normal', density: 'compact', companion: 'on', power: 'auto' });
  assert.equal(readAppearance(store(JSON.stringify({ companion: 'off' }))).companion, 'off');
  assert.equal(readAppearance(store(JSON.stringify({ companion: 'forse' }))).companion, 'on');
  assert.deepEqual(readAppearance({ getItem: () => { throw new Error('bloccato'); } }), DEFAULT_APPEARANCE);
});

test('tema stagionale: stagione e feste dalla data, accento effettivo e attributo dedicato', async () => {
  const { seasonOf, effectiveAccent, applyAppearance } = await load();
  const at = (month, day) => new Date(2026, month - 1, day, 12);
  assert.deepEqual(seasonOf(at(1, 3)), { accent: 'cyan', name: 'Inverno', festive: true });
  assert.deepEqual(seasonOf(at(1, 7)), { accent: 'cyan', name: 'Inverno', festive: false });
  assert.equal(seasonOf(at(3, 20)).accent, 'aurora');
  assert.equal(seasonOf(at(6, 21)).accent, 'solar');
  assert.equal(seasonOf(at(9, 23)).accent, 'violet');
  assert.deepEqual(seasonOf(at(12, 20)), { accent: 'violet', name: 'Autunno', festive: true });
  assert.equal(seasonOf(at(12, 21)).accent, 'cyan');
  assert.equal(effectiveAccent({ accent: 'season' }, at(7, 1)), 'solar');
  assert.equal(effectiveAccent({ accent: 'violet' }, at(7, 1)), 'violet');
  const root = { dataset: {} };
  applyAppearance({ accent: 'season', motion: 'auto', text: 'normal', density: 'comfortable', companion: 'on', power: 'auto' }, root, at(12, 25));
  assert.equal(root.dataset.accent, 'cyan');
  assert.equal(root.dataset.season, 'festive');
  applyAppearance({ accent: 'solar', motion: 'auto', text: 'normal', density: 'comfortable', companion: 'on', power: 'auto' }, root);
  assert.equal(root.dataset.season, undefined, 'tornando a un accento fisso l’attributo sparisce');
});

test('applica l’aspetto come attributi della radice', async () => {
  const { applyAppearance, motionReduced } = await load();
  const root = { dataset: {} };
  applyAppearance({ accent: 'solar', motion: 'full', text: 'large', density: 'comfortable', companion: 'on', power: 'saver' }, root);
  assert.deepEqual({ ...root.dataset }, { accent: 'solar', motion: 'full', text: 'large', density: 'comfortable', power: 'saver' });
  assert.equal(motionReduced({ accent: 'cyan', motion: 'reduced', text: 'normal', density: 'comfortable' }), true);
  assert.equal(motionReduced({ accent: 'cyan', motion: 'full', text: 'normal', density: 'comfortable' }), false);
});
