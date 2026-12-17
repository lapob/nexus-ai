/**
 * @module remote/busy-host
 * @description Profilo "PC occupato": riconosce quando un programma esterno (rendering, giochi,
 * compilazioni) tiene la CPU satura per un minuto. Finché dura, i lavori in background di
 * NexusNXS (voce, indicizzazione, snapshot) aspettano invece di contendersi la CPU, e Control
 * lo mostra. La chat resta sempre disponibile. Il nome del processo resta nello scope console.
 */

const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const DEFAULTS = Object.freeze({
  sampleMs: 5_000,
  enterPercent: 90,
  exitPercent: 70,
  enterMs: 60_000,
  exitMs: 60_000
});
// I processi di NexusNXS non rendono "occupato" il PC: sono il carico che il profilo protegge.
const OWN_PROCESS = /^(ollama|ollama_llama_server|llama-server|nexusnxs.*|electron|grype)$/i;

// #region 01 — Misure: CPU totale e processo più pesante

function cpuTimes(cpus = os.cpus()) {
  let idle = 0, total = 0;
  for (const cpu of cpus || []) {
    const times = cpu?.times || {};
    for (const value of Object.values(times)) total += Number(value) || 0;
    idle += Number(times.idle) || 0;
  }
  return { idle, total };
}

/** Percentuale di CPU occupata fra due letture cumulative di os.cpus(). */
function busyPercent(previous, current) {
  const total = current.total - previous.total;
  if (!(total > 0)) return null;
  return Math.max(0, Math.min(100, Math.round(100 * (1 - (current.idle - previous.idle) / total))));
}

function cleanProcessName(value) {
  return String(value || '').replace(/[^\p{L}\p{N} ._()+-]/gu, '').trim().replace(/\.exe$/i, '').slice(0, 60);
}

/** Processo con più CPU in questo momento, dai contatori di Windows; vuoto altrove o se non leggibile. */
async function topCpuProcess({ platform = process.platform, run = execFileAsync } = {}) {
  if (platform !== 'win32') return '';
  const script = "$s=(Get-Counter '\\Process(*)\\% Processor Time' -ErrorAction SilentlyContinue).CounterSamples|Where-Object{$_.InstanceName -notin @('_total','idle')}|Sort-Object CookedValue -Descending|Select-Object -First 1;if($s){$s.InstanceName -replace '#\\d+$',''}";
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 });
  return cleanProcessName(String(stdout || '').split(/\r?\n/)[0]);
}

// #endregion

// #region 02 — Isteresi e sorveglianza

/**
 * Valuta un campione con isteresi: si entra oltre `enterPercent` per `enterMs`, si esce sotto
 * `exitPercent` per `exitMs`. Restituisce 'enter', 'exit' oppure null.
 */
function evaluateBusy(state, percent, now, options = DEFAULTS) {
  if (percent === null) return null;
  if (!state.busy) {
    if (percent < options.enterPercent) { state.aboveSince = null; return null; }
    if (state.aboveSince === null) state.aboveSince = now;
    return now - state.aboveSince >= options.enterMs ? 'enter' : null;
  }
  if (percent >= options.exitPercent) { state.belowSince = null; return null; }
  if (state.belowSince === null) state.belowSince = now;
  return now - state.belowSince >= options.exitMs ? 'exit' : null;
}

function startBusyHost({
  logger, topProcess = topCpuProcess, readCpu = () => cpuTimes(), now = () => Date.now(), options = {},
  setTimer = (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clearTimer = (timer) => clearTimeout(timer)
} = {}) {
  const settings = { ...DEFAULTS, ...options };
  const state = { busy: null, aboveSince: null, belowSince: null };
  let previous = readCpu();
  let timer = null, stopped = false, checking = false;

  const sample = async () => {
    const current = readCpu();
    const percent = busyPercent(previous, current);
    previous = current;
    const at = now();
    const change = evaluateBusy(state, percent, at, settings);
    if (change === 'exit') {
      logger?.info?.('PC di nuovo libero: i lavori in background riprendono.', { minutes: Math.max(1, Math.round((at - state.busy.since) / 60_000)) });
      state.busy = null; state.belowSince = null;
    } else if (change === 'enter' && !checking) {
      checking = true;
      let name = '';
      try { name = await topProcess(); } catch { name = ''; }
      checking = false;
      if (stopped) return state.busy;
      // Se a saturare la CPU è NexusNXS stesso, non è un PC occupato da altri: si ricontrolla più avanti.
      if (name && OWN_PROCESS.test(name)) { state.aboveSince = now(); return null; }
      state.busy = Object.freeze({ since: state.aboveSince, percent, process: name });
      state.aboveSince = null;
      logger?.info?.('PC occupato da un altro programma: i lavori in background aspettano.', { percent, process: name || null });
    }
    return state.busy;
  };

  const loop = async () => {
    if (stopped) return;
    try { await sample(); } catch { /* una lettura persa non ferma la sorveglianza */ }
    if (!stopped) timer = setTimer(loop, settings.sampleMs);
  };
  timer = setTimer(loop, settings.sampleMs);

  return {
    stop: () => { stopped = true; if (timer) clearTimer(timer); },
    isBusy: () => Boolean(state.busy),
    /** Per Control (scope console): da quando, quanto e quale programma. */
    current: () => (state.busy ? { since: state.busy.since, percent: state.busy.percent, process: state.busy.process } : null),
    sample
  };
}

// #endregion

module.exports = { startBusyHost, evaluateBusy, busyPercent, cpuTimes, topCpuProcess, DEFAULTS, OWN_PROCESS };
