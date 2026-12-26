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
  const stale = await monitor.snapshot();
  assert.equal(stale.gpu.usedBytes, 9_000 * 1024 * 1024, 'valore recente servito subito, senza attendere PowerShell');
  assert.equal(reads, 2, 'dopo la cache rilegge in background');
  clock += 120_000;
  await monitor.snapshot();
  assert.equal(reads, 3, 'oltre il limite di freschezza attende una lettura nuova');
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
  const imageService = { resourceState: () => ({ configured: true }), releaseRam: async () => { calls.push('free'); return true; }, setSwitch: async (on) => { calls.push(`switch ${on}`); return false; } };
  const monitor = new ResourceMonitor({ platform: 'linux', imageService });
  assert.deepEqual(await monitor.act('images-free'), { status: 'done' });
  assert.deepEqual(await monitor.act('images-stop'), { status: 'done' }, 'si spegne appena finito il disegno');
  await assert.rejects(() => monitor.act('model-unload'), { code: 'INVALID_ACTION' });
  assert.deepEqual(calls, ['free', 'switch false']);
  assert.deepEqual(await new ResourceMonitor({ platform: 'linux' }).act('images-stop'), { status: 'unavailable' });
});
test('ResourceMonitor: modalità gioco libera GPU e immagini, sospende il mantenimento per 2 ore, poi si riattiva', async () => {
  let clock = 10_000; const calls = [];
  const imageService = { resourceState: () => ({ configured: true, state: 'on' }), stopService: async () => { calls.push('images-stop'); return true; } };
  const monitor = new ResourceMonitor({ platform: 'linux', now: () => clock, imageService,
    releaseChat: async () => { calls.push('chat-free'); return true; }, warmChat: async () => { calls.push('chat-warm'); } });
  assert.equal(monitor.paused(), false);
  const free = await monitor.act('gpu-free');
  assert.deepEqual([free.status, free.until], ['done', 10_000 + 2 * 3_600_000]);
  assert.deepEqual(calls, ['images-stop', 'chat-free']);
  assert.equal(monitor.paused(), true);
  assert.equal((await monitor.snapshot()).gameMode.active, true);
  clock += 2 * 3_600_000 + 1;
  assert.equal(monitor.paused(), false, 'scade da sola');
  await monitor.act('gpu-free');
  await monitor.act('gpu-resume');
  assert.equal(monitor.paused(), false);
  assert.equal(calls.at(-1), 'chat-warm');
  assert.deepEqual(await new ResourceMonitor({ platform: 'linux' }).act('gpu-free'), { status: 'unavailable' });
});

test('ResourceMonitor: storico di 24 ore, al massimo 288 campioni', async () => {
  let clock = 0;
  const monitor = new ResourceMonitor({ platform: 'win32', now: () => clock, cacheMs: 0, totalmem: () => 100, freemem: () => 40,
    readCpu: () => ({ idle: clock * .7, total: clock }), readGpu: async () => ({ totalMb: 1000, usedMb: 250, sharedMb: 0 }) });
  for (let index = 0; index < 300; index++) { clock += 300_000; await monitor.sample(); }
  const history = (await monitor.snapshot()).history;
  assert.equal(history.length, 288);
  assert.deepEqual(history.at(-1), { at: clock, cpu: 30, gpu: null, ram: 60, vram: 25, cpuC: null, gpuC: null });
});
test('ResourceMonitor: risparmio automatico di VRAM dopo la soglia scelta, salvato e ripreso al riavvio', async (t) => {
  const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-idle-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settingsPath = path.join(dir, 'resource-settings.json');
  let clock = 0; let releases = 0;
  const make = () => new ResourceMonitor({ platform: 'linux', now: () => clock, settingsPath, releaseChat: async () => { releases += 1; return true; } });
  const monitor = make();
  assert.equal(await monitor.keepWarmTick(), true, 'default: sempre pronto');
  assert.deepEqual(await monitor.act('idle-30'), { status: 'done', minutes: 30 });
  clock = 29 * 60_000;
  assert.equal(await monitor.keepWarmTick(), true);
  clock = 31 * 60_000;
  assert.equal(await monitor.keepWarmTick(), false, 'oltre la soglia il modello non si tiene più caldo');
  assert.equal(await monitor.keepWarmTick(), false);
  assert.equal(releases, 1, 'la VRAM si libera una volta sola');
  assert.equal((await monitor.snapshot()).idleRelease.released, true);
  monitor.noteAiUse();
  assert.equal(await monitor.keepWarmTick(), true, 'una nuova richiesta riporta il modello caldo');
  assert.equal((await monitor.snapshot()).idleRelease.released, false);
  assert.equal(make().idleMinutes, 30, 'la soglia sopravvive al riavvio');
  await assert.rejects(monitor.act('idle-7'), /Azione non valida/);
  monitor.pausedUntil = clock + 1;
  assert.equal(await monitor.keepWarmTick(), false, 'la modalità gioco vince sempre');
});

test('the 24-hour history also records CPU and GPU temperatures, null when unread', async () => {
  let heat = { cpuTemperatureC: 71.4, gpuTemperatureC: 63 };
  const monitor = new ResourceMonitor({ platform: 'linux', totalmem: () => 100, freemem: () => 40, readTemperatures: async () => heat });
  await monitor.sample();
  heat = null;
  await monitor.sample();
  const failing = new ResourceMonitor({ platform: 'linux', totalmem: () => 100, freemem: () => 40, readTemperatures: async () => { throw new Error('no sensor'); } });
  await failing.sample();
  const history = (await monitor.snapshot()).history;
  assert.deepEqual(history.map(({ cpuC, gpuC }) => [cpuC, gpuC]), [[71, 63], [null, null]]);
  assert.deepEqual([failing.history[0].cpuC, failing.history[0].gpuC], [null, null]);
});

test('ieri a quest\'ora: media attorno all\'istante, conservata ai riavvii e assente a PC spento', async (t) => {
  const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ieri-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const start = 1_000 * 86_400_000; const step = 300_000;
  let clock = start; let gpuPercent = 40;
  const make = () => new ResourceMonitor({ platform: 'linux', now: () => clock, historyPath: path.join(dir, 'storico.json'),
    totalmem: () => 100, freemem: () => 40, readCpu: () => ({ idle: clock * .8, total: clock }), readTemperatures: async () => ({ gpuPercent }) });
  const monitor = make();
  assert.equal(monitor.yesterday(), null, 'senza storia nessun confronto');
  for (let index = 0; index < 4; index++) { await monitor.sample(); clock += step; gpuPercent += 10; }
  assert.equal(monitor.yesterday(), null, 'oggi non vale come ieri');
  clock = start + 86_400_000 + step;
  const again = make();
  assert.deepEqual(again.yesterday(), { cpu: 20, gpu: 55, ram: 60 }, 'la VRAM non misurata non compare');
  clock += 6 * 3_600_000;
  assert.equal(again.yesterday(), null, 'a quell\'ora il PC era spento');
  fs.writeFileSync(path.join(dir, 'storico.json'), '{rotto');
  assert.deepEqual(make().history, [], 'un file rovinato non ferma il server');
});

test('immagini accese da Control in background e modalità gioco automatica che non scavalca il proprietario', async () => {
  const calls = [];
  const images = {
    resourceState: () => ({ configured: true, onDemand: true, state: 'off' }),
    setSwitch: async (on) => { calls.push(on ? 'accese' : 'spente'); return true; },
    stopService: async () => { calls.push('stop'); return true; },
    releaseRam: async () => true
  };
  let now = 1_000;
  const monitor = new ResourceMonitor({ imageService: images, releaseChat: async () => { calls.push('release'); return true; }, now: () => now, platform: 'linux' });
  assert.deepEqual(await monitor.act('images-start'), { status: 'done' });
  assert.deepEqual(await monitor.act('images-stop'), { status: 'done' });
  assert.deepEqual(calls, ['accese', 'spente']);
  assert.equal(await monitor.autoGameMode('vodka'), true);
  let snapshot = await monitor.snapshot();
  assert.equal(snapshot.gameMode.active, true);
  assert.equal(snapshot.gameMode.auto, true);
  assert.equal(snapshot.gameMode.reason, 'vodka');
  assert.equal(await monitor.autoGameMode('altro'), false, 'already in game mode');
  await monitor.act('gpu-resume');
  await monitor.act('gpu-free');
  snapshot = await monitor.snapshot();
  assert.equal(snapshot.gameMode.auto, false, 'chosen from Control');
  now += 3 * 3_600_000;
  assert.equal((await monitor.snapshot()).gameMode.active, false);
});

test('motore AI spento: niente modalità gioco né «Riattiva l AI», la GPU è già libera', async () => {
  let off = false; let released = 0; let warmed = 0; let stopped = 0;
  const imageService = { resourceState: () => ({ configured: true, state: 'ready', onDemand: true }), stopService: async () => { stopped += 1; return true; } };
  const monitor = new ResourceMonitor({ platform: 'linux', imageService, aiOff: () => off,
    releaseChat: async () => { released += 1; return true; }, warmChat: async () => { warmed += 1; } });
  await monitor.act('gpu-free');
  assert.equal(monitor.paused(), true);
  off = true;
  // Spegnere il motore chiude la modalità gioco: alla riaccensione non resta un secondo «riattiva».
  assert.equal(monitor.paused(), false);
  const snapshot = await monitor.snapshot();
  assert.deepEqual([snapshot.gameMode.active, snapshot.gameMode.aiOff], [false, true]);
  assert.deepEqual(await monitor.act('gpu-resume'), { status: 'unavailable', aiOff: true });
  assert.equal(warmed, 0, 'nessun modello ricaricato su un motore spento');
  assert.deepEqual(await monitor.act('gpu-free'), { status: 'done', aiOff: true });
  assert.equal(monitor.paused(), false);
  assert.equal(await monitor.autoGameMode('gioco.exe'), false);
  assert.deepEqual([released, stopped], [1, 2]);
});
