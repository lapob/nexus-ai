const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');

async function freePort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function memoryStore() {
  const records = new Map();
  return {
    records,
    list: () => [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    get: (id) => records.get(id) || null,
    save: (value) => { records.set(value.id, value); return value; }
  };
}

function fixture({ embedder = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ask-'));
  const conversationStore = memoryStore();
  const seen = [];
  const gateway = new RemoteSessionGateway({
    statePath: path.join(root, 'remote-access.json'),
    conversationStore,
    logger: { info() {}, warn() {} },
    textEmbedder: embedder,
    onMessage: async (context) => {
      seen.push(context);
      const updated = { ...context.conversation, updatedAt: Date.now(), turns: [...context.conversation.turns, { role: 'user', content: context.text }, { role: 'assistant', content: `Risposta a: ${context.text}` }] };
      return conversationStore.save(updated);
    }
  });
  return { root, gateway, conversationStore, seen };
}

async function pair(baseUrl, gateway, scope) {
  const { code } = gateway.createPairingCode({ scope });
  const response = await fetch(`${baseUrl}/api/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: scope === 'console' ? `${baseUrl}/console` : `${baseUrl}/` },
    body: JSON.stringify({ code, deviceName: 'Telefono' })
  });
  assert.equal(response.status, 201);
  return (await response.json()).token;
}

async function guestToken(baseUrl) {
  const response = await fetch(`${baseUrl}/api/guest/bootstrap`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ installationId: crypto.randomUUID() }) });
  assert.equal(response.status, 201);
  return (await response.json()).token;
}

test('Chiedi da Control: solo console, risposta rapida, conversazione per dispositivo continuabile o nuova', async () => {
  const { root, gateway, conversationStore, seen } = fixture();
  try {
    const port = await freePort(); await gateway.configure({ enabled: true, allowLan: false, port });
    const base = `http://127.0.0.1:${port}`;
    const ask = (token, body) => fetch(`${base}/api/console/ask`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const chat = await pair(base, gateway, 'chat');
    assert.equal((await ask(chat, { text: 'Ciao' })).status, 403);
    const control = await pair(base, gateway, 'console');
    assert.equal((await ask(control, { text: '' })).status, 400);
    assert.equal((await ask(control, { text: 'x'.repeat(2_001) })).status, 400);
    const first = await (await ask(control, { text: 'Che ore sono a Tokyo?' })).json();
    assert.equal(first.answer, 'Risposta a: Che ore sono a Tokyo?');
    assert.equal(seen[0].mode, 'fast');
    assert.deepEqual(seen[0].attachments, []);
    const second = await (await ask(control, { text: 'E a Londra?' })).json();
    assert.equal(second.conversationId, first.conversationId);
    assert.equal(conversationStore.get(first.conversationId).turns.length, 4);
    assert.match(conversationStore.get(first.conversationId).title, /^Da Control: /);
    const fresh = await (await ask(control, { text: 'Nuovo argomento', fresh: true })).json();
    assert.notEqual(fresh.conversationId, first.conversationId);
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('Chiedi da Control: contesto limitato alle ultime battute, cronologia completa conservata', async () => {
  const { root, gateway, conversationStore, seen } = fixture();
  try {
    const port = await freePort(); await gateway.configure({ enabled: true, allowLan: false, port });
    const base = `http://127.0.0.1:${port}`;
    const control = await pair(base, gateway, 'console');
    let id = '';
    for (let index = 0; index < 9; index++) {
      const response = await fetch(`${base}/api/console/ask`, { method: 'POST', headers: { Authorization: `Bearer ${control}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `Domanda ${index}` }) });
      id = (await response.json()).conversationId;
    }
    assert.ok(seen.at(-1).conversation.turns.length <= 12);
    assert.equal(conversationStore.get(id).turns.length, 18);
    assert.equal(conversationStore.get(id).turns[0].content, 'Domanda 0');
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('ricerca per significato dal web: ospite autenticato, limiti, nessun testo conservato', async () => {
  const received = [];
  const { root, gateway } = fixture({ embedder: async (texts, { signal }) => { received.push({ texts, signal }); return { vectors: texts.map((_, index) => [index, 1]) }; } });
  try {
    const port = await freePort(); await gateway.configure({ enabled: true, allowLan: false, port });
    const base = `http://127.0.0.1:${port}`;
    const embed = (token, texts) => fetch(`${base}/api/guest/search/embed`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ texts }) });
    assert.equal((await embed('', ['ciao'])).status, 401);
    const token = await guestToken(base);
    assert.equal((await embed(token, [])).status, 400);
    assert.equal((await embed(token, Array(17).fill('a'))).status, 400);
    assert.equal((await embed(token, ['x'.repeat(2_001)])).status, 400);
    const ok = await (await embed(token, ['viaggio a Kyoto', 'ricetta della pasta'])).json();
    assert.deepEqual(ok.vectors, [[0, 1], [1, 1]]);
    assert.ok(received[0].signal instanceof AbortSignal);
    let limited = 0;
    for (let index = 0; index < 45; index++) if ((await embed(token, ['ancora'])).status === 429) limited++;
    assert.ok(limited > 0);
    gateway.textEmbedder = async () => { throw new Error('runtime giù'); };
    const other = await guestToken(base);
    assert.deepEqual(await (await embed(other, ['testo'])).json(), { vectors: [] });
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('documenti tradotti: solo i brani, sessione anonima, limiti e motivo chiaro quando non riesce', async () => {
  const received = [];
  const { root, gateway } = fixture();
  gateway.isReady = async () => true;
  gateway.onTranslate = async (request) => { received.push(request); return request.texts.map((text) => `EN ${text}`); };
  try {
    const port = await freePort(); await gateway.configure({ enabled: true, allowLan: false, port });
    const base = `http://127.0.0.1:${port}`;
    const translate = (token, body) => fetch(`${base}/api/guest/translate`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await translate('', { target: 'en', texts: ['Ciao'] })).status, 401);
    const token = await guestToken(base);
    assert.equal((await translate(token, { target: 'xx', texts: ['Ciao'] })).status, 400);
    assert.deepEqual(await (await translate(token, { target: 'en', texts: ['Ciao', 'Mondo'], context: 'Prima' })).json(), { texts: ['EN Ciao', 'EN Mondo'] });
    assert.deepEqual({ ...received[0], signal: null }, { target: 'en', texts: ['Ciao', 'Mondo'], context: 'Prima', signal: null });
    gateway.onTranslate = async () => { throw Object.assign(new Error('Traduzione non completata.'), { code: 'TRANSLATION_INCOMPLETE', status: 422 }); };
    assert.equal((await translate(token, { target: 'en', texts: ['Ciao'] })).status, 422);
    let limited;
    for (let index = 0; index < 45 && !limited; index++) { const response = await translate(token, { target: 'en', texts: ['Ciao'] }); if (response.status === 429) limited = await response.json(); }
    assert.equal(limited.wait, true);
    gateway.isReady = async () => false;
    assert.equal((await translate(await guestToken(base), { target: 'en', texts: ['Ciao'] })).status, 503);
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('«Chiedi a NexusNXS» dal sito: #ask= precompila senza inviare e sparisce dalla barra', () => {
  const app = fs.readFileSync(path.join(__dirname, '../web/src/App.tsx'), 'utf8');
  const block = app.slice(app.indexOf("get('ask')") - 200, app.indexOf("get('ask')") + 400);
  assert.match(block, /window\.location\.hash\.slice\(1\)/, 'solo il frammento, mai la query inviata al server');
  assert.match(block, /\.slice\(0, 2_000\)/);
  assert.match(block, /history\.replaceState\(null, '', window\.location\.pathname \+ window\.location\.search\)/);
  assert.match(block, /prefill\(asked\)/);
  assert.doesNotMatch(block, /send\(/, 'la domanda non parte da sola');
});