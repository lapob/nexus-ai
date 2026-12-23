const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const { createWindowsSensorSampler, parseSample, SAMPLE_SCRIPT } = require('../src/remote/windows-sensor-sampler');

/** Campione senza sensori: velocità a zero, tutto ciò che Windows o HWiNFO non espongono è null. */
const ABSENT = {
  gpuPercent: 0, diskPercent: 0, networkBytesPerSecond: 0, networkReceiveBytesPerSecond: 0, networkSendBytesPerSecond: 0,
  diskReadBytesPerSecond: 0, diskWriteBytesPerSecond: 0, cpuMhz: null, gpuMemoryUsedBytes: null, gpuFanRpm: null, gpuPowerPercent: null,
  gpuMemoryMhz: null, cpuPowerW: null, gpuPowerW: null, gpuTemperatureC: null, cpuTemperatureC: null, vrmTemperatureC: null, psuTemperatureC: null, rail12Mv: null
};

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
  const sampler = createWindowsSensorSampler({ spawnImpl, platform: 'win32', idleMs: 250 });
  assert.equal(sampler.read(), null, 'no fake zeros before the first real sample');
  sampler.read();
  assert.equal(calls.length, 1, 'never one process per reading');
  // In ascolto da subito: con il PC carico la chiusura può arrivare prima della fine delle verifiche.
  const closed = once(calls[0].child, 'exit');
  assert.equal(calls[0].command, 'powershell.exe');
  assert.ok(calls[0].args.includes('-EncodedCommand'));
  assert.equal(calls[0].options.windowsHide, true);
  calls[0].child.stdout.write('{"gpuPercent":37.6,"diskPercent":140,"networkBytesPerSecond":2048,"gpuTemperatureC":61.4}\n{"broken');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sampler.read(), { ...ABSENT, gpuPercent: 38, diskPercent: 100, networkBytesPerSecond: 2048, gpuTemperatureC: 61 });
  await closed;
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

test('temperature da HWiNFO: C# compilato davvero, Tctl/Tdie per la CPU, VRM e alimentatore più caldi, mappa assente = -1', { skip: process.platform !== 'win32' }, () => {
  const { spawnSync } = require('node:child_process');
  const { THERMAL_TYPE } = require('../src/remote/windows-sensor-sampler');
  const script = [
    "Add-Type -ReferencedAssemblies System.Core -TypeDefinition @'", THERMAL_TYPE, "'@",
    "$name = 'Local\\nexus-hwinfo-test-' + $PID",
    '$map = [IO.MemoryMappedFiles.MemoryMappedFile]::CreateNew($name, 44 + 10 * 316)',
    '$view = $map.CreateViewAccessor()',
    '$view.Write(0, [uint32]0x53695748); $view.Write(32, [uint32]44); $view.Write(36, [uint32]316); $view.Write(40, [uint32]10)',
    'function Write-Reading($index, $type, $label, $value) { $at = 44 + $index * 316; $view.Write($at, [uint32]$type); $bytes = [Text.Encoding]::ASCII.GetBytes($label); $view.WriteArray($at + 12, $bytes, 0, $bytes.Length); $view.Write($at + 284, [double]$value) }',
    "Write-Reading 0 1 'Motherboard' 33.0",
    "Write-Reading 1 1 'CPU Die (average)' 58.5",
    "Write-Reading 2 1 'CPU (Tctl/Tdie)' 61.25",
    "Write-Reading 3 1 'VR VCC Temperature (SVI3 TFN)' 47.0",
    "Write-Reading 4 1 'VRM MOS' 52.5",
    "Write-Reading 5 1 'PSU Temperature' 38.0",
    "Write-Reading 6 2 'VRM Voltage' 1.2",
    "Write-Reading 7 5 'CPU Package Power' 88.5",
    "Write-Reading 8 5 'Total Board Power (TBP)' 212.0",
    "Write-Reading 9 2 '+12V' 11.904",
    '($([NexusThermal]::HwInfo($name)) | ForEach-Object { $_.ToString([Globalization.CultureInfo]::InvariantCulture) }) -join \'|\'',
    "($([NexusThermal]::HwInfo('Local\\nexus-missing-' + $PID)) | ForEach-Object { $_.ToString([Globalization.CultureInfo]::InvariantCulture) }) -join '|'"
  ].join('\n');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), ['61.25|52.5|38|88.5|212|11.904', '-1|-1|-1|-1|-1|-1'], 'delle tensioni conta solo la linea a 12 V');
  assert.equal(parseSample('{"cpuTemperatureC":61.25}').cpuTemperatureC, 61);
  assert.equal(parseSample('{"cpuTemperatureC":null}').cpuTemperatureC, null);
  assert.equal(parseSample('{"vrmTemperatureC":52.5,"psuTemperatureC":null}').vrmTemperatureC, 53);
  assert.equal(parseSample('{"vrmTemperatureC":52.5,"psuTemperatureC":null}').psuTemperatureC, null);
});

test('next() waits for the first sample of a sampler that was stopped, and gives up after the timeout', async () => {
  const { calls, spawnImpl } = fakeSpawn();
  const sampler = createWindowsSensorSampler({ spawnImpl, platform: 'win32', idleMs: 60_000 });
  const pending = sampler.next({ timeoutMs: 2_000, pollMs: 5 });
  setTimeout(() => calls[0].child.stdout.write('{"gpuPercent":5,"diskPercent":1,"networkBytesPerSecond":0,"gpuTemperatureC":44,"cpuTemperatureC":52}\n'), 20);
  assert.deepEqual(await pending, { ...ABSENT, gpuPercent: 5, diskPercent: 1, gpuTemperatureC: 44, cpuTemperatureC: 52 });
  sampler.stop();
  const silent = createWindowsSensorSampler({ spawnImpl: fakeSpawn().spawnImpl, platform: 'win32', idleMs: 60_000 });
  assert.equal(await silent.next({ timeoutMs: 40, pollMs: 5 }), null);
  silent.stop();
  assert.equal(await createWindowsSensorSampler({ platform: 'linux' }).next({ timeoutMs: 1_000 }), null, 'other platforms return at once');
});
