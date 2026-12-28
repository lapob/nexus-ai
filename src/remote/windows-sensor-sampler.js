/**
 * @module remote/windows-sensor-sampler
 * @description Sensori di attività di Windows per Control (GPU, disco, rete), letti da un solo processo
 * PowerShell persistente che campiona i contatori grezzi ogni secondo e mezzo e calcola le differenze da sé.
 *
 * Prima ogni lettura avviava un nuovo PowerShell (~1 s) e interrogava i contatori «formattati» (~3,6 s per la
 * GPU): con la dashboard aperta c'era sempre un processo pesante in corsa e i valori arrivavano ogni ~5 s.
 * Inoltre la GPU sommava tutti i motori (3D, calcolo, copia…) e il disco leggeva un `_Total` che restava a 0.
 * Ora, come Gestione attività: GPU = motore più carico (somma dei processi per motore), disco = unità più
 * attiva (100 − tempo di inattività), rete = byte al secondo di tutte le interfacce. Senza letture il processo si
 * chiude e a riposo non resta nulla in memoria: riparte in fretta perché il codice C# si compila una volta sola.
 */
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { AMD_BOARD_TYPE, SENSOR } = require('../infrastructure/windows/amd-board-sensors');
const { NETWORK_TYPE, PROCESS_TYPE } = require('../infrastructure/windows/process-table');
const { programKey } = require('../infrastructure/windows/program-key');

// #region 01 — Script di campionamento

/**
 * Letture termiche in sola lettura, compilate una volta all'avvio del campionatore.
 * - GPU: D3DKMTQueryAdapterInfo (dati prestazioni dell'adattatore), la stessa fonte di Gestione attività.
 * - CPU: Windows non espone la temperatura reale dei Ryzen senza un driver; HWiNFO ne ha uno e, se l'opzione
 *   «Shared Memory Support» è attiva, pubblica i sensori in `Global\HWiNFO_SENS_SM2`. Nessun driver nuovo.
 */
const THERMAL_TYPE = String.raw`using System; using System.Runtime.InteropServices; using System.IO.MemoryMappedFiles;
public static class NexusThermal {
  // Struttura HWiNFO SM2 (pack 1): intestazione «HWiS», sezione letture con etichetta, unità e valore.
  const uint HwInfoSignature = 0x53695748;
  // [°C CPU, °C VRM, °C alimentatore, W CPU, W GPU, V linea 12 V]: -1 dove il sensore non c'è; VRM e alimentatore: il più caldo.
  public static double[] HwInfo(string name) {
    var result = new double[] { -1, -1, -1, -1, -1, -1 };
    try {
      using (var map = MemoryMappedFile.OpenExisting(name, MemoryMappedFileRights.Read))
      using (var view = map.CreateViewAccessor(0, 0, MemoryMappedFileAccess.Read)) {
        if (view.ReadUInt32(0) != HwInfoSignature) return result;
        long offset = view.ReadUInt32(32), size = view.ReadUInt32(36), count = view.ReadUInt32(40);
        if (size < 316 || count > 8192) return result;
        int rank = 99;
        for (long index = 0; index < count; index++) {
          long at = offset + index * size;
          uint type = view.ReadUInt32(at); // 1 = temperatura, 2 = tensione, 5 = potenza
          if (type != 1 && type != 2 && type != 5) continue;
          string label = Text(view, at + 12, 128);
          double value = view.ReadDouble(at + 284);
          if (type == 2) {
            if (value > 8 && value < 16 && label.StartsWith("+12V")) result[5] = value;
            continue;
          }
          if (type == 5) {
            if (!(value > 0 && value < 2000)) continue;
            if (label.StartsWith("CPU Package Power")) result[3] = value;
            if (label.StartsWith("Total Board Power") || (result[4] < 0 && label.StartsWith("GPU Power"))) result[4] = value;
            continue;
          }
          if (!(value > 0 && value < 150)) continue;
          int current = Rank(label);
          if (current < rank) { result[0] = value; rank = current; }
          if (IsVrm(label) && value > result[1]) result[1] = value;
          if (label.IndexOf("PSU", StringComparison.OrdinalIgnoreCase) >= 0 && value > result[2]) result[2] = value;
        }
      }
    } catch { }
    return result;
  }
  // Nomi usati da HWiNFO per i regolatori di tensione: «VRM», «CPU VRM», «VR VCC Temperature», «VR SOC Temperature».
  static bool IsVrm(string label) {
    return label.IndexOf("VRM", StringComparison.OrdinalIgnoreCase) >= 0
      || label.StartsWith("VR VCC", StringComparison.OrdinalIgnoreCase) || label.StartsWith("VR SOC", StringComparison.OrdinalIgnoreCase);
  }
  // Prima la temperatura di controllo AMD, poi la media del die, poi il package Intel.
  static int Rank(string label) {
    if (label.StartsWith("CPU (Tctl/Tdie)")) return 0;
    if (label.StartsWith("CPU Die (average)")) return 1;
    if (label.StartsWith("CPU Package")) return 2;
    if (label.StartsWith("Core Temperatures (avg)")) return 3;
    return 99;
  }
  static string Text(MemoryMappedViewAccessor view, long at, int length) {
    var bytes = new byte[length]; view.ReadArray(at, bytes, 0, length);
    int end = Array.IndexOf(bytes, (byte)0); if (end < 0) end = length;
    return System.Text.Encoding.Default.GetString(bytes, 0, end);
  }
  [StructLayout(LayoutKind.Sequential)] struct Luid { public uint Low; public int High; }
  [StructLayout(LayoutKind.Sequential)] struct OpenAdapter { public Luid AdapterLuid; public uint Handle; }
  [StructLayout(LayoutKind.Sequential)] struct CloseAdapter { public uint Handle; }
  [StructLayout(LayoutKind.Sequential)] struct Query { public uint Handle; public int Type; public IntPtr Data; public uint Size; }
  [StructLayout(LayoutKind.Sequential)] struct PerfData { public uint Index; public ulong MemoryFrequency; public ulong MaxMemoryFrequency; public ulong MaxMemoryFrequencyOC; public ulong MemoryBandwidth; public ulong PcieBandwidth; public uint FanRpm; public uint Power; public uint Temperature; public byte PowerStateOverride; }
  [DllImport("gdi32.dll")] static extern int D3DKMTOpenAdapterFromLuid(ref OpenAdapter value);
  [DllImport("gdi32.dll")] static extern int D3DKMTCloseAdapter(ref CloseAdapter value);
  [DllImport("gdi32.dll")] static extern int D3DKMTQueryAdapterInfo(ref Query value);
  // [°C, giri ventola, % del limite di potenza, MHz memoria]: 0 dove il driver non espone il valore.
  public static double[] Gpu(uint low, int high) {
    var open = new OpenAdapter(); open.AdapterLuid.Low = low; open.AdapterLuid.High = high;
    if (D3DKMTOpenAdapterFromLuid(ref open) != 0) return new double[4];
    var data = new PerfData(); int size = Marshal.SizeOf(data); IntPtr buffer = Marshal.AllocHGlobal(size);
    try {
      Marshal.StructureToPtr(data, buffer, false);
      var query = new Query(); query.Handle = open.Handle; query.Type = 62; query.Data = buffer; query.Size = (uint)size;
      if (D3DKMTQueryAdapterInfo(ref query) != 0) return new double[4];
      data = (PerfData)Marshal.PtrToStructure(buffer, typeof(PerfData));
      return new double[] { data.Temperature / 10.0, data.FanRpm, data.Power / 10.0, data.MemoryFrequency / 1000000.0 };
    } finally { Marshal.FreeHGlobal(buffer); var close = new CloseAdapter(); close.Handle = open.Handle; D3DKMTCloseAdapter(ref close); }
  }
}`;

/** Sensori della scheda AMD nell'ordine in cui lo script li legge. */
const BOARD_ORDER = ['coreMhz', 'edgeC', 'memoryC', 'fanRpm', 'fanPercent', 'coreMv', 'hotspotC', 'busLanes', 'boardW'];

const SAMPLE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$prevGpu = @{}; $prevDisk = @{}; $prevNet = @{}; $prevCpu = @{}; $primed = $false
$prevMemory = $null; $prevSystem = $null; $round = 0; $router = -1
$memory = $null; $system = $null; $programs = $null; $tcp = $null
# Temperature: GPU come Gestione attività (D3DKMT), CPU da HWiNFO se è aperto con la memoria condivisa attiva.
# Le letture in C# stanno in una libreria compilata la prima volta; se manca o non si carica, si compila in memoria.
# Fonti facoltative: se una non si compila o il driver manca, le sue voci non compaiono e il resto continua.
$library = '@LIBRARY@'; $ready = $false
if ($library -and [IO.File]::Exists($library)) { try { Add-Type -LiteralPath $library -ErrorAction Stop; $ready = $true } catch { } }
if (-not $ready) {
  $types = @(@'
${THERMAL_TYPE}
'@, @'
${AMD_BOARD_TYPE}
'@, @'
${PROCESS_TYPE}
'@, @'
${NETWORK_TYPE}
'@)
  foreach ($type in $types) { try { Add-Type -ReferencedAssemblies System.Core -TypeDefinition $type -ErrorAction Stop } catch { } }
}
$thermal = [bool]('NexusThermal' -as [type]); $hasBoard = [bool]('NexusBoard' -as [type])
$hasProcesses = [bool]('NexusProcesses' -as [type]); $hasNetwork = [bool]('NexusNetwork' -as [type])
$boardSensors = [int[]]@(${BOARD_ORDER.map((name) => SENSOR[name]).join(', ')})
while ($true) {
  $gpuNow = @{}; $engines = @{}; $luids = @{}; $gpuByProcess = @{}
  foreach ($e in (Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUEngine)) {
    if ($e.Name -match 'luid_0x([0-9A-Fa-f]{8})_0x([0-9A-Fa-f]{8})') { $luids["$($matches[1])_$($matches[2])"] = $true }
    $gpuNow[$e.Name] = @([double]$e.UtilizationPercentage, [double]$e.Timestamp_Sys100NS)
    $p = $prevGpu[$e.Name]
    if ($p -and $gpuNow[$e.Name][1] -gt $p[1]) {
      $load = ($gpuNow[$e.Name][0] - $p[0]) / ($gpuNow[$e.Name][1] - $p[1]) * 100
      if ($load -gt 0) {
        $key = $e.Name -replace '^pid_\d+_', ''
        $engines[$key] = [double]$engines[$key] + $load
        $id = [int](($e.Name -split '_', 3)[1])
        if ($load -gt [double]$gpuByProcess[$id]) { $gpuByProcess[$id] = $load }
      }
    }
  }
  $prevGpu = $gpuNow
  # La scheda più calda (su un PC con grafica integrata e dedicata è quella che lavora).
  $temperature = -1; $gpuCard = @(0, 0, 0, 0)
  if ($thermal) {
    foreach ($luid in $luids.Keys) {
      $parts = $luid -split '_'
      $card = [NexusThermal]::Gpu([Convert]::ToUInt32($parts[1], 16), [Convert]::ToInt32($parts[0], 16))
      if ($card[0] -gt 0 -and $card[0] -lt 150 -and $card[0] -gt $temperature) { $temperature = $card[0]; $gpuCard = $card }
    }
  }
  $board = $null
  if ($hasBoard) { try { $board = [NexusBoard]::ReadAll($boardSensors) } catch { $hasBoard = $false } }
  # Il motore più carico di ogni famiglia: grafica, calcolo (AI), copie e video.
  $family = @{}
  foreach ($key in $engines.Keys) {
    $type = ($key -split 'engtype_', 2)[1]
    $kind = if ($type -match '3D') { 'graphics' } elseif ($type -match 'Compute') { 'compute' } elseif ($type -match 'Copy') { 'copy' } elseif ($type -match 'Video') { 'video' } else { $null }
    if ($kind -and $engines[$key] -gt [double]$family[$kind]) { $family[$kind] = $engines[$key] }
  }
  $hw = if ($thermal) { [NexusThermal]::HwInfo('Global\HWiNFO_SENS_SM2') } else { @(-1, -1, -1, -1, -1, -1) }
  $cpuTemperature = $hw[0]
  # Memoria video dedicata della scheda che ne usa di più (quella dell'AI e dei giochi).
  $adapter = Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUAdapterMemory | Sort-Object DedicatedUsage -Descending | Select-Object -First 1
  $vram = [double]$adapter.DedicatedUsage; $shared = [double]$adapter.SharedUsage
  # Frequenza effettiva, boost compreso: frequenza nominale per le prestazioni medie dall'ultimo giro.
  $cpuMhz = 0; $cpuPeakMhz = 0; $cpuNow = @{}
  foreach ($c in (Get-CimInstance Win32_PerfRawData_Counters_ProcessorInformation)) {
    $cpuNow[$c.Name] = @([double]$c.PercentProcessorPerformance, [double]$c.PercentProcessorPerformance_Base)
    $p = $prevCpu[$c.Name]
    if ($p -and $cpuNow[$c.Name][1] -gt $p[1]) {
      $mhz = [double]$c.ProcessorFrequency * ($cpuNow[$c.Name][0] - $p[0]) / ($cpuNow[$c.Name][1] - $p[1]) / 100
      if ($c.Name -eq '_Total') { $cpuMhz = $mhz } elseif ($c.Name -notmatch '_Total' -and $mhz -gt $cpuPeakMhz) { $cpuPeakMhz = $mhz }
    }
  }
  $prevCpu = $cpuNow
  $diskNow = @{}; $disk = 0; $diskRead = 0; $diskWrite = 0; $disks = @()
  foreach ($d in (Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk | Where-Object Name -ne '_Total')) {
    $diskNow[$d.Name] = @([double]$d.PercentIdleTime, [double]$d.Timestamp_Sys100NS, [double]$d.DiskReadBytesPersec, [double]$d.DiskWriteBytesPersec, [long]$d.AvgDisksecPerTransfer, [long]$d.AvgDisksecPerTransfer_Base)
    $p = $prevDisk[$d.Name]
    if ($p -and $diskNow[$d.Name][1] -gt $p[1]) {
      $active = 100 - ($diskNow[$d.Name][0] - $p[0]) / ($diskNow[$d.Name][1] - $p[1]) * 100
      if ($active -gt $disk) { $disk = $active }
      $seconds = ($diskNow[$d.Name][1] - $p[1]) / 10000000
      $read = ($diskNow[$d.Name][2] - $p[2]) / $seconds; $write = ($diskNow[$d.Name][3] - $p[3]) / $seconds
      $diskRead += $read; $diskWrite += $write
      # Contatori a 32 bit: ripartono da zero, la differenza si prende modulo 2^32.
      $transfers = ($diskNow[$d.Name][5] - $p[5] + 4294967296) % 4294967296
      $busy = ($diskNow[$d.Name][4] - $p[4] + 4294967296) % 4294967296
      $latency = if ($transfers -gt 0 -and $d.Frequency_PerfTime -gt 0) { [math]::Round($busy / [double]$d.Frequency_PerfTime / $transfers * 1000, 2) } else { 0 }
      $disks += @{ name = ($d.Name -replace '^\d+\s*', ''); activePercent = [int][math]::Max(0, [math]::Min(100, $active)); readBytesPerSecond = [long]$read; writeBytesPerSecond = [long]$write;
        latencyMs = $latency; operationsPerSecond = [int]($transfers / $seconds); queue = [int]$d.CurrentDiskQueueLength; readBytes = [long]$d.DiskReadBytesPersec; writtenBytes = [long]$d.DiskWriteBytesPersec }
    }
  }
  $prevDisk = $diskNow
  $netNow = @{}; $net = 0; $netIn = 0; $netOut = 0; $received = 0; $sent = 0; $faults = 0
  foreach ($n in (Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface)) {
    $netNow[$n.Name] = @([double]$n.BytesTotalPersec, [double]$n.Timestamp_PerfTime, [double]$n.Frequency_PerfTime, [double]$n.BytesReceivedPersec, [double]$n.BytesSentPersec)
    $received += [double]$n.BytesReceivedPersec; $sent += [double]$n.BytesSentPersec
    $faults += [double]$n.PacketsReceivedErrors + [double]$n.PacketsOutboundErrors + [double]$n.PacketsReceivedDiscarded
    $p = $prevNet[$n.Name]
    if ($p -and $netNow[$n.Name][1] -gt $p[1] -and $netNow[$n.Name][2] -gt 0) {
      $seconds = ($netNow[$n.Name][1] - $p[1]) / $netNow[$n.Name][2]
      $net += ($netNow[$n.Name][0] - $p[0]) / $seconds
      $netIn += ($netNow[$n.Name][3] - $p[3]) / $seconds; $netOut += ($netNow[$n.Name][4] - $p[4]) / $seconds
    }
  }
  $prevNet = $netNow
  # Nei primi due giri, poi una volta ogni tre: classifiche leggibili e metà del lavoro.
  if ($round -lt 2 -or $round % 3 -eq 0) {
    $m = Get-CimInstance Win32_PerfRawData_PerfOS_Memory
    if ($m) {
      $faultRate = $null
      if ($prevMemory -and $m.Timestamp_PerfTime -gt $prevMemory.Timestamp_PerfTime) { $faultRate = [int](([double]$m.PagesInputPersec - [double]$prevMemory.PagesInputPersec) / (([double]$m.Timestamp_PerfTime - [double]$prevMemory.Timestamp_PerfTime) / [double]$m.Frequency_PerfTime)) }
      $memory = @{ cachedBytes = [long]$m.StandbyCacheNormalPriorityBytes + [long]$m.StandbyCacheReserveBytes + [long]$m.StandbyCacheCoreBytes + [long]$m.ModifiedPageListBytes;
        kernelBytes = [long]$m.PoolPagedBytes + [long]$m.PoolNonpagedBytes; pagesInPerSecond = $faultRate; compressedBytes = 0 }
      $prevMemory = $m
    }
    $s = Get-CimInstance Win32_PerfRawData_PerfOS_System
    if ($s) {
      $switches = $null
      if ($prevSystem -and $s.Timestamp_PerfTime -gt $prevSystem.Timestamp_PerfTime) {
        # Contatore a 32 bit anche qui.
        $switches = [long]((([double]$s.ContextSwitchesPersec - [double]$prevSystem.ContextSwitchesPersec + 4294967296) % 4294967296) / (([double]$s.Timestamp_PerfTime - [double]$prevSystem.Timestamp_PerfTime) / [double]$s.Frequency_PerfTime))
      }
      $system = @{ queue = [int]$s.ProcessorQueueLength; switchesPerSecond = $switches; processes = [int]$s.Processes; threads = [int]$s.Threads; handles = 0 }
      $prevSystem = $s
    }
    if ($hasProcesses) {
      try {
        $programs = [NexusProcesses]::Read($gpuByProcess)
        if ($programs) {
          if ($memory) { $memory.compressedBytes = [NexusProcesses]::Compressed }
          if ($system) { $system.handles = [NexusProcesses]::Handles; $system.threads = [NexusProcesses]::Threads; $system.processes = [NexusProcesses]::Count }
        }
      } catch { $hasProcesses = $false }
    }
    if ($hasNetwork) { try { $router = [NexusNetwork]::Router(); $tcp = [NexusNetwork]::Tcp() } catch { $hasNetwork = $false } }
  }
  $round++
  # Il primo giro fissa solo i riferimenti: nessuno zero finto prima della prima differenza vera.
  if ($primed) {
    $gpu = if ($engines.Count) { ($engines.Values | Measure-Object -Maximum).Maximum } else { 0 }
    $line = @{ gpuPercent = [int][math]::Round([math]::Min(100, [math]::Max(0, $gpu)));
      diskPercent = [int][math]::Round([math]::Min(100, [math]::Max(0, $disk)));
      networkBytesPerSecond = [long][math]::Max(0, $net);
      networkReceiveBytesPerSecond = [long][math]::Max(0, $netIn); networkSendBytesPerSecond = [long][math]::Max(0, $netOut);
      diskReadBytesPerSecond = [long][math]::Max(0, $diskRead); diskWriteBytesPerSecond = [long][math]::Max(0, $diskWrite);
      cpuMhz = [int]$cpuMhz; cpuPeakMhz = [int]$cpuPeakMhz; gpuMemoryUsedBytes = [long]$vram; gpuMemorySharedBytes = [long]$shared;
      board = $board; engines = @{ graphics = [int]$family.graphics; compute = [int]$family.compute; copy = [int]$family.copy; video = [int]$family.video };
      disks = @($disks); memory = $memory; system = $system; programs = $programs;
      connection = @{ routerMs = [math]::Round($router, 1); open = if ($tcp) { $tcp[0] } else { $null }; repeated = if ($tcp) { $tcp[1] } else { $null }; receivedBytes = [long]$received; sentBytes = [long]$sent; errors = [long]$faults };
      gpuFanRpm = [int]$gpuCard[1]; gpuPowerPercent = [int]$gpuCard[2]; gpuMemoryMhz = [int]$gpuCard[3];
      cpuPowerW = [int]$hw[3]; gpuPowerW = [int]$hw[4]; rail12Mv = [int]($hw[5] * 1000);
      gpuTemperatureC = if ($temperature -gt 0) { [int][math]::Round($temperature) } else { $null };
      cpuTemperatureC = if ($cpuTemperature -gt 0) { [int][math]::Round($cpuTemperature) } else { $null };
      vrmTemperatureC = if ($hw[1] -gt 0) { [int][math]::Round($hw[1]) } else { $null };
      psuTemperatureC = if ($hw[2] -gt 0) { [int][math]::Round($hw[2]) } else { $null } } | ConvertTo-Json -Compress -Depth 5
    try { [Console]::Out.WriteLine($line); [Console]::Out.Flush() } catch { exit }
  }
  # Il primo valore non aspetta nessuno; poi si cede sempre il passo ai programmi in uso.
  try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = if ($primed) { 'BelowNormal' } else { 'Normal' } } catch {}
  $pause = if ($primed) { 1000 } else { 250 }
  # Con un gioco o un lavoro pesante sulla scheda grafica si legge più di rado: le risorse servono a lui.
  if ($primed -and $gpu -ge 60) { $pause += 1500 }
  $primed = $true
  Start-Sleep -Milliseconds $pause
}
`;

// #endregion

// #region 02 — Campionatore persistente

/** Windows accetta al massimo 32.767 caratteri di riga di comando: lo script vero arriva dallo standard input, in base64. */
const LOADER = Buffer.from('& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))))', 'utf16le').toString('base64');

/** `intervalMs`: ogni quanto si legge; la scatola nera ogni cinque secondi. */
const scriptLine = (intervalMs = 1_000, library = '') => `${Buffer.from(SAMPLE_SCRIPT.replace('{ 1000 } else { 250 }', `{ ${intervalMs} } else { 250 }`).replace('@LIBRARY@', () => library.replace(/'/g, "''")), 'utf8').toString('base64')}\n`;

/** Tutte le letture in un solo sorgente: le direttive «using» si raccolgono in testa. */
function librarySource() {
  const usings = new Set();
  const body = [THERMAL_TYPE, AMD_BOARD_TYPE, PROCESS_TYPE, NETWORK_TYPE].map((type) => type.replace(/^[ \t]*(?:using [\w.]+;[ \t]*)+/gm, (line) => {
    for (const item of line.match(/using [\w.]+;/g)) usings.add(item);
    return '';
  }));
  return [...usings, ...body].join('\n');
}

/** Dove sta la libreria: il nome cambia con il sorgente, quindi una versione vecchia non si carica mai. */
const libraryPath = (directory) => path.join(directory, `sensori-${crypto.createHash('sha256').update(librarySource()).digest('hex').slice(0, 16)}.dll`);

/** Compila la libreria se manca e toglie quelle superate; un errore lascia la compilazione in memoria. */
function prepareLibrary(directory, { spawnImpl = spawn } = {}) {
  const target = libraryPath(directory);
  if (fs.existsSync(target)) return Promise.resolve(target);
  fs.mkdirSync(directory, { recursive: true });
  for (const name of fs.readdirSync(directory)) {
    if (/^sensori-[0-9a-f]{16}(?:\.\d+)?\.(?:dll|cs)$/.test(name)) try { fs.rmSync(path.join(directory, name)); } catch { /* in uso: alla prossima */ }
  }
  const partial = target.replace(/\.dll$/, `.${process.pid}.dll`), source = partial.replace(/dll$/, 'cs');
  fs.writeFileSync(source, librarySource());
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  // Il compilatore di Windows direttamente: Add-Type -OutputAssembly inciampa nelle parentesi quadre del percorso.
  const command = `$options = New-Object CodeDom.Compiler.CompilerParameters; $options.OutputAssembly = ${quote(partial)}; [void]$options.ReferencedAssemblies.AddRange(@('System.dll', 'System.Core.dll')); exit (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromFile($options, ${quote(source)}).Errors.Count`;
  return new Promise((resolve) => {
    const child = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { cwd: directory, windowsHide: true, stdio: 'ignore' });
    child.once('error', () => resolve(''));
    child.once('exit', (code) => {
      try {
        fs.rmSync(source, { force: true });
        if (code === 0) { fs.renameSync(partial, target); return resolve(target); }
      } catch { /* resta la compilazione in memoria */ }
      return resolve('');
    });
  });
}

/** Testo di un programma o di un disco: corto, senza caratteri di controllo. */
const label = (input) => String(input ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40);
const list = (input) => (Array.isArray(input) ? input : input && typeof input === 'object' ? [input] : []);
/** Contatore vero, zero compreso; null se la fonte non ha risposto. */
const gauge = (input, max = Number.MAX_SAFE_INTEGER) => (input !== null && input !== undefined && Number.isFinite(Number(input)) && Number(input) >= 0 && Number(input) <= max ? Number(input) : null);
const gauges = (input, limits) => (input && typeof input === 'object' ? Object.fromEntries(Object.entries(limits).map(([key, max]) => [key, gauge(input[key], max)])) : null);
const COUNT = Number.MAX_SAFE_INTEGER;

/** I sensori della scheda AMD per nome: [-1, …] del driver diventa null. */
function boardReading(values) {
  if (!Array.isArray(values) || values.length !== BOARD_ORDER.length || values.every((value) => !(Number(value) >= 0))) return null;
  const read = Object.fromEntries(BOARD_ORDER.map((name, index) => [name, gauge(values[index], 40_000)]));
  for (const key of ['edgeC', 'memoryC', 'hotspotC']) if (!(read[key] > 0 && read[key] < 150)) read[key] = null;
  return read;
}

/** Processi di Windows che non dichiarano un nome leggibile a chi non è amministratore. */
const KNOWN_PROGRAMS = Object.freeze({
  svchost: 'Servizi di Windows', MsMpEng: 'Antivirus Microsoft', System: 'Nucleo di Windows', Registry: 'Registro di Windows', dwm: 'Finestre di Windows',
  csrss: 'Sessione di Windows', 'Secure System': 'Protezione di Windows', WmiPrvSE: 'Letture di Windows', audiodg: 'Audio di Windows', lsass: 'Accesso a Windows',
  'Host Process for Windows Services': 'Servizi di Windows', 'Antimalware Service Executable': 'Antivirus Microsoft', 'Microsoft Defender Antimalware Service': 'Antivirus Microsoft',
  'WMI Provider Host': 'Letture di Windows', 'Desktop Window Manager': 'Finestre di Windows', 'Windows Audio Device Graph Isolation': 'Audio di Windows',
  'Windows Modules Installer Worker': 'Aggiornamento di Windows', 'Windows Explorer': 'Esplora file'
});

/** Le classifiche dei programmi, al massimo cinque voci l'una. */
function programLists(input) {
  if (!input || typeof input !== 'object') return null;
  const lists = {};
  for (const kind of ['cpu', 'memory', 'gpu', 'disk']) {
    if (input[kind] === undefined || input[kind] === null) continue;
    lists[kind] = list(input[kind]).slice(0, 5).map((row) => {
      const key = programKey(row?.file);
      return { name: KNOWN_PROGRAMS[row?.name] || label(row?.name), value: gauge(row?.value), ...(key ? { key } : {}) };
    }).filter((row) => row.name && row.value !== null);
  }
  return Object.keys(lists).length ? lists : null;
}

/** Una riga del campionatore → valori limitati e sicuri; null se la riga non è valida. */
function parseSample(line, now = Date.now()) {
  try {
    const value = JSON.parse(String(line || ''));
    const percent = (input) => Math.max(0, Math.min(100, Math.round(Number(input) || 0)));
    const celsius = (input) => {
      const number = Number(input);
      return input != null && Number.isFinite(number) && number > 0 && number < 150 ? Math.round(number) : null;
    };
    const bytes = (input) => Math.max(0, Math.round(Number(input) || 0));
    /** Misura vera entro limiti plausibili, altrimenti null (sensore assente). */
    const measure = (input, max) => {
      const number = Math.round(Number(input));
      return Number.isFinite(number) && number > 0 && number <= max ? number : null;
    };
    const board = boardReading(value.board);
    return {
      gpuPercent: percent(value.gpuPercent),
      diskPercent: percent(value.diskPercent),
      networkBytesPerSecond: bytes(value.networkBytesPerSecond),
      networkReceiveBytesPerSecond: bytes(value.networkReceiveBytesPerSecond),
      networkSendBytesPerSecond: bytes(value.networkSendBytesPerSecond),
      diskReadBytesPerSecond: bytes(value.diskReadBytesPerSecond),
      diskWriteBytesPerSecond: bytes(value.diskWriteBytesPerSecond),
      cpuMhz: measure(value.cpuMhz, 12_000),
      gpuMemoryUsedBytes: measure(value.gpuMemoryUsedBytes, 2 ** 40),
      gpuFanRpm: measure(value.gpuFanRpm, 10_000),
      gpuPowerPercent: measure(value.gpuPowerPercent, 200),
      gpuMemoryMhz: measure(value.gpuMemoryMhz, 40_000),
      cpuPowerW: measure(value.cpuPowerW, 2_000),
      gpuPowerW: measure(value.gpuPowerW, 2_000) ?? (board?.boardW || null),
      cpuPeakMhz: measure(value.cpuPeakMhz, 12_000),
      gpuMemorySharedBytes: measure(value.gpuMemorySharedBytes, 2 ** 40),
      board,
      engines: gauges(value.engines, { graphics: 1_000, compute: 1_000, copy: 1_000, video: 1_000 }),
      disks: list(value.disks).slice(0, 12).map((disk) => ({ name: label(disk?.name), ...gauges(disk, { activePercent: 100, readBytesPerSecond: COUNT, writeBytesPerSecond: COUNT, latencyMs: 60_000, operationsPerSecond: 1e8, queue: 1e6, readBytes: COUNT, writtenBytes: COUNT }) })).filter((disk) => disk.name).sort((one, two) => one.name.localeCompare(two.name)),
      memory: gauges(value.memory, { cachedBytes: COUNT, compressedBytes: COUNT, kernelBytes: COUNT, pagesInPerSecond: 1e8 }),
      system: gauges(value.system, { queue: 1e6, switchesPerSecond: 1e9, processes: 1e6, threads: 1e7, handles: 1e9 }),
      connection: gauges(value.connection, { routerMs: 5_000, open: 1e7, repeated: COUNT, receivedBytes: COUNT, sentBytes: COUNT, errors: COUNT }),
      programs: programLists(value.programs),
      // Linea a 12 V della scheda madre, in millivolt: sotto carico deve restare vicina a 12000.
      rail12Mv: measure(value.rail12Mv, 16_000),
      // Assente (null) se il driver non la espone: mai uno zero finto.
      // Stessa fonte del punto più caldo, quando c'è: due letture diverse si contraddicevano di un grado.
      gpuTemperatureC: board?.edgeC ?? celsius(value.gpuTemperatureC),
      cpuTemperatureC: celsius(value.cpuTemperatureC),
      // Regolatori di tensione e alimentatore: solo se HWiNFO li espone (molte schede e alimentatori non lo fanno).
      vrmTemperatureC: celsius(value.vrmTemperatureC),
      psuTemperatureC: celsius(value.psuTemperatureC),
      at: now
    };
  } catch { return null; }
}

function createWindowsSensorSampler({
  spawnImpl = spawn,
  platform = process.platform,
  idleMs = 12_000,
  staleMs = 5_000,
  intervalMs = 1_500,
  library = () => '',
  now = () => Date.now()
} = {}) {
  let child = null;
  let latest = null;
  let idleTimer = null;
  let buffer = '';

  function stop() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    const current = child;
    child = null;
    buffer = '';
    try { current?.kill?.(); } catch { /* già terminato */ }
  }

  function ensure() {
    if (platform !== 'win32') return;
    if (child) return;
    let started;
    try {
      started = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', LOADER], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
      });
      started.stdin?.on?.('error', () => { /* processo già chiuso: lo segnala 'exit' */ });
      started.stdin?.write?.(scriptLine(intervalMs, library()));
      started.stdin?.unref?.();
    } catch { return; }
    child = started;
    // Il campionatore non tiene mai in vita il server: all'uscita viene chiuso (vedi process 'exit').
    started.unref?.();
    started.stdout?.unref?.();
    started.stdout?.setEncoding?.('utf8');
    started.stdout?.on('data', (chunk) => {
      buffer += String(chunk);
      if (buffer.length > 64 * 1024) buffer = buffer.slice(-4096);
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const sample = parseSample(buffer.slice(0, index).trim(), now());
        buffer = buffer.slice(index + 1);
        if (sample) latest = sample;
      }
    });
    started.once?.('error', () => { if (child === started) child = null; });
    started.once?.('exit', () => { if (child === started) child = null; });
  }

  return {
    /** Ultimo campione (al massimo `staleMs` fa) e tiene vivo il campionatore; null finché non ce n'è uno. */
    read() {
      ensure();
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(stop, idleMs);
      idleTimer.unref?.();
      if (!latest || now() - latest.at > staleMs) return null;
      const { at: _at, ...activity } = latest;
      return activity;
    },
    /** Come read(), ma se il campionatore era fermo attende il primo campione (al massimo `timeoutMs`). */
    async next({ timeoutMs = 12_000, pollMs = 250, wait = (ms) => new Promise((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.(); }) } = {}) {
      const deadline = now() + timeoutMs;
      let value = this.read();
      while (!value && platform === 'win32' && now() < deadline) {
        await wait(pollMs);
        value = this.read();
      }
      return value;
    },
    /** Ultimo campione se il campionatore è già acceso per altri: non lo avvia e non lo tiene vivo. */
    peek: () => (child && latest && now() - latest.at <= staleMs ? latest : null),
    running: () => Boolean(child),
    stop
  };
}

let shared = null;
let sharedLibrary = '';
/** Un solo campionatore per processo: telemetria live di Control e storico delle 24 ore lo condividono. */
function sharedSensorSampler() {
  if (!shared) {
    shared = createWindowsSensorSampler({ library: () => sharedLibrary });
    process.once('exit', () => shared?.stop());
  }
  return shared;
}

/** All'avvio del server: libreria pronta prima che qualcuno apra Control. */
async function prepareSharedSensors(directory) {
  if (process.platform === 'win32') sharedLibrary = await prepareLibrary(directory).catch(() => '');
  return Boolean(sharedLibrary);
}

// #endregion

module.exports = { createWindowsSensorSampler, prepareLibrary, prepareSharedSensors, sharedSensorSampler, parseSample, scriptLine, LOADER, SAMPLE_SCRIPT, THERMAL_TYPE };
