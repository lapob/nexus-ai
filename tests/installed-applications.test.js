const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildCatalog, programsIn, steamGames } = require('../src/infrastructure/windows/installed-applications');
const { createInstalledApplications } = require('../src/infrastructure/windows/installed-application-control');
const { parseScan } = require('../src/infrastructure/windows/window-probe');
const { desktopApplicationStatus, snapshotFromScan } = require('../src/infrastructure/windows/desktop-application-catalog');
const { createDesktopLibraryReader, libraryPath, publishDesktopLibrary } = require('../src/application/desktop-library');

const env = { WINDIR: 'C:\\Windows', LOCALAPPDATA: 'C:\\L', ProgramFiles: 'C:\\P', 'ProgramFiles(x86)': 'C:\\X', ProgramData: 'C:\\D' };
const noFiles = { readFileSync() { throw new Error('assente'); }, readdirSync() { throw new Error('assente'); }, existsSync: () => false };
const program = (name, target, extra = '') => ({ name, id: `${name}.id`, target, arguments: extra });
const catalogOf = (start, rest = {}) => buildCatalog({ start, ...rest }, { env, exists: () => false, files: noFiles });
const labels = (catalog) => catalog.map(({ label }) => label);

// #region Catalogo

test('un prodotto, una voce: niente disinstallatori, manuali, strumenti di sistema, varianti o accessori', () => {
  const catalog = catalogOf([
    program('Voicemeeter', 'D:\\Audio\\VB\\Voicemeeter\\voicemeeter.exe'), program('Voicemeeter Potato x64', 'D:\\Audio\\VB\\Voicemeeter\\voicemeeter8x64.exe'),
    program('Macro Buttons', 'D:\\Audio\\VB\\Voicemeeter\\Macro.exe'), program('VBAN-2-MIDI', 'D:\\Audio\\VB\\Voicemeeter\\VBAN2MIDI.exe'),
    program('LibreOffice', 'D:\\Suite\\LibreOffice\\program\\soffice.exe'), program('LibreOffice (Troubleshoot Mode)', 'D:\\Suite\\LibreOffice\\program\\soffice.exe', '--safe-mode'),
    program('LibreOffice Writer', 'D:\\Suite\\LibreOffice\\program\\swriter.exe'), program('Uninstall Notion', 'D:\\Suite\\Notion\\un.exe'),
    program('Notion', 'D:\\Suite\\Notion\\Notion.exe'), program('Readme', 'D:\\Suite\\Notion\\readme.txt'), program('Registry Editor', 'C:\\Windows\\regedit.exe'),
    program('Python 3.14', 'D:\\Dev\\Python\\python.exe'), program('Sito', 'https://example.com/'),
    { name: 'News', id: 'Microsoft.BingNews_8wekyb3d8bbwe!App' }, { name: 'Calculator', id: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' }
  ]);
  assert.deepEqual(labels(catalog), ['Calcolatrice', 'LibreOffice', 'Notion', 'Voicemeeter Potato']);
  for (const { id } of catalog) assert.match(id, /^pc-[0-9a-f]{12}$/);
});

test('il collegamento con opzioni vince sul doppione dello Store e ne riconosce le finestre', () => {
  const [entry, ...others] = catalogOf([
    { name: 'Minecraft Launcher', id: 'Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft' },
    program('Minecraft Launcher (D)', 'D:\\Giochi\\Minecraft Launcher\\Content\\Minecraft.exe', '--workDir D:\\Mondi')
  ]);
  assert.equal(others.length, 0);
  assert.equal(entry.kind, 'game');
  assert.equal(entry.launch, 'shell:AppsFolder\\Minecraft Launcher (D).id');
  assert.equal(entry.family, 'Microsoft.4297127D64EC6_8wekyb3d8bbwe');
});

test('Steam: tutte le librerie, solo giochi installati del tutto', () => {
  const files = {
    readFileSync: (file) => {
      if (file.endsWith('libraryfolders.vdf')) return '"path" "D:\\\\Giochi"';
      if (file.endsWith('_10.acf')) return '"appid" "10"\n"name" "Uno"\n"installdir" "Uno"\n"StateFlags" "6"';
      return '"appid" "20"\n"name" "Due"\n"installdir" "Due"\n"StateFlags" "1026"'.replace('1026', '1024');
    },
    readdirSync: (folder) => { if (!folder.startsWith('D:\\Giochi')) throw new Error('scollegata'); return ['appmanifest_10.acf', 'appmanifest_20.acf', 'altro.txt']; }
  };
  assert.deepEqual(steamGames('C:\\Steam', { files }).map(({ label, launch, folder }) => [label, launch, folder]),
    [['Uno', 'steam://rungameid/10', 'D:\\Giochi\\steamapps\\common\\Uno']]);
});

test('un registro manomesso non può far partire un comando: solo indirizzi del negozio nel formato atteso', () => {
  const installed = [
    { key: 'EpicGames-X', name: 'Buono', publisher: '', folder: 'D:\\G\\Buono', icon: '', uninstall: 'x "com.epicgames.launcher://apps/abc%3Adef?action=uninstall"' },
    { key: 'EpicGames-Y', name: 'Cattivo', publisher: '', folder: 'D:\\G\\Cattivo', icon: '', uninstall: 'com.epicgames.launcher://apps/a b" & calc?action=uninstall' },
    { key: 'Uplay Install 12x', name: 'Falso', publisher: '', folder: 'D:\\G\\Falso', icon: '', uninstall: '' }
  ];
  assert.deepEqual(catalogOf([], { installed }).map(({ launch }) => launch), ['com.epicgames.launcher://apps/abc%3Adef?action=launch&silent=true']);
});

test('i programmi portatili usati compaiono; pezzi interni, installer, doppioni e cartelle di lavoro no', () => {
  const used = [
    ['D:\\Games\\Gioco\\vodka-win64\\vodka-launcher.exe', 'VODKA', 'VODKA'], ['D:\\Games\\Gioco\\AmericasLauncher.exe', 'AmericasLauncher', 'AmericasLauncher'],
    ['Z:\\Dev\\Microsoft VS Code\\Code.exe', 'Visual Studio Code', 'Visual Studio Code'], ['Z:\\Progetti\\Roulette\\dist\\win-unpacked\\Roulette.exe', 'Electron', 'Electron'],
    ['Z:\\Progetti\\Roulette\\node_modules\\electron\\dist\\electron.exe', 'Electron', 'Electron'], ['Z:\\Progetti\\Roulette\\dist\\RouletteSetup.exe', 'Roulette', 'Roulette'],
    ['Z:\\.toolchains\\emulator\\emulator.exe', 'emulator.exe', ''], ['D:\\Suite\\Notion\\Notion.exe', 'Notion', 'Notion'], ['D:\\Suite\\Chat\\parti\\ChatVoce.exe', 'Chat Voce', ''], ['\\\\server\\Rete\\Rete.exe', 'Rete', 'Rete'],
    ['D:\\Altro\\Minecraft Launcher\\Content\\Minecraft.exe', 'Minecraft.exe', '']
  ].map(([file, name, product]) => ({ file, name, product }));
  const catalog = catalogOf([program('Notion', 'C:\\Altro\\Notion\\Notion.exe'), program('Chat', 'D:\\Suite\\Chat\\Chat.exe'), program('Minecraft Launcher', 'C:\\Giochi\\Minecraft\\Launcher.exe')], { used });
  assert.deepEqual(labels(catalog), ['Chat', 'Minecraft Launcher', 'Notion', 'Roulette', 'Visual Studio Code', 'VODKA']);
  assert.equal(catalog.at(-1).launch, 'D:\\Games\\Gioco\\vodka-win64\\vodka-launcher.exe');
});

// #endregion
// #region Stato e comandi

const SCAN = 'P\t1\t100\t\tD:\\Giochi\\Uno\\bin\\Uno.exe\nP\t2\t50\t\tD:\\App\\Chat\\chat.exe\nP\t3\t20\t\tSupremo.exe\n';

function controlled(kind, scans) {
  const calls = [];
  let step = 0, clock = 0;
  const control = createInstalledApplications({
    env, now: () => clock, wait: async (ms) => { clock += ms; },
    discover: async () => [{ id: 'pc-000000000001', label: 'Uno', kind, folder: 'D:\\Giochi\\Uno', launch: 'steam://rungameid/1', standalone: true },
      { id: 'pc-000000000002', label: 'Chat', kind: 'app', executable: 'D:\\App\\Chat\\chat.exe', folder: 'D:\\App\\Chat', launch: 'x', standalone: true }],
    probe: { scan: async () => parseScan(scans[Math.min(step++, scans.length - 1)]), close: async (list) => { calls.push(['close', ...list]); }, front: async (window) => { calls.push(['front', window]); }, dispose() {} },
    spawnProcess: (file, args) => { calls.push(['spawn', path.win32.basename(file), ...args]); const child = new EventEmitter(); queueMicrotask(() => child.emit('spawn')); return child; },
    execute: async (file, args) => { calls.push([file, ...args]); }
  });
  return { control, calls };
}

test('finestra visibile = aperta; processo senza finestra = in background, mai aperta', async () => {
  const { control } = controlled('game', [`${SCAN}W\t77\t1\t0\nF\t1\t0`]);
  await control.refresh();
  const { applications, foregroundApplicationId } = await control.status();
  assert.deepEqual(applications.map(({ label, open, background, memoryMb }) => [label, open, background, memoryMb]), [['Uno', true, undefined, 100], ['Chat', false, true, undefined]]);
  assert.equal(foregroundApplicationId, 'pc-000000000001');
});

test('apertura: davanti se c\'è già, altrimenti avvio con un solo argomento del catalogo e stato «in avvio»', async () => {
  const shown = controlled('game', [`${SCAN}W\t77\t1\t0`]);
  await shown.control.refresh();
  await shown.control.open('pc-000000000001');
  assert.deepEqual(shown.calls, [['front', '77']]);
  const cold = controlled('game', ['']);
  await cold.control.refresh();
  await cold.control.open('pc-000000000001');
  assert.deepEqual(cold.calls, [['spawn', 'explorer.exe', 'steam://rungameid/1']]);
  assert.equal((await cold.control.status()).applications[0].starting, true);
  await assert.rejects(cold.control.open('pc-ffffffffffff'), { code: 'DESKTOP_APP_UNAVAILABLE' });
});

test('chiusura: un programma che chiede di salvare non si forza, un gioco bloccato sì', async () => {
  const app = controlled('app', [`${SCAN}W\t77\t1\t0`]);
  await app.control.refresh();
  await assert.rejects(app.control.close('pc-000000000001'), { code: 'DESKTOP_APP_STOP_TIMEOUT' });
  assert.deepEqual(app.calls, [['close', '77']]);
  const game = controlled('game', [`${SCAN}W\t77\t1\t0`]);
  await game.control.refresh();
  await assert.rejects(game.control.close('pc-000000000001'));
  assert.deepEqual(game.calls.at(-1), ['taskkill.exe', '/PID', '1', '/F']);
});

test('un programma dietro una cartella-collegamento si riconosce dal percorso vero', () => {
  const real = (value) => value.replace('\\EA Desktop\\EA Desktop', '\\EA Desktop\\13.841\\EA Desktop');
  const [entry] = buildCatalog({ start: [program('Chat', 'D:\\Arti\\EA Desktop\\EA Desktop\\Chat.exe')] }, { env, exists: () => false, files: { ...noFiles, realpathSync: { native: real } } });
  assert.equal(entry.folder, 'D:\\Arti\\EA Desktop\\13.841\\EA Desktop');
  assert.equal(entry.executable, 'D:\\Arti\\EA Desktop\\13.841\\EA Desktop\\Chat.exe');
});

test('chiudere un programma ancora in avvio lo chiude appena compare la finestra, senza forzarlo', async () => {
  const scans = [''];
  const { control, calls } = controlled('app', scans);
  await control.refresh();
  await control.open('pc-000000000001');
  assert.equal((await control.close('pc-000000000001')).alreadyClosed, true);
  scans[0] = `${SCAN}W\t77\t1\t0`;
  await control.status();
  await control.status();
  assert.deepEqual(calls.slice(1), [['close', '77']]);
});

test('gioco Xbox fermo sull\'accesso: la schermata di Gaming Services appartiene al gioco e si può chiudere', async () => {
  const helper = 'P\t8\t18\tMicrosoft.Gioco_x\tC:\\W\\gamelaunchhelper.exe\nP\t9\t90\t\tC:\\W\\gs\\gamingservicesui.exe\n';
  const calls = [];
  const scans = [`${helper}W\t50\t9\t0`, `${helper}W\t50\t9\t0`, helper];
  const control = createInstalledApplications({
    env, now: () => 0, wait: async () => {}, discover: async () => [{ id: 'pc-000000000003', label: 'Gioco', kind: 'game', family: 'Microsoft.Gioco_x', launch: 'x', standalone: true }],
    probe: { scan: async () => parseScan(scans.length > 1 ? scans.shift() : scans[0]), close: async (list) => { calls.push(...list); }, dispose() {} }
  });
  await control.refresh();
  assert.equal((await control.status()).applications[0].open, true);
  assert.equal((await control.close('pc-000000000003')).closed, true);
  assert.deepEqual(calls, ['50']);
});

test('Supremo nell\'area di notifica è in background; con la finestra visibile è aperto e può stare davanti', async () => {
  const read = async (scan) => {
    const snapshot = snapshotFromScan(parseScan(scan));
    const [supremo] = (await desktopApplicationStatus({ platform: 'win32', env, exists: () => true, supremoPrivilege: async () => true, snapshot })).filter(({ id }) => id === 'supremo');
    return [supremo.open, supremo.background, snapshot.foreground];
  };
  assert.deepEqual(await read(`${SCAN}F\t3\t0`), [false, true, '']);
  assert.deepEqual(await read(`${SCAN}W\t9\t3\t0\nF\t3\t0`), [true, true, 'supremo']);
});

test('la finestra della console del server non conta come Terminale', () => {
  const terminal = 'P\t5\t30\tMicrosoft.WindowsTerminal_8wekyb3d8bbwe\tC:\\T\\WindowsTerminal.exe\n';
  assert.equal(snapshotFromScan(parseScan(`${terminal}W\t1\t5\t1\nF\t5\t1`)).visible.size, 0);
  assert.equal(snapshotFromScan(parseScan(`${terminal}W\t1\t5\t1\nF\t5\t1`)).foreground, 'server-console');
  assert.equal(snapshotFromScan(parseScan(`${terminal}W\t1\t5\t0\nF\t5\t0`)).foreground, 'terminal');
});

// #endregion
// #region Raccolta

test('la raccolta passa solo nomi, identificatori opachi e PNG; un file alterato viene ignorato', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-library-'));
  try {
    const reader = createDesktopLibraryReader({ sharedDataRoot: root });
    assert.equal(reader.read().revision, '');
    const applications = [{ id: 'pc-000000000001', label: 'Uno', kind: 'game', launch: 'segreto', folder: 'D:\\segreto' }];
    const revision = publishDesktopLibrary(root, { applications, icons: [{ id: 'pc-000000000001', png: 'iVBORw0KGgoAAAA=' }, { id: 'estraneo', png: 'iVBORw0KGgoAAAA=' }] });
    assert.equal(publishDesktopLibrary(root, { applications, icons: [{ id: 'pc-000000000001', png: 'iVBORw0KGgoAAAA=' }, { id: 'estraneo', png: 'iVBORw0KGgoAAAA=' }] }), revision);
    assert.equal(fs.readFileSync(libraryPath(root), 'utf8').includes('segreto'), false);
    assert.deepEqual(reader.read(), { revision, applications: [{ id: 'pc-000000000001', label: 'Uno', kind: 'game' }], icons: [{ id: 'pc-000000000001', png: 'iVBORw0KGgoAAAA=' }] });
    fs.writeFileSync(libraryPath(root), '{"revision":"x"}');
    assert.equal(reader.read().revision, '');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// #endregion

test('icone: mai quella dell\'installer o dell\'anticheat; vale il PNG che il programma porta con sé', { skip: process.platform !== 'win32' && 'percorsi di Windows' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-icone-'));
  const put = (file, size) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), Buffer.alloc(size)); };
  try {
    put('__Installer/Touchup.exe', 900); put('EAC.exe', 800); put('EpicOnlineServicesInstaller.exe', 700);
    put('bin/Gioco.exe', 100); put('bin/web/img/gioco_icon_128px.png', 10); put('bin/web/img/gioco_icon_512px.png', 50); put('bin/web/img/altro_icon.png', 90);
    assert.deepEqual(programsIn(root, fs, 'Gioco Demo').map((file) => path.basename(file)), ['Gioco.exe', 'gioco_icon_512px.png']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
