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

const SAMPLE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$prevGpu = @{}; $prevDisk = @{}; $prevNet = @{}; $primed = $false
while ($true) {
  $gpuNow = @{}; $engines = @{}
  foreach ($e in (Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUEngine)) {
    $gpuNow[$e.Name] = @([double]$e.UtilizationPercentage, [double]$e.Timestamp_Sys100NS)
    $p = $prevGpu[$e.Name]
    if ($p -and $gpuNow[$e.Name][1] -gt $p[1]) {
      $key = $e.Name -replace '^pid_\d+_', ''
      $engines[$key] = [double]$engines[$key] + ($gpuNow[$e.Name][0] - $p[0]) / ($gpuNow[$e.Name][1] - $p[1]) * 100
    }
  }
  $prevGpu = $gpuNow
  $diskNow = @{}; $disk = 0
  foreach ($d in (Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk | Where-Object Name -ne '_Total')) {
    $diskNow[$d.Name] = @([double]$d.PercentIdleTime, [double]$d.Timestamp_Sys100NS)
    $p = $prevDisk[$d.Name]
    if ($p -and $diskNow[$d.Name][1] -gt $p[1]) {
      $active = 100 - ($diskNow[$d.Name][0] - $p[0]) / ($diskNow[$d.Name][1] - $p[1]) * 100
      if ($active -gt $disk) { $disk = $active }
    }
  }
  $prevDisk = $diskNow
  $netNow = @{}; $net = 0
  foreach ($n in (Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface)) {
    $netNow[$n.Name] = @([double]$n.BytesTotalPersec, [double]$n.Timestamp_PerfTime, [double]$n.Frequency_PerfTime)
    $p = $prevNet[$n.Name]
    if ($p -and $netNow[$n.Name][1] -gt $p[1] -and $netNow[$n.Name][2] -gt 0) {
      $net += ($netNow[$n.Name][0] - $p[0]) / (($netNow[$n.Name][1] - $p[1]) / $netNow[$n.Name][2])
    }
  }
  $prevNet = $netNow
  # Il primo giro fissa solo i riferimenti: nessuno zero finto prima della prima differenza vera.
  if ($primed) {
    $gpu = if ($engines.Count) { ($engines.Values | Measure-Object -Maximum).Maximum } else { 0 }
    $line = @{ gpuPercent = [int][math]::Round([math]::Min(100, [math]::Max(0, $gpu)));
      diskPercent = [int][math]::Round([math]::Min(100, [math]::Max(0, $disk)));
      networkBytesPerSecond = [long][math]::Max(0, $net) } | ConvertTo-Json -Compress
    try { [Console]::Out.WriteLine($line); [Console]::Out.Flush() } catch { exit }
  }
  $primed = $true
  Start-Sleep -Milliseconds 1000
}
`;

// #endregion

// #region 02 — Campionatore persistente

const encodedScript = () => Buffer.from(SAMPLE_SCRIPT, 'utf16le').toString('base64');

/** Una riga del campionatore → valori limitati e sicuri; null se la riga non è valida. */
function parseSample(line, now = Date.now()) {
  try {
    const value = JSON.parse(String(line || ''));
    const percent = (input) => Math.max(0, Math.min(100, Math.round(Number(input) || 0)));
    return {
      gpuPercent: percent(value.gpuPercent),
      diskPercent: percent(value.diskPercent),
      networkBytesPerSecond: Math.max(0, Math.round(Number(value.networkBytesPerSecond) || 0)),
      at: now
    };
  } catch { return null; }
}

function createWindowsSensorSampler({
  spawnImpl = spawn,
  platform = process.platform,
  idleMs = 30_000,
  staleMs = 5_000,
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
      started = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedScript()], {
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
    running: () => Boolean(child),
    stop
  };
}

// #endregion

module.exports = { createWindowsSensorSampler, parseSample, SAMPLE_SCRIPT };
