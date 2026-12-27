const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSessionMemory } = require('../src/application/session-memory');

const MINUTE = 60_000;

test('«Dove eravamo?»: dopo un riavvio torna ciò che era aperto alla fine, non tutto ciò che è passato', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-session-')), filePath = path.join(root, 'last-session.json');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let at = 1_800_000_000_000;
  const start = (boot) => createSessionMemory({ filePath, now: () => at, bootedAt: () => boot });
  const first = start(at - 5 * MINUTE);
  assert.deepEqual(first.before(), []);
  first.note({ open: ['vlc', 'brave'], places: { brave: 1 } });
  for (let step = 0; step < 6; step += 1) { at += 10 * MINUTE; first.note({ open: ['brave', 'app:steam', 'server-console'], places: { brave: 1, 'app:steam': 0 } }); }
  // Prima di spegnere si chiude una cosa alla volta.
  at += 2 * MINUTE; first.note({ open: ['brave'], places: { brave: 1 } });
  at += MINUTE; first.note({ open: [] });
  assert.deepEqual(first.before().sort(), ['app:steam', 'brave'], 'chiuso tutto: è ciò che si è appena chiuso');
  assert.doesNotMatch(fs.readFileSync(filePath, 'utf8'), /server-console/);

  // Il ponte riparte da solo: è ancora la stessa seduta.
  assert.deepEqual(start(at - 68 * MINUTE + 1).before(), []);
  at += 600 * MINUTE;
  const next = start(at - MINUTE);
  assert.deepEqual(next.before().sort(), ['app:steam', 'brave'], 'pronto prima ancora di guardare le finestre');
  next.note({ open: ['vscode'], places: {} });
  assert.deepEqual(next.before().sort(), ['app:steam', 'brave']);
  assert.equal(next.placeOf('brave'), 1);
  assert.equal(next.placeOf('vscode'), undefined);

  // Sospeso e ripreso senza riavviare.
  at += 300 * MINUTE;
  next.note({ open: ['notepad'] });
  assert.deepEqual(next.before(), ['vscode']);
});

test('«Dove eravamo?»: un file rovinato non fa danni', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-session-')), filePath = path.join(root, 'last-session.json');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const content of ['{', 'null', JSON.stringify({ current: [{ id: '../../x', at: 1 }, null, 'brave', { id: 'brave', at: 'ieri' }] })]) {
    fs.writeFileSync(filePath, content);
    assert.deepEqual(createSessionMemory({ filePath }).before(), []);
  }
});