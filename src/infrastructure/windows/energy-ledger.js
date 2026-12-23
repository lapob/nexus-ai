/**
 * @module infrastructure/windows/energy-ledger
 * @description Quanta corrente usa la postazione e quanto costa, per componente e per uso.
 *
 * Processore e scheda grafica sono misurati (energy-meter); scheda madre, perdite dell'alimentatore, monitor, altri
 * apparecchi e PC spento sono stime dichiarate, con i watt che il proprietario può correggere. Totali per ora e per
 * giorno e orari di accensione: nessun processo, nessun titolo. Le accensioni precedenti al registro arrivano dal
 * registro eventi di Windows. Il prezzo segue il mercato (power-price), un mese alla volta, o resta quello scelto a mano.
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
const PARTS = Object.freeze(['cpu', 'gpu', 'board', 'loss', 'monitors', 'other']);
/** Formato 2: energia per componente e monitor compresi. I totali del formato 1 non sono confrontabili. */
const VERSION = 2;
/** Prezzo in centesimi al kWh e watt che nessun sensore vede: ogni monitor a piena luminosità, altri apparecchi, PC spento. */
const SETTINGS = Object.freeze({
  cents: { initial: 30, min: 5, max: 100 },
  monitorW: { initial: 35, min: 5, max: 150 },
  otherW: { initial: 0, min: 0, max: 500 },
  offW: { initial: 3, min: 0, max: 50 }
});
/** Ryzen 7 9800X3D e RX 9070 XT a riposo (misurati) e al limite; scheda madre, memoria, dischi, ventole e USB; resa dell'alimentatore. */
const MODEL = Object.freeze({ cpuIdle: 35, cpuMax: 130, gpuIdle: 45, gpuMax: 304, board: 35, efficiency: 0.9, monitorBase: 0.4, standby: 0.5 });

// #region 01 — Potenza

const percent = (value) => Math.max(0, Math.min(100, Number(value) || 0)) / 100;
const between = (idle, max, load) => idle + (max - idle) * percent(load);

/** Un monitor consuma una parte fissa e una che segue la luminosità; in attesa resta mezzo watt. */
const displayWatts = ({ on, brightness }, full) => (on === false ? MODEL.standby : full * (MODEL.monitorBase + (1 - MODEL.monitorBase) * percent(brightness ?? 100)));

/** Watt presi dalle prese, componente per componente, e quanti arrivano da un sensore. */
function estimateWatts({ cpu = 0, gpu = 0, cpuPowerW = null, gpuPowerW = null, displays = [], monitorW = 0, otherW = 0 } = {}) {
  const parts = {
    cpu: Number(cpuPowerW) > 0 ? Number(cpuPowerW) : between(MODEL.cpuIdle, MODEL.cpuMax, cpu),
    gpu: Number(gpuPowerW) > 0 ? Number(gpuPowerW) : between(MODEL.gpuIdle, MODEL.gpuMax, gpu),
    board: MODEL.board
  };
  parts.loss = (parts.cpu + parts.gpu + parts.board) * (1 / MODEL.efficiency - 1);
  parts.monitors = displays.reduce((sum, display) => sum + displayWatts(display, monitorW), 0);
  parts.other = otherW;
  return {
    parts,
    watts: PARTS.reduce((sum, key) => sum + parts[key], 0),
    sensed: [['cpu', cpuPowerW], ['gpu', gpuPowerW]].filter(([, value]) => Number(value) > 0).map(([key]) => key)
  };
}

/** L'AI quando sta lavorando; altrimenti la scheda grafica impegnata è un gioco o un programma di grafica. */
function kindOf({ aiBusy, gpu }) { return aiBusy ? 'ai' : Number(gpu) >= 30 ? 'graphics' : 'rest'; }

// #endregion

// #region 02 — Registro

const dayKey = (at) => { const day = new Date(at); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; };
const amount = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const emptyDay = (day) => ({ day, ai: 0, graphics: 0, rest: 0, measured: 0, parts: Object.fromEntries(PARTS.map((key) => [key, 0])), hours: Array(24).fill(0) });
const round = (value) => Math.round(value * 10) / 10;
const validSpan = (span) => Array.isArray(span) && span.length === 2 && span.every((value) => Number.isFinite(value) && value > 0) && span[1] >= span[0];

function cpuTimes() {
  let idle = 0; let total = 0;
  for (const cpu of os.cpus()) { for (const value of Object.values(cpu.times)) total += value; idle += cpu.times.idle; }
  return { idle, total };
}

function createEnergyLedger({ filePath, sensors = () => null, meter = () => null, displays = () => null, price = () => null, aiBusy = () => false, now = Date.now, readCpu = cpuTimes, bootTimeMs = () => now() - os.uptime() * 1000, readPast = null, logger = null, tickMs = TICK_MS }) {
  const setting = (key, value) => (Number.isInteger(value) && value >= SETTINGS[key].min && value <= SETTINGS[key].max ? value : null);
  const settingsFrom = (saved) => Object.fromEntries(Object.keys(SETTINGS).map((key) => [key, setting(key, saved?.[key]) ?? SETTINGS[key].initial]));
  /** Centesimi al kWh del mese: di mercato, o quelli del proprietario per tutti i mesi. */
  const centsFor = (month) => (state.auto && price(month)?.cents) || state.cents;
  let state = { version: VERSION, ...settingsFrom(null), auto: true, screens: 1, since: 0, past: false, spans: [], days: [] };
  let timer = null, lastAt = 0, savedAt = 0, power = null, screens = [], previousCpu = null, held = null;

  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const current = saved.version === VERSION;
      state = {
        version: VERSION,
        ...settingsFrom(saved),
        auto: current ? saved.auto !== false : true,
        screens: Math.min(8, Math.max(1, Math.round(amount(saved.screens)))),
        since: current ? amount(saved.since) : 0,
        past: saved.past === true,
        spans: (Array.isArray(saved.spans) ? saved.spans : []).filter(validSpan),
        days: (current && Array.isArray(saved.days) ? saved.days : []).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry?.day || ''))
          .map((entry) => ({ day: entry.day, ai: amount(entry.ai), graphics: amount(entry.graphics), rest: amount(entry.rest), measured: amount(entry.measured), parts: Object.fromEntries(PARTS.map((key) => [key, amount(entry.parts?.[key])])), hours: Array.from({ length: 24 }, (_, hour) => amount(entry.hours?.[hour])) })).slice(-KEEP_DAYS)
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
    let read = null, seen = null;
    try { read = meter(); } catch { /* sensori assenti: si stima */ }
    try { seen = displays(); } catch { /* ponte chiuso: vale l'ultimo numero di monitor */ }
    if (seen) { screens = seen; if (seen.length) state.screens = seen.length; }
    else screens = Array.from({ length: state.screens }, () => ({ on: null, brightness: null }));
    power = estimateWatts({ cpu, gpu: held?.gpu, cpuPowerW: read?.cpuW || held?.cpuPowerW, gpuPowerW: read?.gpuW || held?.gpuPowerW, displays: screens, monitorW: state.monitorW, otherW: state.otherW });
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
    const hours = elapsed / 3_600_000, around = (power.parts.monitors + power.parts.other) * hours, energy = power.watts * hours;
    // Monitor e altri apparecchi restano accesi comunque: non si attribuiscono all'AI o ai giochi.
    today[kindOf({ aiBusy: working, gpu: held?.gpu })] += energy - around;
    today.rest += around;
    today.hours[new Date(at).getHours()] += energy;
    for (const part of power.sensed) today.measured += power.parts[part] * hours;
    for (const part of PARTS) today.parts[part] += power.parts[part] * hours;
    if (at - savedAt >= SAVE_MS) save();
  }

  function total(days) {
    const sum = emptyDay('');
    for (const entry of days) {
      for (const key of [...KINDS, 'measured']) sum[key] += entry[key];
      for (const part of PARTS) sum.parts[part] += entry.parts[part];
    }
    return { ai: sum.ai, graphics: sum.graphics, rest: sum.rest, parts: sum.parts, measured: sum.measured, wh: KINDS.reduce((value, key) => value + sum[key], 0) };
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

  /** A PC spento restano alimentatore, rete per l'accensione e monitor in attesa. Si conta solo da quando c'è il registro. */
  function offWh(from, to) {
    const start = Math.max(from, state.since || Infinity), end = Math.min(to, now());
    return end > start ? state.offW * Math.max(0, (end - start) / 60_000 - onBetween(start, end).onMin) / 60 : 0;
  }

  /**
   * Un periodo con ciò che è registrato e, per le ore accese prima del registro, il minimo (tutto a riposo) e il massimo
   * (tutto sotto sforzo): il consumo vero sta in mezzo e non si conosce.
   */
  function period(key, days, from, to) {
    const sum = total(days), off = offWh(from, to), wh = sum.wh + off, missMin = onBetween(from, Math.min(to, state.since || to)).onMin;
    const around = { displays: Array.from({ length: state.screens }, () => ({ on: true, brightness: 100 })), monitorW: state.monitorW, otherW: state.otherW };
    const bound = (load) => round(wh + estimateWatts({ ...load, ...around }).watts * missMin / 60);
    return {
      key, cents: centsFor(key.slice(0, 7)), wh: round(wh), ai: round(sum.ai), graphics: round(sum.graphics), rest: round(sum.rest), off: round(off),
      parts: Object.fromEntries(PARTS.map((part) => [part, round(sum.parts[part])])), measuredPercent: wh > 0 ? Math.round(sum.measured / wh * 100) : 0,
      ...onBetween(from, to), missMin, lowWh: bound({}), highWh: bound({ cpu: 100, gpu: 100 })
    };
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
    /** Prezzo e watt scelti dal proprietario: tutti validi o nessuno. */
    configure(values) {
      const { auto, ...watts } = values || {}, entries = Object.entries(watts), choice = typeof auto === 'boolean';
      if ((!entries.length && !choice) || (auto !== undefined && !choice) || entries.some(([key, value]) => !Object.hasOwn(SETTINGS, key) || setting(key, value) === null)) throw Object.assign(new Error('Valore non valido.'), { status: 400 });
      Object.assign(state, watts);
      // Un prezzo scritto a mano, per esempio quello fisso del contratto, vince sul mercato.
      if (choice) state.auto = auto; else if (Object.hasOwn(watts, 'cents')) state.auto = false;
      save();
    },
    summary() {
      return {
        available: true, watts: Math.round(power?.watts || 0), sensed: power?.sensed || [], since: state.since,
        parts: Object.fromEntries(PARTS.map((part) => [part, round(power?.parts[part] || 0)])),
        displays: { total: screens.length, on: screens.filter((display) => display.on !== false).length, brightness: screens.find((display) => display.on !== false && display.brightness !== null)?.brightness ?? null },
        ...settingsFrom(state), cents: centsFor(dayKey(now()).slice(0, 7)), auto: state.auto, tariff: price(dayKey(now()).slice(0, 7)), limits: SETTINGS,
        today: dayRow(0),
        month: monthRow(0)
      };
    },
    /** Mesi con almeno un'accensione: quelli di cui serve il prezzo. */
    months: () => [...new Set(state.spans.flatMap((span) => span.map((at) => dayKey(at).slice(0, 7))))].sort().slice(-13),
    /** Il minimo per la Panoramica, a ogni secondo di telemetria. */
    brief() {
      const today = dayRow(0);
      return { watts: Math.round(power?.watts || 0), cents: today.cents, todayWh: today.wh, partial: today.missMin > 0, lowWh: today.lowWh, highWh: today.highWh };
    },
    /** Oggi ora per ora, i giorni e i mesi conservati. */
    history({ days = 31 } = {}) {
      const today = state.days.find((entry) => entry.day === dayKey(now()));
      const start = new Date(midnight());
      const hours = Array.from({ length: 24 }, (_, hour) => {
        const at = (value) => new Date(start.getFullYear(), start.getMonth(), start.getDate(), value).getTime();
        return { key: String(hour).padStart(2, '0'), wh: round((today?.hours[hour] || 0) + offWh(at(hour), at(hour + 1))), ...onBetween(at(hour), at(hour + 1)) };
      });
      const list = (count, row) => known(Array.from({ length: count }, (_, index) => row(index - count + 1)));
      return { available: true, ...settingsFrom(state), cents: centsFor(dayKey(now()).slice(0, 7)), auto: state.auto, since: state.since, hours, days: list(Math.min(days, KEEP_DAYS), dayRow), months: list(13, monthRow) };
    }
  };
}

// #endregion

module.exports = { createEnergyLedger, estimateWatts, kindOf };
