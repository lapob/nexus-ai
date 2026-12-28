const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { CODE_TTL_MS, MAX_FAILURES, createOwnerAccess, normalizeClients } = require('../src/remote/owner-access');
const { serviceInstallation } = require('../src/ai/providers/service-installation');
const { NexusServiceProvider } = require('../src/ai/providers/nexus-service-provider');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');

const clean = (value) => String(value || 'Dispositivo').slice(0, 80);

function access(enabled = true) {
  const state = { clients: [], now: 1_000_000 };
  return { state, door: createOwnerAccess({ enabled, cleanName: clean, read: () => state.clients, write: (clients) => { state.clients = clients; }, now: () => state.now }) };
}

test('si entra una volta con il codice, che vale poco e una volta sola', () => {
  const { state, door } = access(), id = crypto.randomUUID(), { code } = door.issue();
  assert.match(code, /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  assert.equal(door.admit(id).allowed, false);
  assert.equal(door.enroll(id, 'AAAA-AAAA', 'x'), 'wrong');
  assert.equal(door.enroll(id, code.toLowerCase().replace('-', ' '), 'Il mio PC'), 'enrolled');
  assert.equal(door.enroll(crypto.randomUUID(), code, 'un altro'), 'wrong', 'il codice è già servito');
  const allowed = door.admit(id);
  assert.deepEqual([allowed.allowed, allowed.owner, door.owns(allowed.id)], [true, true, true]);
  assert.equal(JSON.stringify(state.clients).includes(id), false, 'sul disco c’è solo l’impronta');
  assert.equal(JSON.stringify(door.list()).includes(state.clients[0].hash), false);
  assert.deepEqual(normalizeClients([...state.clients, { id: 'web-x', hash: 'y' }, null], clean), state.clients);
  assert.equal(door.revoke(allowed.id), true);
  assert.equal(door.admit(id).allowed, false);
  const late = door.issue().code;
  state.now += CODE_TTL_MS;
  assert.equal(door.enroll(id, late, ''), 'wrong');
});

test('chi prova codici a caso lo fa annullare', () => {
  const { door } = access(), { code } = door.issue();
  for (let index = 1; index < MAX_FAILURES; index += 1) assert.equal(door.enroll(crypto.randomUUID(), 'ZZZZZZZZ', ''), 'wrong');
  assert.equal(door.enroll(crypto.randomUUID(), 'ZZZZZZZZ', ''), 'voided');
  assert.equal(door.enroll(crypto.randomUUID(), code, ''), 'wrong');
  assert.deepEqual(access(false).door.admit(crypto.randomUUID()), { allowed: true, owner: false });
});

async function server(t, ownerOnly = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-owner-'));
  const probe = http.createServer(); await new Promise((resolve) => { probe.listen(0, '127.0.0.1', resolve); }); const { port } = probe.address(); await new Promise((resolve) => { probe.close(resolve); });
  const gateway = new RemoteSessionGateway({ statePath: path.join(root, 'remote-access.json'), ownerOnly, logger: { info() {}, warn() {} }, readinessProvider: () => true, conversationStore: { list: () => [], get: () => null, save: (record) => record } });
  t.after(async () => { await gateway.stop?.(); fs.rmSync(root, { recursive: true, force: true }); });
  await gateway.configure({ enabled: true, port });
  const base = `http://127.0.0.1:${port}`;
  const post = (route, body, token) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const keys = crypto.generateKeyPairSync('ed25519');
  const pair = async (extra) => (await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${base}/console` }, body: JSON.stringify({ code: gateway.createPairingCode({ scope: 'console' }).code, scope: 'console', deviceName: 'Telefono', ...extra }) })).json();
  const phone = await pair({ deviceIdentity: { algorithm: 'ed25519', publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') } });
  const signed = async (purpose) => {
    const challenge = await (await post('/api/device/challenge', { purpose }, phone.token)).json();
    return { deviceProof: { challengeId: challenge.challengeId, signature: crypto.sign(null, Buffer.from(challenge.payload, 'base64url'), keys.privateKey).toString('base64url') } };
  };
  return { gateway, base, post, pair, phone, signed };
}

test('un estraneo non ottiene nulla dall’AI, il proprietario entra con il codice creato dal telefono', async (t) => {
  const { gateway, base, post, pair, phone, signed } = await server(t), id = crypto.randomUUID();
  const refused = await post('/api/guest/bootstrap', { installationId: id });
  assert.deepEqual([refused.status, (await refused.json()).code], [403, 'OWNER_ONLY']);
  assert.equal((await (await fetch(`${base}/api/status`)).json()).anonymousAvailable, false);
  for (const token of ['', 'inventato', phone.token.slice(1)]) for (const route of ['messages', 'messages/stream', 'voice/transcribe', 'voice/synthesize', 'images'])
    assert.ok([401, 403, 404, 415].includes((await post(`/api/guest/${route}`, { text: 'ciao' }, token)).status), route);

  assert.equal((await post('/api/security/devices/code', {})).status >= 400, true, 'senza dispositivo niente codice');
  assert.equal((await post('/api/security/devices/code', {}, phone.token)).status >= 400, true, 'senza firma niente codice');
  assert.equal((await post('/api/security/devices/code', await signed('assistant'), phone.token)).status >= 400, true, 'una firma data per altro non vale');
  assert.equal((await post('/api/security/devices/code', {}, (await pair({})).token)).status, 403, 'senza chiave protetta niente codice');
  const made = await post('/api/security/devices/code', await signed('device-admit'), phone.token);
  assert.equal(made.status, 201);
  const { code } = await made.json();

  assert.equal((await post('/api/guest/enroll', { installationId: id, code: '22222222' })).status, 403);
  assert.equal((await post('/api/guest/enroll', { installationId: 'corto', code })).status, 400);
  assert.equal((await post('/api/guest/enroll', { installationId: id, code, name: 'Chrome su Windows' })).status, 201);
  assert.equal((await post('/api/guest/enroll', { installationId: crypto.randomUUID(), code })).status, 403);
  const entered = await post('/api/guest/bootstrap', { installationId: id });
  assert.equal(entered.status, 201);
  const { token } = await entered.json();
  assert.equal((await post('/api/guest/bootstrap', { installationId: crypto.randomUUID() })).status, 403, 'gli altri restano fuori');

  const summary = await (await fetch(`${base}/api/security/summary`, { headers: { Authorization: `Bearer ${phone.token}` } })).json();
  const browser = summary.devices.find((device) => device.name === 'Chrome su Windows');
  assert.equal(summary.ownerOnly, true);
  assert.ok(browser);
  assert.equal((await post('/api/security/devices/revoke', { deviceId: browser.id, ...(await signed('device-revoke')) }, phone.token)).status, 200);
  assert.equal((await post('/api/guest/messages', { text: 'ciao' }, token)).status, 401, 'la sessione aperta cade subito');
  assert.equal((await post('/api/guest/bootstrap', { installationId: id })).status, 403);
  assert.equal(gateway.status().devices.some((device) => device.name === 'Chrome su Windows'), false);
});

test('chi installa NexusNXS per sé può aprirlo a tutti, per scelta', async (t) => {
  const { post } = await server(t, false);
  assert.equal((await post('/api/guest/bootstrap', { installationId: crypto.randomUUID() })).status, 201);
  assert.equal((await post('/api/guest/enroll', { installationId: crypto.randomUUID(), code: 'ABCDEFGH' })).status, 404);
  const boot = fs.readFileSync(path.join(__dirname, '../src/application/bootstrap.js'), 'utf8');
  assert.match(boot, /ownerOnly: env\.NEXUS_PUBLIC_ACCESS !== 'open'/, 'di base la porta è chiusa');
});

test('l’app conserva la stessa identità, cifrata, e non la butta se la cassaforte non è pronta', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-install-')), filePath = path.join(root, 'x', 'service.json');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let ready = true;
  const vault = { isEncryptionAvailable: () => ready, encryptString: (text) => Buffer.from([...text].reverse().join('')), decryptString: (data) => { if (!ready) throw new Error('chiusa'); return [...data.toString()].reverse().join(''); } };
  const id = serviceInstallation({ filePath, vault });
  assert.equal(serviceInstallation({ filePath, vault }), id);
  assert.equal(fs.readFileSync(filePath, 'utf8').includes(id), false);
  ready = false;
  assert.notEqual(serviceInstallation({ filePath, vault }), id);
  ready = true;
  assert.equal(serviceInstallation({ filePath, vault }), id);
});

test('l’app pubblica sa se può entrare e chiede il codice', async (t) => {
  const original = global.fetch, state = { open: false };
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  global.fetch = async (url, options = {}) => {
    if (String(url).endsWith('/api/guest/enroll')) { const { code, installationId } = JSON.parse(options.body); state.open = code === 'ABCD-EFGH' && installationId === 'a'.repeat(36); return state.open ? json({ enrolled: true }, 201) : json({ error: 'Codice non valido o scaduto.', code: 'CODE_INVALID' }, 403); }
    return state.open ? json({ token: 'chiave', expiresAt: Date.now() + 86_400_000 }, 201) : json({ error: 'Questa AI è privata.', code: 'OWNER_ONLY' }, 403);
  };
  t.after(() => { global.fetch = original; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com', installationId: () => 'a'.repeat(36) } });
  assert.equal(await provider.admitted(), false);
  await assert.rejects(provider.enroll('SBAGLIATO', 'App'), /Codice non valido/);
  await provider.enroll('ABCD-EFGH', 'App');
  assert.equal(await provider.admitted(), true);
});