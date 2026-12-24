/**
 * @module tests/arrival-watch
 * @description File in arrivo sul PC: riconosciuti dallo stesso file rinominato, avviso solo dopo un'attesa vera, giochi di Steam.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createArrivalWatch, readSteam, steamLibraries } = require('../src/infrastructure/windows/arrival-watch');

// #region Download

function bench() {
  const state = { files: [], games: [], clock: 1_000_000, notified: 0 };
  const watch = createArrivalWatch({
    downloads: 'D', steam: async () => ['S'], now: () => state.clock, notify: () => { state.notified += 1; },
    list: async () => state.files, games: async () => state.games, watch: () => ({ close() {} })
  });
  return { state, watch };
}

test('un download finito è lo stesso file con il nome definitivo', async () => {
  const { state, watch } = bench();
  state.files = [{ key: '7', name: 'Unconfirmed 48213.crdownload', bytes: 10, createdAt: state.clock }];
  await watch.check('D');
  assert.deepEqual(watch.current().active, [{ kind: 'file', name: '', bytes: 10, percent: -1 }]);
  state.clock += 60_000;
  state.files = [{ key: '7', name: 'film.mkv', bytes: 90, createdAt: 0 }];
  await watch.check('D');
  assert.deepEqual(watch.current(), { active: [], finished: [{ name: 'film.mkv', kind: 'file', at: state.clock }] });
  assert.equal(state.notified, 1);
});

test('un download breve non avvisa, uno annullato non compare', async () => {
  const { state, watch } = bench();
  state.files = [{ key: '1', name: 'foto.jpg.part', bytes: 1, createdAt: state.clock }, { key: '2', name: 'pacco.zip.crdownload', bytes: 1, createdAt: state.clock }];
  await watch.check('D');
  assert.deepEqual(watch.current().active.map(({ name }) => name), ['foto.jpg', 'pacco.zip']);
  state.clock += 3_000;
  state.files = [{ key: '1', name: 'foto.jpg', bytes: 5, createdAt: 0 }, { key: '9', name: 'altro.zip', bytes: 5, createdAt: 0 }];
  await watch.check('D');
  assert.deepEqual(watch.current().finished.map(({ name }) => name), ['foto.jpg']);
  assert.equal(state.notified, 0);
});

test('i file già presenti e le voci oltre le 24 ore non si mostrano', async () => {
  const { state, watch } = bench();
  state.files = [{ key: '1', name: 'vecchio.zip', bytes: 5, createdAt: 0 }, { key: '2', name: 'nuovo.zip.part', bytes: 5, createdAt: 0 }];
  await watch.check('D');
  state.files = [{ key: '1', name: 'vecchio.zip', bytes: 5, createdAt: 0 }, { key: '2', name: 'nuovo.zip', bytes: 5, createdAt: 0 }];
  await watch.check('D');
  assert.deepEqual(watch.current().finished.map(({ name }) => name), ['nuovo.zip']);
  state.clock += 25 * 60 * 60_000;
  assert.deepEqual(watch.current().finished, []);
});

test('su un disco vero il nome definitivo conserva l\'identità del file', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-arrivi-'));
  const watch = createArrivalWatch({ downloads: folder, steam: async () => [] });
  try {
    fs.writeFileSync(path.join(folder, 'guida.pdf.crdownload'), 'x');
    await watch.check(folder);
    fs.renameSync(path.join(folder, 'guida.pdf.crdownload'), path.join(folder, 'guida.pdf'));
    await watch.check(folder);
    assert.equal(watch.current().finished[0].name, 'guida.pdf');
  } finally { watch.stop(); fs.rmSync(folder, { recursive: true, force: true }); }
});

// #endregion

// #region Steam

test('un gioco avvisa solo passando da «in arrivo» a installato', async () => {
  const { state, watch } = bench();
  state.games = [{ key: 'a', name: 'Pronto', installed: true, bytes: 0, percent: -1 }, { key: 'b', name: 'Gioco', installed: false, bytes: 50, percent: 50 }];
  await watch.check('S');
  assert.deepEqual(watch.current().active, [{ kind: 'game', name: 'Gioco', bytes: 50, percent: 50 }]);
  state.games = state.games.map((game) => ({ ...game, installed: true }));
  await watch.check('S');
  assert.deepEqual(watch.current().finished.map(({ name, kind }) => [name, kind]), [['Gioco', 'game']]);
  assert.equal(state.notified, 1);
});

test('legge manifesti e librerie di Steam', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-steam-'));
  try {
    fs.mkdirSync(path.join(root, 'steamapps'));
    fs.writeFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders" { "0" { "path" "${root.replace(/\\/g, '\\\\')}" } "1" { "path" "Q:\\\\Assente" } }`);
    fs.writeFileSync(path.join(root, 'steamapps', 'appmanifest_10.acf'), '"AppState" { "appid" "10" "name" "Prova" "StateFlags" "1026" "BytesToDownload" "200" "BytesDownloaded" "50" }');
    const [folder, ...others] = steamLibraries(root);
    assert.deepEqual(others, []);
    assert.equal(folder, path.join(root, 'steamapps'));
    const [game] = await readSteam(folder);
    assert.deepEqual({ name: game.name, installed: game.installed, percent: game.percent }, { name: 'Prova', installed: false, percent: 25 });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// #endregion
