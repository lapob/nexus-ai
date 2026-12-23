/**
 * @module infrastructure/windows/energy-ledger
 * @description Quanta corrente usa il PC e quanto costa: AI, giochi e grafica, tutto il resto.
 *
 * Con HWiNFO aperto i watt di processore e scheda grafica sono misurati; altrimenti si stimano dal carico e il
 * risultato lo dichiara. Lo schermo resta sempre fuori. Un totale per giorno: nessun processo, nessun titolo.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TICK_MS = 15_000;
const SAVE_MS = 5 * 60_000;
const KEEP_DAYS = 62;
/** A riposo i sensori si leggono ogni cinque minuti: l'ultimo valore vale fino alla lettura dopo. */
const HOLD_MS = 6 * 60_000;
const KINDS = Object.freeze(['ai', 'graphics', 'rest']);
const PRICE = Object.freeze({ initial: 30, min: 5, max: 100 });
/** Limiti di Ryzen 7 9800X3D e RX 9070 XT; scheda madre, memoria, dischi e ventole; resa dell'alimentatore. */
const MODEL = Object.freeze({ cpuIdle: 25, cpuMax: 130, gpuIdle: 15, gpuMax: 304, board: 35, efficiency: 0.9 });

// #region 01 — Potenza

const percent = (value) => Math.max(0, Math.min(100, Number(value) || 0)) / 100;
const between = (idle, max, load) => idle + (max - idle) * percent(load);

/** Watt presi dalla presa e se le due voci più grandi sono misurate. */
function estimateWatts({ cpu = 0, gpu = 0, cpuPowerW = null, gpuPowerW = null } = {}) {
  const measured = Number(cpuPowerW) > 0 && Number(gpuPowerW) > 0;
  const cpuW = Number(cpuPowerW) > 0 ? Number(cpuPowerW) : between(MODEL.cpuIdle, MODEL.cpuMax, cpu);
  const gpuW = Number(gpuPowerW) > 0 ? Number(gpuPowerW) : between(MODEL.gpuIdle, MODEL.gpuMax, gpu);
  return { watts: (cpuW + gpuW + MODEL.board) / MODEL.efficiency, measured };
}

/** L'AI quando sta lavorando; altrimenti la scheda grafica impegnata è un gioco o un programma di grafica. */
function kindOf({ aiBusy, gpu }) { return aiBusy ? 'ai' : Number(gpu) >= 30 ? 'graphics' : 'rest'; }

// #endregion

// #region 02 — Registro

const dayKey = (at) => { const day = new Date(at); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; };
const amount = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const emptyDay = (day) => ({ day, ai: 0, graphics: 0, rest: 0, measured: 0 });

function cpuTimes() {
  let idle = 0; let total = 0;
  for (const cpu of os.cpus()) { for (const value of Object.values(cpu.times)) total += value; idle += cpu.times.idle; }
  return { idle, total };
}

function createEnergyLedger({ filePath, sensors = () => null, aiBusy = () => false, now = Date.now, readCpu = cpuTimes, logger = null, tickMs = TICK_MS }) {
  let state = { cents: PRICE.initial, since: 0, days: [] };
  let timer = null, lastAt = 0, savedAt = 0, watts = 0, measured = false, previousCpu = null, held = null;

  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const cents = Number(saved.cents);
      state = {
        cents: Number.isInteger(cents) && cents >= PRICE.min && cents <= PRICE.max ? cents : PRICE.initial,
        since: amount(saved.since),
        days: (Array.isArray(saved.days) ? saved.days : []).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry?.day || ''))
          .map((entry) => ({ day: entry.day, ai: amount(entry.ai), graphics: amount(entry.graphics), rest: amount(entry.rest), measured: amount(entry.measured) })).slice(-KEEP_DAYS)
      };
    } catch { /* primo avvio */ }
  }

  function save() {
    const temporary = `${filePath}.${process.pid}.tmp`;
    try { fs.mkdirSync(path.dirname(filePath), { recursive: true }); fs.writeFileSync(temporary, JSON.stringify(state)); fs.renameSync(temporary, filePath); savedAt = now(); }
    catch (error) { logger?.warn?.('Registro della corrente non salvato.', { error: error?.message }); }
  }

  function tick() {
    const at = now();
    const times = readCpu();
    const span = previousCpu ? times.total - previousCpu.total : 0;
    const cpu = span > 0 ? (1 - (times.idle - previousCpu.idle) / span) * 100 : 0;
    previousCpu = times;
    let working = false;
    try { working = aiBusy() === true; } catch { /* stato ignoto: non è l'AI */ }
    let live = null;
    try { live = sensors(working || cpu >= 15 || Number(held?.gpu) >= 20); } catch { live = null; }
    if (live) held = { at, gpu: amount(live.gpuPercent), cpuPowerW: live.cpuPowerW, gpuPowerW: live.gpuPowerW };
    else if (held && at - held.at > HOLD_MS) held = null;
    const power = estimateWatts({ cpu, ...held });
    watts = Math.round(power.watts);
    measured = power.measured;
    // Dopo una sospensione o un blocco il tempo perso non si conta: il PC non stava consumando.
    const elapsed = lastAt ? at - lastAt : 0;
    lastAt = at;
    if (elapsed <= 0 || elapsed > tickMs * 3) return;
    const key = dayKey(at);
    let today = state.days.at(-1);
    if (today?.day !== key) { today = emptyDay(key); state.days = [...state.days, today].slice(-KEEP_DAYS); }
    if (!state.since) state.since = at;
    const energy = power.watts * elapsed / 3_600_000;
    today[kindOf({ aiBusy: working, gpu: held?.gpu })] += energy;
    if (power.measured) today.measured += energy;
    if (at - savedAt >= SAVE_MS) save();
  }

  function total(days) {
    const sum = emptyDay('');
    for (const entry of days) for (const key of [...KINDS, 'measured']) sum[key] += entry[key];
    const all = KINDS.reduce((value, key) => value + sum[key], 0);
    const round = (value) => Math.round(value * 10) / 10;
    return { wh: round(all), ai: round(sum.ai), graphics: round(sum.graphics), rest: round(sum.rest), measured: all > 0 && sum.measured / all >= 0.9 };
  }

  return {
    start() {
      if (timer) return;
      load();
      previousCpu = readCpu();
      lastAt = savedAt = now();
      timer = setInterval(tick, tickMs);
      timer.unref?.();
    },
    stop() { if (!timer) return; clearInterval(timer); timer = null; save(); },
    tick,
    setPrice(cents) {
      if (!Number.isInteger(cents) || cents < PRICE.min || cents > PRICE.max) throw Object.assign(new Error('Prezzo non valido.'), { status: 400 });
      state.cents = cents;
      save();
    },
    summary() {
      const key = dayKey(now());
      return {
        available: true, watts, measured, cents: state.cents, minCents: PRICE.min, maxCents: PRICE.max, since: state.since,
        today: total(state.days.filter((entry) => entry.day === key)),
        month: total(state.days.filter((entry) => entry.day.slice(0, 7) === key.slice(0, 7)))
      };
    }
  };
}

// #endregion

module.exports = { createEnergyLedger, estimateWatts, kindOf };
