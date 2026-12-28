/**
 * @module remote/home-ingress
 * @description Ingresso HTTPS del PC nella sola rete di casa, per telefono e orologio già associati.
 *
 * Difese, dalla più esterna: firewall (sola sottorete locale), ascolto sul solo indirizzo della scheda di casa, scarto
 * dei peer fuori sottorete, TLS 1.3 con un certificato che l'app riconosce dall'impronta, e nessuna risposta utile senza
 * la credenziale di un dispositivo Console con chiave protetta. Da qui non ci si associa: per quello resta la rete privata.
 */
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { announceAwake, echoSecret } = require('./home-echo');

const HOME_PORT = 32443;
/** Scambio di chiavi ibrido post-quantistico quando l'app lo conosce, altrimenti quello classico. */
const KEY_EXCHANGE = 'X25519MLKEM768:X25519:P-256';
const RECHECK_MS = 30_000;
/** Telefono e orologio arrivano spesso dallo stesso indirizzo, e all'apertura chiedono molte cose insieme: un tetto stretto taglierebbe un comando. */
const MAX_CONNECTIONS = 192;
const MAX_CONNECTIONS_PER_PEER = 96;
const KEEP_OPEN_MS = 75_000;
const DENIED_LIMIT = 10;
const DENIED_WINDOW_MS = 60_000;
const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

// #region 01 — Certificato autofirmato (P-256)

function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  if (body.length < 128) return Buffer.concat([Buffer.from([tag, body.length]), body]);
  const size = body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
}

const ECDSA_SHA256 = der(0x30, Buffer.from('06082a8648ce3d040302', 'hex'));

function selfSignedCertificate({ name = 'NexusNXS', now = Date.now(), years = 20 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const time = (value) => der(0x18, Buffer.from(new Date(value).toISOString().replace(/[-:T]|\.\d+/g, ''), 'ascii'));
  const subject = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from(name, 'utf8')))));
  const body = der(0x30,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ECDSA_SHA256,
    subject,
    der(0x30, time(now - 86_400_000), time(now + years * 365 * 86_400_000)),
    subject,
    publicKey.export({ type: 'spki', format: 'der' }));
  const signature = crypto.sign('sha256', body, privateKey);
  const certificate = der(0x30, body, ECDSA_SHA256, der(0x03, Buffer.from([0]), signature));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${certificate.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`
  };
}

/** Impronta della chiave pubblica: è ciò che le app ricordano, ricevuto dalla rete privata già autenticata. */
function certificatePin(cert) {
  const spki = new crypto.X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha256').update(spki).digest('hex');
}

/** La chiave resta cifrata per l'utente Windows; un file illeggibile viene rifatto e le app imparano la nuova impronta. */
function loadIdentity(filePath, { protectSecret, unprotectSecret }) {
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const identity = { cert: String(saved.cert), key: unprotectSecret(saved.protectedKey) };
    if (new crypto.X509Certificate(identity.cert).checkPrivateKey(crypto.createPrivateKey(identity.key))) return identity;
  } catch { /* prima volta, o file rovinato */ }
  const identity = selfSignedCertificate();
  const temporary = `${filePath}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(temporary, JSON.stringify({ version: 1, cert: identity.cert, protectedKey: protectSecret(identity.key) }), { mode: 0o600 });
  fs.renameSync(temporary, filePath);
  return identity;
}

// #endregion
// #region 02 — Indirizzo della scheda di casa

/** Indirizzo con cui il PC uscirebbe verso il router; «connect» su UDP sceglie la rotta senza inviare nulla. */
function routedAddress() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const finish = (address) => { try { socket.close(); } catch { /* già chiuso */ } resolve(address); };
    socket.once('error', () => finish(''));
    socket.connect(53, '192.0.2.1', () => { try { finish(socket.address().address); } catch { finish(''); } });
  });
}

const toNumber = (address) => address.split('.').reduce((value, part) => value * 256 + Number(part), 0);

/** Solo una rete privata vera: con una VPN come uscita, o senza rete, l'ingresso resta chiuso. */
function homeNetwork(address, networkInterfaces = os.networkInterfaces()) {
  if (!PRIVATE_IPV4.test(address)) return null;
  const entry = Object.values(networkInterfaces).flat().find((item) => item?.family === 'IPv4' && !item.internal && item.address === address);
  if (!entry) return null;
  const mask = toNumber(entry.netmask);
  // Una maschera più larga di /16 non è una rete di casa.
  if (mask < toNumber('255.255.0.0')) return null;
  return { address, mask };
}

function inNetwork(network, peer) {
  const address = String(peer || '').replace(/^::ffff:/, '');
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address) || address === network.address) return false;
  return Math.floor(toNumber(address) / (2 ** 32 - network.mask)) === Math.floor(toNumber(network.address) / (2 ** 32 - network.mask));
}

// #endregion
// #region 03 — Ascolto e controllo degli accessi

function createHomeIngress({
  identityPath,
  secrets,
  authorize,
  handle,
  onDenied = () => {},
  logger = console,
  port = HOME_PORT,
  findAddress = routedAddress,
  findNetwork = homeNetwork,
  allowPeer = inNetwork,
  recheckMs = RECHECK_MS,
  announce = announceAwake,
  now = Date.now
}) {
  let identity = null;
  let pin = '';
  let echo = '';
  let hush = () => {};
  let server = null;
  let network = null;
  let timer = null;
  let stopped = false;
  let checking = null;
  const denied = new Map();

  function blocked(peer) {
    const recent = (denied.get(peer) || []).filter((time) => now() - time < DENIED_WINDOW_MS);
    if (recent.length) denied.set(peer, recent); else denied.delete(peer);
    return recent.length >= DENIED_LIMIT;
  }

  function deny(request, response) {
    const peer = String(request.socket.remoteAddress || '').replace(/^::ffff:/, '');
    if (denied.size > 512) denied.clear();
    denied.set(peer, [...(denied.get(peer) || []), now()].slice(-DENIED_LIMIT));
    onDenied(peer, blocked(peer));
    // Risposta identica per ogni motivo e connessione chiusa: niente da sondare, nessun corpo da leggere. Mai 401: chiuderebbe
    // la sessione sull'app, e su quella decide solo l'ingresso principale.
    response.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Connection: 'close' });
    response.end('{"error":"Risorsa non disponibile."}', () => request.socket.destroy());
  }

  function listen(next) {
    return new Promise((resolve, reject) => {
      const peers = new Map();
      const instance = https.createServer({
        key: identity.key, cert: identity.cert, minVersion: 'TLSv1.3', ecdhCurve: KEY_EXCHANGE, handshakeTimeout: 5_000, maxHeaderSize: 16 * 1024
      }, (request, response) => {
        // Le app non mandano mai Origin: una pagina web aperta in casa non parla con il PC.
        if (request.headers.origin !== undefined || !authorize(request)) return deny(request, response);
        return handle(request, response);
      });
      instance.maxConnections = MAX_CONNECTIONS;
      instance.headersTimeout = 10_000;
      // Più del passo con cui le app chiedono i valori: la connessione resta quella, senza rifare ogni volta le presentazioni.
      instance.keepAliveTimeout = KEEP_OPEN_MS;
      instance.requestTimeout = 300_000;
      instance.on('connection', (socket) => {
        const peer = String(socket.remoteAddress || '').replace(/^::ffff:/, '');
        const open = peers.get(peer) || 0;
        if (!allowPeer(next, peer) || blocked(peer) || open >= MAX_CONNECTIONS_PER_PEER) { socket.destroy(); return; }
        peers.set(peer, open + 1);
        socket.once('close', () => { if (peers.get(peer) > 1) peers.set(peer, peers.get(peer) - 1); else peers.delete(peer); });
      });
      instance.on('tlsClientError', (_error, socket) => socket.destroy());
      instance.once('error', reject);
      instance.listen(port, next.address, () => {
        instance.off('error', reject);
        instance.on('error', (error) => logger.warn?.('Ingresso di casa in errore.', { code: error?.code }));
        resolve(instance);
      });
    });
  }

  async function close() {
    const instance = server;
    server = null;
    network = null;
    if (!instance) return;
    await new Promise((resolve) => { instance.close(() => resolve()); instance.closeAllConnections(); });
  }

  /** Il PC cambia rete o indirizzo: l'ascolto lo segue, e senza rete di casa si chiude. */
  function check() {
    checking ||= (async () => {
      const next = findNetwork(await findAddress());
      if (stopped || (next?.address === network?.address && next?.mask === network?.mask)) return;
      await close();
      if (!next || stopped) return;
      const instance = await listen(next);
      if (stopped) { instance.close(); instance.closeAllConnections(); return; }
      server = instance;
      network = next;
      hush();
      hush = announce(next, echo);
      logger.info?.('Ingresso di casa pronto.', { port });
    })().catch((error) => logger.warn?.('Ingresso di casa non disponibile.', { code: error?.code || error?.message }))
      .finally(() => { checking = null; });
    return checking;
  }

  return Object.freeze({
    async start() {
      identity = loadIdentity(identityPath, secrets);
      pin = certificatePin(identity.cert);
      echo = echoSecret(identity.key);
      await check();
      timer = setInterval(check, recheckMs);
      timer.unref?.();
    },
    async stop() {
      stopped = true;
      hush();
      clearInterval(timer);
      await checking;
      await close();
    },
    /** Ciò che le app devono sapere per arrivare da casa; null finché l'ascolto non è attivo. */
    target: () => server?.listening && network ? { url: `https://${network.address}:${server.address().port}`, pin, echo } : null
  });
}

// #endregion

module.exports = { HOME_PORT, certificatePin, createHomeIngress, homeNetwork, inNetwork, loadIdentity };
