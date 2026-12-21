const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWakeTarget, subnetBroadcast, detectWakeTarget } = require('../src/remote/wake-target');

test('Wake-on-LAN: solo scheda cablata, MAC unicast e broadcast della rete privata', async () => {
  assert.equal(subnetBroadcast('192.168.1.20', 24), '192.168.1.255');
  assert.equal(subnetBroadcast('10.0.5.9', 16), '10.0.255.255');
  assert.equal(subnetBroadcast('172.20.1.2', 20), '172.20.15.255');
  assert.equal(subnetBroadcast('8.8.8.8', 24), null, 'never a public network');
  assert.deepEqual(normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, label: 'Ethernet' }),
    { mac: 'aa:bb:cc:11:22:34', broadcast: '192.168.1.255', port: 9, label: 'Ethernet', magicPacket: null, afterShutdown: null, armed: null });
  assert.equal(normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: false, address: '192.168.1.20', prefix: 24 }), null, 'Wi-Fi cannot wake');
  assert.equal(normalizeWakeTarget({ mac: '01-00-5E-00-00-01', wired: true, address: '192.168.1.20', prefix: 24 }), null, 'multicast MAC');
  assert.equal(await detectWakeTarget({ platform: 'linux' }), null);
  const target = await detectWakeTarget({ platform: 'win32', run: async () => ({ stdout: JSON.stringify({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, label: 'Ethernet' }) }) });
  assert.equal(target.broadcast, '192.168.1.255');
  const ready = normalizeWakeTarget({ mac: 'AA-BB-CC-11-22-34', wired: true, address: '192.168.1.20', prefix: 24, magicPacket: true, afterShutdown: false, armed: 'yes' });
  assert.deepEqual([ready.magicPacket, ready.afterShutdown, ready.armed], [true, false, null], 'solo booleani veri, il resto è ignoto');
  assert.equal(await detectWakeTarget({ platform: 'win32', run: async () => { throw new Error('no'); } }), null);
});
