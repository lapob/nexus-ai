'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ResourceMonitor } = require('../src/remote/resource-monitor');

const GiB = 1024 ** 3;

test('ResourceMonitor: RAM, VRAM, modello e immagini in una lettura, contatori GPU in cache', async () => {
  let reads = 0; let clock = 1_000;
  const monitor = new ResourceMonitor({
    platform: 'win32', now: () => clock, totalmem: () => 32 * GiB, freemem: () => 8 * GiB,
    readGpu: async () => { reads += 1; return { totalMb: 16_304, usedMb: 9_000, sharedMb: 2_800 }; },
    modelReport: async () => ({ models: [{ name: 'qwen3:14b', sizeBytes: 11 * GiB, vramBytes: 11 * GiB }] }),
    imageService: { resourceState: () => ({ configured: true, state: 'on', onDemand: true, stopsAt: 5_000 }) }
  });
  const [a, b] = await Promise.all([monitor.snapshot(), monitor.snapshot()]);
  assert.equal(reads, 1, 'letture contemporanee condividono un solo PowerShell');
  assert.equal(a.memory.percent, 75);
  assert.equal(a.gpu.totalBytes, 16_304 * 1024 * 1024);
  assert.equal(a.model.name, 'qwen3:14b');
  assert.deepEqual(b.images, { configured: true, state: 'on', onDemand: true, stopsAt: 5_000 });
  clock += 20_000;
  await monitor.snapshot();
  assert.equal(reads, 2, 'dopo la cache rilegge');
});

test('ResourceMonitor: sonde che falliscono non rompono la lettura', async () => {
  const monitor = new ResourceMonitor({ platform: 'win32', readGpu: async () => { throw new Error('x'); }, modelReport: async () => { throw new Error('y'); } });
  const snap = await monitor.snapshot();
  assert.equal(snap.gpu, null);
  assert.equal(snap.model, null);
  assert.deepEqual(snap.images, { configured: false, state: 'off' });
});

test('ResourceMonitor: solo azioni sulle immagini e mai senza generatore', async () => {
  const calls = [];
  const imageService = { resourceState: () => ({ configured: true }), releaseRam: async () => { calls.push('free'); return true; }, stopService: async () => { calls.push('stop'); return false; } };
  const monitor = new ResourceMonitor({ platform: 'linux', imageService });
  assert.deepEqual(await monitor.act('images-free'), { status: 'done' });
  assert.deepEqual(await monitor.act('images-stop'), { status: 'busy' });
  await assert.rejects(() => monitor.act('model-unload'), { code: 'INVALID_ACTION' });
  assert.deepEqual(calls, ['free', 'stop']);
  assert.deepEqual(await new ResourceMonitor({ platform: 'linux' }).act('images-stop'), { status: 'unavailable' });
});