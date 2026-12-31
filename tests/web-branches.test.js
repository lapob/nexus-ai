/**
 * @module tests/web-branches
 * @description Rami di una conversazione: punti di divisione ricavati dai messaggi, mappa, una riga per famiglia.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const source = (name) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', name)).href);
const load = async () => ({ ...await source('branches.ts'), ...await source('branch-tree.ts') });
/** 'u:ciao' → domanda, 'a:ciao' → risposta; l'orario è la posizione più lo scarto del ramo. */
const chat = (id, lines, start = 0) => ({ id, title: 'T', createdAt: start, updatedAt: start, messages: lines.map((line, index) => ({ id: `${id}-${index}`, role: line[0] === 'u' ? 'user' : 'assistant', content: line.slice(2), createdAt: start + index })) });

const A = chat('a', ['u:uno', 'a:risposta', 'u:due', 'a:fine'], 100);
const B = chat('b', ['u:uno', 'a:risposta', 'u:altra strada', 'a:qui'], 200);
const C = chat('c', ['u:uno', 'a:seconda risposta'], 300);
const D = chat('d', ['u:uno', 'a:risposta'], 400);

test('ogni messaggio diviso conosce le sue versioni, in ordine di nascita', async () => {
  const { branchPoints } = await load();
  const points = branchPoints(B, [A, B, C, D]);
  assert.deepEqual([...points.keys()].sort(), [1, 2]);
  assert.deepEqual(points.get(2), { ids: ['a', 'b'], current: 1 });
  assert.deepEqual(points.get(1), { ids: ['b', 'c'], current: 0 });
  assert.equal(branchPoints(D, [A, B, D]).size, 0, 'un ramo ancora da continuare non è una versione');
});

test('la mappa mostra i tratti comuni una volta sola e ogni ramo una volta', async () => {
  const { branchRows } = await load();
  const rows = branchRows([A, B, C, D]);
  assert.deepEqual(rows.map((row) => row.id).filter(Boolean).sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(rows[0], { id: null, label: 'uno', updatedAt: 0, depth: 0, parent: -1 });
  assert.equal(rows.find((row) => row.id === 'c').label, 'seconda risposta');
  assert.equal(rows.find((row) => row.id === 'd').label, 'Da continuare');
  assert.equal(rows.find((row) => row.id === 'b').label, 'altra strada');
  assert.ok(rows.every((row, index) => row.parent < index), 'ogni riga parte da una riga sopra');
  assert.equal(branchRows([A]).length, 1);
  assert.deepEqual(branchRows([]), []);
});

test('in elenco una riga per famiglia: il ramo aperto, altrimenti il più recente', async () => {
  const { onePerFamily, family } = await load();
  const familyOf = { a: 'a', b: 'a' };
  assert.deepEqual(onePerFamily([D, B, A, C], (item) => item.id, familyOf).map((item) => item.id), ['d', 'b', 'c']);
  assert.deepEqual(onePerFamily([D, B, A, C], (item) => item.id, familyOf, 'a').map((item) => item.id), ['d', 'a', 'c']);
  assert.deepEqual(family('b', { conversations: [A, B, C], familyOf }).map((item) => item.id), ['a', 'b']);
  assert.deepEqual(family('c', { conversations: [A, B, C], familyOf }).map((item) => item.id), ['c']);
});

test('due rami a confronto: parte comune, turni affiancati e parole diverse', async () => {
  const { compareBranches, wordChanges } = await load();
  const message = (role, content) => ({ id: content, role, content, createdAt: 1 });
  const start = [message('user', 'ciao'), message('assistant', 'salve')];
  const { shared, rows } = compareBranches([...start, message('user', 'a'), message('assistant', 'A'), message('user', 'b')], [...start, message('user', 'c'), message('user', 'd')]);
  assert.equal(shared, 2);
  assert.deepEqual(rows.map((row) => row.map((item) => item?.content ?? null)), [['a', 'c'], ['A', null], ['b', 'd']]);
  assert.deepEqual(wordChanges('una casa rossa al mare', 'una casa blu al mare')[1], [{ text: 'una casa ', changed: false }, { text: 'blu', changed: true }, { text: ' al mare', changed: false }]);
  assert.equal(wordChanges('una casa', 'tutto diverso qui'), null);
});

test('unire due rami: parti intere, ordine dei tocchi, fonti rinumerate in un elenco solo', async () => {
  const { answerParts, mergePicks } = await import(require('node:url').pathToFileURL(require('node:path').join(__dirname, '..', 'web', 'src', 'branch-merge.ts')).href);
  assert.deepEqual(answerParts('Intro\n\n## Titolo\n\n- a\n\n- b\n\n```js\nx\n\ny\n```\n\n---\n\n**Fine:**'), ['Intro', '## Titolo\n\n- a\n\n- b', '```js\nx\n\ny\n```', '**Fine:**']);
  const link = (name) => ({ title: name, url: `https://${name}.it` });
  const branch = (id, sources, answer) => ({ id, title: '', createdAt: 0, updatedAt: 0, messages: [{ id: 'q', role: 'user', content: 'Domanda?', createdAt: 0 }, { id: `r${id}`, role: 'assistant', content: answer, sources, createdAt: 0 }] });
  const a = branch('a', [link('uno'), link('due')], 'x');
  const b = branch('b', [link('due'), link('tre')], 'y');
  const seam = mergePicks([{ branch: b, at: 1, text: 'Dal b [1][2], [2](https://x.it) [9]' }, { branch: a, at: 1, text: 'Dal a [2][1]' }]);
  assert.equal(seam.text, 'Dal b [1][2], [2](https://x.it) [9]\n\nDal a [1][3]');
  assert.deepEqual([seam.id, seam.keep, seam.sources.map((item) => item.title)], ['b', 1, ['due', 'tre', 'uno']]);
  assert.match(seam.prompt, /Domanda: Domanda\?[\s\S]*<parte 1>\nDal b/);
});
