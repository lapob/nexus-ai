const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWakeTarget, subnetBroadcast, detectWakeTarget, watchWakeTarget } = require('../src/remote/wake-target');

test('Wake-on-LAN: solo scheda cablata, MAC unicast e broadcast della rete privata', async () => {
  assert.equal(subnetBroadcast('192.168.1.20', 24), '192.168.1.255');
  assert.equal(subnetBroadcast('10.0.5.9', 16), '10.0.255.255');
  assert.equal(subnetBroadcast('172.20.1.2', 20), '172.20.15.255');
  assert.equal(subnetBroadcast('8.8.8.8', 24), null, 'never a public network');
  assert.deepEqual(normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, label: 'Ethernet' }),
    { mac: 'aa:bb:cc:11:22:34', broadcast: '192.168.1.255', port: 9, label: 'Ethernet', gateway: '', router: '', magicPacket: null, afterShutdown: null, armed: null });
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
  const router = 'ab'.repeat(32);
  const raw = { mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, gateway: '192.168.1.1' };
  const run = async () => ({ stdout: JSON.stringify(raw) });
  const target = await detectWakeTarget({ platform: 'win32', run, fingerprint: async (gateway) => (gateway === '192.168.1.1' ? router : '') });
  assert.deepEqual([target.gateway, target.router], ['192.168.1.1', router]);
  assert.equal(normalizeWakeTarget({ ...raw, gateway: '10.0.0.1', router }).gateway, '', 'gateway fuori sottorete');
  assert.equal(normalizeWakeTarget({ ...raw, router: 'xyz' }).router, '', 'impronta non valida');
  // Un giro senza risposta del router non cancella l'impronta già nota.
  const answers = [router, ''];
  const watch = watchWakeTarget({ detect: async () => normalizeWakeTarget({ ...raw, router: answers.shift() ?? '' }), completeMs: 1, retryMs: 60_000 });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(watch.get().router, router);
  watch.stop();
});
