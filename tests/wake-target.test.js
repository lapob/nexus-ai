const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWakeTarget, subnetBroadcast, detectWakeTarget, routerSign, signIn, watchWakeTarget } = require('../src/remote/wake-target');

test('Wake-on-LAN: solo scheda cablata, MAC unicast e broadcast della rete privata', async () => {
  assert.equal(subnetBroadcast('192.168.1.20', 24), '192.168.1.255');
  assert.equal(subnetBroadcast('10.0.5.9', 16), '10.0.255.255');
  assert.equal(subnetBroadcast('172.20.1.2', 20), '172.20.15.255');
  assert.equal(subnetBroadcast('8.8.8.8', 24), null, 'never a public network');
  assert.deepEqual(normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, label: 'Ethernet' }),
    { mac: 'aa:bb:cc:11:22:34', broadcast: '192.168.1.255', port: 9, label: 'Ethernet', gateway: '', sign: '', magicPacket: null, afterShutdown: null, armed: null });
  assert.equal(normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: false, address: '192.168.1.20', prefix: 24 }), null, 'Wi-Fi cannot wake');
  assert.equal(normalizeWakeTarget({ mac: '01-00-5E-00-00-01', wired: true, address: '192.168.1.20', prefix: 24 }), null, 'multicast MAC');
  assert.equal(await detectWakeTarget({ platform: 'linux' }), null);
  const target = await detectWakeTarget({ platform: 'win32', run: async () => ({ stdout: JSON.stringify({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, label: 'Ethernet' }) }) });
  assert.equal(target.broadcast, '192.168.1.255');
  const ready = normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, magicPacket: true, afterShutdown: false, armed: 'yes' });
  assert.deepEqual([ready.magicPacket, ready.afterShutdown, ready.armed], [true, false, null], 'solo booleani veri, il resto è ignoto');
  assert.equal(await detectWakeTarget({ platform: 'win32', run: async () => { throw new Error('no'); } }), null);
});

test('Wake-on-LAN: con la scheda esce l\'identità della rete del PC', async () => {
  const sign = 'cd'.repeat(32);
  const raw = { mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, gateway: '192.168.1.1' };
  const run = async () => ({ stdout: JSON.stringify(raw) });
  const target = await detectWakeTarget({ platform: 'win32', run, sign: async (gateway) => (gateway === '192.168.1.1' ? sign : '') });
  assert.deepEqual([target.gateway, target.sign], ['192.168.1.1', sign]);
  assert.equal(normalizeWakeTarget({ ...raw, gateway: '10.0.0.1', sign }).gateway, '', 'gateway fuori sottorete');
  assert.equal(normalizeWakeTarget({ ...raw, sign: 'xyz' }).sign, '', 'segno non valido');
  // Un giro senza risposta del router non cancella il segno già noto.
  const answers = [sign, ''];
  const watch = watchWakeTarget({ detect: async () => normalizeWakeTarget({ ...raw, sign: answers.shift() ?? '' }), completeMs: 1, retryMs: 60_000 });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(answers.length, 0);
  assert.equal(watch.get().sign, sign);
  watch.stop();
});

test('Wake-on-LAN: due router uguali in due case hanno segni diversi; risponde solo il proprio', async () => {
  const hello = (id) => `HTTP/1.1 200 OK\r\nST: upnp:rootdevice\r\nUSN: uuid:${id}::upnp:rootdevice\r\n\r\n`;
  const home = '11111111-2222-3333-4444-aabbcc112233', other = '11111111-2222-3333-4444-aabbcc998877';
  assert.match(signIn(hello(home)), /^[0-9a-f]{64}$/);
  assert.equal(signIn(hello(home.toUpperCase())), signIn(hello(home)));
  assert.notEqual(signIn(hello(home)), signIn(hello(other)));
  for (const broken of ['', null, 'HTTP/1.1 200 OK\r\n\r\n', hello('corto')]) assert.equal(signIn(broken), '');
  const line = (answers) => Object.assign(new (require('node:events').EventEmitter)(), { closed: 0, asked: 0, close() { this.closed += 1; }, setMulticastInterface() {},
    bind(port, address, ready) { setImmediate(ready); }, send() { this.asked += 1; for (const [from, text] of answers) this.emit('message', Buffer.from(text), { address: from }); } });
  const socket = line([['192.168.1.9', hello(other)], ['192.168.1.1', hello(home)]]);
  assert.equal(await routerSign('192.168.1.1', '192.168.1.20', { socket }), signIn(hello(home)), 'la stampante non è il router');
  assert.deepEqual([socket.asked, socket.closed], [1, 1]);
  const mute = line([]);
  assert.equal(await routerSign('192.168.1.1', '192.168.1.20', { socket: mute, roundMs: 2 }), '');
  assert.deepEqual([mute.asked, mute.closed], [3, 1]);
});
