const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const { createWindowsSensorSampler, parseSample, SAMPLE_SCRIPT } = require('../src/remote/windows-sensor-sampler');

function fakeSpawn() {
  const calls = [];
  const spawnImpl = (command, args, options) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.killed = false;
    child.kill = () => { child.killed = true; child.emit('exit', 0); };
    calls.push({ command, args, options, child });
    return child;
  };
  return { calls, spawnImpl };
}

test('one persistent sampler, read like Task Manager (busiest engine, busiest disk), stopped when idle', async () => {
  const { calls, spawnImpl } = fakeSpawn();
  const sampler = createWindowsSensorSampler({ spawnImpl, platform: 'win32', idleMs: 30 });
  assert.equal(sampler.read(), null, 'no fake zeros before the first real sample');
  sampler.read();
  assert.equal(calls.length, 1, 'never one process per reading');
  assert.equal(calls[0].command, 'powershell.exe');
  assert.ok(calls[0].args.includes('-EncodedCommand'));
  assert.equal(calls[0].options.windowsHide, true);
  calls[0].child.stdout.write('{"gpuPercent":37.6,"diskPercent":140,"networkBytesPerSecond":2048,"gpuTemperatureC":61.4}\n{"broken');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sampler.read(), { gpuPercent: 38, diskPercent: 100, networkBytesPerSecond: 2048, gpuTemperatureC: 61 });
  await once(calls[0].child, 'exit');
  assert.equal(sampler.running(), false, 'closes itself when nobody reads');
});

test('stale samples are not shown as live and other platforms never spawn', () => {
  let clock = 0;
  const { calls, spawnImpl } = fakeSpawn();
  const sampler = createWindowsSensorSampler({ spawnImpl, platform: 'win32', staleMs: 5_000, now: () => clock });
  sampler.read();
  calls[0].child.stdout.emit('data', '{"gpuPercent":5,"diskPercent":1,"networkBytesPerSecond":0}\n');
  assert.equal(sampler.read().gpuPercent, 5);
  clock = 6_000;
  assert.equal(sampler.read(), null);
  sampler.stop();
  const other = fakeSpawn();
  assert.equal(createWindowsSensorSampler({ spawnImpl: other.spawnImpl, platform: 'linux' }).read(), null);
  assert.equal(other.calls.length, 0);
});

test('the sampler script uses raw, language-independent counters and never the slow formatted ones', () => {
  for (const counter of ['Win32_PerfRawData_GPUPerformanceCounters_GPUEngine', 'Win32_PerfRawData_PerfDisk_PhysicalDisk', 'Win32_PerfRawData_Tcpip_NetworkInterface']) {
    assert.ok(SAMPLE_SCRIPT.includes(counter), counter);
  }
  assert.doesNotMatch(SAMPLE_SCRIPT, /PerfFormattedData/);
  assert.match(SAMPLE_SCRIPT, /-replace '\^pid_\\d\+_'/, 'per-engine sum across processes');
  assert.match(SAMPLE_SCRIPT, /Measure-Object -Maximum/, 'GPU is the busiest engine');
  assert.match(SAMPLE_SCRIPT, /Name -ne '_Total'/, 'disks are read one by one');
  assert.equal(parseSample('nope'), null);
  assert.equal(parseSample('{"gpuTemperatureC":null}').gpuTemperatureC, null, 'no fake zero when the driver hides it');
  assert.equal(parseSample('{"gpuTemperatureC":400}').gpuTemperatureC, null);
  assert.match(SAMPLE_SCRIPT, /D3DKMTQueryAdapterInfo/, 'GPU temperature as in Task Manager');
});
