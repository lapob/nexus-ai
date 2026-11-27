const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'panelStore.ts')).href);
const page = (title, body = '') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;

test('sito live: estrae l ultima pagina completa, anche mentre viene scritta', async () => {
  const { extractSite } = await load();
  assert.equal(extractSite('Nessun codice qui'), null);
  assert.equal(extractSite('```html\n<div>frammento</div>\n```'), null, 'i frammenti restano nel pannello normale');
  assert.deepEqual(extractSite(`Ecco:\n\n\`\`\`html\n${page('A')}\n\`\`\`\nFatto.`), { html: `${page('A')}\n`, complete: true });
  const partial = extractSite('```html\n<!doctype html><html><body><h1>Ciao');
  assert.equal(partial.complete, false);
  assert.match(partial.html, /<h1>Ciao$/);
  assert.equal(extractSite(`\`\`\`html\n${page('Uno')}\n\`\`\`\n\`\`\`html\n${page('Due')}\n\`\`\``).html.includes('Due'), true);
});

test('sito live: si apre mentre nasce, segue le versioni, rispetta chiusura e versione scelta', async () => {
  const store = await load();
  const messages = [
    { id: 'u1', role: 'user', content: 'Creami un sito' },
    { id: 'a1', role: 'assistant', content: '```html\n<!doctype html><html><head><title>Pizzeria</title>' }
  ];
  const versions = store.siteVersions(messages);
  // Navigando senza scrittura in corso non si apre.
  store.syncSite('c1', versions, false);
  assert.equal(currentSite(store), null);
  store.syncSite('c1', versions, true);
  assert.equal(currentSite(store).versions.length, 1);
  assert.equal(currentSite(store).versions[0].complete, false);
  messages[1].content = `\`\`\`html\n${page('Pizzeria')}\n\`\`\``;
  store.syncSite('c1', store.siteVersions(messages), false);
  assert.equal(currentSite(store).versions[0].complete, true);
  messages.push({ id: 'u2', role: 'user', content: 'Rendi il titolo rosso' }, { id: 'a2', role: 'assistant', content: `\`\`\`html\n${page('Pizzeria rossa')}\n\`\`\`` });
  store.syncSite('c1', store.siteVersions(messages), true);
  assert.equal(currentSite(store).index, 1, 'passa alla versione nuova');
  store.showSiteVersion(0);
  store.syncSite('c1', store.siteVersions(messages), false);
  assert.equal(currentSite(store).index, 0, 'la versione scelta resta');
  store.closePanel();
  store.syncSite('c1', store.siteVersions(messages), true);
  assert.equal(currentSite(store), null, 'chiuso: non si riapre per la stessa versione');
  messages.push({ id: 'a3', role: 'assistant', content: `\`\`\`html\n${page('Pizzeria v3')}` });
  store.syncSite('c1', store.siteVersions(messages), true);
  assert.equal(currentSite(store).versions.length, 3, 'una versione nuova lo riapre');
  store.syncSite('c2', [], false);
  assert.equal(currentSite(store), null, 'cambiando conversazione si chiude');
});

function currentSite(store) { return store.peekPanel()?.site ?? null; }
