/**
 * @module infrastructure/windows/energy-meter
 * @description Energia misurata di processore e scheda grafica, senza HWiNFO e senza driver nuovi.
 *
 * - Processore: contatore di energia interno (RAPL) che Windows pubblica in «Energy Meter». È cumulativo: tra due
 *   letture non si perde nulla. Comprende la grafica integrata.
 * - Scheda grafica: potenza dell'intera scheda (ADL, la libreria del driver AMD), letta ogni tre secondi:
 *   altri programmi interrogano gli stessi sensori e ogni lettura in più li mette in fila.
 * Un solo PowerShell sempre acceso, a bassa priorità: una riga ogni sei secondi, nessun nome di programma.
 */
const { spawn } = require('node:child_process');
const { AMD_BOARD_TYPE } = require('./amd-board-sensors');

const RESTART_MS = 60_000;
const STALE_MS = 20_000;
/** Oltre questi valori la lettura è un errore del contatore, non un consumo. */
const LIMIT_W = Object.freeze({ cpu: 400, gpu: 900 });

// #region 01 — Lettura da Windows

const METER_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal' } catch { }
$board = $false
try {
  Add-Type -TypeDefinition @'
${AMD_BOARD_TYPE}
'@
  $board = $true
} catch { }
$clock = [Diagnostics.Stopwatch]::StartNew()
while ($true) {
  $sum = 0; $count = 0
  foreach ($turn in 1..2) {
    if ($board) { try { $watts = [NexusBoard]::Read(); if ($watts -gt 0) { $sum += $watts; $count++ } } catch { $board = $false } }
    Start-Sleep -Milliseconds 3000
  }
  $cpu = Get-CimInstance Win32_PerfRawData_PowerMeterCounter_EnergyMeter -Filter "Name='RAPL_Package0_PKG'"
  $line = @{ ms = $clock.ElapsedMilliseconds; cpu = if ($cpu) { [string]$cpu.Energy } else { $null }; gpu = if ($count) { [math]::Round($sum / $count, 1) } else { $null } } | ConvertTo-Json -Compress
  try { [Console]::Out.WriteLine($line); [Console]::Out.Flush() } catch { exit }
}
`;

function parseReading(line) {
  try {
    const value = JSON.parse(line);
    const ms = Number(value.ms), gpuW = Number(value.gpu);
    if (!Number.isFinite(ms)) return null;
    // Il contatore è in picowattora e può superare i 53 bit: si legge intero.
    return { ms, cpu: /^\d{1,20}$/.test(value.cpu || '') ? BigInt(value.cpu) : null, gpuW: gpuW > 0 && gpuW < LIMIT_W.gpu ? gpuW : null };
  } catch { return null; }
}

// #endregion

// #region 02 — Medie tra una lettura e l'altra

function createEnergyMeter({ spawnImpl = spawn, platform = process.platform, now = Date.now } = {}) {
  let child = null, triedAt = 0, previous = null, buffer = '', latest = null;
  let sums = { cpuWh: 0, cpuMs: 0, gpuWh: 0, gpuMs: 0 };

  function receive(line) {
    const reading = parseReading(line);
    if (!reading) return;
    const last = previous;
    previous = reading;
    const ms = last ? reading.ms - last.ms : 0;
    if (ms <= 0 || ms > STALE_MS) return;
    let cpuW = null;
    if (reading.cpu !== null && last.cpu !== null && reading.cpu > last.cpu) {
      const wh = Number(reading.cpu - last.cpu) / 1e12, watts = wh * 3_600_000 / ms;
      if (watts < LIMIT_W.cpu) { cpuW = watts; sums.cpuWh += wh; sums.cpuMs += ms; }
    }
    if (reading.gpuW) { sums.gpuWh += reading.gpuW * ms / 3_600_000; sums.gpuMs += ms; }
    latest = { at: now(), cpuW, gpuW: reading.gpuW };
  }

  function ensure() {
    if (child || platform !== 'win32' || (triedAt && now() - triedAt < RESTART_MS)) return;
    triedAt = now();
    previous = null; buffer = '';
    let started;
    try {
      started = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(METER_SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { return; }
    child = started;
    started.unref?.();
    started.stdout?.unref?.();
    started.stdout?.setEncoding?.('utf8');
    started.stdout?.on('data', (chunk) => {
      buffer = (buffer + String(chunk)).slice(-4096);
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) { receive(buffer.slice(0, index).trim()); buffer = buffer.slice(index + 1); }
    });
    const closed = () => { if (child === started) child = null; };
    started.once?.('error', closed);
    started.once?.('exit', closed);
  }

  const mean = (wh, ms) => (ms > 0 ? wh * 3_600_000 / ms : null);
  return {
    start: ensure,
    /** Watt medi dall'ultima chiamata; null dove il sensore non ha risposto. */
    take() {
      ensure();
      const value = { cpuW: mean(sums.cpuWh, sums.cpuMs), gpuW: mean(sums.gpuWh, sums.gpuMs) };
      sums = { cpuWh: 0, cpuMs: 0, gpuWh: 0, gpuMs: 0 };
      return value;
    },
    /** Ultima lettura, senza azzerare le medie. */
    peek: () => (latest && now() - latest.at <= STALE_MS ? { cpuW: latest.cpuW, gpuW: latest.gpuW } : null),
    stop() { const current = child; child = null; try { current?.kill?.(); } catch { /* già terminato */ } }
  };
}

// #endregion

module.exports = { createEnergyMeter };
