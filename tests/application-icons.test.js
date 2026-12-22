const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplicationIcons, iconSources } = require('../src/infrastructure/windows/application-icons');

const env = { LOCALAPPDATA: 'C:\\L', ProgramFiles: 'C:\\P', 'ProgramFiles(x86)': 'C:\\X', WINDIR: 'C:\\Windows' };
const PNG = 'iVBORw0KGgoAAAANSUhEUg==';

test('le icone arrivano solo dai programmi installati del catalogo e da sorgenti fisse', () => {
  const sources = iconSources({ env, exists: (file) => /vlc|notepad/.test(file), extra: { claude: 'shell:AppsFolder\\Claude' } });
  assert.deepEqual(sources.map(({ id }) => id), ['claude', 'notepad', 'vlc']);
  assert.match(sources[1].sources[0], /^shell:AppsFolder/);
});

test('una sola lettura per più richieste, immagini non valide scartate, nessun percorso nel comando', async () => {
  const calls = [];
  const icons = createApplicationIcons({ env, exists: () => true, execute: async (file, args, options) => {
    calls.push({ args, options });
    return { stdout: JSON.stringify({ vlc: PNG, brave: '<svg>', intruso: PNG }) };
  } });
  const [first, second] = await Promise.all([icons.read(), icons.read()]);
  assert.deepEqual(first, [{ id: 'vlc', png: PNG }]);
  assert.equal(first, second);
  await icons.read();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.at(-1).includes('vlc.exe'), false);
  assert.match(calls[0].options.env.NEXUS_ICON_SOURCES, /vlc\.exe/);
});

test('dopo un errore si aspetta un minuto prima di riprovare', async () => {
  let clock = 0, calls = 0;
  const icons = createApplicationIcons({ env, now: () => clock, exists: () => true, execute: async () => { calls += 1; throw new Error('no'); } });
  await assert.rejects(icons.read());
  assert.deepEqual(await icons.read(), []);
  clock = 60_001;
  await assert.rejects(icons.read());
  assert.equal(calls, 2);
});
