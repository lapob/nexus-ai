const test = require('node:test');
const assert = require('node:assert/strict');

class Item {
  constructor(speed) { this.isConnected = true; this.style = {}; this.offsetHeight = 40; this.speed = speed; this.runs = []; }
  animate(frames, options) {
    const run = { frames, options, cancelled: false, cancel() { this.cancelled = true; }, finished: this.speed === 'mai' ? new Promise(() => {}) : Promise.resolve() };
    this.runs.push(run);
    return run;
  }
}

async function load(reduced = false) {
  Object.assign(globalThis, {
    HTMLElement: Item,
    document: { documentElement: { dataset: {} } },
    window: { matchMedia: () => ({ matches: reduced }) },
    getComputedStyle: () => ({ paddingBlock: '0', marginBlock: '0' }),
    requestAnimationFrame: (run) => run()
  });
  return (await import('../web/src/leave.ts')).leave;
}

test('ciò che si toglie esce prima che il dato sparisca, una volta sola', async () => {
  const leave = await load();
  const item = new Item();
  let done = 0;
  const first = leave([item], () => { done += 1; });
  assert.equal(done, 0, 'il dato resta finché l\'uscita non è finita');
  await leave([item], () => { done += 1; });
  await first;
  assert.equal(done, 1, 'un doppio tocco non toglie due volte');
  assert.ok(item.runs.every((run) => run.cancelled), 'se il dato resta, l\'elemento torna com\'era');
});

test('senza movimento o senza elemento l\'azione è immediata', async () => {
  const still = await load(true);
  let done = 0;
  void still([new Item()], () => { done += 1; });
  assert.equal(done, 1);
  const leave = await load();
  void leave([null], () => { done += 1; });
  assert.equal(done, 2);
});

test('un\'animazione ferma (scheda in secondo piano) non blocca l\'azione', async () => {
  const leave = await load();
  let done = 0;
  await leave([new Item('mai')], () => { done += 1; }, 'shrink');
  assert.equal(done, 1);
});
