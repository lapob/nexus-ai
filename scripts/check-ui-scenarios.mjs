/**
 * @module scripts/check-ui-scenarios
 * @description Scenari visivi reali della web app (web-dist) in Chrome: nessun errore, nessuno scorrimento orizzontale,
 * target tattili ≥ 32 px, axe senza violazioni gravi, elementi chiave presenti. Catture in qa-artifacts/ui-scenarios.
 * Uso: npm run build:web && npm run check:ui
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { SANDBOX_HOST_HTML, sandboxHostPolicy } = (await import(pathToFileURL(path.join(root, 'src', 'shared', 'sandbox-host.js')).href)).default;
const dist = path.join(root, 'web-dist');
const out = path.join(root, 'qa-artifacts', 'ui-scenarios');

// #region 01 — Dipendenze (Playwright e axe del repository o del sito vicino; Chrome di sistema)

function resolveModule(relative) {
  // Anche da una copia di lavoro in .worktrees, dove il sito sta un livello più su.
  for (const base of [path.join(root, 'node_modules'), path.join(root, '..', '.SITE', 'node_modules'), path.join(root, '..', '..', '.SITE', 'node_modules')]) {
    const candidate = path.join(base, relative);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}
const playwrightPath = resolveModule('playwright/index.mjs');
const axePath = resolveModule('axe-core/axe.min.js');
if (!playwrightPath) { console.error('Playwright non trovato (né qui né in ../.SITE): scenari non eseguiti.'); process.exit(2); }
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('web-dist assente: esegui prima npm run build:web.'); process.exit(2); }
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const office = await import('./office-fixtures.mjs');
const axeSource = axePath ? fs.readFileSync(axePath, 'utf8') : '';

// #endregion

// #region 02 — Server statico confinato a web-dist

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://local').pathname);
  // API simulate: il servizio risulta pronto, senza voce; nessuna richiesta esce dalla macchina.
  // Icona e manifest li serve il gateway, non web-dist.
  if (['/favicon.ico', '/nexus-icon.png', '/manifest.webmanifest'].includes(pathname)) { response.writeHead(204).end(); return; }
  if (pathname === '/api/guest/bootstrap') { response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ token: 'scenario-token', expiresAt: Date.now() + 3_600_000 })); return; }
  // Risposta in streaming lenta (fasi + 120 token in ~4 s) per provare lo scorrimento durante la generazione.
  if (pathname === '/api/guest/messages/stream') {
    response.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const events = [
      { type: 'phase', activity: { text: 'Comprendo la richiesta…', phase: 'work', step: 'understand' } },
      { type: 'research', stage: 'search', queries: ['parole di prova'] },
      { type: 'research', stage: 'sources', sources: ['uno', 'due', 'tre'].map((name) => ({ title: `Pagina ${name}`, url: `https://${name}.example.org/pagina` })) },
      { type: 'research', stage: 'icon', host: 'uno.example.org', icon: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="8" fill="#0a7"/></svg>').toString('base64') },
      { type: 'research', stage: 'read', url: 'https://uno.example.org/pagina' },
      ...Array.from({ length: 24 }, (_, i) => ({ type: 'thought', text: `Pensiero numero ${i}: metto in fila le parole.\n` })),
      ...Array.from({ length: 120 }, (_, i) => ({ type: 'token', token: i % 12 === 11 ? `parola ${i}.\n\n` : `parola ${i} ` })),
      { type: 'complete' }
    ];
    let index = 0;
    const timer = setInterval(() => {
      if (index >= events.length || response.destroyed) { clearInterval(timer); response.end(); return; }
      response.write(`${JSON.stringify(events[index])}\n`); index += 1;
    }, 35);
    request.on('close', () => clearInterval(timer));
    return;
  }
  // Traduttore finto: tutto maiuscolo, con le parole formattate in ordine inverso come farebbe un'altra lingua. Il primo giro è in fila.
  if (pathname === '/api/guest/translate') {
    let body = '';
    request.on('data', (chunk) => { body += chunk; }).on('end', () => {
      const { texts } = JSON.parse(body);
      const turned = (text) => { const parts = text.match(/<(\d+)>[\s\S]*?<\/\1>/g); return (parts ? parts.reverse().join('') : text).toUpperCase(); };
      setTimeout(() => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ texts: texts.map(turned) })), 250);
    });
    return;
  }
  if (pathname === '/readyz' || pathname.startsWith('/api/')) { response.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'); return; }
  const target = path.resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!target.startsWith(dist + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(response);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

// #endregion

// #region 03 — Dati sintetici (nessun contenuto reale)

/**
 * Ponte IPC del desktop simulato (serializzato nella pagina da addInitScript): dati sintetici per il Centro
 * di controllo; ogni altro metodo risponde vuoto, gli abbonamenti `on…` restituiscono la disiscrizione.
 */
function fakeDesktopBridge() {
  const answers = {
    bootstrap: { settings: { autoSelectModel: true, responseStyle: 'natural', userName: 'Prova', assistantName: 'NexusNXS', temperature: 0.4, memoryEnabled: true } },
    saveSettings: { autoSelectModel: true },
    health: { ok: true, status: 'ready' },
    listModels: [{ name: 'qwen3:14b', size: 9.3e9, capabilities: { chat: true } }, { name: 'gemma3:12b', size: 8.1e9, capabilities: { chat: true } }],
    provisioningStatus: { profiles: [], recommended: null, installed: [] },
    linkProjectFolder: 'Appunti',
    listConversationHistory: [], voiceCapabilities: { available: false }, neuralVoiceCapabilities: { available: false },
    updateStatus: { state: 'idle', currentVersion: '0.0.0-prova' }
  };
  // Abbonamenti e chiamate registrati: gli scenari possono simulare eventi del processo principale.
  const listeners = {};
  const calls = [];
  Object.defineProperty(window, '__nxsBridge', { value: { listeners, calls }, configurable: true });
  const bridge = new Proxy({}, { get: (_target, name) => {
    if (name === 'then') return undefined;
    if (name === 'streamChat') return async () => ({ ok: true });
    if (name === 'listProjects') return async () => (JSON.parse(localStorage.getItem('nxs.next.state.v1') || '{}').projects ?? []).map((project) => ({ ...project, conversations: [] }));
    if (typeof name === 'string' && name.startsWith('on')) return (listener) => { listeners[name] = listener; return () => { delete listeners[name]; }; };
    return async (...args) => { calls.push([name, ...args]); return name in answers ? structuredClone(answers[name]) : null; };
  } });
  Object.defineProperty(window, 'nexus', { value: bridge, configurable: true });
}

const now = Date.now();
const day = 86_400_000;
const msg = (id, role, content, at, extra = {}) => ({ id, role, content, createdAt: at, ...extra });
const thread = {
  activeId: 'c1', mode: 'fast', pinned: ['c3'], preferences: { responseStyle: 'natural', tone: 'neutral', responseLanguage: 'auto' },
  conversations: [
    { id: 'c1', title: 'Piano della settimana', createdAt: now - 60_000, updatedAt: now - 30_000, messages: [
      msg('m1', 'user', 'Organizza la mia settimana: palestra tre volte e consegna venerdì.', now - 60_000),
      msg('m2', 'assistant', 'Settimana bilanciata:\n\n| Giorno | Mattina |\n|---|---|\n| Lunedì | Struttura |\n| Venerdì | Consegna |', now - 50_000, { requestId: 'r1' }),
      msg('m3', 'user', 'Rendila più leggera il mercoledì', now - 40_000),
      msg('m4', 'assistant', 'Certo: il mercoledì diventa', now - 30_000, { interrupted: true })
    ] },
    { id: 'c2', title: 'Ricetta', createdAt: now - day, updatedAt: now - day, messages: [msg('a', 'user', 'ricetta?', now - day)] },
    { id: 'c3', title: 'Idee regalo', createdAt: now - 3 * day, updatedAt: now - 3 * day, messages: [msg('b', 'user', 'idee?', now - 3 * day)] },
    { id: 'c4', title: 'Script di backup', createdAt: now - 12 * day, updatedAt: now - 12 * day, messages: [msg('c', 'user', 'backup', now - 12 * day)] }
  ]
};
// L'ingresso pubblico è chiuso; quando riapre (scenario «closed-reopen») si entra senza toccare nulla.
// Tre rami della stessa chat: una domanda riscritta e una risposta diversa.
const branched = { ...thread, familyOf: { c1: 'c1', c5: 'c1', c6: 'c1' }, conversations: [...thread.conversations,
  { id: 'c5', title: 'Piano della settimana', createdAt: now - 60_000, updatedAt: now - 25_000, messages: [...thread.conversations[0].messages.slice(0, 2), msg('m5', 'user', 'Sposta tutte le palestre al mattino presto e lascia libero il fine settimana per la famiglia', now - 28_000), msg('m6', 'assistant', 'Fatto.', now - 25_000)] },
  { id: 'c6', title: 'Piano della settimana', createdAt: now - 60_000, updatedAt: now - 20_000, messages: [thread.conversations[0].messages[0], msg('m7', 'assistant', 'Versione più breve.', now - 20_000)] }
] };
const branchTour = async (page) => {
  const said = () => page.locator('.message.user').last().innerText();
  await page.locator('.branch-switch').last().waitFor();
  if (await page.locator('.branch-switch').count() !== 2) throw new Error('attesi due punti di divisione');
  await page.locator('.branch-switch').last().getByLabel('Versione successiva').click(); await page.waitForTimeout(700);
  if (!/mattino presto/.test(await said())) throw new Error('la versione successiva non si apre');
  await page.locator('.branch-count').last().click(); await page.waitForSelector('.branch-map'); await page.waitForTimeout(900);
  if (await page.locator('.branch-row > button:first-of-type').count() !== 3) throw new Error('attesi tre rami nella mappa');
};
// Dalla mappa al confronto: parole diverse in luce, turni alla stessa altezza, Esc torna alla mappa.
const compareTour = async (page) => {
  await branchTour(page);
  await page.locator('[aria-label^="Confronta con"]').first().click(); await page.waitForSelector('.compare-head'); await page.waitForTimeout(500);
  const read = await page.evaluate(() => ({ shared: document.querySelector('.compare-shared')?.textContent, turns: [...document.querySelectorAll('.compare-turn')].map((item) => Math.round(item.getBoundingClientRect().top)), wide: document.querySelector('.branch-map').scrollWidth - document.querySelector('.branch-map').clientWidth }));
  if (read.shared !== '2 messaggi in comune' || read.turns.length !== 4 || read.turns[0] !== read.turns[1] || read.turns[2] !== read.turns[3] || read.wide > 0) throw new Error(`confronto fuori posto: ${JSON.stringify(read)}`);
  await page.keyboard.press('Escape'); await page.waitForSelector('.branch-tree');
  await page.locator('[aria-label^="Confronta con"]').first().click(); await page.waitForSelector('.compare-head');
};
// Due parti scelte, una per ramo: i numeri seguono i tocchi e il ramo nuovo tiene la domanda.
const mergeTour = async (page) => {
  await page.locator('.compare-part').last().click(); await page.locator('.compare-pick').first().click();
  const order = await page.locator('.compare-pick').allInnerTexts();
  if (order.at(-1) !== '1' || order[0] !== '2') throw new Error(`ordine delle parti: ${order}`);
  await page.waitForTimeout(300);
};
// Foglio della traduzione con documenti veri: il file scaricato si rilegge parte per parte.
const translateTour = async (page) => {
  const parts = async (label, name, build, checks) => {
    const source = await build();
    await page.setInputFiles('.translate-sheet input[type="file"]', { name, mimeType: 'application/octet-stream', buffer: source });
    const waiting = page.waitForEvent('download');
    await page.locator('.translate-sheet .primary-small', { hasText: 'Traduci' }).click();
    const file = await waiting;
    if (file.suggestedFilename() !== name.replace('.', ' (inglese).')) throw new Error(`nome errato: ${file.suggestedFilename()}`);
    const kept = path.join(out, `tradotto-${name}`);
    await file.saveAs(kept);
    const [before, after] = [source, fs.readFileSync(kept)].map((bytes) => office.readZip(new Uint8Array(bytes)));
    if (before.map((item) => item.name).join() !== after.map((item) => item.name).join() || Buffer.compare(before.at(-1).raw, after.at(-1).raw)) throw new Error(`${label}: parti cambiate o immagine toccata`);
    for (const [part, wanted] of checks) { const text = await office.readPart(after, part); for (const piece of [wanted].flat()) if (!text.includes(piece)) throw new Error(`${label}, ${part}: manca «${piece}» in ${text.slice(-900)}`); }
  };
  await page.click('textarea[aria-label="Messaggio"]'); await page.keyboard.type('/documento'); await page.keyboard.press('Enter'); await page.waitForSelector('.translate-sheet'); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'translate-vuoto.png') });
  // Le parole colorate cambiano posto con il loro colore; «ross» + «a» è un tratto solo; numeri e tabulazione restano.
  await parts('Word', 'Relazione.docx', office.docx, [['word/document.xml', ['IL VIAGGIO', '<w:pStyle w:val="Heading1"/>', '<w:b/></w:rPr><w:t xml:space="preserve">ROSSA</w:t>', '<w:color w:val="FF0000"/></w:rPr><w:t xml:space="preserve">CASA </w:t>', '<w:tab/>', '1.250,00', 'NOSTRO SITO', 'r:id="rId3"', 'CITTÀ', '<w:tblGrid>']],
    ['word/header1.xml', 'RELAZIONE ANNUALE'], ['word/styles.xml', 'w:val="en-US"']]);
  const text = await office.readPart(office.readZip(new Uint8Array(fs.readFileSync(path.join(out, 'tradotto-Relazione.docx')))), 'word/document.xml');
  if (!(text.indexOf('ROSSA') < text.indexOf('CASA ') && text.indexOf('CASA ') < text.indexOf('LA '))) throw new Error('le parole formattate non seguono il nuovo ordine');
  await parts('Excel', 'Spese.xlsx', office.xlsx, [['xl/sharedStrings.xml', ['VOCE', 'AFFITTO &amp; LUCE']], ['xl/tables/table1.xml', ['name="VOCE"', 'name="IMPORTO"']], ['xl/worksheets/sheet1.xml', '<f>SUM(B2:B2)*2</f>']]);
  await parts('PowerPoint', 'Slide.pptx', office.pptx, [['ppt/slides/slide1.xml', ['<a:t>PRIMA</a:t>', '<a:br/>', '<a:t>SECONDA RIGA</a:t>', 'lang="en-US" b="1"']]]);
  await parts('OpenDocument', 'Testo.odt', office.odt, [['content.xml', ['TITOLO', 'text:style-name="T1">PAROLA']]]);
  await page.setInputFiles('.translate-sheet input[type="file"]', { name: 'scansione.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  if (!/PDF/.test(await page.innerText('.translate-note'))) throw new Error('il PDF non viene spiegato');
  await page.setInputFiles('.translate-sheet input[type="file"]', { name: 'Relazione annuale con un nome abbastanza lungo.docx', mimeType: 'application/octet-stream', buffer: await office.docx() });
};
// Originale e traduzione nello stesso file: a fronte in Word e OpenDocument, gemelle in PowerPoint, nella stessa cella in Excel.
const bothTour = async (page) => {
  const make = async (name, build, wanted, file = name.replace('.', ' (originale e inglese).')) => {
    await page.setInputFiles('.translate-sheet input[type="file"]', { name, mimeType: 'application/octet-stream', buffer: await build() });
    const waiting = page.waitForEvent('download'); await page.locator('.translate-sheet .primary-small', { hasText: 'Traduci' }).click(); const done = await waiting;
    if (done.suggestedFilename() !== file) throw new Error(`nome errato: ${done.suggestedFilename()}`);
    const kept = path.join(out, `doppio-${name}`); await done.saveAs(kept);
    const bytes = fs.readFileSync(kept);
    const archive = /\.(docx|xlsx|pptx|odt)$/.test(name) ? office.readZip(new Uint8Array(bytes)) : null;
    for (const [part, pieces] of wanted) { const text = archive ? await office.readPart(archive, part) : bytes.toString('utf8'); let from = 0; for (const piece of pieces) { const at = text.indexOf(piece, from); if (at < 0) throw new Error(`${name}, ${part}: manca in ordine «${piece}» in ${text.slice(-1500)}`); from = at; } }
  };
  await page.click('textarea[aria-label="Messaggio"]'); await page.keyboard.type('/documento'); await page.keyboard.press('Enter'); await page.waitForSelector('.translate-sheet');
  await page.click('.translate-both'); if (await page.getAttribute('.translate-both', 'aria-pressed') !== 'true') throw new Error('il testo a fronte non si accende');
  await make('Relazione.docx', office.docx, [['word/document.xml', ['<w:tbl>', 'Il viaggio', '</w:tc><w:tc>', 'IL VIAGGIO', 'casa ', 'ROSSA', 'Costo:', 'COSTO:', 'Nome', 'NOME', 'Primo punto', '<w:numId w:val="0"/>', 'PRIMO PUNTO', 'Indice uno', '"begin"', 'INDICE UNO', 'INDICE DUE', '"end"', 'Ultima riga', 'ULTIMA RIGA', '</w:tbl><w:p>', '<w:sectPr>']], ['word/styles.xml', ['w:val="it-IT"']], ['word/header1.xml', ['Relazione annuale', 'RELAZIONE ANNUALE']]]);
  await make('Spese.xlsx', office.xlsx, [['xl/worksheets/sheet1.xml', ['<cols', 'customWidth="1"', '<sheetData', '<f>SUM(B2:B2)*2</f>']], ['xl/sharedStrings.xml', ['Voce / VOCE', 'Affitto &amp; luce / AFFITTO &amp; LUCE']], ['xl/tables/table1.xml', ['name="Voce / VOCE"']]]);
  await make('Lezione.pptx', office.deck, [['ppt/presentation.xml', ['id="256"', 'id="258"', 'id="257"', 'p14:sldId id="256"', 'p14:sldId id="258"', 'p14:sldId id="257"']], ['ppt/slides/slide1.xml', ['Benvenuti']], ['ppt/slides/slide3.xml', ['BENVENUTI']], ['ppt/notesSlides/notesSlide2.xml', ['PARLARE PIANO']], ['ppt/notesSlides/_rels/notesSlide2.xml.rels', ['/ppt/slides/slide3.xml']], ['ppt/slides/_rels/slide3.xml.rels', ['/ppt/notesSlides/notesSlide2.xml']], ['[Content_Types].xml', ['/ppt/slides/slide3.xml']]]);
  await make('Testo.odt', office.odt, [['content.xml', ['<table:table', 'Titolo', 'TITOLO', 'parola', 'PAROLA']]]);
  await make('Pagina.html', async () => Buffer.from('<!doctype html><title>Casa</title><h1 id="a">Ciao</h1><ul><li>uno</li></ul>'), [['', ['Casa / CASA', 'grid', '>Ciao</h1>', 'CIAO</h1>', '<li>uno<div lang="en">UNO</div></li>']]]);
  await make('Film.srt', async () => Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nCiao\n'), [['', ['Ciao\nCIAO']]]);
};
const projects = { ...thread, projectView: 'p1', projectOf: { c1: 'p1', c4: 'p1' }, projects: [
  { id: 'p1', name: 'Tesi di laurea', instructions: 'Rispondi come relatore.', files: [{ id: 'f1', name: 'indice.md', size: 2048, text: '# Indice' }], createdAt: now, updatedAt: now },
  { id: 'p2', name: 'Casa nuova', instructions: '', files: [], createdAt: now, updatedAt: now }
] };
// Revisione delle azioni dell'agente: due file (uno nuovo, uno modificato) in attesa e un comando già rifiutato.
const reviewLines = (start, kinds) => kinds.map((kind, index) => ({ kind, text: kind === '+' ? `  return somma(${index}) // nuova riga con un testo abbastanza lungo da scorrere` : `  const parte${index} = calcola(${index});`, old: kind === '+' ? null : start + index, new: kind === '-' ? null : start + index }));
const reviews = { ...thread, activeId: 'c8', conversations: [{ id: 'c8', title: 'Revisione agente', createdAt: now, updatedAt: now, messages: [
  msg('v1', 'user', 'Aggiungi la somma al modulo e crea il test', now - 9000),
  msg('v2', 'assistant', 'Ecco le modifiche da approvare.', now - 8000, { approvals: [
    { ticketId: '22222222-2222-4222-8222-222222222222', tool: 'write_files', label: 'Crea progetto', risk: 'high', rollback: 'automatic', expiresAt: now + 3_600_000, text: '', status: 'pending', files: [
      { path: 'src/calcolo.js', status: 'modified', added: 2, removed: 1, truncated: false, hunks: [{ oldStart: 10, newStart: 10, lines: reviewLines(10, [' ', ' ', '-', '+', '+', ' ', ' ']) }] },
      { path: 'test/calcolo.test.js', status: 'created', added: 3, removed: 0, truncated: false, hunks: [{ oldStart: 0, newStart: 1, lines: reviewLines(1, ['+', '+', '+']) }] }
    ] },
    { ticketId: '33333333-3333-4333-8333-333333333333', tool: 'run_shell', label: 'Esegui comando di sistema', risk: 'critical', rollback: 'manual', expiresAt: now - 1000, text: '', status: 'denied', command: 'npm test', cwd: '.', files: [] },
    // Scrittura già autorizzata con la verifica automatica fallita: l'agente sta correggendo.
    { ticketId: '44444444-4444-4444-8444-444444444444', tool: 'write_file', label: 'Crea o modifica file', risk: 'high', rollback: 'automatic', expiresAt: now - 1000, text: '', status: 'approved', files: [
      { path: 'src/somma.js', status: 'created', added: 3, removed: 0, truncated: false, hunks: [] }
    ], check: { status: 'failed', checked: 1, errors: [{ file: 'src/somma.js', line: 2, message: "Unexpected token ';' con una spiegazione abbastanza lunga da andare a capo sul telefono" }] } }
  ] })
] }, ...thread.conversations] };const longCode = Array.from({ length: 16 }, (_, i) => `  const valore${i} = calcola(${i}); // passo ${i} di una funzione lunga`).join('\n');
const artifacts = { ...thread, activeId: 'c9', conversations: [{ id: 'c9', title: 'Artefatti', createdAt: now, updatedAt: now, messages: [
  msg('p1', 'user', 'Codice, SVG e CSV', now - 9000),
  msg('p2', 'assistant', `Codice:\n\n\`\`\`ts\nfunction lunga() {\n${longCode}\n}\n\`\`\`\n\nLogo:\n\n\`\`\`svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#5ee7df"/></svg>\n\`\`\`\n\nDati:\n\n\`\`\`csv\nmese,vendite\ngennaio,120\nfebbraio,"1.400"\n\`\`\``, now - 8000, { requestId: 'rq' })
] }, ...thread.conversations] };

const desktop = { width: 1366, height: 860 };
const mobile = { width: 390, height: 844 };
/** Conta i fotogrammi in cui la casella del messaggio copre i pulsanti della home. */
const watchArrival = () => {
  window.nxsOverlap = { frames: 0, covered: 0 };
  const look = () => {
    const form = document.querySelector('.composer')?.getBoundingClientRect();
    const chips = [...document.querySelectorAll('.category, .suggestions .chip')].map((chip) => chip.getBoundingClientRect());
    if (form && chips.length) { window.nxsOverlap.frames += 1; if (chips.some((chip) => chip.top < form.bottom - 1 && chip.bottom > form.top + 1)) window.nxsOverlap.covered += 1; }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};
const expectClearArrival = async (page) => {
  const seen = await page.evaluate(() => window.nxsOverlap);
  if (!seen.frames || seen.covered) throw new Error(`la casella copre i pulsanti in ${seen.covered} fotogrammi su ${seen.frames}`);
};

/** Chiusa: nucleo al centro, «Non disponibile» sotto senza toccarlo, nessun comando raggiungibile. */
const expectShut = async (page) => {
  await page.waitForSelector('[data-access="shut"]:not([data-turn])');
  await page.waitForTimeout(900);
  const found = await page.evaluate(() => {
    const reach = [...document.querySelectorAll('button, a[href], input, textarea, [tabindex="0"]')].filter((element) => !element.closest('.window-layer') && element.checkVisibility({ visibilityProperty: true })).map((element) => element.getAttribute('aria-label') || element.className);
    const core = document.querySelector('.core-layer .core').getBoundingClientRect(), note = document.querySelector('.access-scene h1'), range = document.createRange(); range.selectNodeContents(note);
    const text = range.getBoundingClientRect();
    return { reach, words: document.body.innerText.trim(), dx: core.left + core.width / 2 - innerWidth / 2, dy: core.top + core.height / 2 - innerHeight / 2, gap: text.top - (innerHeight / 2 + core.height * .15), foot: innerHeight - text.bottom };
  });
  if (found.reach.length) throw new Error(`comandi raggiungibili da chiusa: ${found.reach.slice(0, 4).join(', ')}`);
  if (found.words !== 'Non disponibile') throw new Error(`da chiusa si legge: ${found.words.slice(0, 200)}`);
  if (Math.abs(found.dx) > 2 || Math.abs(found.dy) > 2) throw new Error(`nucleo fuori centro: ${found.dx} ${found.dy}`);
  if (found.gap < 8 || found.foot < 16) throw new Error(`scritta troppo vicina: ${JSON.stringify(found)}`);
};
const expectOpen = async (page) => {
  await page.waitForTimeout(900);
  if (!(await page.locator('textarea[aria-label="Messaggio"]').isVisible()) || (await page.locator('.access-scene').count())) throw new Error('riaperta ma non tornata');
};

const scenarios = [
  { name: 'home-arrival', viewport: desktop, init: watchArrival, run: expectClearArrival, expect: ['.composer[data-home="true"]'] },
  { name: 'home-arrival-new', viewport: desktop, state: thread, init: watchArrival, run: async (page) => {
    await page.keyboard.press('Control+Shift+KeyO');
    if (!(await page.locator('.welcome h2').count())) await page.locator('button', { hasText: /^Nuova$/ }).first().click();
    await page.waitForSelector('.composer[data-home="true"]'); await page.waitForTimeout(900); await expectClearArrival(page);
  }, expect: ['.welcome h2'] },
  { name: 'home-desktop', viewport: desktop, run: async (page) => { if (await page.locator('.suggestions').count()) throw new Error('gli esempi compaiono senza scegliere un tema'); await page.click('.category'); }, expect: ['.welcome h2', '.welcome > p', '.suggestions .chip'] },
  { name: 'home-short', viewport: { width: 1024, height: 640 }, expect: ['.welcome h2'] },
  { name: 'home-mobile', viewport: mobile, mobile: true, expect: ['.welcome h2'] },
  { name: 'home-landscape', viewport: { width: 844, height: 390 }, reducedMotion: 'reduce', expect: ['.welcome h2'] },
  // Privata, spenta o irraggiungibile: a ogni misura solo il nucleo e due parole, niente da toccare.
  ...[desktop, { width: 1920, height: 1080 }, { width: 2560, height: 1080 }, { width: 1024, height: 640 }, { width: 768, height: 1024 }, { width: 844, height: 390 }, mobile, { width: 320, height: 568 }].flatMap((viewport, index) => [
    { name: `shut-private-${viewport.width}`, viewport, mobile: viewport.width < 600, closed: true, state: index % 2 ? thread : undefined, run: expectShut },
    { name: `shut-off-${viewport.width}`, viewport, mobile: viewport.width < 600, offline: index % 2 ? true : 'paused', state: index % 2 ? undefined : thread, run: expectShut }
  ]),
  // Nell'app desktop i controlli della finestra restano cliccabili anche con l'AI privata, a ogni misura.
  { name: 'closed-window', viewport: desktop, closed: true, init: () => {
    window.windowCalls = [];
    const answers = { serviceAccess: false, windowAction: { maximized: false, fullscreen: false, focused: true } };
    window.nexus = new Proxy({}, { get: (_target, name) => (name === 'then' ? undefined : String(name).startsWith('on') ? () => () => {} : async (action) => {
      if (name === 'windowAction') window.windowCalls.push(action);
      return answers[name] ?? null;
    }) });
  }, run: async (page) => {
    await expectShut(page);
    for (const size of [{ width: 1920, height: 1080 }, { width: 1024, height: 640 }, { width: 720, height: 560 }, desktop]) {
      await page.setViewportSize(size);
      for (const action of ['minimize', 'size', 'close']) await page.click(`.window-layer [data-action="${action}"]`, { timeout: 3_000 });
    }
    const calls = await page.evaluate(() => window.windowCalls.filter((action) => action !== 'state').join());
    if (calls !== Array(4).fill('minimize,toggle-maximize,close').join()) throw new Error(`controlli finestra non raggiungibili: ${calls}`);
  }, expect: ['.window-layer [data-action="close"]'] },
  // Il proprietario chiude e riapre mentre la pagina è davanti: la schermata arriva e se ne va da sola.
  { name: 'closed-live', viewport: desktop, closed: 'live', run: async (page) => { await page.waitForSelector('.composer textarea, textarea[aria-label="Messaggio"]'); await page.waitForSelector('[data-access="shut"]', { timeout: 9_000 }); await expectShut(page); await page.waitForSelector('[data-access="open"]', { timeout: 9_000 }); await expectOpen(page); } },
  { name: 'closed-reopen', viewport: desktop, closed: 'reopen', run: async (page) => { await expectShut(page); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForSelector('[data-access="open"]'); await expectOpen(page); } },
  { name: 'slash-menu', viewport: desktop, run: async (page) => { await page.click('textarea[aria-label="Messaggio"]'); await page.keyboard.type('/r'); }, expect: ['.slash-menu li'] },
  { name: 'thread', viewport: desktop, state: thread, run: async (page) => { await page.hover('.message.user >> nth=0'); }, expect: ['.thread .message.assistant', '.inline-action'] },
  { name: 'thread-mobile', viewport: mobile, mobile: true, state: thread, expect: ['.thread'] },
  { name: 'edit-message', viewport: desktop, state: thread, run: async (page) => { await page.hover('.message.user >> nth=0'); await page.click('[aria-label="Modifica e reinvia"] >> nth=0'); }, expect: ['.edit-box textarea'] },
  { name: 'branches', viewport: desktop, state: branched, run: branchTour, expect: ['.branch-row[data-current="true"]', '.branch-tree path[data-lit="true"]'] },
  { name: 'branches-mobile', viewport: mobile, mobile: true, state: branched, run: branchTour, expect: ['.branch-map'] },
  { name: 'branches-compare', viewport: desktop, state: branched, run: compareTour, expect: ['.compare-turn[data-role="assistant"]', '.compare-head .ghost'] },
  { name: 'branches-compare-mobile', viewport: mobile, mobile: true, state: branched, run: compareTour, expect: ['.compare-turn'] },
  { name: 'translate', viewport: desktop, state: thread, run: translateTour, expect: ['.translate-file', '.translate-sheet .select-trigger'] },
  { name: 'translate-mobile', viewport: mobile, mobile: true, state: thread, run: translateTour, expect: ['.translate-sheet'] },
  { name: 'translate-both', viewport: desktop, state: thread, run: bothTour, expect: ['.translate-both[aria-pressed="true"]'] },
  { name: 'translate-both-mobile', viewport: { width: 320, height: 568 }, mobile: true, state: { ...thread }, run: bothTour, expect: ['.translate-both'] },
  { name: 'branches-merge-live', viewport: desktop, state: branched, run: async (page) => {
    await compareTour(page); await mergeTour(page);
    const asked = page.waitForRequest('**/api/guest/messages/stream'); await page.click('.compare-merge button'); const body = JSON.stringify((await asked).postDataJSON());
    if (!/<parte 1>/.test(body) || !/Certo: il mercoledì/.test(body)) throw new Error(`richiesta di unione: ${body.slice(0, 600)}`);
    await page.waitForFunction(() => /parola 119/.test(document.querySelector('.thread')?.innerText ?? ''));
    if (/Unisci in una risposta/.test(await page.innerText('.thread'))) throw new Error('la richiesta di unione si vede nella chat');
  }, expect: ['.thread .markdown', '.branch-switch'] },
  { name: 'branches-merge-mobile', viewport: mobile, mobile: true, state: branched, run: async (page) => { await compareTour(page); await mergeTour(page, true); }, expect: ['.compare-merge button', '.compare-part[data-picked="true"]'] },
  { name: 'office-attach', viewport: desktop, state: thread, run: async (page) => {
    // Un documento d'ufficio allegato diventa testo e, con un tocco, si apre nel foglio della traduzione.
    await page.route('**/api/capabilities', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ capabilities: [{ id: 'attachments', state: 'available' }] }) }));
    await page.reload(); await page.waitForSelector('.composer input[type="file"]', { state: 'attached' });
    await page.setInputFiles('.composer input[type="file"]', { name: 'Spese.xlsx', mimeType: 'application/octet-stream', buffer: await office.xlsx() }); await page.waitForSelector('.attachment');
    await page.click('[aria-label="Traduci Spese.xlsx"]'); await page.waitForSelector('.translate-sheet');
    if (!/Spese\.xlsx/.test(await page.innerText('.translate-file'))) throw new Error('il documento allegato non arriva al foglio');
  }, expect: ['.translate-file'] },
  { name: 'branches-thread', viewport: mobile, mobile: true, state: branched, expect: ['.branch-switch'] },
  { name: 'palette', viewport: desktop, state: thread, run: async (page) => { await page.keyboard.press('Control+k'); }, expect: ['.palette li'] },
  { name: 'shortcuts', viewport: desktop, run: async (page) => { await page.keyboard.press('Control+/'); }, expect: ['.shortcuts dt'] },
  { name: 'project-thread', viewport: desktop, state: projects, expect: ['.project-banner', '.project-chip'] },
  { name: 'project-home', viewport: desktop, state: { ...projects, activeId: null }, expect: ['.project-eyebrow'] },
  { name: 'project-sheet', viewport: desktop, state: projects, run: async (page) => { await page.click('.project-chip'); }, expect: ['.project-sheet #project-instructions'] },
  { name: 'project-folder', viewport: desktop, state: projects, init: fakeDesktopBridge, run: async (page) => {
    // Cartella viva: collegata dalla scheda, i suoi file arrivano dal programma e cambiano da soli.
    const push = (files) => page.evaluate((list) => window.__nxsBridge.listeners.onProjectFolder({ id: 'p1', name: 'Appunti', files: list, missing: false }), files);
    const names = () => page.evaluate(() => JSON.parse(localStorage.getItem('nxs.next.state.v1')).projects.find((item) => item.id === 'p1').files.map((file) => file.name));
    await page.waitForFunction(() => window.__nxsBridge.listeners.onProjectFolder);
    await page.click('.orbit-node[data-id="projects"]'); await page.click('.project-card-edit >> nth=0'); await page.click('text=Collega una cartella'); await page.waitForSelector('.project-folder');
    await push([{ id: 'd-1-a', name: 'capitolo.md', size: 12, text: 'Primo testo' }, { id: 'd-2-a', name: 'note/fonti.txt', size: 9, text: 'Le fonti' }]); await page.waitForTimeout(400);
    if (await page.locator('.project-folder small').innerText() !== '2 file') throw new Error('i file della cartella non arrivano');
    await push([{ id: 'd-1-b', name: 'capitolo.md', size: 14, text: 'Testo corretto' }]); await page.waitForTimeout(400);
    if ((await names()).join() !== 'indice.md,capitolo.md') throw new Error(`file del progetto errati: ${await names()}`);
  }, expect: ['.project-folder'] },
  { name: 'panel-code', viewport: { width: 1440, height: 860 }, state: artifacts, run: async (page) => { await page.click('.open-panel >> nth=0'); }, expect: ['.doc-panel .panel-code .line'] },
  { name: 'panel-svg', viewport: { width: 1440, height: 860 }, state: artifacts, run: async (page) => { await page.click('.open-panel >> nth=1'); }, expect: ['.panel-svg img'] },
  { name: 'panel-html', viewport: { width: 1440, height: 860 }, sandbox: true, state: { ...thread, activeId: 'h1', conversations: [{ id: 'h1', title: 'Pagina', createdAt: now, updatedAt: now, messages: [
    msg('h1a', 'user', 'Fammi una pagina', now - 3000),
    msg('h1b', 'assistant', 'Ecco:\n\n```html\n<!doctype html><html><body><h1 id="t">…</h1><p id="n">…</p><p id="p">…</p><script>\ndocument.getElementById("t").textContent = "Eseguito";\nfetch("https://example.com/").then(() => n.textContent = "rete aperta", () => n.textContent = "rete bloccata");\ntry { p.textContent = parent.document.title ? "madre esposta" : "?"; } catch { p.textContent = "madre protetta"; }\n</script></body></html>\n```', now - 2000)] }, ...thread.conversations] },
  run: async (page) => {
    await page.click('.open-panel');
    await page.waitForSelector('.panel-html[data-state="ready"]', { timeout: 8000 });
    const frame = page.frameLocator('.panel-html iframe');
    await frame.locator('#t', { hasText: 'Eseguito' }).waitFor({ timeout: 5000 });
    await frame.locator('#n', { hasText: /rete/ }).waitFor({ timeout: 5000 });
    const [network, parentAccess] = [await frame.locator('#n').textContent(), await frame.locator('#p').textContent()];
    if (network !== 'rete bloccata') throw new Error(`la sandbox ha accesso alla rete (${network})`);
    if (parentAccess !== 'madre protetta') throw new Error(`la sandbox vede la pagina madre (${parentAccess})`);
  }, expect: ['.panel-html iframe[sandbox="allow-scripts allow-modals"]'] },
  { name: 'panel-csv', viewport: { width: 1180, height: 760 }, state: artifacts, run: async (page) => { await page.click('.open-panel >> nth=2'); }, expect: ['.panel-table td'] },
  { name: 'panel-mobile', viewport: mobile, mobile: true, state: artifacts, run: async (page) => { await page.click('.open-panel >> nth=0'); }, expect: ['.doc-panel'] },
  { name: 'tooltip', viewport: desktop, run: async (page) => {
    await page.hover('button[title="Nascondi elenco"]'); await page.waitForTimeout(650);
    if (await page.locator('button[title="Nascondi elenco"]').count()) throw new Error('il title nativo resta attivo');
    if (!(await page.locator('.tooltip').textContent()).startsWith('Nascondi elenco')) throw new Error('tooltip con testo errato');
  }, expect: ['.tooltip[role="tooltip"]'] },
  { name: 'new-chat-idempotent', viewport: desktop, state: thread, run: async (page) => {
    const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('nxs.next.state.v1')).conversations.length);
    for (let i = 0; i < 4; i += 1) { await page.click('.orbit-create'); await page.waitForTimeout(450); }
    const before = (thread.conversations || []).length;
    if (await count() !== before + 1) throw new Error(`"+" ripetuto: ${await count()} chat invece di ${before + 1}`);
    // La chat nuova e vuota non entra nell'elenco a sinistra finché non si scrive.
    const rows = await page.locator('.conversation-group .conversation').count();
    if (rows !== before) throw new Error(`chat vuota visibile in elenco: ${rows} righe invece di ${before}`);
  }, expect: ['.welcome h2'] },
  { name: 'swipe-sidebar', viewport: mobile, mobile: true, state: thread, run: async (page) => {
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (from, to) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y: 400 }] });
      for (let step = 1; step <= 6; step += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * step) / 6, y: 402 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(500);
    };
    await swipe(70, 300);
    if (!page.url().startsWith(base)) throw new Error(`lo swipe ha fatto navigare il browser (${page.url()})`);
    if (await page.locator('.app[data-sidebar="open"]').count() !== 1) throw new Error('lo swipe a destra non apre la cronologia');
    await swipe(300, 60);
    if (await page.locator('.app[data-sidebar="closed"]').count() !== 1) throw new Error('lo swipe a sinistra non chiude la cronologia');
  }, expect: ['.thread'] },
  { name: 'orbit', viewport: desktop, state: thread, run: async (page) => {
    // Orbita non cambia mai forma: a elenco aperto e chiuso ogni voce ha icona e nome visibili, nello stesso punto.
    const read = () => page.$$eval('.orbit-node', (nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); const label = node.querySelector('.orbit-label').getBoundingClientRect(); const icon = node.querySelector('.icon').getBoundingClientRect(); return [node.dataset.id, Math.round(box.left), Math.round(box.top), label.width > 8 && icon.width >= 20]; }));
    const open = await read();
    if (open.length !== 6 || open.some((node) => !node[3])) throw new Error(`voci di Orbita incomplete: ${JSON.stringify(open)}`);
    await page.click('[aria-label="Nascondi elenco (Ctrl+B)"]'); await page.waitForTimeout(500);
    const closed = await read();
    if (JSON.stringify(open) !== JSON.stringify(closed)) throw new Error(`Orbita si muove quando l'elenco si chiude: ${JSON.stringify([open, closed])}`);
    // Cambi a raffica: conta l'ultimo e la cometa si ferma accanto alla voce attiva.
    for (const id of ['code', 'chat', 'projects', 'code']) { await page.click(`.orbit-node[data-id="${id}"]`); await page.waitForTimeout(60); }
    await page.waitForTimeout(1600);
    const gap = await page.evaluate(() => { const active = document.querySelectorAll('.orbit-node[aria-current]'); const node = active[0].getBoundingClientRect(); const comet = document.querySelector('.orbit-comet').getBoundingClientRect(); return { active: active.length, id: active[0].dataset.id, gap: Math.abs(node.top + node.height / 2 - comet.top) }; });
    if (gap.active !== 1 || gap.id !== 'code' || gap.gap > 1.5) throw new Error(`cometa fuori posto: ${JSON.stringify(gap)}`);
  }, expect: ['.orbit-comet', '.orbit .avatar'] },
  { name: 'board', viewport: desktop, state: thread, run: async (page) => {
    // Lavagna vera, col mouse: due note, una chat, un filo trascinato, un nodo spostato, zoom, annulla, ricarica, domanda all'AI.
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('nxs.board.v1') || '{}'));
    const settled = async () => { await page.waitForTimeout(450); return read(); };
    await page.click('.orbit-node[data-id="board"]'); await page.waitForSelector('.board-hint');
    await page.mouse.dblclick(620, 300); await page.waitForSelector('.board-node textarea:focus'); await page.keyboard.type('Viaggio in Islanda a marzo');
    await page.mouse.dblclick(1130, 330); await page.waitForTimeout(100); await page.keyboard.type('Budget: 1.800 euro');
    await page.click('.board-add'); await page.click('.board-menu [role="menuitem"]:nth-child(2)'); await page.click('.board-menu [role="menuitem"] >> nth=0');
    let board = await settled();
    if (board.nodes?.length !== 3) throw new Error(`nodi attesi 3: ${JSON.stringify(board)}`);
    const [first, second] = board.nodes.map((node) => `[data-node="${node.id}"]`);
    await page.hover(first);
    const port = await page.locator(`${first} .board-port`).boundingBox(); const goal = await page.locator(second).boundingBox();
    await page.mouse.move(port.x + 16, port.y + 16); await page.mouse.down(); await page.mouse.move(goal.x + 40, goal.y + 60, { steps: 8 }); await page.mouse.up();
    board = await settled();
    if (board.links.length !== 1 || await page.locator('.board-tip').count()) throw new Error(`filo trascinato non collegato: ${JSON.stringify(board.links)}`);
    const at = await page.locator(`${second} header strong`).boundingBox();
    await page.mouse.move(at.x + 5, at.y + 8); await page.mouse.down(); await page.mouse.move(at.x + 45, at.y + 98, { steps: 8 }); await page.mouse.up();
    const moved = await settled();
    if (moved.nodes[1].x - board.nodes[1].x !== 40 || moved.nodes[1].y - board.nodes[1].y !== 90) throw new Error('il nodo non segue il mouse');
    await page.keyboard.press('Control+z');
    if ((await settled()).nodes[1].x !== board.nodes[1].x) throw new Error('Annulla non riporta il nodo');
    await page.mouse.move(700, 600); await page.keyboard.down('Control'); await page.mouse.wheel(0, 200); await page.keyboard.up('Control');
    if (!((await settled()).view.zoom < 0.95)) throw new Error('la rotella con Ctrl non riduce');
    await page.click('[aria-label="Inquadra tutto"]'); await settled();
    await page.click(`${first} header strong`); await page.waitForTimeout(200);
  }, expect: ['.board-links path[data-link]', '.board-cut'] },
  { name: 'board-ask', viewport: desktop, state: thread, init: fakeDesktopBridge, run: async (page) => {
    // Rimane dopo una ricarica e arriva in una nuova chat come allegato, senza inviare niente da sola.
    await page.click('.orbit-node[data-id="board"]'); await page.waitForSelector('.board-hint'); await page.mouse.dblclick(620, 300); await page.waitForTimeout(100); await page.keyboard.type('Idea che resta');
    await page.waitForTimeout(500); await page.reload(); await page.waitForSelector('canvas.core[data-backend]'); await page.click('.orbit-node[data-id="board"]');
    await page.waitForSelector('.board-node'); if (await page.inputValue('.board-node textarea') !== 'Idea che resta') throw new Error('la nota non è rimasta');
    await page.click('.board-ask'); await page.waitForTimeout(900);
    if (await page.locator('.message').count()) throw new Error('la lavagna ha inviato un messaggio da sola');
    if (!/Lavagna\.md/.test(await page.innerText('.composer'))) throw new Error('allegato della lavagna assente');
  }, expect: ['.composer'] },
  { name: 'board-mobile', viewport: mobile, mobile: true, state: thread, run: async (page) => {
    await page.click('button[aria-label="Apri barra laterale"]'); await page.waitForTimeout(500); await page.click('.orbit-node[data-id="board"]'); await page.waitForSelector('.board-hint'); await page.waitForTimeout(500);
    await page.tap('.board-add'); await page.tap('.board-menu [role="menuitem"] >> nth=0'); await page.waitForTimeout(150); await page.keyboard.type('Nota dal telefono');
    await page.tap('.board-add'); await page.tap('.board-menu [role="menuitem"]:nth-child(2)'); await page.tap('.board-menu [role="menuitem"] >> nth=0'); await page.waitForTimeout(300);
    await page.tap('[aria-label="Inquadra tutto"]'); await page.waitForTimeout(300);
    const ports = page.locator('.board-port'); await page.locator('.board-node header strong').nth(1).tap(); await ports.nth(1).tap(); await page.waitForSelector('.board-tip'); await ports.nth(0).tap(); await page.waitForTimeout(500);
    const links = await page.evaluate(() => JSON.parse(localStorage.getItem('nxs.board.v1')).links.length);
    if (links !== 1) throw new Error('i due tocchi non collegano i nodi');
  }, expect: ['.board-node', '.board-links path[data-link]'] },
  { name: 'settings-from-sidebar-mobile', viewport: mobile, mobile: true, state: thread, run: async (page) => {
    // Con la cronologia aperta la pagina non deve allargarsi (Android la rimpicciolirebbe).
    await page.click('button[aria-label="Apri barra laterale"]'); await page.waitForTimeout(600);
    const widths = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
    if (widths[1] > widths[0]) throw new Error(`pagina più larga dello schermo con la cronologia aperta: ${widths[1]} su ${widths[0]}`);
    await page.locator('.sidebar .profile-button:visible').first().click({ force: true }); await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: /Impostazioni/ }).click(); await page.waitForTimeout(800);
    if (await page.locator('.app[data-sidebar="open"]').count()) throw new Error('cronologia e impostazioni aperte insieme');
    const box = await page.$eval('.settings-sheet', (element) => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, vw: innerWidth }; });
    if (box.left < 0 || box.right > box.vw) throw new Error(`impostazioni fuori schermo: ${Math.round(box.left)}..${Math.round(box.right)} su ${box.vw}`);
    // Scorrere le schede (o il contenuto) da sinistra a destra non apre la cronologia né fa navigare il browser.
    const cdp = await page.context().newCDPSession(page);
    const nav = await page.locator('.settings-nav').boundingBox();
    for (const y of [nav.y + nav.height / 2, nav.y + nav.height + 90]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 50, y }] });
      for (let step = 1; step <= 6; step += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 50 + (240 * step) / 6, y: y + 2 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(500);
    }
    if (!page.url().startsWith(base)) throw new Error(`lo scorrimento ha fatto navigare il browser (${page.url()})`);
    if (await page.locator('.app[data-sidebar="open"]').count()) throw new Error('scorrere nelle impostazioni apre la cronologia');
  }, expect: ['.settings-sheet .settings-nav'] },
  { name: 'settings-thumb', viewport: desktop, state: thread, run: async (page) => {
    await page.click('.orbit-profile, [aria-label^="Profilo"]'); await page.getByRole('menuitem', { name: /Impostazioni/ }).click(); await page.waitForTimeout(700);
    // Passando all'ultima sezione il cursore parte da dov'era e scorre: nel mezzo sta tra le due voci, poi si ferma sulla scelta.
    const seen = await page.evaluate(async () => {
      const tabs = [...document.querySelectorAll('.settings-nav [role="tab"]')], top = (element) => element.getBoundingClientRect().top;
      const thumb = () => document.querySelector('.settings-nav-thumb'), start = top(thumb());
      tabs.at(-1).click();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const run = thumb().getAnimations()[0];
      if (!run) return { missing: true };
      run.pause(); run.currentTime = 0; const from = top(thumb());
      run.currentTime = 60; const middle = top(thumb());
      run.finish();
      return { start, from, middle, end: top(thumb()), target: top(tabs.at(-1)) };
    });
    if (seen.missing) throw new Error('il cursore delle impostazioni salta invece di scorrere');
    if (Math.abs(seen.from - seen.start) > 2 || Math.abs(seen.end - seen.target) > 2 || !(seen.middle > seen.from && seen.middle < seen.end)) throw new Error(`cursore fuori posto: ${JSON.stringify(seen)}`);
  }, expect: ['.settings-nav-thumb'] },
  { name: 'orbit-search', viewport: desktop, state: thread, run: async (page) => {
    await page.click('[aria-label="Nascondi elenco (Ctrl+B)"]'); await page.waitForTimeout(500);
    // «Cerca» apre il popup di ricerca con il campo già attivo, anche a elenco chiuso.
    await page.click('.orbit-node[data-id="search"]'); await page.waitForTimeout(600);
    if (!(await page.evaluate(() => document.activeElement?.matches('.search-dialog input[type="search"]')))) throw new Error('Cerca da Orbita non porta alla ricerca');
  }, expect: ['.search-dialog .search-field'] },
  { name: 'profile-menu', viewport: desktop, state: thread, run: async (page) => {
    await page.click('.orbit .profile-button'); await page.waitForSelector('.profile-menu'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForSelector('.profile-menu', { state: 'detached', timeout: 3_000 }).catch(() => { throw new Error('Esc non chiude il menu profilo'); });
    await page.click('.orbit .profile-button');
  }, expect: ['.profile-menu [role="menuitem"]'] },
  { name: 'profile-menu-closed-list', viewport: desktop, state: thread, run: async (page) => {
    await page.click('[aria-label="Nascondi elenco (Ctrl+B)"]'); await page.waitForTimeout(500);
    await page.click('.orbit .profile-button'); await page.waitForTimeout(350);
    // Il menu non deve essere ritagliato dalla colonna: ogni voce deve essere davvero visibile e cliccabile.
    const clipped = await page.$$eval('.profile-menu [role="menuitem"]', (items) => items.filter((item) => {
      const box = item.getBoundingClientRect();
      const hit = document.elementFromPoint(box.right - 6, box.top + box.height / 2);
      return box.right > innerWidth || !(hit && item.contains(hit));
    }).map((item) => item.textContent?.trim()));
    if (clipped.length) throw new Error(`menu profilo tagliato: ${clipped.join(', ')}`);
  }, expect: ['.profile-menu [role="menuitem"]'] },
  { name: 'reasoning-trail', viewport: desktop, state: { ...thread, activeId: 'rt', conversations: [{ id: 'rt', title: 'Ragionamento', createdAt: now, updatedAt: now, messages: [
    msg('rt1', 'user', 'Come risparmio energia?', now - 4000),
    msg('rt3', 'user', 'Ricorda che preferisco risposte brevi', now - 3000),
    { ...msg('rt4', 'assistant', 'Fatto, lo ricorderò.', now - 2500), memory: { action: 'remember', id: 7, content: 'Preferisce risposte brevi e dirette, con esempi pratici quando servono', count: 1 } },
    { ...msg('rt2', 'assistant', '### **2. Pannelli solari**\n\n**Descrizione:** produrre energia da fonti rinnovabili [1]. Un impianto domestico copre gran parte dei consumi [1, 2].', now - 2000),
      sources: [{ title: 'Guida al fotovoltaico', url: 'https://example.org/fotovoltaico' }, { title: 'Consumi domestici', url: 'https://example.com/consumi' }], trail: [
        { kind: 'search', queries: ['costo fotovoltaico casa'], sites: [{ title: 'Guida al fotovoltaico', url: 'https://example.org/fotovoltaico', read: true }, { title: 'Consumi domestici', url: 'https://example.com/consumi', read: true }] },
        { kind: 'thought', text: 'Metto a confronto spesa e risparmio.\nCon 3.000 kWh l’anno il conto torna in circa otto anni.', from: now - 14_000, ms: 12_000 }] }] }, ...thread.conversations] },
  run: async (page) => {
    if (await page.$eval('.trail-body', (element) => element.dataset.open) !== 'false') throw new Error('ragionamento aperto a risposta finita');
    if (await page.locator('.trail-toggle > span:not(.trail-sites, .trail-chevron)').innerText() !== 'Ho letto 2 pagine e ragionato per 12 secondi') throw new Error('riassunto del lavoro errato');
    await page.click('.trail-toggle'); await page.waitForTimeout(450);
    if (await page.$eval('.trail-body', (element) => element.dataset.open) !== 'true') throw new Error('il ragionamento non si apre');
    const weight = await page.$eval('.markdown :is(h2, h3, h4)', (element) => Math.max(...[element, ...element.querySelectorAll('*')].map((node) => Number(getComputedStyle(node).fontWeight))));
    if (Number(weight) > 700) throw new Error(`titolo in grassetto doppio (${weight})`);
    const cites = await page.$$eval('.markdown a.cite', (links) => links.map((link) => `${link.textContent}:${link.getAttribute('href')}`));
    if (cites.join(' ') !== '1:https://example.org/fotovoltaico 1:https://example.org/fotovoltaico 2:https://example.com/consumi') throw new Error(`citazioni in linea errate: ${cites.join(' ')}`);
  }, expect: ['.trail-toggle[aria-expanded="true"]', '.memory-chip', '.sources'] },
  { name: 'agent-plan', viewport: desktop, state: { ...thread, activeId: 'ap', conversations: [{ id: 'ap', title: 'Piano', createdAt: now, updatedAt: now, messages: [
    msg('ap1', 'user', 'Prepara il viaggio a Lisbona: voli, hotel e itinerario di tre giorni', now - 9000),
    { ...msg('ap2', 'assistant', 'Ecco il piano completo con voli, hotel e itinerario.', now - 5000), plan: [
      { title: 'Cerco i voli più convenienti', status: 'done' }, { title: 'Confronto tre hotel in centro', status: 'done' },
      { title: 'Costruisco l’itinerario di tre giorni', status: 'done' }, { title: 'Riassumo costi e prenotazioni', status: 'skipped' }] },
    msg('ap3', 'user', 'Ora organizza anche il budget', now - 3000),
    { ...msg('ap4', 'assistant', 'Il budget totale stimato è di 840 €.', now - 1000), plan: [
      { title: 'Raccolgo i costi già noti', status: 'done' }, { title: 'Stimo pasti e trasporti', status: 'in_progress' }, { title: 'Preparo la tabella finale', status: 'pending' }] }] }, ...thread.conversations] },
  run: async (page) => {
    const cards = await page.$$eval('.plan-card', (items) => items.map((card) => ({ complete: card.dataset.complete, open: card.querySelector('.trail-body')?.dataset.open, label: card.querySelector('.plan-head span')?.textContent })));
    if (cards.length !== 2) throw new Error(`schede piano attese 2, trovate ${cards.length}`);
    if (cards[0].complete !== 'true' || cards[0].open !== 'false' || !/completato · 4 passi/.test(cards[0].label)) throw new Error(`piano finito non compatto: ${JSON.stringify(cards[0])}`);
    if (cards[1].complete !== 'false' || cards[1].open !== 'true' || cards[1].label !== 'Piano · 1/3') throw new Error(`piano in corso non visibile: ${JSON.stringify(cards[1])}`);
    const progress = await page.$eval('.plan-card[data-complete="false"] [role="progressbar"]', (bar) => bar.getAttribute('aria-valuenow'));
    if (progress !== '1') throw new Error(`avanzamento errato: ${progress}`);
    await page.click('.plan-card[data-complete="true"] .plan-head'); await page.waitForTimeout(450);
    if (await page.$eval('.plan-card[data-complete="true"] .trail-body', (element) => element.dataset.open) !== 'true') throw new Error('il piano completato non si riapre');
  }, expect: ['.plan-steps li[data-status="in_progress"]', '.plan-steps li[data-status="skipped"]'] },
  { name: 'smart-search', viewport: desktop, state: { ...thread, activeId: null, conversations: [
    { id: 'q1', title: 'Viaggio in Portogallo', createdAt: now, updatedAt: now - 1000, messages: [msg('q1a', 'user', 'Organizza tre giorni tra Lisbona e Porto con treni e musei', now - 1000)] },
    { id: 'q2', title: 'Città da visitare', createdAt: now, updatedAt: now - 2000, messages: [msg('q2a', 'assistant', 'Le città più belle: Siviglia, Lisbona e Valencia, perfette in primavera.', now - 2000)] },
    { id: 'q3', title: 'Ricetta veloce', createdAt: now, updatedAt: now - 3000, messages: [msg('q3a', 'user', 'Pasta al pomodoro', now - 3000)] }] },
  run: async (page) => {
    await page.keyboard.press('Control+Shift+K');
    await page.waitForSelector('.search-dialog input[type="search"]');
    await page.fill('.search-dialog input[type="search"]', 'LISBONA');
    await page.waitForTimeout(350);
    const hits = await page.$$eval('.search-results [role="option"]', (items) => items.map((item) => ({ title: item.querySelector('.search-title')?.textContent, snippet: item.querySelector('.snippet')?.textContent })));
    if (hits.length !== 2 || !hits.every((hit) => /lisbona/i.test(hit.snippet || ''))) throw new Error(`risultati di ricerca errati: ${JSON.stringify(hits)}`);
    await page.fill('.search-dialog input[type="search"]', 'citta');
    await page.waitForTimeout(350);
    const accent = await page.$$eval('.search-results [role="option"] .search-title', (items) => items.map((item) => item.textContent));
    if (accent.length !== 1 || !/Città/.test(accent[0] || '')) throw new Error(`ricerca senza accenti non trova «Città»: ${accent.join(', ')}`);
    await page.fill('.search-dialog input[type="search"]', 'zzzz nessuno');
    await page.waitForTimeout(250);
    if (!(await page.$('.search-results .search-empty'))) throw new Error('nessun messaggio «Nessun risultato»');
    await page.fill('.search-dialog input[type="search"]', 'treni');
  }, expect: ['.search-results .snippet'] },
  ...[['live-voice', desktop], ['live-voice-mobile', { width: 390, height: 844 }], ['live-voice-landscape', { width: 844, height: 390 }]].map(([name, viewport]) => ({ name, viewport,
  run: async (page) => {
    // La voce live richiede microfono e voce del PC: qui si monta lo stesso markup per verificare il CSS reale.
    await page.evaluate(() => {
      const panel = document.createElement('section');
      panel.className = 'live-panel glass';
      panel.innerHTML = '<span class="live-state" role="status" data-state="listening"><svg class="icon voice-wave" viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" stroke-width="2"><line x1="2" x2="2" y1="10.5" y2="13.5"/><line x1="6" x2="6" y1="6.5" y2="17.5"/><line x1="10" x2="10" y1="3" y2="21"/><line x1="14" x2="14" y1="8.5" y2="15.5"/><line x1="18" x2="18" y1="5.5" y2="18.5"/><line x1="22" x2="22" y1="10.5" y2="13.5"/></svg><span class="live-text">Ti ascolto… una frase lunga per verificare che l’ellissi tagli solo il testo e mai l’onda</span></span><span class="live-actions"><button type="button" class="live-end">Termina</button></span>';
      const composer = document.querySelector('.composer');
      const veil = document.createElement('div');
      veil.className = 'live-veil';
      veil.dataset.phase = 'on';
      composer.before(veil);
      composer.replaceWith(panel);
      const app = document.querySelector('.app');
      app.dataset.live = 'true';
    });
    await page.waitForSelector('.live-panel .live-state .voice-wave');
    await page.waitForTimeout(1_600);
    const clip = await page.evaluate(() => {
      const dot = document.querySelector('.live-state .voice-wave');
      const halo = 2;
      const box = dot.getBoundingClientRect();
      for (let node = dot.parentElement; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflow !== 'visible' || style.overflowX !== 'visible') {
          const area = node.getBoundingClientRect();
          if (box.left - halo < area.left || box.top - halo < area.top || box.bottom + halo > area.bottom) return node.className;
        }
      }
      return '';
    });
    if (clip) throw new Error(`l'onda in ascolto è tagliata da .${clip}`);
  }, expect: ['.live-panel .live-text'] })),
  { name: 'guest-footer', viewport: desktop, state: thread,
  run: async (page) => {
    await page.locator('.profile-button:visible').first().hover();
    await page.waitForTimeout(250);
  }, expect: ['.orbit .profile-button .orbit-label'] },
  { name: 'icon-tooltips', viewport: desktop, state: thread,
  run: async (page) => {
    // Ogni controllo di sola icona, ovunque, deve avere un nome e quindi un suggerimento.
    const unnamed = async () => page.$$eval('button, a[href], [role="button"], [role="switch"]', (items) => items.filter((item) => {
      if (!item.getClientRects().length || getComputedStyle(item).visibility === 'hidden') return false;
      if ((item.innerText || '').trim()) return false;
      return !(item.getAttribute('aria-label') || item.getAttribute('title') || item.dataset.tip || item.getAttribute('aria-labelledby'));
    }).map((item) => item.outerHTML.slice(0, 120)));
    const missing = [...await unnamed()];
    await page.click('[aria-label="Nascondi elenco (Ctrl+B)"]'); await page.waitForTimeout(450);
    missing.push(...await unnamed());
    if (missing.length) throw new Error(`icone senza nome/suggerimento: ${missing.join(' | ')}`);
    await page.click('[aria-label="Mostra elenco (Ctrl+B)"]'); await page.waitForTimeout(450);
    // Un'icona con solo aria-label mostra il suggerimento in vetro.
    const target = page.locator('.message-actions button[aria-label]:visible, .msg-actions button[aria-label]:visible').first();
    const fallback = page.locator('button[aria-label]:not([title]):visible').filter({ hasNotText: /\S/ }).first();
    const icon = (await target.count()) ? target : fallback;
    // Il puntatore resta dov'era il pulsante della barra: va spostato altrove, poi sopra l'icona.
    await page.mouse.move(700, 450);
    await icon.hover();
    await page.waitForSelector('.tooltip', { timeout: 2_000 });
  }, expect: ['.tooltip'] },
  { name: 'diff-review', viewport: desktop, state: reviews,
  run: async (page) => {
    // Scheda di revisione: diff con numeri di riga, chiusura/apertura del file, esito del comando rifiutato.
    await page.waitForSelector('.review-card[data-status="pending"] .review-line[data-kind="add"]');
    const counts = await page.$eval('.review-card[data-status="pending"] .review-head .review-counts', (node) => node.textContent);
    if (counts !== '+5−1') throw new Error(`conteggi della revisione: ${counts}`);
    await page.click('.review-file-head');
    await page.waitForFunction(() => document.querySelectorAll('.review-card[data-status="pending"] .review-code').length === 1);
    await page.click('.review-file-head');
    await page.waitForSelector('.review-card[data-status="denied"] .review-result');
    const wide = await page.$eval('.review-card', (card) => card.scrollWidth <= card.clientWidth + 1);
    if (!wide) throw new Error('la scheda di revisione deborda in orizzontale');
    // Revisione per blocco: escluso un blocco, il pulsante dice quanti se ne applicano; reincluso torna «Autorizza».
    const toggle = page.locator('.review-card[data-status="pending"] .review-hunk-toggle button').first();
    await toggle.click();
    await page.waitForSelector('.review-card[data-status="pending"] [data-excluded] .review-line');
    const label = await page.$eval('.review-card[data-status="pending"] .review-allow', (button) => button.getAttribute('aria-label'));
    if (!/^Applica \d+ blocc(?:o|hi) su \d+$/.test(label || '')) throw new Error(`pulsante dopo l'esclusione: ${label}`);
    if (await toggle.getAttribute('aria-pressed') !== 'false') throw new Error('interruttore del blocco non aggiornato');
    await toggle.click();
    if (await page.$eval('.review-card[data-status="pending"] .review-allow', (button) => button.getAttribute('aria-label')) !== 'Autorizza una volta') throw new Error('reinclusione non ripristina il pulsante');
    // Verifica automatica: l'errore di sintassi compare sotto l'esito con file e riga.
    const check = await page.$eval('.review-card[data-status="approved"] .review-check[data-status="failed"]', (node) => node.textContent);
    if (!check.includes('src/somma.js:2')) throw new Error(`esito della verifica automatica: ${check}`);
  }, expect: ['.review-allow', '.review-deny', '.review-command code', '.review-hunk-toggle button', '.review-check'] },
  { name: 'diff-review-mobile', viewport: mobile, mobile: true, state: reviews,
  run: async (page) => {
    // Telefono: righe lunghe scorrono dentro il riquadro, scheda e pulsanti restano nello schermo.
    await page.waitForSelector('.review-card[data-status="pending"] .review-allow');
    const fits = await page.$eval('.review-card[data-status="pending"]', (card) => {
      const box = card.getBoundingClientRect(); const allow = card.querySelector('.review-allow').getBoundingClientRect();
      return card.scrollWidth <= card.clientWidth + 1 && box.right <= innerWidth && allow.right <= box.right + 0.5 && allow.height <= 40;
    });
    if (!fits) throw new Error('scheda di revisione fuori misura sul telefono');
  }, expect: ['.review-card .review-allow'] },  { name: 'row-menu', viewport: desktop, state: thread,
  run: async (page) => {
    // Un solo «…» per conversazione: menu sopra tutto con Fissa, Rinomina, Elimina; Esc chiude e ridà il fuoco.
    const row = page.locator('.conversation-list .conversation').first();
    await row.hover();
    await row.locator('.row-more').click();
    await page.waitForSelector('.row-menu [role="menuitem"]');
    const items = await page.$$eval('.row-menu [role="menuitem"]', (nodes) => nodes.map((node) => node.textContent.trim()));
    if (items.length !== 3) throw new Error(`voci del menu: ${items.join(', ')}`);
    const inside = await page.$eval('.row-menu', (menu) => { const box = menu.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight; });
    if (!inside) throw new Error('menu della riga fuori dallo schermo');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(out, 'row-menu-open.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.row-menu', { state: 'detached' });
    const focused = await page.evaluate(() => document.activeElement?.classList.contains('row-more'));
    if (!focused) throw new Error('il fuoco non torna sul pulsante «…»');
  }, expect: ['.conversation .row-more'] },
  { name: 'focus-contained', viewport: desktop, state: thread,
  run: async (page) => {
    await page.focus('.conversation-list .conversation button');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(260);
    const ring = await page.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element);
      const row = element.closest('.conversation');
      return { inList: Boolean(element.closest('.conversation-list')), outline: style.outlineStyle, rowRing: row ? getComputedStyle(row).boxShadow : '', radius: row ? getComputedStyle(row).borderRadius : '' };
    });
    if (!ring.inList || ring.outline !== 'none' || !/inset/.test(ring.rowRing) || ring.radius === '0px') throw new Error(`anello di focus non integrato nella riga: ${JSON.stringify(ring)}`);
    // Pulsanti senza raggio dichiarato: l'anello resta comunque arrotondato.
    const bare = await page.evaluate(() => getComputedStyle(document.createElement('button')).borderRadius);
    const probe = await page.evaluate(() => { const b = document.createElement('button'); document.body.append(b); const r = getComputedStyle(b).borderRadius; b.remove(); return r; });
    if (probe === '0px') throw new Error(`pulsante senza raggio: ${bare}/${probe}`);
  }, expect: ['.conversation-list'] },
  // Impostazioni: ogni sezione resta dentro il foglio, il foglio non salta e i campi hanno l'altezza di un campo.
  // La build web non contiene le sezioni desktop (__DESKTOP_UI__ falso): le verifica lo smoke di Electron.
  { name: 'control-center', viewport: { width: 1268, height: 958 }, init: fakeDesktopBridge, run: async (page) => {
    await page.waitForSelector('.composer textarea');
    await page.keyboard.press('Control+Comma');
    await page.waitForSelector('.settings-sheet [role="tabpanel"]');
    if (await page.$('#settings-tab-models')) throw new Error('la web app pubblica mostra sezioni desktop');
    let firstTop = null;
    for (const tab of await page.$$eval('.settings-sheet [role="tab"]', (tabs) => tabs.map((node) => node.id))) {
      await page.click(`#${tab}`);
      await page.waitForTimeout(450);
      const layout = await page.evaluate(() => {
        const sheet = document.querySelector('.settings-sheet').getBoundingClientRect();
        const panel = document.querySelector('.settings-sheet [role="tabpanel"]');
        const box = panel.getBoundingClientRect();
        const tall = [...panel.querySelectorAll('.field, button, .select-trigger')].filter((node) => !node.matches('textarea'))
          .map((node) => ({ name: node.id || node.textContent.trim().slice(0, 20), h: node.getBoundingClientRect().height })).filter((item) => item.h > 64);
        return { sheetBottom: sheet.bottom, panelBottom: box.bottom, panelTop: box.top, sheetTop: sheet.top, h: innerHeight, tall, display: getComputedStyle(panel).gridTemplateRows };
      });
      if (layout.tall.length) throw new Error(`${tab}: controlli troppo alti ${JSON.stringify(layout.tall)}`);
      firstTop ??= layout.sheetTop;
      if (Math.abs(layout.sheetTop - firstTop) > 1) throw new Error(`${tab}: il foglio salta cambiando scheda (${firstTop} → ${layout.sheetTop})`);
      if (layout.panelBottom > layout.sheetBottom + 1 || layout.panelTop < layout.sheetTop || layout.sheetBottom > layout.h) throw new Error(`${tab}: contenuto fuori dal foglio ${JSON.stringify(layout)}`);
      await page.screenshot({ path: path.join(out, `control-center-${tab.replace('settings-tab-', '')}.png`) });
    }
  }, expect: ['.settings-sheet #settings-tab-about'] },
  // Conferme integrate: niente window.confirm; fuoco su Annulla, Esc chiude solo il dialogo, consenso dal processo principale.
  { name: 'confirm-dialog', viewport: { width: 1280, height: 760 }, state: thread, init: fakeDesktopBridge, run: async (page) => {
    let native = 0;
    page.on('dialog', (dialog) => { native += 1; void dialog.dismiss(); });
    await page.waitForSelector('.composer textarea');
    await page.keyboard.press('Control+Comma');
    await page.waitForSelector('#settings-tab-data');
    await page.click('#settings-tab-data');
    const conversations = () => page.evaluate(() => JSON.parse(localStorage.getItem('nxs.next.state.v1')).conversations.length);
    const before = await conversations();
    await page.click('.settings-button.danger-button');
    await page.waitForSelector('.confirm[role="alertdialog"]');
    await page.waitForTimeout(400);
    const shown = await page.evaluate(() => {
      const box = document.querySelector('.confirm').getBoundingClientRect();
      return { focus: document.activeElement?.className, inside: box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth, tone: document.querySelector('.confirm').dataset.tone };
    });
    if (shown.focus !== 'confirm-cancel' || !shown.inside || shown.tone !== 'danger') throw new Error(`dialogo di conferma: ${JSON.stringify(shown)}`);
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => document.activeElement?.classList.contains('confirm-ok')))) throw new Error('Tab non resta nel dialogo');
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => document.activeElement?.classList.contains('confirm-cancel')))) throw new Error('Tab non torna ad Annulla');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    if (await page.$('.confirm')) throw new Error('Esc non chiude il dialogo');
    if (!(await page.$('.sheet'))) throw new Error('Esc ha chiuso anche le preferenze');
    if ((await conversations()) !== before) throw new Error(`annullare ha cambiato i dati (${before} → ${await conversations()})`);
    await page.keyboard.press('Escape');
    // Consenso dal processo principale: dialogo integrato, «shown» subito, risposta con lo stesso id.
    const id = 'c'.repeat(32);
    await page.evaluate((value) => window.__nxsBridge.listeners.onConfirmRequest({ id: value, tone: 'warning', title: 'Autorizzazione azione', message: 'NexusNXS vuole eseguire: apri app',
      detail: 'Rischio: medio · Ripristino: non garantito\nAutorizzazione valida una sola volta.', confirmLabel: 'Autorizza una volta', cancelLabel: 'Rifiuta' }), id);
    await page.waitForSelector('.confirm .confirm-detail');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, 'confirm-dialog-consent.png') });
    await page.click('.confirm-ok');
    await page.waitForTimeout(300);
    const answers = await page.evaluate(() => window.__nxsBridge.calls.filter(([name]) => name === 'answerConfirm').map(([, ...args]) => args));
    if (JSON.stringify(answers) !== JSON.stringify([[id, 'shown'], [id, true]])) throw new Error(`risposte al processo principale: ${JSON.stringify(answers)}`);
    if (native) throw new Error(`${native} dialoghi nativi del browser`);
  }, expect: ['.composer'] },
  { name: 'custom-select', viewport: { width: 1280, height: 560 }, state: thread,
  run: async (page) => {
    await page.evaluate(() => {
      const fake = [1, 2, 3, 4, 5].map((n) => ({ kind: 'audioinput', deviceId: `mic-${n}`, label: `Microfono studio ${n}`, groupId: 'g' }));
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => fake } });
    });
    await page.waitForSelector('.composer textarea');
    await page.keyboard.press('Control+Comma');
    await page.waitForSelector('#settings-tab-voice');
    await page.click('#settings-tab-voice');
    await page.waitForSelector('#microphone');
    if (await page.$('select')) throw new Error('resta un <select> nativo');
    await page.click('#microphone');
    await page.waitForSelector('.select-panel li');
    await page.waitForTimeout(260);
    const box = await page.$eval('.select-panel', (panel) => { const r = panel.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight, side: panel.dataset.side }; });
    if (box.top < 0 || box.bottom > box.h || box.left < 0 || box.right > box.w) throw new Error(`pannello fuori schermo: ${JSON.stringify(box)}`);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(220);
    if (await page.$('.select-panel')) throw new Error('il pannello non si chiude dopo la scelta');
    const value = await page.$eval('#microphone .select-value', (node) => node.textContent);
    if (value !== 'Microfono studio 2') throw new Error(`scelta da tastiera errata: ${value}`);
    if (!(await page.evaluate(() => document.activeElement?.id === 'microphone'))) throw new Error('il fuoco non torna al selettore');
    await page.keyboard.press('Space');
    await page.waitForSelector('.select-panel li[aria-selected="true"]');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(220);
    if (await page.$('.select-panel')) throw new Error('Esc non chiude il pannello');
    if (!(await page.$('.sheet'))) throw new Error('Esc ha chiuso anche il foglio');
    await page.click('#microphone');
  }, expect: ['.select-panel li[aria-selected="true"] .select-check'] },
  { name: 'stream-scroll-up', viewport: desktop, state: { ...thread, activeId: 'ss', conversations: [{ id: 'ss', title: 'Lunga', createdAt: now, updatedAt: now,
    messages: Array.from({ length: 16 }, (_, i) => msg(`s${i}`, i % 2 ? 'assistant' : 'user', `Messaggio ${i}: ${'testo di prova '.repeat(i % 2 ? 18 : 3)}`, now - (30 - i) * 1000)) }, ...thread.conversations] },
  run: async (page) => {
    await page.fill('textarea[aria-label="Messaggio"]', 'Scrivi una risposta lunga');
    await page.keyboard.press('Enter');
    // Casella vuota mentre lavora: niente cursore acceso; un tasto lo riporta.
    if (await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA')) throw new Error('la casella vuota tiene il cursore mentre lavora');
    await page.waitForSelector('.trail-search li[data-read]'); await page.waitForSelector('.trail-thought[data-live]');
    if (!/Sto ragionando/.test(await page.locator('.trail-toggle').innerText())) throw new Error('il pensiero in corso non si vede');
    await page.keyboard.press('a');
    if (await page.$eval('textarea[aria-label="Messaggio"]', (box) => document.activeElement === box ? box.value : 'fuori') !== 'a') throw new Error('scrivendo non si torna nella casella');
    // Il messaggio successivo si scrive adesso e parte da solo appena finisce questo.
    await page.keyboard.press('Enter');
    if (await page.locator('.waiting').innerText() !== 'a' || !(await page.$('.send.stop'))) throw new Error('il messaggio successivo non resta in attesa');
    await page.waitForSelector('.answer-text'); await page.waitForTimeout(900);
    // Durante la generazione l'utente risale di poco: non deve essere riportato giù al token successivo.
    // Il ragionamento si richiude e la pagina si accorcia: crescendo la risposta, il punto letto resta quello.
    // Il punto letto si prende appena finito il gesto: misurato prima, la pagina che segue la risposta lo cambia ancora.
    await page.$eval('.scroll', (element) => element.addEventListener('wheel', () => { const from = performance.now(); window.__reading = element.scrollTop; const sample = () => { window.__reading = Math.min(window.__reading, element.scrollTop); if (performance.now() - from < 120) requestAnimationFrame(sample); }; sample(); }, { once: true, passive: true }));
    await page.hover('.scroll'); await page.mouse.wheel(0, -60);
    await page.waitForFunction(() => { const element = document.querySelector('.scroll'); return element.scrollHeight - element.scrollTop - element.clientHeight >= 40 && document.querySelector('.trail-body').dataset.open === 'false'; }, null, { timeout: 8_000 }).catch(() => { throw new Error('scorrimento verso l\'alto annullato durante la risposta'); });
    if (await page.$eval('.scroll', (element) => element.scrollTop - window.__reading) > 2) throw new Error('la pagina ha spostato chi stava rileggendo');
    if (await page.$eval('.trail-body', (element) => element.dataset.open) !== 'false') throw new Error('il ragionamento resta aperto mentre la risposta viene scritta');
    await page.waitForFunction(() => document.querySelectorAll('.message.user').length === 10 && !document.querySelector('.waiting') && !document.querySelector('.composer[data-generating="true"]'), null, { timeout: 25_000 });
  }, expect: ['.thread .message.user'] },
  { name: 'made-files', viewport: mobile, state: { ...thread, activeId: 'mf', conversations: [{ id: 'mf', title: 'Spese', createdAt: now, updatedAt: now,
    messages: [msg('f1', 'user', 'Fammi un Excel delle spese', now - 2000), { ...msg('f2', 'assistant', '| Voce | Importo |\n| --- | --- |\n| Luce | 80,50 € |\n| Affitto | 600 € |\n| Totale | =SUM(B2:B3) |', now - 1000), files: ['spese.xlsx'] }] }, ...thread.conversations] },
  run: async (page) => {
    await page.waitForSelector('.made-files button');
    if (!(await page.locator('.thread table').innerText()).includes('680,50 €')) throw new Error('nella tabella si legge la formula invece del risultato');
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('.made-files button')]);
    if (saved.suggestedFilename() !== 'spese.xlsx') throw new Error(`file inatteso: ${saved.suggestedFilename()}`);
  }, expect: ['.made-files button'] },
  { name: 'soft-edges', viewport: desktop, state: { ...thread, activeId: 'cl', conversations: [{ id: 'cl', title: 'Lunga', createdAt: now, updatedAt: now,
    messages: Array.from({ length: 24 }, (_, i) => msg(`l${i}`, i % 2 ? 'assistant' : 'user', `Messaggio ${i}: ${'testo di prova '.repeat(i % 2 ? 18 : 3)}`, now - (30 - i) * 1000)) }, ...thread.conversations] },
  run: async (page) => {
    const fades = () => page.$eval('.scroll', (element) => { const style = getComputedStyle(element); return [parseFloat(style.getPropertyValue('--fade-start')), parseFloat(style.getPropertyValue('--fade-end'))]; });
    await page.$eval('.scroll', (element) => { element.scrollTop = element.scrollHeight / 2 - element.clientHeight / 2; });
    await page.waitForTimeout(300);
    const [top, bottom] = await fades();
    if (!(top > 30 && bottom > 30)) throw new Error(`bordi non sfumati a metà conversazione: ${top}/${bottom}`);
    await page.$eval('.scroll', (element) => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(300);
    const [, end] = await fades();
    if (end > 2) throw new Error(`in fondo il bordo inferiore resta sfumato: ${end}`);
  }, expect: ['.thread'] },
  { name: 'reduced-motion', viewport: desktop, reducedMotion: 'reduce', state: thread, expect: ['.thread'] }
];

// #endregion

// #region 04 — Esecuzione e verifiche

fs.mkdirSync(out, { recursive: true });
// Disegna il processore: centinaia di pagine di fila non devono pesare sulla scheda video di chi sta usando il PC. NEXUS_UI_GPU=1 la usa.
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: process.env.NEXUS_UI_GPU === '1' ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] : ['--disable-gpu'] });
const failures = [];
// NEXUS_UI_ONLY=nome1,nome2 esegue solo quegli scenari, senza matrice (sviluppo); il gate completo li esegue tutti.
// NEXUS_UI_PART=1/4 … 4/4 e «matrix» dividono il gate completo in parti da lanciare insieme: tutte insieme coprono tutto.
const only = (process.env.NEXUS_UI_ONLY || '').split(',').map((name) => name.trim()).filter(Boolean);
const part = process.env.NEXUS_UI_PART || '';
const [share, shares] = part.split('/').map(Number);
const chosen = only.length ? scenarios.filter((item) => only.includes(item.name)) : part === 'matrix' ? [] : shares ? scenarios.filter((_, index) => index % shares === share - 1) : scenarios;
for (const scenario of chosen) {
  const context = await browser.newContext({ viewport: scenario.viewport, deviceScaleFactor: 1, locale: process.env.NEXUS_UI_LANG || 'it-IT', colorScheme: 'dark', reducedMotion: scenario.reducedMotion || 'no-preference',
    isMobile: Boolean(scenario.mobile), hasTouch: Boolean(scenario.mobile) });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  // I blocchi della sandbox (rete, storage) sono il comportamento atteso: contano solo gli errori della app.
  page.on('console', (message) => { if (message.type() === 'error' && !(scenario.closed && /status of 403/.test(message.text())) && !(scenario.offline && /status of 503/.test(message.text())) && !String(message.location()?.url || '').startsWith('https://nexusnxs.com/sandbox/') && !(scenario.sandbox && /connect-src 'none'|Refused to connect because it violates/.test(message.text()))) errors.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400 && !scenario.offline && !scenario.closed) errors.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`); });
  // PC irraggiungibile: readyz e API rispondono come il gateway quando il servizio è spento.
  if (scenario.offline) await context.route(/\/(readyz|api\/)/, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ status: scenario.offline === true ? 'offline' : scenario.offline, retryAfter: 8 }) }));
  if (scenario.closed) {
    let knocks = 0, looks = 0;
    const answer = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (scenario.closed === 'live') await context.route('**/api/status', (route) => (++looks === 2 ? answer(route, 403, { error: 'Questa AI è privata.', code: 'OWNER_ONLY' }) : answer(route, 200, { product: 'NexusNXS', anonymousAvailable: true })));
    else await context.route('**/api/guest/bootstrap', (route) => (scenario.closed === 'reopen' && ++knocks > 1 ? route.fallback() : answer(route, 403, { error: 'Questa AI è privata.', code: 'OWNER_ONLY' })));
  }
  // Ospite della sandbox servito come in produzione (stessa pagina e CSP di src/shared/sandbox-host.js).
  await context.route('https://nexusnxs.com/sandbox/v1', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8',
    headers: { 'Content-Security-Policy': sandboxHostPolicy('http://127.0.0.1:*') }, body: SANDBOX_HOST_HTML }));
  if (scenario.init) await context.addInitScript(scenario.init);
  if (scenario.state) await context.addInitScript((value) => { if (window === window.top) localStorage.setItem('nxs.next.state.v1', JSON.stringify(value)); }, scenario.state);
  try {
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForSelector('canvas.core[data-backend]', { timeout: 15_000 });
    await page.waitForTimeout(1_200);
    if (scenario.run) await scenario.run(page);
    await page.waitForTimeout(800);
    const missing = [];
    for (const selector of scenario.expect || []) if (!(await page.locator(selector).count())) missing.push(selector);
    const metrics = await page.evaluate(() => {
      const visible = (element) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && !element.closest('[inert]'); };
      // Il campo di ricerca è dentro un'etichetta alta 40 px: il bersaglio è l'etichetta.
      // Le citazioni [n] stanno dentro una frase: eccezione «inline» di WCAG 2.5.8 (hanno comunque un'area di tocco estesa).
      const small = [...document.querySelectorAll('button, a[href], [role="option"]')].filter(visible).filter((element) => !element.matches('.cite'))
        .filter((element) => { const box = element.getBoundingClientRect(); return box.width < 32 || box.height < 32; })
        .map((element) => `${element.getAttribute('aria-label') || element.textContent?.trim().slice(0, 24) || element.className}:${Math.round(element.getBoundingClientRect().width)}x${Math.round(element.getBoundingClientRect().height)}`);
      return { overflowX: document.documentElement.scrollWidth - innerWidth, small };
    });
    let axe = [];
    if (axeSource) {
      await page.addScriptTag({ content: axeSource });
      axe = await page.evaluate(async () => {
        const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
        return result.violations.map((item) => `${item.id}[${item.impact}](${item.nodes.length}: ${item.nodes.slice(0, 2).map((node) => node.target.join(' ')).join(' | ')})`);
      });
    }
    await page.screenshot({ path: path.join(out, `${scenario.name}.png`) });
    const problems = [...errors.map((error) => `errore: ${error}`), ...missing.map((selector) => `manca ${selector}`),
      ...(metrics.overflowX > 0 ? [`scorrimento orizzontale ${metrics.overflowX}px`] : []), ...metrics.small.map((item) => `target piccolo ${item}`), ...axe.map((item) => `axe ${item}`)];
    console.log(`${problems.length ? '✖' : '✔'} ${scenario.name}${problems.length ? `\n    ${problems.join('\n    ')}` : ''}`);
    if (problems.length) failures.push(scenario.name);
  } catch (error) {
    console.log(`✖ ${scenario.name}\n    ${error.message.split('\n').slice(0, 4).join(' ')}`);
    failures.push(scenario.name);
  } finally { await context.close(); }
}
// #endregion

// #region 05 — Matrice di risoluzioni: niente tagli durante le animazioni, al passaggio e dopo

// Un elemento è "tagliato" se esce da un antenato che ritaglia (overflow o maschera) lungo un
// asse in cui quell'antenato non scorre, o dallo schermo. Campionato mentre i riquadri entrano.
const RESOLUTIONS = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [568, 320], [768, 1024], [844, 390],
  [690, 829], [744, 1133], [834, 1194], [1024, 640], [1024, 768], [1180, 820], [1280, 720], [1366, 768], [1368, 912], [1536, 730], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
const WATCHED = '.chip, .category, .welcome h2, .composer, .topbar .icon-button, .orbit-node';
const clipProbe = (selector) => {
  const issues = [];
  for (const element of document.querySelectorAll(selector)) {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (box.width < 1 || style.visibility === 'hidden' || element.closest('[inert],[aria-hidden="true"]')) continue;
    let scrollsX = false, scrollsY = false;
    for (let parent = element.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const css = getComputedStyle(parent);
      const masked = css.maskImage && css.maskImage !== 'none';
      const clipsX = masked || css.overflowX !== 'visible', clipsY = masked || css.overflowY !== 'visible';
      if (!clipsX && !clipsY) continue;
      const area = parent.getBoundingClientRect();
      const ownX = ['auto', 'scroll'].includes(css.overflowX) && parent.scrollWidth > parent.clientWidth + 1;
      const ownY = ['auto', 'scroll'].includes(css.overflowY) && parent.scrollHeight > parent.clientHeight + 1;
      const name = `${parent.tagName.toLowerCase()}.${String(parent.className).split(' ')[0]}`;
      // Dentro un contenitore che scorre su quell'asse, uscire dai bordi è scorrimento, non un taglio.
      if (clipsY && !ownY && !scrollsY && (box.top < area.top - 0.5 || box.bottom > area.bottom + 0.5)) issues.push(`taglio verticale da ${name}`);
      if (clipsX && !ownX && !scrollsX && (box.left < area.left - 0.5 || box.right > area.right + 0.5)) issues.push(`taglio orizzontale da ${name}`);
      scrollsX ||= ownX; scrollsY ||= ownY;
    }
    if (!scrollsX && (box.left < -0.5 || box.right > innerWidth + 0.5)) issues.push('fuori schermo in orizzontale');
    if (!scrollsY && (box.top < -0.5 || box.bottom > innerHeight + 0.5)) issues.push('fuori schermo in verticale');
    if (issues.length) return issues.map((issue) => `${element.className.split(' ')[0] || element.tagName}: ${issue}`);
  }
  return issues;
};
/** A riposo la home sta in uno schermo: nessuna scheda a metà sotto il bordo e nessuna icona rimasta sola a capo. */
const homeProbe = () => {
  const edge = document.querySelector('.scroll').getBoundingClientRect().bottom;
  const issues = [...document.querySelectorAll('.welcome .chip, .categories button')].filter((item) => item.getClientRects().length && item.getBoundingClientRect().bottom > edge + 1)
    .map((item) => `home: ${item.textContent.slice(0, 20) || 'icona'} sotto il bordo`);
  const rows = [...document.querySelectorAll('.categories button')].map((item) => Math.round(item.getBoundingClientRect().top));
  if (new Set(rows).size > 1 && rows.filter((top) => top === Math.max(...rows)).length < 2) issues.push('home: icona sola a capo');
  return issues;
};
let matrixFailures = 0;
const resolutions = only.length || shares ? [] : RESOLUTIONS;
for (const [width, height] of resolutions) {
  const mobileDevice = width < 600;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: process.env.NEXUS_UI_LANG || 'it-IT', colorScheme: 'dark', isMobile: mobileDevice, hasTouch: mobileDevice });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const problems = new Set();
  try {
    await page.goto(base, { waitUntil: 'load' });
    const sample = async (moment) => { for (const issue of await page.evaluate(clipProbe, WATCHED)) problems.add(`${moment}: ${issue}`); };
    for (const delay of [60, 180, 320, 520, 900, 1600]) { await page.waitForTimeout(delay === 60 ? 60 : 140); await sample(`ingresso ${delay}ms`); }
    for (const issue of await page.evaluate(homeProbe)) problems.add(issue);
    await page.click('.category');
    for (const delay of [80, 220, 420, 800]) { await page.waitForTimeout(120); await sample(`esempi ${delay}ms`); }
    if (!mobileDevice) for (const chip of await page.locator('.chip:visible').all()) { await chip.hover(); await page.waitForTimeout(260); await sample('passaggio'); }
    for (const error of errors) problems.add(`errore: ${error}`);
  } catch (error) { problems.add(error.message.split('\n')[0]); }
  if (problems.size) { matrixFailures += 1; await page.screenshot({ path: path.join(out, `matrix-${width}x${height}.png`) }); }
  console.log(`${problems.size ? '✖' : '✔'} ${width}×${height}${problems.size ? `\n    ${[...problems].slice(0, 6).join('\n    ')}` : ''}`);
  await context.close();
}
if (matrixFailures) failures.push(`matrice (${matrixFailures})`);

await browser.close();
server.close();
console.log(`\n${chosen.length - failures.length}/${chosen.length} scenari puliti · matrice ${resolutions.length - matrixFailures}/${resolutions.length} risoluzioni · catture in ${path.relative(root, out)}${axeSource ? '' : ' · axe non disponibile'}`);
process.exit(failures.length ? 1 : 0);

// #endregion
