/**
 * @module tests/icon-motion
 * @description Icone vive senza scatti: ogni gesto muove tratti che esistono, resta contenuto e torna alla posa di riposo.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const source = (name) => path.join(__dirname, '..', 'web', 'src', name);
const load = (name) => import(pathToFileURL(source(name)).href);

test('ogni gesto riguarda un’icona e un tratto reali', async () => {
  const { ICON_GESTURES } = await load('icon-gestures.ts');
  const { ICON_PATHS } = await load('icon-paths.ts');
  for (const [name, gestures] of Object.entries(ICON_GESTURES)) {
    assert.ok(ICON_PATHS[name], `icona inesistente: ${name}`);
    const count = ICON_PATHS[name].split(/(?=M)/).length;
    for (const [part] of gestures) if (part !== 'all') for (const index of part) assert.ok(index < count, `${name}: manca il tratto ${index}`);
  }
});

test('ogni gesto torna a riposo, resta nel controllo e dura poco', async () => {
  const { ICON_GESTURES, DEFAULT_GESTURE, framesFor } = await load('icon-gestures.ts');
  for (const [name, gestures] of [...Object.entries(ICON_GESTURES), ['predefinita', DEFAULT_GESTURE]]) for (const [, poses, duration = 600, delay = 0] of gestures) {
    const frames = framesFor(poses);
    assert.equal(frames[0].transform, 'none');
    const last = frames.at(-1).transform;
    assert.ok(last === 'none' || /^rotate\(-?(90|360)deg\)$/u.test(last), `${name}: finisce su ${last}`);
    if (/90deg/u.test(last)) assert.ok(['plus', 'close'].includes(name), `${name}: un quarto di giro la lascia storta`);
    assert.ok(duration + delay <= 1_300, `${name}: troppo lunga`);
    for (const [, value] of poses.join(' ').matchAll(/(-?[\d.]+)px/gu)) assert.ok(Math.abs(value) <= 3.5, `${name}: spostamento ${value}`);
  }
});

test('il tratto non viene ricalcolato mentre l’icona si muove', () => {
  assert.doesNotMatch(fs.readFileSync(source('Icon.tsx'), 'utf8'), /vectorEffect=/u);
  assert.doesNotMatch(fs.readFileSync(source('styles.css'), 'utf8'), /@keyframes icon-/u);
});

test('l’onda della voce resta nella griglia, segue il volume e distingue gli stati', async () => {
  const { barHeight, REST_WAVE, WAVE_REACH } = await load('voice-shape.ts');
  const total = (state, rings, time) => REST_WAVE.reduce((sum, _, index) => sum + barHeight(state, index, time, rings), 0);
  for (let time = 0; time < 6; time += .05) for (const state of ['idle', 'listening', 'thinking', 'speaking', undefined]) for (const level of [0, .5, 1]) REST_WAVE.forEach((_, index) => {
    const height = barHeight(state, index, time, [level, level, level]);
    assert.ok(height >= 2 && height <= WAVE_REACH, `${state} ${index} ${height}`);
  });
  assert.ok(total('listening', [1, 1, 1], 1) > total('listening', [.2, .2, .2], 1) + 20);
  assert.ok(total('listening', [0, 0, 0], 1) < 30, 'in silenzio resta quieta');
});
