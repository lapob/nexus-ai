/**
 * @module tests/web-follow-scroll
 * @description Durante la risposta si può sempre scorrere verso l'alto: l'aggancio al fondo segue l'intenzione.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'follow-scroll.ts')).href);

test('il primo piccolo passo verso l\'alto stacca il fondo anche se è a pochi pixel', async () => {
  const { nextFollowState } = await load();
  // Regressione: con la rotella fluida il primo fotogramma sale di 4 px, ancora «in fondo» per la vecchia regola.
  assert.equal(nextFollowState({ stuck: false, previousTop: 2000, top: 1996, distance: 4, sinceUpGestureMs: 16, goingUp: true }), false);
  assert.equal(nextFollowState({ stuck: true, previousTop: 2000, top: 1990, distance: 10, sinceUpGestureMs: 30, goingUp: true }), false);
});

test('scendendo fino in fondo ci si riaggancia; senza gesti recenti il fondo resta agganciato', async () => {
  const { nextFollowState } = await load();
  assert.equal(nextFollowState({ stuck: false, previousTop: 1900, top: 1996, distance: 4, sinceUpGestureMs: 100, goingUp: false }), true, 'scende fino in fondo');
  assert.equal(nextFollowState({ stuck: true, previousTop: 2000, top: 2400, distance: 0, sinceUpGestureMs: 60_000, goingUp: false }), true, 'scorrimento automatico');
  assert.equal(nextFollowState({ stuck: false, previousTop: 1500, top: 1500, distance: 600, sinceUpGestureMs: 60_000, goingUp: false }), false, 'leggendo più su resta libero');
});

test('il contenuto che si accorcia senza gesti non stacca il fondo', async () => {
  const { nextFollowState } = await load();
  assert.equal(nextFollowState({ stuck: true, previousTop: 2000, top: 1800, distance: 0, sinceUpGestureMs: 60_000, goingUp: false }), true);
});

test('chi rilegge non viene riagganciato se la pagina si accorcia fino a lui', async () => {
  const { nextFollowState } = await load();
  const reading = { stuck: false, previousTop: 1584, distance: 0, sinceUpGestureMs: 5_000, goingUp: true };
  assert.equal(nextFollowState({ ...reading, top: 1580 }), false, 'ragionamento che si richiude');
  assert.equal(nextFollowState({ ...reading, top: 1590 }), false, 'assestamento di pochi pixel');
  assert.equal(nextFollowState({ ...reading, top: 1590, goingUp: false }), true, 'poi scende da sé');
});

test('la pagina accompagna il fondo a passi continui, senza salti e senza superarlo', async () => {
  const { nextGlide } = await load();
  let at = 0; let step = Infinity;
  for (let frame = 0; frame < 60; frame += 1) {
    const next = nextGlide(at, 48, 16, 700);
    assert.ok(next >= at && next <= 48, 'mai indietro, mai oltre');
    assert.ok(next - at <= step + 1, 'il passo si accorcia');
    step = next - at; at = next;
  }
  assert.equal(at, 48, 'arriva esattamente in fondo');
  assert.ok(nextGlide(0, 48, 16, 700) < 12, 'una riga nuova non arriva di colpo');
  assert.ok(nextGlide(0, 90_000, 16, 700) >= 89_300, 'da lontanissimo la strada si accorcia');
});
