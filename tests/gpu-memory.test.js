const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSnapshot, readWindowsSnapshot, windowsProbeScript } = require('../src/remote/gpu-memory');

// Misurato sulla RX 9070 XT 16 GB, 12/11/2026.
const LLM_14B_32K = { totalMb: 16_304, usedMb: 14_122, sharedMb: 2_619, ownDedicatedMb: 0, ownSharedMb: 0 };

test('lo snapshot dei contatori viene validato', () => {
  assert.deepEqual(parseSnapshot(JSON.stringify(LLM_14B_32K)), LLM_14B_32K);
  assert.equal(parseSnapshot('not json'), null);
  assert.equal(parseSnapshot(JSON.stringify({ ...LLM_14B_32K, totalMb: 0 })), null);
  assert.equal(parseSnapshot(JSON.stringify({ ...LLM_14B_32K, usedMb: -1 })), null);
  assert.equal(parseSnapshot(JSON.stringify({ totalMb: 16_000 })), null);
  assert.match(windowsProbeScript(4242), /\$ids=@\(4242\)/);
  assert.match(windowsProbeScript('1; calc'), /\$ids=@\(0\)/, 'il PID entra nello script solo come intero');
});

test('la lettura Windows usa PowerShell senza profilo e tollera errori', async () => {
  const calls = [];
  const good = await readWindowsSnapshot({ ownPid: 7, runFile: (file, args, options, done) => { calls.push({ file, args, options }); done(null, JSON.stringify(LLM_14B_32K)); } });
  assert.deepEqual(good, LLM_14B_32K);
  assert.equal(calls[0].file, 'powershell.exe');
  assert.ok(calls[0].args.includes('-NoProfile'));
  assert.equal(calls[0].options.windowsHide, true);
  assert.equal(await readWindowsSnapshot({ runFile: (_f, _a, _o, done) => done(new Error('timeout')) }), null);
  assert.equal(await readWindowsSnapshot({ runFile: () => { throw new Error('ENOENT'); } }), null);
});
