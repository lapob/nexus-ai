const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { certificatePin, createHomeIngress, homeNetwork, inNetwork, loadIdentity } = require('../src/remote/home-ingress');

const secrets = { protectSecret: (value) => Buffer.from(value).toString('base64'), unprotectSecret: (value) => Buffer.from(value, 'base64').toString() };

function get(target, { token = '', headers = {}, options = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.get(`${target.url}/api/system/telemetry`, {
      agent: false, rejectUnauthorized: false, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...options
    }, (response) => { let body = ''; response.on('data', (part) => { body += part; }); response.on('end', () => resolve({ status: response.statusCode, body })); });
    request.on('error', reject);
  });
}

async function ingress(t, extra = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-home-'));
  const handled = [];
  const denied = [];
  const instance = createHomeIngress({
    identityPath: path.join(directory, 'home.json'), secrets, port: 0, logger: {},
    findAddress: async () => '127.0.0.1', findNetwork: () => ({ address: '127.0.0.1', mask: 0xffffff00 }), allowPeer: () => true,
    authorize: (request) => request.headers.authorization === 'Bearer buono',
    handle: (request, response) => { handled.push(request.url); response.end('{"ok":true}'); },
    onDenied: (peer, locked) => denied.push(locked), ...extra
  });
  await instance.start();
  t.after(async () => { await instance.stop(); fs.rmSync(directory, { recursive: true, force: true }); });
  return { instance, handled, denied, directory };
}

test('il certificato corrisponde all\'impronta annunciata e la chiave resta cifrata su disco', async (t) => {
  const { instance, directory } = await ingress(t);
  const { url, pin } = instance.target();
  const shown = await new Promise((resolve, reject) => {
    const socket = tls.connect({ host: '127.0.0.1', port: Number(new URL(url).port), rejectUnauthorized: false }, () => {
      const found = { pin: certificatePin(socket.getPeerX509Certificate().toString()), protocol: socket.getProtocol() };
      socket.destroy(); resolve(found);
    });
    socket.on('error', reject);
  });
  assert.deepEqual(shown, { pin, protocol: 'TLSv1.3' });
  const file = path.join(directory, 'home.json');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /PRIVATE KEY/);
  assert.equal(certificatePin(loadIdentity(file, secrets).cert), pin);
  fs.writeFileSync(file, '{"rotto":');
  const renewed = loadIdentity(file, secrets);
  assert.ok(new crypto.X509Certificate(renewed.cert).verify(crypto.createPublicKey(renewed.key)));
});

test('solo una credenziale valida arriva al server; pagine web e protocolli vecchi no', async (t) => {
  const { instance, handled } = await ingress(t);
  const target = instance.target();
  assert.equal((await get(target, { token: 'buono' })).status, 200);
  assert.equal((await get(target)).status, 404);
  assert.equal((await get(target, { token: 'buono', headers: { Origin: target.url } })).status, 404);
  assert.equal((await get(target, { headers: { 'Tailscale-User-Login': 'io@casa', 'CF-Connecting-IP': '127.0.0.1' } })).status, 404);
  await assert.rejects(get(target, { token: 'buono', options: { maxVersion: 'TLSv1.2' } }));
  assert.equal(handled.length, 1);
});

test('chi prova credenziali a caso viene lasciato fuori per un minuto, poi riammesso', async (t) => {
  let time = 1_000_000;
  const { instance, denied } = await ingress(t, { now: () => time });
  const target = instance.target();
  for (let attempt = 0; attempt < 10; attempt += 1) assert.equal((await get(target, { token: `prova${attempt}` })).status, 404);
  assert.equal(denied.at(-1), true);
  await assert.rejects(get(target, { token: 'buono' }));
  time += 61_000;
  assert.equal((await get(target, { token: 'buono' })).status, 200);
});

test('accetta solo la sottorete di casa e segue il cambio di rete', async (t) => {
  const interfaces = { Ethernet: [{ family: 'IPv4', internal: false, address: '192.168.1.10', netmask: '255.255.255.0' }], Larga: [{ family: 'IPv4', internal: false, address: '10.0.0.2', netmask: '255.0.0.0' }] };
  const home = homeNetwork('192.168.1.10', interfaces);
  assert.equal(homeNetwork('100.77.1.1', interfaces), null);
  assert.equal(homeNetwork('10.0.0.2', interfaces), null);
  assert.equal(homeNetwork('', interfaces), null);
  assert.equal(inNetwork(home, '::ffff:192.168.1.208'), true);
  for (const peer of ['192.168.2.5', '8.8.8.8', '100.64.0.1', '127.0.0.1', '::1', '192.168.1.10', '']) assert.equal(inNetwork(home, peer), false, peer);

  let current = { address: '127.0.0.1', mask: 0xffffff00 };
  const { instance } = await ingress(t, { findNetwork: () => current, recheckMs: 15 });
  assert.ok(instance.target());
  current = null;
  for (let wait = 0; wait < 100 && instance.target(); wait += 1) await new Promise((resolve) => { setTimeout(resolve, 15); });
  assert.equal(instance.target(), null);
});

test('un peer fuori dalla rete non arriva nemmeno al certificato', async (t) => {
  const { instance, handled } = await ingress(t, { allowPeer: () => false });
  await assert.rejects(get(instance.target(), { token: 'buono' }));
  assert.equal(handled.length, 0);
});

test('le app tengono aperta la stessa connessione invece di rifarla a ogni richiesta', () => {
  const read = (name) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  const shared = 'android/shared-console/src/main/java/local/nexus/console/';
  const home = read(shared + 'HomeLink.java');
  const route = read(shared + 'LinkRoute.java');
  const session = read(shared + 'ConsoleSession.java');
  // Android riusa una connessione solo se rete, cifratura e verifica sono gli stessi oggetti di prima.
  assert.match(home, /setHostnameVerifier\(verifier\)/);
  assert.match(home, /return LinkRoute\.steady\(network\)/);
  assert.match(route, /NET_CAPABILITY_INTERNET\)\) return steady\(network\)/);
  assert.match(read('src/remote/home-ingress.js'), /keepAliveTimeout = KEEP_OPEN_MS/);
  // Si rifà da solo soltanto ciò che è caduto prima di spedire il comando.
  assert.match(session, /boolean dropped = !linked &&/);
});
