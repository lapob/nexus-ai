/**
 * @module tests/web-stream-pace
 * @description Il testo in arrivo si scopre con continuità, arriva tutto e non spezza le emoji.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/stream-pace.ts');

test('un blocco di testo si scopre in più fotogrammi e finisce in fretta', async () => {
  const { nextReveal } = await load();
  const text = 'a'.repeat(120);
  let shown = 0; let frames = 0;
  while (shown < text.length) {
    const next = nextReveal(text, shown, 16);
    assert.ok(next > shown && next - shown <= 20, 'ogni fotogramma avanza di poco');
    shown = next; frames += 1;
  }
  assert.ok(frames > 8 && frames < 45, `${frames} fotogrammi`);
});

test('un’emoji non compare mai a metà', async () => {
  const { nextReveal } = await load();
  const text = '🚀🚀🚀';
  for (let shown = 0; shown < text.length;) {
    shown = nextReveal(text, shown, 16);
    const code = text.charCodeAt(shown - 1);
    assert.ok(code >= 0xdc00 && code <= 0xdfff);
  }
});

test('il ritmo mostra tutto, segue le riscritture e con le animazioni ridotte non aspetta', async () => {
  const queue = [];
  let now = 0;
  Object.assign(globalThis, { requestAnimationFrame: (run) => queue.push(run), cancelAnimationFrame: () => { queue.length = 0; } });
  const { createPace } = await load();
  const run = (limit) => { let count = 0; while (queue.length && count < limit) { now += 16; count += 1; queue.shift()(performance.now() + now); } return count; };
  const seen = [];
  const pace = createPace((text) => seen.push(text), () => false);
  pace.show('Ciao, questa è una risposta.');
  run(200);
  assert.equal(seen.at(-1), 'Ciao, questa è una risposta.');
  assert.ok(seen.length > 5);
  pace.show('Ciao, altra.');
  run(200);
  assert.equal(seen.at(-1), 'Ciao, altra.');
  pace.show('Ciao, altra. Ancora molto testo in arrivo.');
  pace.stop();
  assert.equal(run(10), 0, 'fermato, non ridisegna più');
  const calm = [];
  createPace((text) => calm.push(text), () => true).show('Tutto insieme');
  run(3);
  assert.deepEqual(calm, ['Tutto insieme']);
});
