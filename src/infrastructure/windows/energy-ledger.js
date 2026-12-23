/**
 * @module infrastructure/windows/energy-ledger
 * @description Quanta corrente usa il PC e quanto costa: AI, giochi e grafica, tutto il resto.
 *
 * Con HWiNFO aperto i watt di processore e scheda grafica sono misurati; altrimenti si stimano dal carico e il
 * risultato lo dichiara. Lo schermo resta sempre fuori. Totali per ora e per giorno e orari di accensione: nessun
 * processo, nessun titolo. Le accensioni precedenti al registro arrivano dal registro eventi di Windows.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TICK_MS = 15_000;
const SAVE_MS = 5 * 60_000;
/** Tredici mesi: ogni bolletta si confronta con la stessa dell'anno prima. */
const KEEP_DAYS = 400;
const SAME_BOOT_MS = 2 * 60_000;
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
const emptyDay = (day) => ({ day, ai: 0, graphics: 0, rest: 0, measured: 0, hours: Array(24).fill(0) });
const round = (value) => Math.round(value * 10) / 10;
const validSpan = (span) => Array.isArray(span) && span.length === 2 && span.every((value) => Number.isFinite(value) && value > 0) && span[1] >= span[0];

function cpuTimes() {
  let idle = 0; let total = 0;
  for (const cpu of os.cpus()) { for (const value of Object.values(cpu.times)) total += value; idle += cpu.times.idle; }
  return { idle, total };
}

function createEnergyLedger({ filePath, sensors = () => null, aiBusy = () => false, now = Date.now, readCpu = cpuTimes, bootTimeMs = () => now() - os.uptime() * 1000, readPast = null, logger = null, tickMs = TICK_MS }) {
  let state = { cents: PRICE.initial, since: 0, past: false, spans: [], days: [] };
  let timer = null, lastAt = 0, savedAt = 0, watts = 0, measured = false, previousCpu = null, held = null;

  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const cents = Number(saved.cents);
      state = {
        cents: Number.isInteger(cents) && cents >= PRICE.min && cents <= PRICE.max ? cents : PRICE.initial,
        since: amount(saved.since),
        past: saved.past === true,
        spans: (Array.isArray(saved.spans) ? saved.spans : []).filter(validSpan),
        days: (Array.isArray(saved.days) ? saved.days : []).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry?.day || ''))
          .map((entry) => ({ day: entry.day, ai: amount(entry.ai), graphics: amount(entry.graphics), rest: amount(entry.rest), measured: amount(entry.measured), hours: Array.from({ length: 24 }, (_, hour) => amount(entry.hours?.[hour])) })).slice(-KEEP_DAYS)
      };
    } catch { /* primo avvio */ }
  }

  function save() {
    const temporary = `${filePath}.${process.pid}.tmp`;
    try { fs.mkdirSync(path.dirname(filePath), { recursive: true }); fs.writeFileSync(temporary, JSON.stringify(state)); fs.renameSync(temporary, filePath); savedAt = now(); }
    catch (error) { logger?.warn?.('Registro della corrente non salvato.', { error: error?.message }); }
  }

  /** Riavvii del server nella stessa accensione non interrompono l'intervallo. */
  function resume(at) {
    const boot = Math.min(at, Math.round(Number(bootTimeMs()) || at));
    const last = state.spans.at(-1);
    if (last && last[1] >= boot - SAME_BOOT_MS) last[1] = Math.max(last[1], at);
    else state.spans.push([boot, at]);
    state.spans = state.spans.filter((span) => span[1] > at - KEEP_DAYS * 86_400_000);
  }

  async function importPast() {
    if (state.past || !readPast) return;
    try {
      const first = state.spans[0]?.[0] || now();
      const older = (await readPast()).filter(validSpan).filter((span) => span[1] < first - SAME_BOOT_MS);
      state.spans = [...older.sort((a, b) => a[0] - b[0]), ...state.spans];
      state.past = true;
      save();
    } catch (error) { logger?.warn?.('Accensioni precedenti non lette.', { error: error?.message }); }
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
    if (elapsed <= 0) return;
    if (elapsed > tickMs * 3) { state.spans.push([at, at]); return; }
    state.spans.at(-1)[1] = at;
    const key = dayKey(at);
    let today = state.days.at(-1);
    if (today?.day !== key) { today = emptyDay(key); state.days = [...state.days, today].slice(-KEEP_DAYS); }
    if (!state.since) state.since = at;
    const energy = power.watts * elapsed / 3_600_000;
    today[kindOf({ aiBusy: working, gpu: held?.gpu })] += energy;
    today.hours[new Date(at).getHours()] += energy;
    if (power.measured) today.measured += energy;
    if (at - savedAt >= SAVE_MS) save();
  }

  function total(days) {
    const sum = emptyDay('');
    for (const entry of days) for (const key of [...KINDS, 'measured']) sum[key] += entry[key];
    const all = KINDS.reduce((value, key) => value + sum[key], 0);
    return { wh: round(all), ai: round(sum.ai), graphics: round(sum.graphics), rest: round(sum.rest), measured: all > 0 && sum.measured / all >= 0.9 };
  }

  /** Minuti di accensione tra due istanti, con il primo e l'ultimo momento. */
  function onBetween(from, to) {
    let ms = 0, first = 0, last = 0;
    for (const [start, end] of state.spans) {
      const a = Math.max(start, from), b = Math.min(end, to);
      if (b <= a) continue;
      ms += b - a;
      first ||= a;
      last = b;
    }
    return { onMin: Math.round(ms / 60_000), from: first, to: last };
  }

  /**
   * Un periodo con ciò che è registrato e, per le ore accese prima del registro, il minimo (tutto a riposo) e il massimo
   * (tutto sotto sforzo): il consumo vero sta in mezzo e non si conosce.
   */
  function period(key, days, from, to) {
    const recorded = total(days), missMin = onBetween(from, Math.min(to, state.since || to)).onMin;
    const wh = (load) => round(recorded.wh + estimateWatts(load).watts * missMin / 60);
    return { key, ...recorded, ...onBetween(from, to), missMin, lowWh: wh({}), highWh: wh({ cpu: 100, gpu: 100 }) };
  }

  const midnight = (offset = 0) => { const day = new Date(now()); return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset).getTime(); };
  const monthStart = (offset = 0) => { const day = new Date(now()); return new Date(day.getFullYear(), day.getMonth() + offset, 1).getTime(); };

  function dayRow(offset) {
    const start = midnight(offset), key = dayKey(start);
    return period(key, state.days.filter((entry) => entry.day === key), start, midnight(offset + 1));
  }

  function monthRow(offset) {
    const start = monthStart(offset), key = dayKey(start).slice(0, 7);
    return period(key, state.days.filter((entry) => entry.day.slice(0, 7) === key), start, monthStart(offset + 1));
  }

  /** Dal più vecchio al più recente, senza i periodi di cui non si sa nulla. */
  const known = (rows) => { const first = rows.findIndex((row) => row.wh > 0 || row.onMin > 0); return first < 0 ? [] : rows.slice(first); };

  return {
    start() {
      if (timer) return;
      load();
      previousCpu = readCpu();
      lastAt = savedAt = now();
      resume(lastAt);
      void importPast();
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
      return {
        available: true, watts, measured, cents: state.cents, minCents: PRICE.min, maxCents: PRICE.max, since: state.since,
        today: dayRow(0),
        month: monthRow(0)
      };
    },
    /** Oggi ora per ora, i giorni e i mesi conservati. */
    history({ days = 31 } = {}) {
      const today = state.days.find((entry) => entry.day === dayKey(now()));
      const start = new Date(midnight());
      const hours = Array.from({ length: 24 }, (_, hour) => {
        const at = (value) => new Date(start.getFullYear(), start.getMonth(), start.getDate(), value).getTime();
        return { key: String(hour).padStart(2, '0'), wh: round(today?.hours[hour] || 0), ...onBetween(at(hour), at(hour + 1)) };
      });
      const list = (count, row) => known(Array.from({ length: count }, (_, index) => row(index - count + 1)));
      return { available: true, cents: state.cents, since: state.since, hours, days: list(Math.min(days, KEEP_DAYS), dayRow), months: list(13, monthRow) };
    }
  };
}

// #endregion

module.exports = { createEnergyLedger, estimateWatts, kindOf };
