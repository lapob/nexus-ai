const test = require('node:test');
const assert = require('node:assert/strict');
const { startLoadWatch, evaluateLoad, topMemoryProcess, topGpuProcess, DEFAULTS } = require('../src/remote/load-watch');
const { DeviceNotificationHub, NOTIFICATION_KINDS } = require('../src/remote/device-notification-hub');

const MINUTE = 60_000;
const load = (gpu, memory) => ({ activity: { gpuPercent: gpu }, memory: { percent: memory } });

test('evaluateLoad fires only after five sustained minutes above 90%', () => {
  const memory = {};
  assert.equal(evaluateLoad({ snapshot: load(95, 40), now: 0, memory }), null);
  assert.equal(evaluateLoad({ snapshot: load(96, 40), now: 4 * MINUTE, memory }), null);
  const fired = evaluateLoad({ snapshot: load(97, 40), now: 5 * MINUTE, memory });
  assert.deepEqual(fired, { metric: 'gpu', percent: 97, sinceMs: 5 * MINUTE });
});

test('a dip below the threshold restarts the five-minute window', () => {
  const memory = {};
  evaluateLoad({ snapshot: load(20, 93), now: 0, memory });
  evaluateLoad({ snapshot: load(20, 88), now: 3 * MINUTE, memory });
  assert.equal(evaluateLoad({ snapshot: load(20, 93), now: 6 * MINUTE, memory }), null);
  assert.equal(evaluateLoad({ snapshot: load(20, 93), now: 11 * MINUTE, memory })?.metric, 'memory');
});

test('after an alert the same resource stays silent until it drops below 85% and the hour passes', () => {
  const memory = {};
  evaluateLoad({ snapshot: load(99, 10), now: 0, memory });
  assert.ok(evaluateLoad({ snapshot: load(99, 10), now: 5 * MINUTE, memory }));
  assert.equal(evaluateLoad({ snapshot: load(99, 10), now: 90 * MINUTE, memory }), null, 'still high: no repeat');
  evaluateLoad({ snapshot: load(50, 10), now: 91 * MINUTE, memory });
  evaluateLoad({ snapshot: load(99, 10), now: 92 * MINUTE, memory });
  assert.ok(evaluateLoad({ snapshot: load(99, 10), now: 97 * MINUTE, memory }), 'rearmed after reset and cooldown');
  const early = {};
  evaluateLoad({ snapshot: load(99, 10), now: 0, memory: early });
  evaluateLoad({ snapshot: load(99, 10), now: 5 * MINUTE, memory: early });
  evaluateLoad({ snapshot: load(10, 10), now: 6 * MINUTE, memory: early });
  evaluateLoad({ snapshot: load(99, 10), now: 7 * MINUTE, memory: early });
  assert.equal(evaluateLoad({ snapshot: load(99, 10), now: 13 * MINUTE, memory: early }), null, 'cooldown of one hour');
});

test('anche il processore al limite avvisa, con il programma più pesante', async () => {
  let clock = 0;
  const watch = startLoadWatch({
    snapshot: async () => ({ cpu: { percent: 97 }, activity: { gpuPercent: 10, programs: { cpu: [{ name: 'Montaggio video', value: 88 }] } }, memory: { percent: 40 } }),
    hub: { publish: () => null }, now: () => clock, setTimer: () => 1, clearTimer: () => {}
  });
  for (let minute = 0; minute <= 5; minute += 1) { clock = minute * MINUTE; await watch.sample(); }
  assert.deepEqual(watch.current(), { metric: 'cpu', label: 'CPU', percent: 97, minutes: 5, process: 'Montaggio video', at: 5 * MINUTE });
  watch.stop();
});

test('missing or invalid telemetry never fires', () => {
  const memory = {};
  for (let minute = 0; minute <= 10; minute += 1) assert.equal(evaluateLoad({ snapshot: { activity: {}, memory: { percent: 'x' } }, now: minute * MINUTE, memory }), null);
});

test('startLoadWatch publishes an opaque high-load event and exposes the heaviest process for 30 minutes', async () => {
  let clock = 0;
  const published = [];
  const watch = startLoadWatch({
    snapshot: async () => load(30, 95),
    listProcesses: async () => [{ name: 'small', memoryBytes: 10 }, { name: 'ollama<script>', memoryBytes: 9e9 }],
    hub: { publish: (kind, options) => { published.push({ kind, options }); return { kind }; } },
    now: () => clock,
    setTimer: () => 1, clearTimer: () => {}
  });
  for (let minute = 0; minute <= 5; minute += 1) { clock = minute * MINUTE; await watch.sample(); }
  assert.equal(published.length, 1);
  assert.equal(published[0].kind, 'high-load');
  assert.doesNotMatch(JSON.stringify(published[0]), /ollama/);
  assert.deepEqual(watch.current(), { metric: 'memory', label: 'RAM', percent: 95, minutes: 5, process: 'ollamascript', at: 5 * MINUTE });
  clock += DEFAULTS.alertTtlMs;
  assert.equal(watch.current(), null);
  watch.stop();
});

test('the hub knows high-load and links it to the load view of Control', () => {
  assert.equal(NOTIFICATION_KINDS['high-load'].link, 'nexusnxs-control://open/load');
  const hub = new DeviceNotificationHub();
  const event = hub.publish('high-load', { reference: 'high-load:gpu:1' });
  assert.deepEqual(Object.keys(event).sort(), ['createdAt', 'cursor', 'expiresAt', 'id', 'kind', 'link']);
  hub.close();
});

test('process helpers pick the heaviest entry and ignore non-Windows GPU probes', async () => {
  assert.equal(await topMemoryProcess(async () => [{ name: 'a', memoryBytes: 1 }, { name: 'b', memoryBytes: 5 }]), 'b');
  assert.equal(await topMemoryProcess(async () => null), '');
  assert.equal(await topGpuProcess({ platform: 'linux' }), '');
  assert.equal(await topGpuProcess({ platform: 'win32', run: async () => ({ stdout: 'LM Studio\r\n' }) }), 'LM Studio');
});

test('the alert goes away as soon as the load is measured back to normal', async () => {
  let clock = 0, percent = 95;
  const watch = startLoadWatch({ snapshot: async () => load(30, percent), now: () => clock, setTimer: () => 1, clearTimer: () => {} });
  for (let minute = 0; minute <= 5; minute += 1) { clock = minute * MINUTE; await watch.sample(); }
  assert.ok(watch.current());
  percent = 88; clock += MINUTE; await watch.sample();
  assert.ok(watch.current(), 'still heavy');
  percent = 40; clock += MINUTE; await watch.sample();
  assert.equal(watch.current(), null);
});
