const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { createWindowsSensorSampler, parseSample, prepareLibrary, scriptLine, LOADER, SAMPLE_SCRIPT } = require('../src/remote/windows-sensor-sampler');
const { programKey } = require('../src/infrastructure/windows/program-key');

/** Campione senza sensori: velocità a zero, tutto ciò che Windows o HWiNFO non espongono è null. */
const ABSENT = {
  gpuPercent: 0, diskPercent: 0, networkBytesPerSecond: 0, networkReceiveBytesPerSecond: 0, networkSendBytesPerSecond: 0,
  diskReadBytesPerSecond: 0, diskWriteBytesPerSecond: 0, cpuMhz: null, gpuMemoryUsedBytes: null, gpuFanRpm: null, gpuPowerPercent: null,
  gpuMemoryMhz: null, cpuPowerW: null, gpuPowerW: null, gpuTemperatureC: null, cpuTemperatureC: null, vrmTemperatureC: null, psuTemperatureC: null, rail12Mv: null,
  cpuPeakMhz: null, gpuMemorySharedBytes: null, board: null, engines: null, disks: [], memory: null, system: null, connection: null, programs: null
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

test('misure estese: sensori assenti null, zero vero conservato, classifiche corte e nomi puliti', () => {
  const sample = parseSample(JSON.stringify({
    gpuTemperatureC: 55, board: [2400, 54, 78, 0, 0, 890, -1, 16, 212], engines: { graphics: 4, compute: 97, copy: 0, video: 0 },
    disks: { name: 'C:', activePercent: 3, readBytesPerSecond: 10, writeBytesPerSecond: 20, latencyMs: 0.4, operationsPerSecond: 5, queue: 0, readBytes: 1, writtenBytes: 2 },
    memory: { cachedBytes: 5, compressedBytes: 0, kernelBytes: 7, pagesInPerSecond: null }, connection: { routerMs: -1, open: 38 },
    programs: { cpu: Array.from({ length: 9 }, (_, index) => ({ name: `p${index}\u0007`, value: index })), memory: [{ name: 'svchost', file: 'svchost', value: 9 }, { name: 'Google Chrome', file: 'chrome', value: 8 }], gpu: null }
  }));
  assert.equal(sample.board.hotspotC, null, 'sensore assente');
  assert.equal(sample.gpuTemperatureC, 54, 'temperatura e punto più caldo dalla stessa fonte');
  assert.equal(sample.board.fanPercent, 0, 'ventola ferma: è una misura, non un vuoto');
  assert.equal(sample.gpuPowerW, 212, 'watt della scheda anche senza HWiNFO');
  assert.equal(sample.engines.compute, 97);
  assert.equal(sample.disks[0].latencyMs, 0.4, 'un solo disco: PowerShell lo scrive senza elenco');
  assert.equal(sample.memory.pagesInPerSecond, null);
  assert.equal(sample.connection.routerMs, null, 'router muto');
  assert.equal(sample.programs.cpu.length, 5);
  assert.equal(sample.programs.cpu[1].name, 'p1');
  assert.equal(sample.programs.memory[0].name, 'Servizi di Windows');
  assert.equal(sample.programs.memory[0].key, undefined, 'un motore comune non indica un’app');
  assert.deepEqual(sample.programs.memory[1], { name: 'Google Chrome', value: 8, key: programKey('chrome.exe') }, 'esce un segno opaco, mai il nome del file');
  assert.equal(sample.programs.gpu, undefined);
  assert.equal(parseSample('{"board":[-1,-1,-1,-1,-1,-1,-1,-1,-1]}').board, null, 'driver AMD assente');
});

test('lo script vero parte da standard input e misura il PC', { skip: process.platform !== 'win32', timeout: 90_000 }, async () => {
  assert.ok(LOADER.length < 1_000, 'riga di comando lontana dal limite di Windows');
  assert.match(Buffer.from(scriptLine(5_000), 'base64').toString('utf8'), /\{ 5000 \} else \{ 250 \}/);
  const sampler = createWindowsSensorSampler();
  try {
    const sample = await sampler.next({ timeoutMs: 80_000 });
    assert.ok(sample, 'almeno un campione');
    assert.ok(sample.system.processes > 20 && sample.system.threads > sample.system.processes && sample.system.handles > sample.system.threads);
    assert.ok(sample.programs.memory.length === 5 && sample.programs.memory[0].value >= sample.programs.memory[4].value);
    assert.ok(sample.memory.cachedBytes > 0 && sample.disks.length > 0);
    assert.ok(sample.connection.open !== null);
  } finally { sampler.stop(); }
});

test('la libreria dei sensori si compila una volta, si ricarica e quella superata sparisce', { skip: process.platform !== 'win32', timeout: 90_000 }, async () => {
  const directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nxs-sensori-')), "[AI] l'altro");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'sensori-0123456789abcdef.dll'), 'vecchia');
  const library = await prepareLibrary(directory);
  assert.deepEqual(fs.readdirSync(directory), [path.basename(library)]);
  const { mtimeMs } = fs.statSync(library);
  assert.equal(await prepareLibrary(directory), library);
  assert.equal(fs.statSync(library).mtimeMs, mtimeMs, 'non si ricompila');
  const sampler = createWindowsSensorSampler({ library: () => library });
  try {
    const sample = await sampler.next({ timeoutMs: 60_000, pollMs: 20 });
    assert.ok(sample.programs.memory.length === 5 && sample.connection.open !== null, 'tutte le letture dalla libreria');
  } finally { sampler.stop(); }
});
