/**
 * @module remote/windows-sensor-sampler
 * @description Sensori di attività di Windows per Control (GPU, disco, rete), letti da un solo processo
 * PowerShell persistente che campiona i contatori grezzi ogni secondo e calcola le differenze da sé.
 *
 * Prima ogni lettura avviava un nuovo PowerShell (~1 s) e interrogava i contatori «formattati» (~3,6 s per la
 * GPU): con la dashboard aperta c'era sempre un processo pesante in corsa e i valori arrivavano ogni ~5 s.
 * Inoltre la GPU sommava tutti i motori (3D, calcolo, copia…) e il disco leggeva un `_Total` che restava a 0.
 * Ora, come Gestione attività: GPU = motore più carico (somma dei processi per motore), disco = unità più
 * attiva (100 − tempo di inattività), rete = byte al secondo di tutte le interfacce. Il processo parte alla
 * prima richiesta e si chiude da solo dopo un periodo senza letture.
 */
const { spawn } = require('node:child_process');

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

const SAMPLE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$prevGpu = @{}; $prevDisk = @{}; $prevNet = @{}; $prevCpu = $null; $primed = $false
# Temperature: GPU come Gestione attività (D3DKMT), CPU da HWiNFO se è aperto con la memoria condivisa attiva.
$thermal = $false
try {
  Add-Type -ReferencedAssemblies System.Core -TypeDefinition @'
${THERMAL_TYPE}
'@
  $thermal = $true
} catch { $thermal = $false }
while ($true) {
  $gpuNow = @{}; $engines = @{}; $luids = @{}
  foreach ($e in (Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUEngine)) {
    if ($e.Name -match 'luid_0x([0-9A-Fa-f]{8})_0x([0-9A-Fa-f]{8})') { $luids["$($matches[1])_$($matches[2])"] = $true }
    $gpuNow[$e.Name] = @([double]$e.UtilizationPercentage, [double]$e.Timestamp_Sys100NS)
    $p = $prevGpu[$e.Name]
    if ($p -and $gpuNow[$e.Name][1] -gt $p[1]) {
      $key = $e.Name -replace '^pid_\d+_', ''
      $engines[$key] = [double]$engines[$key] + ($gpuNow[$e.Name][0] - $p[0]) / ($gpuNow[$e.Name][1] - $p[1]) * 100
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
  $hw = if ($thermal) { [NexusThermal]::HwInfo('Global\HWiNFO_SENS_SM2') } else { @(-1, -1, -1, -1, -1, -1) }
  $cpuTemperature = $hw[0]
  # Memoria video dedicata della scheda che ne usa di più (quella dell'AI e dei giochi).
  $vram = [double](Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUAdapterMemory | Measure-Object DedicatedUsage -Maximum).Maximum
  # Frequenza effettiva, boost compreso: frequenza nominale per le prestazioni medie dall'ultimo giro.
  $cpuMhz = 0
  $c = Get-CimInstance Win32_PerfRawData_Counters_ProcessorInformation -Filter "Name='_Total'"
  if ($c) {
    $cpuNow = @([double]$c.PercentProcessorPerformance, [double]$c.PercentProcessorPerformance_Base)
    if ($prevCpu -and $cpuNow[1] -gt $prevCpu[1]) { $cpuMhz = [double]$c.ProcessorFrequency * ($cpuNow[0] - $prevCpu[0]) / ($cpuNow[1] - $prevCpu[1]) / 100 }
    $prevCpu = $cpuNow
  }
  $diskNow = @{}; $disk = 0; $diskRead = 0; $diskWrite = 0
  foreach ($d in (Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk | Where-Object Name -ne '_Total')) {
    $diskNow[$d.Name] = @([double]$d.PercentIdleTime, [double]$d.Timestamp_Sys100NS, [double]$d.DiskReadBytesPersec, [double]$d.DiskWriteBytesPersec)
    $p = $prevDisk[$d.Name]
    if ($p -and $diskNow[$d.Name][1] -gt $p[1]) {
      $active = 100 - ($diskNow[$d.Name][0] - $p[0]) / ($diskNow[$d.Name][1] - $p[1]) * 100
      if ($active -gt $disk) { $disk = $active }
      $seconds = ($diskNow[$d.Name][1] - $p[1]) / 10000000
      $diskRead += ($diskNow[$d.Name][2] - $p[2]) / $seconds; $diskWrite += ($diskNow[$d.Name][3] - $p[3]) / $seconds
    }
  }
  $prevDisk = $diskNow
  $netNow = @{}; $net = 0; $netIn = 0; $netOut = 0
  foreach ($n in (Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface)) {
    $netNow[$n.Name] = @([double]$n.BytesTotalPersec, [double]$n.Timestamp_PerfTime, [double]$n.Frequency_PerfTime, [double]$n.BytesReceivedPersec, [double]$n.BytesSentPersec)
    $p = $prevNet[$n.Name]
    if ($p -and $netNow[$n.Name][1] -gt $p[1] -and $netNow[$n.Name][2] -gt 0) {
      $seconds = ($netNow[$n.Name][1] - $p[1]) / $netNow[$n.Name][2]
      $net += ($netNow[$n.Name][0] - $p[0]) / $seconds
      $netIn += ($netNow[$n.Name][3] - $p[3]) / $seconds; $netOut += ($netNow[$n.Name][4] - $p[4]) / $seconds
    }
  }
  $prevNet = $netNow
  # Il primo giro fissa solo i riferimenti: nessuno zero finto prima della prima differenza vera.
  if ($primed) {
    $gpu = if ($engines.Count) { ($engines.Values | Measure-Object -Maximum).Maximum } else { 0 }
    $line = @{ gpuPercent = [int][math]::Round([math]::Min(100, [math]::Max(0, $gpu)));
      diskPercent = [int][math]::Round([math]::Min(100, [math]::Max(0, $disk)));
      networkBytesPerSecond = [long][math]::Max(0, $net);
      networkReceiveBytesPerSecond = [long][math]::Max(0, $netIn); networkSendBytesPerSecond = [long][math]::Max(0, $netOut);
      diskReadBytesPerSecond = [long][math]::Max(0, $diskRead); diskWriteBytesPerSecond = [long][math]::Max(0, $diskWrite);
      cpuMhz = [int]$cpuMhz; gpuMemoryUsedBytes = [long]$vram;
      gpuFanRpm = [int]$gpuCard[1]; gpuPowerPercent = [int]$gpuCard[2]; gpuMemoryMhz = [int]$gpuCard[3];
      cpuPowerW = [int]$hw[3]; gpuPowerW = [int]$hw[4]; rail12Mv = [int]($hw[5] * 1000);
      gpuTemperatureC = if ($temperature -gt 0) { [int][math]::Round($temperature) } else { $null };
      cpuTemperatureC = if ($cpuTemperature -gt 0) { [int][math]::Round($cpuTemperature) } else { $null };
      vrmTemperatureC = if ($hw[1] -gt 0) { [int][math]::Round($hw[1]) } else { $null };
      psuTemperatureC = if ($hw[2] -gt 0) { [int][math]::Round($hw[2]) } else { $null } } | ConvertTo-Json -Compress
    try { [Console]::Out.WriteLine($line); [Console]::Out.Flush() } catch { exit }
  }
  $primed = $true
  Start-Sleep -Milliseconds 1000
}
`;

// #endregion

// #region 02 — Campionatore persistente

/** `intervalMs` più lungo di un secondo: la scatola nera, che legge ogni cinque. */
const encodedScript = (intervalMs) => Buffer.from(SAMPLE_SCRIPT.replace('Start-Sleep -Milliseconds 1000', `Start-Sleep -Milliseconds ${intervalMs}`), 'utf16le').toString('base64');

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
      gpuPowerW: measure(value.gpuPowerW, 2_000),
      // Linea a 12 V della scheda madre, in millivolt: sotto carico deve restare vicina a 12000.
      rail12Mv: measure(value.rail12Mv, 16_000),
      // Assente (null) se il driver non la espone: mai uno zero finto.
      gpuTemperatureC: celsius(value.gpuTemperatureC),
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
  idleMs = 30_000,
  staleMs = 5_000,
  intervalMs = 1_000,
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
    if (child || platform !== 'win32') return;
    let started;
    try {
      started = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedScript(intervalMs)], {
        windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
      });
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
/** Un solo campionatore per processo: telemetria live di Control e storico delle 24 ore lo condividono. */
function sharedSensorSampler() {
  if (!shared) {
    shared = createWindowsSensorSampler();
    process.once('exit', () => shared?.stop());
  }
  return shared;
}

// #endregion

module.exports = { createWindowsSensorSampler, sharedSensorSampler, parseSample, SAMPLE_SCRIPT, THERMAL_TYPE };
