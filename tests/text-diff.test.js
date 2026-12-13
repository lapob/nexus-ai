const test = require('node:test');
const assert = require('node:assert/strict');
const { lineDiff, mergeHunks } = require('../src/agents/text-diff');

const changes = (diff) => diff.hunks.flatMap((hunk) => hunk.lines).filter((line) => line.kind !== ' ').map((line) => `${line.kind}${line.text}`);

test('file nuovo: tutte righe aggiunte, numerate dalla prima', () => {
  const diff = lineDiff('', 'a\nb\n');
  assert.equal(diff.added, 2);
  assert.equal(diff.removed, 0);
  assert.deepEqual(diff.hunks[0].lines.map((line) => [line.kind, line.new]), [['+', 1], ['+', 2]]);
});

test('modifica in mezzo: contesto di 3 righe e numeri vecchi/nuovi coerenti', () => {
  const before = Array.from({ length: 20 }, (_, index) => `riga ${index + 1}`).join('\n');
  const after = before.replace('riga 10', 'riga dieci');
  const diff = lineDiff(before, after);
  assert.equal(diff.hunks.length, 1);
  assert.deepEqual(changes(diff), ['-riga 10', '+riga dieci']);
  const lines = diff.hunks[0].lines;
  assert.equal(lines[0].old, 7);
  assert.equal(lines.at(-1).new, 13);
  assert.equal(diff.hunks[0].oldStart, 7);
});

test('cambi lontani formano blocchi separati, vicini restano insieme', () => {
  const before = Array.from({ length: 40 }, (_, index) => `r${index}`);
  const after = [...before];
  after[2] = 'X'; after[5] = 'Y'; after[35] = 'Z';
  const diff = lineDiff(before.join('\n'), after.join('\n'));
  assert.equal(diff.hunks.length, 2);
  assert.equal(diff.added, 3);
  assert.equal(diff.removed, 3);
});

test('inserimento con righe uguali ripetute: diff minimo', () => {
  const diff = lineDiff('a\nb\na\nb\n', 'a\nb\nc\na\nb\n');
  assert.deepEqual(changes(diff), ['+c']);
});

test('limite di righe: statistiche esatte e anteprima marcata come ridotta', () => {
  const after = Array.from({ length: 50 }, (_, index) => `n${index}`).join('\n');
  const diff = lineDiff('', after, { maxLines: 10 });
  assert.equal(diff.added, 50);
  assert.equal(diff.truncated, true);
  assert.equal(diff.hunks.flatMap((hunk) => hunk.lines).length, 10);
});

test('testi uguali e terminatori CRLF non producono differenze', () => {
  assert.deepEqual(lineDiff('a\r\nb\r\n', 'a\nb\n'), { added: 0, removed: 0, truncated: false, hunks: [] });
});

test('file enormi diversi restano istantanei (sostituzione intera)', () => {
  const before = Array.from({ length: 3000 }, (_, index) => `old ${index}`).join('\n');
  const after = Array.from({ length: 3000 }, (_, index) => `new ${index}`).join('\n');
  const started = Date.now();
  const diff = lineDiff(before, after, { maxLines: 50 });
  assert.ok(Date.now() - started < 1500);
  assert.equal(diff.added, 3000);
  assert.equal(diff.removed, 3000);
});

// Applicazione parziale: blocchi lontani (oltre il contesto) restano separati e si scelgono uno per uno.
const LONG_OLD = Array.from({ length: 30 }, (_, index) => `riga ${index + 1}`).join('\n') + '\n';
const LONG_NEW = LONG_OLD.replace('riga 2\n', 'riga DUE\n').replace('riga 28\n', 'riga VENTOTTO\n');

test('mergeHunks: senza esclusioni è il testo nuovo, con tutte è il vecchio', () => {
  assert.equal(lineDiff(LONG_OLD, LONG_NEW).hunks.length, 2);
  assert.deepEqual(mergeHunks(LONG_OLD, LONG_NEW, []), { text: LONG_NEW, total: 2, applied: 2 });
  assert.deepEqual(mergeHunks(LONG_OLD, LONG_NEW, [0, 1]), { text: LONG_OLD, total: 2, applied: 0 });
});

test('mergeHunks: escluso un blocco restano solo le righe dell altro', () => {
  const merged = mergeHunks(LONG_OLD, LONG_NEW, [1]);
  assert.equal(merged.applied, 1);
  assert.match(merged.text, /riga DUE\n/);
  assert.match(merged.text, /riga 28\n/);
  assert.doesNotMatch(merged.text, /VENTOTTO/);
  // Indici fuori intervallo o non interi sono ignorati.
  assert.equal(mergeHunks(LONG_OLD, LONG_NEW, [7, -1, 0.5]).text, LONG_NEW);
});

test('mergeHunks: conserva fine riga CRLF e assenza di a capo finale', () => {
  const before = 'a\r\nb\r\nc\r\nd\r\ne\r\nf\r\ng\r\nh\r\ni\r\nj';
  const after = 'A\r\nb\r\nc\r\nd\r\ne\r\nf\r\ng\r\nh\r\ni\r\nJ';
  const merged = mergeHunks(before, after, [0]);
  assert.equal(merged.text, 'a\r\nb\r\nc\r\nd\r\ne\r\nf\r\ng\r\nh\r\ni\r\nJ');
});