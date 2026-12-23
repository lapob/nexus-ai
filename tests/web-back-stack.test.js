/**
 * @module tests/web-back-stack
 * @description Indietro sul telefono: chiude un livello alla volta, non lascia voci vuote e poi torna al browser.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'back-stack.ts')).href);

// #region Browser simulato
function browser(createBackStack, startsOpen = false) {
  let entries = startsOpen ? 1 : 0, listener = () => {};
  const waiting = [];
  const settle = () => { while (waiting.length) waiting.shift()(); };
  // Come nel browser vero, back() arriva dopo: l'evento non è immediato.
  const back = () => waiting.push(() => { entries -= 1; listener(); });
  const open = createBackStack({ state: () => startsOpen, push: () => { entries += 1; }, back, onBack: (run) => { listener = run; }, later: (run) => waiting.push(run) });
  return { open, settle, entries: () => entries, press: () => { entries -= 1; listener(); settle(); } };
}
// #endregion

// #region Prove
test('Indietro chiude dal più recente e poi lascia il sito libero di uscire', async () => {
  const { createBackStack } = await load();
  const page = browser(createBackStack), closed = [];
  const layer = (name) => { const remove = page.open(() => { closed.push(name); remove(); }); return remove; };
  layer('barra');
  layer('menu');
  assert.equal(page.entries(), 1, 'una sola voce per tutti i livelli');
  page.press();
  assert.deepEqual(closed, ['menu']);
  assert.equal(page.entries(), 1);
  page.press();
  assert.deepEqual(closed, ['menu', 'barra']);
  assert.equal(page.entries(), 0);
});

test('chiudere con la X toglie la voce; passare a un altro pannello la riusa', async () => {
  const { createBackStack } = await load();
  const page = browser(createBackStack);
  const first = page.open(() => {});
  first();
  const second = page.open(() => {});
  page.settle();
  assert.equal(page.entries(), 1);
  second();
  page.settle();
  assert.equal(page.entries(), 0);
});

test('riaprire mentre il ritorno è in corso non perde la protezione; un ricaricamento non lascia un Indietro a vuoto', async () => {
  const { createBackStack } = await load();
  const page = browser(createBackStack), closed = [];
  page.open(() => {})();
  page.open(() => closed.push('nuovo'));
  page.settle();
  assert.equal(page.entries(), 1);
  page.press();
  assert.deepEqual(closed, ['nuovo']);
  const reloaded = browser(createBackStack, true);
  reloaded.settle();
  assert.equal(reloaded.entries(), 0);
});
// #endregion