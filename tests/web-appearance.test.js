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

test('applica l’aspetto come attributi della radice', async () => {
  const { applyAppearance, motionReduced } = await load();
  const root = { dataset: {} };
  applyAppearance({ accent: 'solar', motion: 'full', text: 'large', density: 'comfortable', companion: 'on', power: 'saver' }, root);
  assert.deepEqual({ ...root.dataset }, { accent: 'solar', motion: 'full', text: 'large', density: 'comfortable', power: 'saver' });
  assert.equal(motionReduced({ accent: 'cyan', motion: 'reduced', text: 'normal', density: 'comfortable' }), true);
  assert.equal(motionReduced({ accent: 'cyan', motion: 'full', text: 'normal', density: 'comfortable' }), false);
});
