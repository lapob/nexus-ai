/**
 * @module scripts/capture-product-photos
 * @description Fotografa l'app desktop vera per il sito: profilo vuoto e temporaneo, finestra nascosta, conversazioni
 * dimostrative, in italiano e in inglese. Scrive in <sito>/public/products le immagini e in app/data/product-photos.json la versione fotografata,
 * che il test del sito confronta con quella pubblicata.
 *
 * Uso: npm run site:photos -- --site=<cartella del sito>
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const site = path.resolve(process.argv.find((value) => value.startsWith('--site='))?.slice(7) || path.join(root, '..', '.SITE'));
const WIDTH = 1280, HEIGHT = 720, SCALE = 2;
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// #region 01 — Contenuti dimostrativi

const now = Date.now(), DAY = 86_400_000;
const chat = (id, title, question, answer, age) => ({
  id, title, createdAt: now - age, updatedAt: now - age,
  turns: [{ role: 'user', content: question, createdAt: now - age }, { role: 'assistant', content: answer, createdAt: now - age }]
});
const CHATS = { it: [
  chat('viaggio', 'Tre giorni a Lisbona', 'Organizza tre giorni a Lisbona a piedi, senza corse.', '## Tre giorni, un quartiere alla volta\n\n| Giorno | Mattina | Pomeriggio |\n|---|---|---|\n| 1 | Alfama e il castello | Miradouro da Graça |\n| 2 | Belém e la torre | LX Factory |\n| 3 | Chiado | Tram 28 fino a Estrela |\n\n**Un consiglio:** comincia da Alfama appena sveglio. Le scale sono in ombra e i vicoli ancora vuoti.\n\n- Scarpe comode: il selciato è liscio.\n- A Belém conviene arrivare all’apertura.\n- Il terzo giorno resta leggero, per tornare dove ti è piaciuto di più.', 3_600_000),
  chat('codice', 'Ordinare i file per data', 'Scrivi una funzione che raggruppa i file per mese.', 'Ecco una versione breve, senza dipendenze:\n\n```js\nfunction groupByMonth(files) {\n  const months = new Map();\n  for (const file of files) {\n    const key = file.date.toISOString().slice(0, 7);\n    months.set(key, [...(months.get(key) ?? []), file]);\n  }\n  return months;\n}\n```\n\n`Map` conserva l’ordine di arrivo: se i file sono già ordinati, lo sono anche i mesi.', 7_200_000),
  chat('cena', 'Menu per sei persone', 'Un menu semplice per sei.', 'Antipasto, primo e dolce, tutto preparabile prima.', DAY),
  chat('studio', 'Riassunto di storia', 'Riassumi il Rinascimento.', 'Il Rinascimento in cinque punti.', 2 * DAY),
  chat('lettera', 'Lettera di presentazione', 'Migliora la mia lettera.', 'Ho reso il testo più diretto.', 9 * DAY)
], en: [
  chat('viaggio', 'Three days in Lisbon', 'Plan three days in Lisbon on foot, no rushing.', '## Three days, one district at a time\n\n| Day | Morning | Afternoon |\n|---|---|---|\n| 1 | Alfama and the castle | Miradouro da Graça |\n| 2 | Belém and the tower | LX Factory |\n| 3 | Chiado | Tram 28 to Estrela |\n\n**A tip:** start with Alfama as soon as you’re up. The steps are in the shade and the alleys still empty.\n\n- Comfortable shoes: the cobbles are smooth.\n- In Belém it pays to arrive at opening time.\n- The third day stays light, so you can go back to what you liked most.', 3_600_000),
  chat('codice', 'Group files by month', 'Write a function that groups files by month.', 'Here is a short version, with no dependencies:\n\n```js\nfunction groupByMonth(files) {\n  const months = new Map();\n  for (const file of files) {\n    const key = file.date.toISOString().slice(0, 7);\n    months.set(key, [...(months.get(key) ?? []), file]);\n  }\n  return months;\n}\n```\n\n`Map` keeps the order of arrival: if the files are already sorted, so are the months.', 7_200_000),
  chat('cena', 'Menu for six people', 'A simple menu for six.', 'Starter, main and dessert, all ready ahead of time.', DAY),
  chat('studio', 'History summary', 'Summarize the Renaissance.', 'The Renaissance in five points.', 2 * DAY),
  chat('lettera', 'Cover letter', 'Improve my letter.', 'I made the text more direct.', 9 * DAY)
] };
const STATE = {
  conversations: [], pinned: ['viaggio'], projects: [], projectOf: {}, projectView: null, activeId: null, mode: 'fast',
  preferences: { responseStyle: 'natural', tone: 'neutral', responseLanguage: 'auto' }
};
const node = (id) => `document.querySelector('.orbit-node[data-id="${id}"]')?.click()`;
const open = (title) => `[...document.querySelectorAll('.conversation > button:first-child')].find((item) => item.textContent.trim() === ${JSON.stringify(title)})?.click()`;
/** Ogni foto: il gesto da fare e l'elemento che deve comparire. */
const PHOTOS = [
  { name: 'desktop-home', act: () => '', ready: '.composer' },
  { name: 'desktop-conversation', act: (lang) => open(CHATS[lang][0].title), ready: 'table' },
  { name: 'desktop-code', act: (lang) => open(CHATS[lang][1].title), ready: 'pre' },
  { name: 'desktop-search', act: () => node('search'), ready: '[role=dialog] input' }
];

// #endregion

// #region 02 — App e DevTools

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}

async function findPage(port, child) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`App chiusa prima del tempo (codice ${child.exitCode}).`);
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(500) })).json();
      const page = pages.find((target) => target.type === 'page' && target.url.startsWith('nexus://app/'));
      if (page) return page;
    } catch { /* l'app si sta aprendo */ }
    await delay(50);
  }
  throw new Error('La finestra dell’app non risponde.');
}

async function connect(url) {
  const socket = new WebSocket(url), waiting = new Map();
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data), entry = waiting.get(message.id);
    if (!entry) return;
    waiting.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message)); else entry.resolve(message.result);
  });
  socket.addEventListener('close', () => { for (const entry of waiting.values()) entry.reject(new Error('App chiusa durante le foto.')); });
  let last = 0;
  const send = (method, params = {}) => new Promise((resolve, reject) => { if (socket.readyState !== WebSocket.OPEN) { reject(new Error('App chiusa durante le foto.')); return; } last += 1; waiting.set(last, { resolve, reject }); socket.send(JSON.stringify({ id: last, method, params })); });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  return { send, run, close: () => socket.close() };
}

async function waitFor(page, expression, message) {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (await page.run(expression).catch(() => false)) return;
    await delay(50);
  }
  throw new Error(message);
}

// #endregion

// #region 03 — Foto

/** Motore finto: dice solo «pronto», così l'app mostra il suo stato normale senza accendere l'AI. Non risponde a domande. */
const MODEL = 'gemma4:demo';
const engine = http.createServer((request, response) => {
  const body = { '/api/version': { version: '0.0.0' }, '/api/tags': { models: [{ name: MODEL, model: MODEL, size: 1, digest: 'demo', details: {} }] } }[request.url];
  response.writeHead(body ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(body || { error: 'demo' }));
});

/** Un'app per foto: la modalità di prova si chiude da sola dopo pochi secondi. */
async function capture(photo, lang) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-photos-')), port = await freePort();
  // Archivio vuoto: le foto non dipendono dalle note di questo PC e non possono mostrarle.
  const child = spawn(require('electron'), ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, NEXUS_SMOKE_TEST: '1', NEXUS_SMOKE_ALLOW_GPU: '1', NEXUS_SMOKE_HOLD_MS: '15000', NEXUS_SMOKE_DEBUG_PORT: String(port), NEXUS_SHARED_DATA_ROOT: profile,
      NEXUS_AI_PROVIDER: 'ollama', NEXUS_OLLAMA_BASE_URL: `http://127.0.0.1:${engine.address().port}`, NEXUS_AI_CHAT_MODEL: MODEL, NEXUS_AI_FAST_MODEL: MODEL }
  });
  const closed = new Promise((resolve) => child.once('exit', resolve)), limit = setTimeout(() => child.kill(), 40_000);
  try {
    const page = await connect((await findPage(port, child)).webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await page.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE, mobile: false });
    // La cronologia vera non si tocca mai: il profilo dev'essere nuovo.
    await waitFor(page, "typeof window.nexus?.listConversationHistory === 'function'", 'Ponte dell’app assente.');
    if (await page.run('window.nexus.listConversationHistory().then((items) => items.length)') !== 0) throw new Error('Il profilo di prova contiene già conversazioni: foto annullate.');
    await page.run(`(async () => { for (const item of ${JSON.stringify(CHATS[lang])}) await window.nexus.saveConversationHistory(item); })()`);
    // Scritto prima dell'app: il salvataggio in chiusura della pagina precedente non lo sovrascrive.
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('nxs.language', '${lang}');localStorage.setItem('nxs.next.state.v1', ${JSON.stringify(JSON.stringify(STATE))})` });
    await page.run('window.__old = true');
    await page.send('Page.reload');
    await waitFor(page, "!window.__old && Boolean(document.querySelector('.composer'))", `${photo.name}: l’app non è ripartita.`);
    await delay(1_200);
    const act = photo.act(lang);
    if (act) await page.run(act);
    await waitFor(page, `Boolean(document.querySelector(${JSON.stringify(photo.ready)}))`, `${photo.name}: contenuto assente.`);
    await delay(2_500);
    const { data } = await page.send('Page.captureScreenshot', { format: 'webp', quality: 86 });
    page.close();
    return [`${photo.name}${lang === 'it' ? '' : `-${lang}`}.webp`, Buffer.from(data, 'base64')];
  } finally {
    clearTimeout(limit);
    child.kill();
    await Promise.race([closed, delay(3_000)]);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

async function main() {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), shots = [];
  await new Promise((resolve) => engine.listen(0, '127.0.0.1', resolve));
  try { for (const lang of Object.keys(CHATS)) for (const photo of PHOTOS) shots.push(await capture(photo, lang)); } finally { engine.close(); engine.closeAllConnections(); }
  // Si scrive solo se sono riuscite tutte: mai foto di versioni diverse insieme.
  for (const [name, bytes] of shots) { fs.writeFileSync(path.join(site, 'public', 'products', name), bytes); console.log(`${name}: ${Math.round(bytes.length / 1024)} KiB`); }
  fs.writeFileSync(path.join(site, 'app', 'data', 'product-photos.json'), `${JSON.stringify({ version, width: WIDTH, height: HEIGHT }, null, 2)}\n`);
  console.log(`Foto dell’app ${version} aggiornate.`);
}

// #endregion

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
