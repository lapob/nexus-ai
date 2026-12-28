/**
 * @module remote/load-watch
 * @description Sorveglia processore, GPU e RAM del server. Se uno dei tre resta oltre la soglia
 * (90%) per cinque minuti di fila, pubblica per NexusNXS Control l'evento opaco
 * "high-load" e ricorda il processo più pesante, che Control mostra in Sistema.
 * La notifica non porta nomi di processi: solo il tipo di evento. Al massimo un avviso
 * all'ora per risorsa; il carico deve scendere sotto l'85% prima di poter riavvisare.
 */

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const DEFAULTS = Object.freeze({
  sampleMs: 60 * 1000,
  firstSampleMs: 2 * 60 * 1000,
  thresholdPercent: 90,
  resetPercent: 85,
  sustainMs: 5 * 60 * 1000,
  cooldownMs: 60 * 60 * 1000,
  alertTtlMs: 30 * 60 * 1000
});
const METRICS = Object.freeze(['gpu', 'memory', 'cpu']);
const LABELS = Object.freeze({ gpu: 'GPU', memory: 'RAM', cpu: 'CPU' });

// #region 01 — Misure e processi più pesanti
function metricPercent(snapshot, metric) {
  const value = metric === 'memory' ? snapshot?.memory?.percent : metric === 'cpu' ? snapshot?.cpu?.percent : snapshot?.activity?.gpuPercent;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : null;
}

function cleanProcessName(value) {
  return String(value || '').replace(/[^\p{L}\p{N} ._()+-]/gu, '').trim().slice(0, 60);
}

/** Processo con più memoria residente, dal provider di processi del gateway. */
async function topMemoryProcess(listProcesses) {
  const processes = await listProcesses();
  const top = (Array.isArray(processes) ? processes : [])
    .filter((item) => item && Number(item.memoryBytes) > 0)
    .sort((left, right) => Number(right.memoryBytes) - Number(left.memoryBytes))[0];
  return top ? cleanProcessName(top.name) : '';
}

/** Processo con più utilizzo dei motori GPU, dai contatori di prestazioni di Windows. */
async function topGpuProcess({ platform = process.platform, run = execFileAsync } = {}) {
  if (platform !== 'win32') return '';
  const script = "$s=@{};Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue|ForEach-Object{if($_.Name -match '^pid_(\\d+)_'){$s[$Matches[1]]+=[double]$_.UtilizationPercentage}};$t=$s.GetEnumerator()|Sort-Object Value -Descending|Select-Object -First 1;if($t -and $t.Value -gt 0){(Get-Process -Id ([int]$t.Key) -ErrorAction SilentlyContinue).ProcessName}";
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024 });
  return cleanProcessName(String(stdout || '').split(/\r?\n/)[0]);
}

// #endregion

// #region 02 — Valutazione e sorveglianza
/**
 * Valuta un campione. `memory` conserva per risorsa l'inizio del superamento e l'ultimo avviso.
 * Restituisce la risorsa da segnalare, oppure null.
 */
function evaluateLoad({ snapshot, now, memory, options = DEFAULTS }) {
  let fired = null;
  for (const metric of METRICS) {
    const state = memory[metric] || (memory[metric] = { since: null, armed: true, lastAlertAt: null });
    const percent = metricPercent(snapshot, metric);
    if (percent === null) { state.since = null; continue; }
    if (percent < options.resetPercent) { state.since = null; state.armed = true; continue; }
    if (percent < options.thresholdPercent) { state.since = null; continue; }
    if (state.since === null) state.since = now;
    const sustained = now - state.since >= options.sustainMs;
    const rested = state.lastAlertAt === null || now - state.lastAlertAt >= options.cooldownMs;
    if (!fired && sustained && state.armed && rested) {
      state.armed = false;
      state.lastAlertAt = now;
      fired = { metric, percent, sinceMs: now - state.since };
    }
  }
  return fired;
}

/** Avvia la sorveglianza; restituisce { stop, current } dove current() è l'ultimo avviso ancora valido. */
function startLoadWatch({
  snapshot, hub, logger, listProcesses = async () => [], gpuProcess = topGpuProcess, onAlert = null,
  now = () => Date.now(), options = {},
  setTimer = (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clearTimer = (timer) => clearTimeout(timer)
} = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (typeof snapshot !== 'function') return { stop: () => {}, current: () => null, sample: async () => null };
  const memory = {};
  let alert = null;
  let timer = null;
  let stopped = false;

  const sample = async () => {
    let value;
    try { value = await snapshot(); } catch { return null; }
    const at = now();
    // Carico rientrato: l'avviso non vale più, anche se è recente. Senza misura resta com'è.
    const reading = alert && metricPercent(value, alert.metric);
    if (Number.isFinite(reading) && reading < settings.resetPercent) alert = null;
    const fired = evaluateLoad({ snapshot: value, now: at, memory, options: settings });
    if (!fired) return null;
    let processName = '';
    try { processName = fired.metric === 'gpu' ? await gpuProcess() : fired.metric === 'cpu' ? cleanProcessName(value?.activity?.programs?.cpu?.[0]?.name) : await topMemoryProcess(listProcesses); } catch { processName = ''; }
    alert = Object.freeze({
      metric: fired.metric, label: LABELS[fired.metric], percent: fired.percent,
      minutes: Math.max(1, Math.round(fired.sinceMs / 60_000)), process: processName, at
    });
    logger?.warn?.(`${alert.label} al ${alert.percent}% da ${alert.minutes} minuti sul server.`, { metric: alert.metric, process: processName || null });
    hub?.publish?.('high-load', { reference: `high-load:${fired.metric}:${at}` });
    // Reazione del server (es. modalità gioco automatica): un errore qui non ferma la sorveglianza.
    try { onAlert?.(alert); } catch { /* reazione facoltativa */ }
    return alert;
  };

  const run = async () => {
    if (stopped) return;
    await sample();
    if (!stopped) timer = setTimer(run, settings.sampleMs);
  };
  timer = setTimer(run, settings.firstSampleMs);

  return {
    stop: () => { stopped = true; if (timer) clearTimer(timer); },
    current: () => (alert && now() - alert.at < settings.alertTtlMs ? alert : null),
    sample
  };
}

// #endregion

module.exports = { startLoadWatch, evaluateLoad, topMemoryProcess, topGpuProcess, DEFAULTS };
