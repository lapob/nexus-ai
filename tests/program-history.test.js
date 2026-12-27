/**
 * @module tests/program-history
 * @description Programmi dell'ultima ora: medie al minuto, vuoti a riposo, solo in memoria.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createProgramHistory } = require('../src/remote/program-history');

const sample = (gpu, editor) => ({ gpuPercent: gpu, programs: { cpu: [{ name: 'Editor', value: editor }], gpu: gpu ? [{ name: 'Gioco', value: gpu }] : [], memory: [{ name: 'Editor', value: 1000 }] } });

test('un punto al minuto, con la media di chi c\'era e i vuoti lasciati vuoti', () => {
  let time = 6_000_000;
  const history = createProgramHistory({ now: () => time });
  history.note(sample(80, 10));
  time += 5_000;
  history.note(sample(0, 20));
  history.note(null);
  assert.deepEqual(history.hour().minutes, [], 'il minuto in corso non è ancora un ricordo');
  time += 3 * 60_000;
  history.note(sample(10, 4));
  time += 60_000;
  const { available, minutes } = history.hour();
  assert.equal(available, true);
  assert.deepEqual(minutes.map(({ at }) => at), [6_000_000, 6_180_000]);
  assert.deepEqual(minutes[0], { at: 6_000_000, gpu: 40, cpu: 15, programs: { cpu: [{ name: 'Editor', value: 15 }], gpu: [{ name: 'Gioco', value: 40 }], memory: [{ name: 'Editor', value: 1000 }] } });
});

test('oltre l\'ora si dimentica, e nulla arriva mai al disco', () => {
  let time = 0;
  const history = createProgramHistory({ now: () => time });
  for (let minute = 0; minute < 90; minute += 1) { time = minute * 60_000; history.note(sample(5, 5)); }
  time = 90 * 60_000;
  assert.equal(history.hour().minutes.length, 60);
  time = 200 * 60_000;
  assert.deepEqual(history.hour().minutes, []);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../src/remote/program-history.js'), 'utf8'), /require\(/);
});
