const test = require('node:test');
const assert = require('node:assert/strict');
const { catalogIconSources, readApplicationIcons } = require('../src/infrastructure/windows/application-icons');

const env = { LOCALAPPDATA: 'C:\\L', ProgramFiles: 'C:\\P', 'ProgramFiles(x86)': 'C:\\X', WINDIR: 'C:\\Windows' };
const PNG = 'iVBORw0KGgoAAAANSUhEUg==';

test('le icone arrivano solo dai programmi installati e, per le app dello Store, dal loro pacchetto', () => {
  const sources = catalogIconSources({ env, exists: (file) => /vlc|notepad/.test(file) });
  assert.deepEqual(sources.map(({ id }) => id), ['notepad', 'vlc']);
  assert.match(sources[0].sources[0], /^shell:AppsFolder/);
});

test('lettura a gruppi, immagini non valide scartate, nessun percorso nel comando', async () => {
  const calls = [];
  const sources = Array.from({ length: 45 }, (_, index) => ({ id: `app-${index}`, sources: [`C:\\privato\\${index}.exe`] }));
  const icons = await readApplicationIcons(sources, { env, execute: async (file, args, options) => {
    calls.push({ args, options });
    return { stdout: JSON.stringify({ 'app-0': PNG, 'app-1': '<svg>', intruso: PNG, 'app-44': PNG }) };
  } });
  assert.deepEqual(icons, [{ id: 'app-0', png: PNG }, { id: 'app-44', png: PNG }]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].args.at(-1).includes('privato'), false);
  assert.match(calls[0].options.env.NEXUS_ICON_SOURCES, /privato/);
});
