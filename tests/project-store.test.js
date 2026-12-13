/**
 * @module tests/project-store
 * @description Progetti condivisi tra desktop e web app collegata: archivio SQLite con limiti, rotte del gateway
 * protette dallo scope chat, unione della sincronizzazione nel client.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ProjectStore, normalizeProject, PROJECT_LIMITS } = require('../src/infrastructure/storage/project-store');

const project = (overrides = {}) => ({ id: 'p1', name: 'Sito', instructions: 'Conciso.', files: [], conversations: ['c1'], createdAt: 1, updatedAt: 10, ...overrides });

test('archivio progetti: salva, aggiorna solo con versioni più nuove, rimuove e sopravvive alla riapertura', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-projects-'));
  const filePath = path.join(root, 'projects.sqlite3');
  let store;
  try {
    store = new ProjectStore({ filePath });
    assert.equal(store.save(project()).saved, true);
    assert.equal(store.save(project({ name: 'Vecchio', updatedAt: 5 })).saved, false, 'una copia più vecchia non sovrascrive');
    assert.equal(store.save(project({ name: 'Sito 2', updatedAt: 20 })).saved, true);
    store.close();
    store = new ProjectStore({ filePath });
    assert.deepEqual(store.list().map((item) => [item.id, item.name, item.conversations]), [['p1', 'Sito 2', ['c1']]]);
    assert.equal(store.remove('p1'), true);
    assert.equal(store.remove('p1'), false);
    assert.deepEqual(store.list(), []);
  } finally { store?.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('archivio progetti: forma validata, file ritagliati e tetto sul numero', () => {
  assert.throws(() => normalizeProject({ id: '../x' }), /non valido/);
  const big = normalizeProject(project({
    name: '  a   b  ', instructions: 'x'.repeat(9_000),
    files: [{ id: 'f1', name: 'a.txt', text: 'y'.repeat(PROJECT_LIMITS.fileChars + 50) }, { id: 'bad id', text: 'z' }, { id: 'f2', text: '   ' }],
    conversations: ['c1', 'c1', '../evil', 7]
  }));
  assert.equal(big.name, 'a b');
  assert.equal(big.instructions.length, PROJECT_LIMITS.instructions);
  assert.deepEqual(big.files.map((file) => [file.id, file.text.length]), [['f1', PROJECT_LIMITS.fileChars]]);
  assert.deepEqual(big.conversations, ['c1']);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-projects-limit-'));
  const store = new ProjectStore({ filePath: path.join(root, 'projects.sqlite3') });
  try {
    for (let index = 0; index < PROJECT_LIMITS.projects; index += 1) store.save(project({ id: `p${index}` }));
    assert.throws(() => store.save(project({ id: 'extra' })), (error) => error.code === 'PROJECT_LIMIT');
  } finally { store.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('desktop e gateway condividono lo stesso archivio dei progetti', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const ipc = read('src/application/register-ipc.js');
  const preload = read('src/preload.js');
  const gateway = read('src/remote/remote-session-gateway.js');
  const bootstrap = read('src/application/bootstrap.js');
  for (const channel of ['projectsList', 'projectsSave', 'projectsRemove']) {
    assert.match(read('src/application/ipc-contracts.js'), new RegExp(`${channel}: 'nexus:`));
    assert.match(preload, new RegExp(`${channel}: 'nexus:`));
    assert.match(ipc, new RegExp(`ipcMain.handle\\(CHANNELS.${channel}, \\(event[^)]*\\) => \\{\\s*assertTrustedSender\\(event\\)`));
  }
  assert.match(bootstrap, /new ProjectStore\(\{\s*filePath: path.join\(localData.database, 'projects.sqlite3'\)/);
  assert.match(bootstrap, /remoteGateway.projectStore = projectStore;/);
  // Solo dispositivi con accesso alla chat; corpo limitato; id dal percorso coerente con il corpo.
  assert.match(gateway, /\/api\/projects'[\s\S]{0,200}if \(!this.hasScope\(device, 'chat'\)\) return this.json\(response, 403/);
  assert.match(gateway, /if \(body\?.id !== projectMatch\[1\]\) return this.json\(response, 400/);
  assert.match(gateway, /id: 'project-write', method: 'PUT'/);
});

test('sincronizzazione: vince la versione più recente, la prima volta i progetti locali salgono', async () => {
  const { mergeProjects } = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'project-merge.ts')).href);
  const local = { id: 'a', name: 'Locale nuovo', instructions: '', files: [], createdAt: 1, updatedAt: 50 };
  const onlyHere = { id: 'b', name: 'Solo qui', instructions: '', files: [], createdAt: 1, updatedAt: 5 };
  const state = { projects: [local, onlyHere], projectOf: { c1: 'a', c2: 'b' }, projectView: 'b' };
  const remote = [
    { id: 'a', name: 'Server vecchio', instructions: '', files: [], conversations: ['c9'], createdAt: 1, updatedAt: 40 },
    { id: 'r', name: 'Dal desktop', instructions: '', files: [], conversations: ['c3'], createdAt: 1, updatedAt: 60 }
  ];
  const first = mergeProjects(state, remote, true);
  assert.deepEqual(first.projects.map((item) => item.name), ['Dal desktop', 'Locale nuovo', 'Solo qui']);
  assert.deepEqual(first.projectOf, { c1: 'a', c3: 'r', c2: 'b' });
  assert.equal(first.projectView, 'b');
  const later = mergeProjects(state, remote, false);
  assert.deepEqual(later.projects.map((item) => item.id), ['r', 'a'], 'dopo la prima volta un progetto assente è stato eliminato altrove');
  assert.equal(later.projectView, null);
});
