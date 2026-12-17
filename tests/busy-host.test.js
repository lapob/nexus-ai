const test = require('node:test');
const assert = require('node:assert/strict');
const { startBusyHost, evaluateBusy, busyPercent, DEFAULTS, OWN_PROCESS } = require('../src/remote/busy-host');

test('busyPercent reads the busy share between two cumulative CPU readings', () => {
  assert.equal(busyPercent({ idle: 100, total: 1000 }, { idle: 110, total: 1100 }), 90);
  assert.equal(busyPercent({ idle: 0, total: 0 }, { idle: 0, total: 0 }), null);
});

test('evaluateBusy enters after a sustained minute and leaves only after a quiet minute (hysteresis)', () => {
  const state = { busy: null, aboveSince: null, belowSince: null };
  assert.equal(evaluateBusy(state, 95, 0), null);
  assert.equal(evaluateBusy(state, 80, 30_000), null, 'a dip resets the entry timer');
  assert.equal(evaluateBusy(state, 95, 40_000), null);
  assert.equal(evaluateBusy(state, 99, 100_000), 'enter');
  state.busy = { since: 40_000 };
  assert.equal(evaluateBusy(state, 75, 110_000), null, 'between the thresholds it stays busy');
  assert.equal(evaluateBusy(state, 50, 120_000), null);
  assert.equal(evaluateBusy(state, 50, 180_000), 'exit');
  assert.equal(DEFAULTS.enterPercent > DEFAULTS.exitPercent, true);
});

test('startBusyHost flags an external program, ignores NexusNXS own load and clears when the CPU frees up', async () => {
  let clock = 0, idle = 0, total = 0, busyShare = 0.99, top = 'rpf';
  const readCpu = () => ({ idle, total });
  const advance = (ms) => { clock += ms; total += ms; idle += ms * (1 - busyShare); };
  const host = startBusyHost({ readCpu, now: () => clock, topProcess: async () => top, setTimer: () => null, clearTimer: () => {} });
  for (let i = 0; i < 13; i += 1) { advance(5_000); await host.sample(); }
  assert.equal(host.isBusy(), true);
  assert.deepEqual(Object.keys(host.current()).sort(), ['percent', 'process', 'since']);
  assert.equal(host.current().process, 'rpf');
  busyShare = 0.2;
  for (let i = 0; i < 13; i += 1) { advance(5_000); await host.sample(); }
  assert.equal(host.isBusy(), false);
  assert.equal(host.current(), null);

  top = 'ollama';
  busyShare = 0.99;
  for (let i = 0; i < 13; i += 1) { advance(5_000); await host.sample(); }
  assert.equal(host.isBusy(), false, 'NexusNXS saturating the CPU is not a busy PC');
  host.stop();
  for (const name of ['ollama', 'ollama_llama_server', 'NexusNXS Server', 'electron', 'grype']) assert.match(name, OWN_PROCESS);
  for (const name of ['rpf', 'blender', 'cinema4d']) assert.doesNotMatch(name, OWN_PROCESS);
});
