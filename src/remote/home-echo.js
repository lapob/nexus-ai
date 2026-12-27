/**
 * @module remote/home-echo
 * @description Richiamo nella rete di casa: appena il PC è pronto lo dice, e Control entra senza aspettare il controllo dopo.
 *
 * Lo stesso messaggio lo usano telefono e orologio per accendersi insieme (WakeEcho). È firmato con un segreto che le app
 * ricevono dal collegamento già autenticato, porta l'ora e non contiene dati: chi lo imitasse non otterrebbe nulla, perché
 * serve solo a decidere quando guardare.
 */
const crypto = require('node:crypto');
const dgram = require('node:dgram');

const ECHO_PORT = 32149;
const MAGIC = Buffer.from('NXE1', 'ascii');
/** Domanda, accensione in corso, PC pronto. */
const KINDS = Object.freeze({ ask: 0, waking: 1, awake: 2 });
/** Più volte: un telefono con lo schermo appena acceso può perdere le prime. */
const ROUNDS_MS = Object.freeze([0, 700, 2_000, 4_500, 9_000]);

/** Segreto ricavato dalla chiave dell'ingresso di casa: cambia con lei e non si salva da nessuna parte. */
const echoSecret = (key) => crypto.createHmac('sha256', key).update('nexus-home-echo-v1').digest('hex');

function echoPacket(kind, secret, { at = Date.now(), ageMs = 0 } = {}) {
  const body = Buffer.alloc(17);
  MAGIC.copy(body);
  body.writeUInt8(KINDS[kind], 4);
  body.writeBigInt64BE(BigInt(at), 5);
  body.writeUInt32BE(Math.max(0, Math.round(ageMs)), 13);
  return Buffer.concat([body, crypto.createHmac('sha256', Buffer.from(secret, 'hex')).update(body).digest().subarray(0, 16)]);
}

/** Indirizzo che raggiunge tutta la sottorete di `network` ({ address, mask } come in home-ingress). */
function broadcastOf({ address, mask }) {
  const own = address.split('.').reduce((value, part) => value * 256 + Number(part), 0);
  const size = 2 ** 32 - mask;
  const last = Math.floor(own / size) * size + size - 1;
  return [24, 16, 8, 0].map((shift) => Math.floor(last / 2 ** shift) % 256).join('.');
}

/** Annuncia che il PC è pronto; restituisce come smettere. Un errore di rete non interessa a nessuno: Control controlla comunque da sé. */
function announceAwake(network, secret, { createSocket = dgram.createSocket, rounds = ROUNDS_MS, port = ECHO_PORT } = {}) {
  const socket = createSocket('udp4');
  const timers = [];
  let open = true;
  const stop = () => {
    if (!open) return;
    open = false;
    timers.forEach(clearTimeout);
    try { socket.close(); } catch { /* già chiuso */ }
  };
  socket.on('error', stop);
  socket.unref?.();
  socket.bind(0, network.address, () => {
    if (!open) return;
    try { socket.setBroadcast(true); } catch { stop(); return; }
    rounds.forEach((delay, index) => {
      const timer = setTimeout(() => {
        socket.send(echoPacket('awake', secret), port, broadcastOf(network), () => { if (index === rounds.length - 1) stop(); });
      }, delay);
      timer.unref?.();
      timers.push(timer);
    });
  });
  return stop;
}

module.exports = { ECHO_PORT, KINDS, announceAwake, broadcastOf, echoPacket, echoSecret };
