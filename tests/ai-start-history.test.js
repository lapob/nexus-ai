const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStartHistory } = require('../src/ai/ai-start-history');

test('storico accensioni: tempi di avvio e caricamento, mediana delle riuscite, limite di voci', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-starts-'));
  let clock = 1_000;
  try {
    const history = createStartHistory({ file: path.join(root, 'runtime', 'ai-start-history.json'), limit: 3, now: () => clock });
    const startRuntime = (ms, result) => async () => { clock += ms; return result; };
    await history.measure({ startRuntime: startRuntime(2_000, { available: true }), warmup: async () => { clock += 6_000; }, quick: () => true });
    await history.measure({ source: 'timer', startRuntime: startRuntime(30_000, { available: false, reason: 'runtime-security-blocked' }) });
    await history.measure({ startRuntime: startRuntime(1_000, { available: true }), warmup: async () => { clock += 3_000; } });
    // Spento durante l'accensione: non è un'accensione da misurare.
    await history.measure({ startRuntime: startRuntime(500, { available: false, reason: 'runtime-stopped' }) });
    const { starts, medianMs, lastMs } = history.list();
    assert.equal(starts.length, 3);
    assert.deepEqual(starts.map((entry) => entry.ok), [true, false, true]);
    assert.deepEqual(starts[2], { at: 1_000, totalMs: 8_000, runtimeMs: 2_000, warmupMs: 6_000, quick: true, source: 'control', ok: true });
    assert.equal(starts[1].source, 'timer');
    assert.equal(lastMs, 4_000);
    assert.equal(medianMs, 6_000);
    await history.measure({ startRuntime: startRuntime(100, { available: true }) });
    assert.equal(history.list().starts.length, 3);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('storico accensioni: un caricamento fallito resta registrato come non riuscito', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-starts-'));
  try {
    const history = createStartHistory({ file: path.join(root, 'starts.json') });
    await assert.rejects(history.measure({ startRuntime: async () => ({ available: true }), warmup: async () => { assert.equal(history.loading(), true, 'modello in caricamento: non ancora pronto'); throw new Error('VRAM'); } }), /VRAM/);
    assert.equal(history.loading(), false);
    assert.equal(history.list().starts[0].ok, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
