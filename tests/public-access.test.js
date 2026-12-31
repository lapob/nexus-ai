const { freePort } = require('./support/free-port');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createCrowd } = require('../src/remote/public-ingress');
const { HEADER, createPrivateDoor, readPrivateDoor } = require('../src/remote/private-door');
const { NexusServiceProvider } = require('../src/ai/providers/nexus-service-provider');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');
const { interpretOrder } = require('../src/remote/assistant-orders');

const temporary = (t) => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-door-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; };

test('la porta privata si apre solo da dentro e con la chiave di adesso', (t) => {
  const filePath = path.join(temporary(t), 'x', 'door.json'), door = createPrivateDoor({ filePath });
  assert.equal(readPrivateDoor(filePath), null, 'altrove non c’è nessuna porta');
  door.open(32145);
  const { url, key } = readPrivateDoor(filePath);
  assert.equal(url, 'http://127.0.0.1:32145');
  const from = (headers, remoteAddress = '127.0.0.1') => door.admits({ headers, socket: { remoteAddress } });
  assert.equal(from({ [HEADER]: key }), true);
  assert.equal(from({}), false);
  assert.equal(from({ [HEADER]: `${key.slice(0, -1)}?` }), false);
  assert.equal(from({ [HEADER]: key }, '100.64.0.7'), false, 'non da un altro computer');
  for (const header of ['cf-connecting-ip', 'x-forwarded-for', 'tailscale-user-login']) assert.equal(from({ [HEADER]: key, [header]: 'x' }), false, header);
  const next = createPrivateDoor({ filePath });
  next.open(32145);
  door.close();
  assert.equal(from({ [HEADER]: readPrivateDoor(filePath).key }), false, 'a ogni avvio la chiave cambia');
  assert.ok(readPrivateDoor(filePath), 'chi se ne va non toglie la chiave di chi è arrivato');
  next.close();
  assert.equal(readPrivateDoor(filePath), null);
  fs.writeFileSync(filePath, JSON.stringify({ url: 'http://evil.example:32145', key }));
  assert.equal(readPrivateDoor(filePath), null, 'solo un indirizzo interno');
});

async function server(t, { publicSwitch = true, ready = () => true, onMessage, engine = async () => { throw new Error('non è suo'); } } = {}) {
  const root = temporary(t), port = await freePort(), publicPort = await freePort(), doorPath = path.join(root, 'door.json');
  const gateway = new RemoteSessionGateway({ statePath: path.join(root, 'remote-access.json'), publicSwitch, privateDoorPath: doorPath, publicPort, onMessage, serviceControlExecutor: engine,
    logger: { info() {}, warn() {} }, readinessProvider: ready, conversationStore: { list: () => [], get: () => null, save: (record) => record } });
  t.after(() => gateway.stop());
  await gateway.configure({ enabled: true, port });
  const inside = `http://127.0.0.1:${port}`, outside = `http://127.0.0.1:${publicPort}`;
  const post = (base, route, body, token, headers = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) });
  const enter = (base, headers) => post(base, '/api/guest/bootstrap', { installationId: crypto.randomUUID() }, '', headers);
  const keys = crypto.generateKeyPairSync('ed25519');
  const phone = await (await post(inside, '/api/pair', { code: gateway.createPairingCode({ scope: 'console' }).code, scope: 'console', deviceName: 'Telefono', deviceIdentity: { algorithm: 'ed25519', publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') } }, '', { Referer: `${inside}/console` })).json();
  const signed = async (purpose) => {
    const challenge = await (await post(inside, '/api/device/challenge', { purpose }, phone.token)).json();
    return { deviceProof: { challengeId: challenge.challengeId, signature: crypto.sign(null, Buffer.from(challenge.payload, 'base64url'), keys.privateKey).toString('base64url') } };
  };
  const command = async (action, minutes, parts) => {
    const { proposal } = await (await post(inside, '/api/system/service/plan', { action, minutes, parts, ...(await signed('service-plan')) }, phone.token)).json();
    return post(inside, '/api/system/service/execute', { ticketId: proposal.id, approved: true, ...(await signed('service-execute')) }, phone.token);
  };
  return { gateway, root, inside, outside, doorPath, post, enter, phone, command };
}

test('chiuso, dall’ingresso pubblico non risponde nulla; il PC del proprietario entra comunque', async (t) => {
  const { outside, inside, doorPath, post, enter, phone } = await server(t), { key } = readPrivateDoor(doorPath);
  const refused = await enter(outside);
  assert.deepEqual([refused.status, (await refused.json()).code], [403, 'OWNER_ONLY']);
  for (const route of ['status', 'capabilities', 'models']) assert.equal((await fetch(`${outside}/api/${route}`)).status, 403, route);
  assert.equal((await enter(outside, { [HEADER]: key })).status, 403, 'la chiave non serve a niente da fuori');
  assert.equal((await enter(inside)).status, 403, 'da dentro serve la chiave');
  assert.equal((await enter(inside, { [HEADER]: 'x'.repeat(43) })).status, 403);
  assert.equal((await enter(inside, { [HEADER]: key, 'X-Forwarded-For': '8.8.8.8' })).status, 403);
  assert.equal((await enter(inside, { [HEADER]: key, Origin: 'https://evil.example' })).status, 403, 'non da una pagina web');
  const mine = await enter(inside, { [HEADER]: key });
  assert.equal(mine.status, 201);
  const { token } = await mine.json();
  for (const stolen of ['', 'inventato', phone.token, token]) for (const route of ['guest/messages', 'guest/messages/stream', 'guest/voice/transcribe', 'guest/images/generate', 'guest/memory', 'conversations'])
    assert.ok([401, 403, 404].includes((await post(outside, `/api/${route}`, { text: 'ciao' }, stolen)).status), route);
  assert.equal((await fetch(`${outside}/healthz`)).status, 200);
});

test('Control apre a tutti e richiude: gli altri cadono subito, il proprietario resta', async (t) => {
  let started, ended;
  const running = new Promise((resolve) => { started = resolve; }), aborted = new Promise((resolve) => { ended = resolve; });
  const { gateway, root, inside, outside, doorPath, post, enter, phone, command } = await server(t, { onMessage: ({ signal }) => new Promise((resolve, reject) => { started(); signal.addEventListener('abort', () => { ended(true); reject(Object.assign(new Error('fine'), { name: 'AbortError' })); }); }) });
  assert.ok((await post(outside, '/api/system/service/plan', { action: 'public-open' })).status >= 400, 'non si apre da fuori');
  assert.ok((await post(inside, '/api/system/service/plan', { action: 'public-open' }, phone.token)).status >= 400, 'non senza firma');
  assert.equal((await (await command('public-open')).json()).status, 'public-open');
  const saved = () => JSON.parse(fs.readFileSync(path.join(root, 'remote-access.json'), 'utf8')).publicOpen;
  assert.equal(saved(), true, 'resta così anche dopo un riavvio');
  const { token } = await (await enter(outside)).json(), own = await (await enter(inside, { [HEADER]: readPrivateDoor(doorPath).key })).json();
  const answer = post(outside, '/api/guest/messages', { text: 'ciao' }, token).then((response) => response.status, () => 0);
  await running;
  assert.equal(gateway.visitors(), 1, 'il proprietario non è un visitatore');
  assert.equal((await (await command('public-close')).json()).status, 'public-closed');
  assert.equal(await aborted, true, 'la risposta in corso si ferma');
  assert.notEqual(await answer, 200);
  assert.deepEqual([saved(), gateway.visitors()], [false, 0]);
  assert.equal((await post(outside, '/api/guest/messages', { text: 'ciao' }, token)).status, 401, 'la sessione di prima non vale più');
  assert.equal((await enter(outside)).status, 403);
  assert.equal(gateway.guestSessions.size, 1);
  assert.ok(own.token);
});

test('aperta a tempo, si richiude da sola: anche dopo un riavvio e anche se il timer è in ritardo', async (t) => {
  const { gateway, root, outside, enter, command } = await server(t), minute = 60_000, saved = () => JSON.parse(fs.readFileSync(path.join(root, 'remote-access.json'), 'utf8'));
  assert.equal((await command('public-open', 60)).status, 200);
  assert.ok(Math.abs(saved().publicUntil - Date.now() - 60 * minute) < minute);
  assert.equal((await enter(outside)).status, 201);
  const after = new RemoteSessionGateway({ statePath: path.join(root, 'remote-access.json'), publicSwitch: true });
  assert.equal(after.publicOpen(), true);
  assert.equal(after.state.publicUntil, saved().publicUntil, 'il riavvio non allunga il tempo');
  gateway.state.publicUntil = Date.now() - 1;
  assert.equal((await enter(outside)).status, 403, 'scaduto è chiuso subito, senza aspettare il timer');
  gateway.watchPublicEnd();
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  assert.deepEqual([saved().publicOpen, saved().publicUntil, gateway.visitors()], [false, 0, 0]);
  assert.equal((await command('public-open')).status, 200);
  assert.deepEqual([gateway.publicOpen(), saved().publicUntil], [true, 0], 'senza durata resta aperta');
});

test('i due ingressi non si toccano: ciò che nasce da una parte non vale dall’altra', async (t) => {
  const { inside, outside, doorPath, post, enter, phone, command } = await server(t, { onMessage: async () => ({ turns: [{ role: 'assistant', content: 'x' }] }) }), { key } = readPrivateDoor(doorPath);
  await command('public-open');
  const mine = (await (await enter(inside, { [HEADER]: key })).json()).token, visitor = (await (await enter(outside)).json()).token;
  assert.equal((await enter(inside)).status, 403, 'aperta a tutti, da dentro si entra lo stesso solo con la chiave');
  const say = (base, token) => post(base, '/api/guest/messages', { text: 'ciao' }, token).then((response) => response.status);
  assert.deepEqual([await say(inside, mine), await say(outside, visitor)], [200, 200]);
  assert.deepEqual([await say(outside, mine), await say(inside, visitor)], [401, 401], 'un accesso copiato non serve dall’altra parte');
  // Nessun percorso del proprietario esiste da fuori, neppure con le sue credenziali o con percorsi mascherati.
  const paths = ['/api/pair', '/api/session/rotate', '/api/conversations', '/api/projects', '/api/preferences', '/api/activity', '/api/events', '/api/devices', '/api/device/challenge', '/api/system/telemetry', '/api/system/service', '/api/system/power/plan',
    '/api/console/assistant/open', '/api/console/bootstrap', '/api/media', '/api/files', '/api/clipboard', '/api/security/summary', '/console', '/internal/observability', '/.well-known/assetlinks.json',
    '/api/guest/../system/telemetry', '/api/guest/%2e%2e/system/telemetry', '/api/guest/..%2fsystem/telemetry', '/api//system/telemetry', '/API/system/telemetry', '/api/guest', '/api/guest/', '/api/guest/bootstrap/', '/api/guest/altro'];
  for (const route of paths) for (const method of ['GET', 'POST', 'PUT', 'DELETE'])
    assert.equal((await fetch(outside + route, { method, headers: { Authorization: `Bearer ${phone.token}`, [HEADER]: key, 'Tailscale-User-Login': 'owner@example.test', 'X-Nexus-QA-Key': 'q'.repeat(64) } })).status, 404, `${method} ${route}`);
  for (const [method, route] of [['PUT', '/api/guest/messages'], ['GET', '/api/guest/bootstrap'], ['POST', '/api/guest/memory'], ['OPTIONS', '/'], ['POST', '/']]) assert.equal((await fetch(outside + route, { method })).status, 404, `${method} ${route}`);
});

test('all’ingresso privato non si arriva con il nome di un sito', async (t) => {
  const { inside, phone } = await server(t), { port } = new URL(inside);
  const knock = (host) => new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port, path: '/api/system/service', headers: { Host: host, Origin: `http://${host}`, Authorization: `Bearer ${phone.token}` } }, (response) => { response.resume(); resolve(response.statusCode); }).on('error', reject); });
  for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1.nip.io', 'pc.ts.net.evil.example', 'ts.net']) assert.equal(await knock(host), 421, host);
  for (const host of [`127.0.0.1:${port}`, 'localhost', '192.168.1.20:32443', '[::1]:8443', 'pc', 'pc.example.ts.net']) assert.equal(await knock(host), 200, host);
});

test('un solo visitatore non occupa il posto degli altri', () => {
  const crowd = createCrowd({ together: 2, everyone: 3 }), one = () => new EventEmitter(), first = one();
  assert.deepEqual([crowd.enter('a', first), crowd.enter('a', one()), crowd.enter('a', one())], [true, true, false]);
  assert.deepEqual([crowd.enter('b', one()), crowd.enter('c', one())], [true, false]);
  first.emit('close');
  assert.deepEqual([crowd.size(), crowd.enter('a', one())], [2, true]);
});

test('in coda il proprietario passa davanti agli altri', async (t) => {
  const { gateway } = await server(t);
  const guest = (owner) => ({ id: crypto.randomUUID(), owner, inFlight: false }), order = [];
  const busy = []; for (let index = 0; index < gateway.guestConcurrency; index += 1) busy.push(await gateway.acquireGuestSlot(guest(false)));
  const waits = [[false, 'altro'], [true, 'io']].map(([owner, name]) => gateway.acquireGuestSlot(guest(owner)).then((release) => { order.push(name); release(); }));
  busy.forEach((release) => release());
  await Promise.all(waits);
  assert.equal(order[0], 'io');
});

test('l’app entra da dentro quando il server è sullo stesso PC, altrimenti dall’ingresso pubblico', async (t) => {
  const original = global.fetch, calls = [], state = { door: { url: 'http://127.0.0.1:32145', key: 'k'.repeat(43) }, open: false };
  global.fetch = async (url, options = {}) => {
    calls.push([new URL(url).origin, options.headers[HEADER]]);
    if (String(url).startsWith('http://127') && !state.door) throw new Error('spento');
    return String(url).startsWith('http://127') || state.open ? Response.json({ token: 'chiave', expiresAt: Date.now() + 86_400_000 }, { status: 201 }) : Response.json({ code: 'OWNER_ONLY' }, { status: 403 });
  };
  t.after(() => { global.fetch = original; });
  const make = () => new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com', privateDoor: () => state.door } });
  assert.equal(await make().admitted(), true);
  assert.deepEqual(calls, [['http://127.0.0.1:32145', state.door.key], ['http://127.0.0.1:32145', undefined]], 'la chiave serve solo per entrare');
  state.door = null; calls.length = 0;
  assert.equal(await make().admitted(), false);
  assert.deepEqual(calls, [['https://ai.example.com', undefined]], 'la chiave non esce mai dal PC');
  state.open = true;
  const visitor = make();
  assert.equal(await visitor.admitted(), true);
  state.open = false;
  assert.equal(await visitor.admitted(), false, 'chiuso mentre l’app è aperta: se ne accorge anche con la chiave ancora valida');
  state.open = true;
  assert.equal(await visitor.admitted(), true, 'e rientra da sola');
});

test('aprire e chiudere di fila funziona sempre, anche mentre Control rilegge i valori', async (t) => {
  const { gateway, inside, phone, command } = await server(t);
  for (let index = 0; index < 250; index += 1) assert.equal((await fetch(`${inside}/api/system/service`, { headers: { Authorization: `Bearer ${phone.token}` } })).status, 200, `lettura ${index}`);
  for (let index = 0; index < 24; index += 1) {
    const open = index % 2 === 0;
    assert.equal((await command(open ? 'public-open' : 'public-close', open ? 60 : undefined)).status, 200, `comando ${index}`);
    assert.equal(gateway.publicOpen(), open);
  }
  assert.equal(gateway.securityEvents.events.filter((event) => event.type === 'service.public').length, 24, 'ogni apertura e ogni chiusura restano annotate');
});

test('accendere l’AI vale solo per il proprietario: agli altri si apre a parte, ogni volta', async (t) => {
  const { gateway, command } = await server(t, { engine: async (action) => { const woke = off && action.endsWith('-start'); off = action.endsWith('-stop'); return { status: action, woke }; } });
  let off = false;
  await command('public-open');
  assert.equal((await command('all-start')).status, 200);
  assert.equal(gateway.publicOpen(), true, 'già accesa: non cambia nulla');
  for (const action of ['ai-start', 'all-start']) {
    await command('public-open'); await command('ai-stop');
    const reply = await command(action);
    assert.equal(reply.status, 200);
    assert.equal(gateway.publicOpen(), false, `${action} da spenta apre solo al proprietario`);
  }
  await command('public-close');
  await command('ai-start');
  assert.equal(gateway.publicOpen(), false, 'accendere l’AI non apre agli altri');
  await command('public-open');
  assert.equal((await command('all-stop')).status, 200);
  assert.equal(gateway.publicOpen(), false);
  assert.equal((await command('all-start')).status, 200);
  assert.equal(gateway.publicOpen(), false);
});

test('«Pubblico» scelto ad AI spenta resta scelto quando la si accende; uno spegnimento lo dimentica', async (t) => {
  let off = true;
  const { gateway, inside, phone, command } = await server(t, { onMessage: async () => ({ turns: [] }), ready: () => off ? { ready: false, status: 'paused' } : { ready: true, status: 'ready' },
    engine: async (action) => { const woke = off && action.endsWith('-start'); off = action.endsWith('-stop'); return { status: action, woke }; } });
  const look = () => fetch(`${inside}/api/system/service`, { headers: { Authorization: `Bearer ${phone.token}` } });
  for (const action of ['ai-start', 'all-start']) {
    await look(); await command('public-open', 60); await command(action); await look();
    assert.equal(gateway.publicOpen(), true, action);
    await command('public-close'); await command('ai-stop');
  }
  await look(); await command('public-open'); await command('public-close'); await command('ai-start');
  assert.equal(gateway.publicOpen(), false, 'tornati privati, resta privata');
  await look(); await command('public-open'); await command('ai-stop'); await look(); await command('ai-start');
  assert.equal(gateway.publicOpen(), false, 'aperta prima dello spegnimento: non riapre da sola');
});

test('che cosa possono usare gli altri lo decide il PC: ciò che è tenuto non funziona da fuori, il proprietario ha tutto', async (t) => {
  const asked = [];
  const { gateway, root, inside, outside, doorPath, post, enter, phone, command } = await server(t, { onMessage: async ({ research, effort }) => { asked.push([research, effort]); return { turns: [{ role: 'assistant', content: 'x' }] }; } });
  const made = [];
  gateway.imageGenerationService = { available: true, generate: async () => { made.push(1); throw Object.assign(new Error('finto'), { code: 'IMAGE_BUSY' }); } };
  gateway.webImageSearch = async () => ({ images: [] });
  const parts = async () => (await (await fetch(`${inside}/api/system/telemetry`, { headers: { Authorization: `Bearer ${phone.token}` } })).json()).nexusService?.public?.parts || gateway.publicParts();
  assert.deepEqual(await parts(), { search: true, images: true }, 'da sempre gli altri hanno tutto');
  await command('public-open');
  const visitor = (await (await enter(outside)).json()).token, mine = (await (await enter(inside, { [HEADER]: readPrivateDoor(doorPath).key })).json()).token;
  const ask = (base, token, route, body) => post(base, `/api/guest/${route}`, body, token).then((response) => response.status);
  assert.equal(await ask(outside, visitor, 'messages', { text: 'ciao', effort: 'max' }), 200);
  for (const action of ['keep-search', 'keep-images']) assert.equal((await command(action)).status, 200, action);
  assert.deepEqual(await parts(), { search: false, images: false });
  assert.equal(gateway.publicOpen(), true, 'togliere una parte non chiude');
  assert.equal(await ask(outside, visitor, 'messages', { text: 'e adesso?', effort: 'low' }), 200);
  assert.equal(await ask(inside, mine, 'messages', { text: 'e per me?', effort: 'altro' }), 200);
  assert.deepEqual(asked, [[true, 'max'], [false, 'low'], [true, 'medium']]);
  assert.equal(gateway.choices.max, 1, 'Control sa quante volte si sceglie ogni livello');
  assert.equal(await ask(outside, visitor, 'images/generate', { prompt: 'una mela' }), 503);
  assert.equal(await ask(outside, visitor, 'images/search', { query: 'mela' }), 503);
  assert.equal(made.length, 0, 'non arriva nemmeno al generatore');
  await ask(inside, mine, 'images/generate', { prompt: 'una mela' });
  assert.equal(made.length, 1);
  const seen = async (base) => Object.fromEntries((await (await fetch(`${base}/api/capabilities`)).json()).capabilities.map(({ id, state }) => [id, state]));
  const outsider = await seen(outside);
  assert.deepEqual([outsider['web-research'], outsider['image-generation']], ['unavailable', 'unavailable'], 'il sito non offre ciò che non c’è');
  assert.equal((await (await fetch(`${outside}/api/status`)).json()).imageGeneration, false);
  const after = new RemoteSessionGateway({ statePath: path.join(root, 'remote-access.json'), publicSwitch: true });
  assert.deepEqual(after.publicParts(), { search: false, images: false }, 'resta così anche dopo un riavvio');
  await command('share-images');
  assert.deepEqual(gateway.publicParts(), { search: false, images: true });
  // Si apre esattamente ciò che si è scelto, in un colpo solo.
  for (const [chosen, expected] of [[[], [false, false]], [['search'], [true, false]], [['search', 'images'], [true, true]], [undefined, [true, true]], [['images'], [false, true]]]) {
    await command('public-close');
    assert.equal((await command('public-open', 60, chosen)).status, 200);
    assert.deepEqual(Object.values(gateway.publicParts()), expected, String(chosen));
  }
  await assert.rejects(command('public-open', 60, ['tutto']), 'una parte inventata non passa');
  assert.ok((await post(outside, '/api/system/service/plan', { action: 'share-search' }, visitor)).status >= 400);
  assert.ok((await post(inside, '/api/system/service/plan', { action: 'share-search' }, phone.token)).status >= 400, 'non senza firma');
});

test('a voce si dice anche per quanto', () => {
  const said = (text) => { const order = interpretOrder(text, {}); return [order?.commands?.[0]?.minutes, order?.say]; };
  assert.deepEqual(said('apri l’AI a tutti'), [60, 'Apro la tua AI a tutti per un’ora?']);
  assert.deepEqual(said('apri la mia AI a tutti per due ore'), [120, 'Apro la tua AI a tutti per 2 ore?']);
  assert.deepEqual(said('apri l’AI a tutti per mezz’ora'), [30, 'Apro la tua AI a tutti per 30 minuti?']);
  assert.deepEqual(said('accendi il pubblico per 45 minuti'), [45, 'Apro la tua AI a tutti per 45 minuti?']);
  assert.deepEqual(said('apri l’AI a tutti senza scadenza'), [0, 'Apro la tua AI a tutti?']);
  assert.equal(interpretOrder('apri l’AI a tutti per cento ore', {}), null);
});

test('si apre e si chiude anche a voce', () => {
  const action = (text) => interpretOrder(text, {})?.commands?.[0]?.action;
  for (const text of ['apri l’AI a tutti', 'accendi il pubblico', 'attiva l’accesso pubblico', 'rendi l’AI pubblica']) assert.equal(action(text), 'public-open', text);
  for (const text of ['chiudi l’AI agli altri', 'spegni il pubblico', 'chiudi il tunnel pubblico', 'rendi l’AI privata']) assert.equal(action(text), 'public-close', text);
  for (const text of ['apri il pubblico registro automobilistico', 'cos’è un tunnel pubblico', 'spegni l’AI']) assert.ok(!String(action(text)).startsWith('public'), text);
});