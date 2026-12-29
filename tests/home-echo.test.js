/**
 * @module tests/home-echo
 * @description Richiamo in casa: messaggio firmato e senza dati, solo sulla sottorete, uguale a quello che leggono le app.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ECHO_PORT, KINDS, announceAwake, broadcastOf, echoPacket, echoSecret } = require('../src/remote/home-echo');

const secret = echoSecret('chiave di prova');

test('il messaggio porta solo tipo, ora ed età, ed è firmato', () => {
  const packet = echoPacket('waking', secret, { at: 1_700_000_000_000, ageMs: 4_200 });
  assert.equal(packet.length, 33);
  assert.equal(packet.subarray(0, 4).toString(), 'NXE1');
  assert.deepEqual([packet[4], packet.readBigInt64BE(5), packet.readUInt32BE(13)], [KINDS.waking, 1_700_000_000_000n, 4_200]);
  const expected = crypto.createHmac('sha256', Buffer.from(secret, 'hex')).update(packet.subarray(0, 17)).digest().subarray(0, 16);
  assert.ok(packet.subarray(17).equals(expected));
  assert.notEqual(echoSecret('un\'altra chiave'), secret);
  assert.match(secret, /^[0-9a-f]{64}$/);
});

test('raggiunge tutta la sottorete e nient\'altro', () => {
  assert.equal(broadcastOf({ address: '192.168.1.20', mask: 0xffffff00 }), '192.168.1.255');
  assert.equal(broadcastOf({ address: '10.4.7.9', mask: 0xffff0000 }), '10.4.255.255');
  assert.equal(broadcastOf({ address: '192.168.1.140', mask: 0xffffff80 }), '192.168.1.255');
});

test('il PC pronto lo dice più volte, poi chiude; fermato prima non dice altro', async () => {
  const sent = [];
  const make = () => ({ on() {}, unref() {}, setBroadcast() {}, closed: 0, bind(_port, address, ready) { this.address = address; ready(); }, send(packet, port, target, done) { sent.push([packet[4], port, target]); done(); }, close() { this.closed += 1; } });
  const socket = make();
  announceAwake({ address: '192.168.1.20', mask: 0xffffff00 }, secret, { createSocket: () => socket, rounds: [0, 5] });
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  assert.deepEqual(sent, [[KINDS.awake, ECHO_PORT, '192.168.1.255'], [KINDS.awake, ECHO_PORT, '192.168.1.255']]);
  assert.deepEqual([socket.address, socket.closed], ['192.168.1.20', 1]);
  const quiet = make();
  announceAwake({ address: '192.168.1.20', mask: 0xffffff00 }, secret, { createSocket: () => quiet, rounds: [20] })();
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.deepEqual([sent.length, quiet.closed], [2, 1]);
});

test('app e PC parlano la stessa lingua: porta, firma e tipi coincidono', () => {
  const source = (name) => fs.readFileSync(path.join(__dirname, `../android/shared-console/src/main/java/local/nexus/console/${name}.java`), 'utf8');
  const app = source('WakeWire');
  assert.equal(Number(/PORT = ([\d_]+);/.exec(app)[1].replace('_', '')), ECHO_PORT);
  assert.match(app, /ASK = 0, WAKING = 1, AWAKE = 2/);
  assert.match(app, /"HmacSHA256"/);
  assert.match(app, /MessageDigest\.isEqual/, 'confronto a tempo costante');
  for (const name of ['WakeWire', 'WakeEcho', 'WakeJob', 'WakeMemory']) {
    assert.doesNotMatch(source(name), /WakeOnLan\.send|requestCommand|session\./, 'ascoltare non dà alcun potere: mostra e controlla soltanto');
  }
});

test('un solo caricamento per telefono e orologio, da qualunque dei due parta', () => {
  const read = (name) => fs.readFileSync(path.join(__dirname, '../android', name), 'utf8');
  const shared = 'shared-console/src/main/java/local/nexus/console/';
  const gate = read('NexusConsole/app/src/main/java/local/nexus/console/OfflineGate.java');
  const wake = read('NexusConsole/wear/src/main/java/local/nexus/console/WatchWake.java');
  const activity = read('NexusConsole/wear/src/main/java/local/nexus/console/WatchActivity.java');
  // Prima si chiede, poi si propone di accendere.
  assert.match(gate, /boolean canWake\(\) \{[^}]*echo\.settled\(\)/);
  assert.match(wake, /boolean ready\(\) \{[^}]*echo\.settled\(\)/);
  assert.match(gate, /if \(!gateOnScreen\(\) \|\| waking\(\)\) return;/, 'accesa dall\'altro durante lo sblocco: niente secondo segnale');
  // L'istante resta scritto e si continua a dirlo anche con lo schermo spento, per i soli minuti dell'accensione.
  for (const file of [gate, wake]) {
    assert.match(file, /if \(waking\(\)\) WakeJob\.keep\(/);
    assert.match(file, /WakeMemory\.begin\(/);
    assert.match(file, /WakeMemory\.clear\(/);
  }
  const job = read(shared + 'WakeJob.java');
  assert.match(job, /since \+ WakeMemory\.WINDOW_MS/);
  assert.doesNotMatch(job, /setPeriodic|setPersisted|startForeground/);
  // Stessa durata dell'anello, scritta una volta sola.
  assert.match(gate, /WakeMemory\.EXPECTED_MS/);
  assert.match(activity, /WakeMemory\.EXPECTED_MS/);
  assert.match(read(shared + 'HomeDusk.java'), /WakeMemory\.since\(context\) > 0L\) \{ main\.post\(dark\)/);
  assert.match(read(shared + 'WakeEcho.java'), /if \(!context[^\n]*FEATURE_WATCH\)\) attend\(next\);/, 'risponde solo il telefono');
});
