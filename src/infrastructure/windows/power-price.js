/**
 * @module infrastructure/windows/power-price
 * @description Prezzo della corrente di casa, aggiornato da solo: borsa elettrica italiana più le voci della bolletta.
 *
 * - Borsa: media del mese dei prezzi del giorno prima, zona Nord (energy-charts.info, dati SMARD.de, CC BY 4.0).
 *   Se non risponde si legge la stessa serie direttamente da SMARD.de, un file per settimana.
 * - Trasporto e oneri: tabella trimestrale ufficiale di ARERA (famiglia da 2.000 kWh l'anno, 3 kW).
 * Come in un contratto indicizzato, un mese chiuso conserva la sua media: il prezzo di oggi non riscrive i mesi passati.
 * Senza rete vale l'ultimo dato noto. Le richieste contengono solo zona e date: nessun dato del proprietario.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MARKET_URL = 'https://api.energy-charts.info/price';
/** Prezzo del giorno prima, Italia Nord: stessa media di energy-charts (verificato su novembre 2026). */
const SMARD_URL = 'https://www.smard.de/app/chart_data/255/DE';
const WEEK_MS = 7 * 86_400_000;
const MAX_WEEKS = 60;
const ARERA_URL = 'https://www.arera.it/fileadmin/allegati/dati/ele/eep35new.xlsx';
const MARKET_MS = 6 * 3_600_000;
const ARERA_MS = 7 * 86_400_000;
const STEP_MS = 10 * 60_000;
/** Con la fonte ferma si riprova sempre più di rado, fino a questo intervallo. */
const RETRY_MAX_MS = 3 * 3_600_000;
const MAX_BYTES = 4 * 1024 * 1024;

/** Centesimi al kWh. Perdite di rete e vendita da ARERA; dispacciamento e capacità dalle offerte indicizzate del 2026. */
const BILL = Object.freeze({ losses: 1.1, services: 2.4, retail: 2.11, excise: 0.255, vat: 1.1 });
/** Quarto trimestre 2026, dal comunicato ARERA del 29 settembre: la tabella ufficiale arriva con qualche mese di ritardo. */
const KNOWN_QUARTERS = Object.freeze({ '2026-4': Object.freeze({ energy: 29.75, network: 6.18, charges: 3.32, taxes: 4.18 }) });

// #region 01 — Tabella ARERA

/** Un file dentro un archivio xlsx, dall'indice in coda. */
function zipEntry(archive, name) {
  let end = archive.length - 22;
  while (end >= 0 && archive.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) return null;
  let at = archive.readUInt32LE(end + 16);
  for (let left = archive.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (archive.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLength = archive.readUInt16LE(at + 28);
    if (archive.toString('utf8', at + 46, at + 46 + nameLength) === name) {
      const start = archive.readUInt32LE(at + 42), size = archive.readUInt32LE(at + 20);
      const body = start + 30 + archive.readUInt16LE(start + 26) + archive.readUInt16LE(start + 28);
      const data = archive.subarray(body, body + size);
      return (archive.readUInt16LE(at + 10) === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: MAX_BYTES })).toString('utf8');
    }
    at += 46 + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  return null;
}

const ROMAN = Object.freeze({ I: 1, II: 2, III: 3, IV: 4 });

/** Righe «IV 2026 | energia | trasporto | oneri | imposte»: si accettano solo valori plausibili. */
function parseArera(archive) {
  const texts = [...(zipEntry(archive, 'xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((item) => item[1].replace(/<[^>]+>/g, ''));
  const quarters = {};
  for (const [, row] of (zipEntry(archive, 'xl/worksheets/sheet2.xml') || '').matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {};
    for (const [, column, attributes, value] of row.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>[\s\S]*?<v>([^<]*)<\/v>/g)) cells[column] = /t="s"/.test(attributes) ? texts[Number(value)] : Number(value);
    const label = /^(I{1,3}|IV)\s+(\d{4})$/.exec(String(cells.A || '').trim());
    const values = [cells.B, cells.C, cells.D, cells.E];
    if (!label || values.some((value) => !(value > 0 && value < 200))) continue;
    quarters[`${label[2]}-${ROMAN[label[1]]}`] = { energy: values[0], network: values[1], charges: values[2], taxes: values[3] };
  }
  return quarters;
}

// #endregion

// #region 02 — Dal prezzo di borsa a quello di casa

const cent = (value) => Math.round(value * 10) / 10;
const quarterOf = (month) => { const [year, number] = month.split('-').map(Number); return `${year}-${Math.ceil(number / 3)}`; };

/** Prezzo finale con IVA, in centesimi al kWh. */
function homePrice(market, { network, charges }) {
  return cent((market * BILL.losses + BILL.services + BILL.retail + network + charges + BILL.excise) * BILL.vat);
}

const monthOf = (at) => { const date = new Date(at); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; };

/** Media di ogni mese, da euro al MWh a centesimi al kWh; i mesi con troppo pochi dati si saltano. */
function marketAverages(body) {
  const months = {};
  if (body?.unit !== 'EUR / MWh' || !Array.isArray(body.price) || !Array.isArray(body.unix_seconds)) return months;
  body.price.forEach((value, index) => {
    if (typeof value !== 'number' || Math.abs(value) >= 5_000 || !Number.isFinite(body.unix_seconds[index])) return;
    (months[monthOf(body.unix_seconds[index] * 1_000)] ||= []).push(value);
  });
  return Object.fromEntries(Object.entries(months).filter(([, values]) => values.length >= 23).map(([month, values]) => [month, values.reduce((sum, value) => sum + value, 0) / values.length / 10]));
}

// #endregion

// #region 03 — Aggiornamento

function createPowerPrice({ filePath, months = () => [], fetchImpl = globalThis.fetch, now = Date.now, logger = null }) {
  let state = { months: {}, quarters: {}, areraAt: 0 }, timer = null, first = null, running = null, failures = 0, retryAt = 0;

  const monthKey = (at = now()) => monthOf(at);
  const nextMonth = (month) => { const [year, number] = month.split('-').map(Number); return new Date(year, number, 1).getTime(); };

  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      state = {
        months: Object.fromEntries(Object.entries(saved.months || {}).filter(([key, value]) => /^\d{4}-\d{2}$/.test(key) && Number.isFinite(value?.market) && Number.isFinite(value?.at))),
        quarters: Object.fromEntries(Object.entries(saved.quarters || {}).filter(([key, value]) => /^\d{4}-[1-4]$/.test(key) && ['energy', 'network', 'charges', 'taxes'].every((name) => value?.[name] > 0))),
        areraAt: Number(saved.areraAt) || 0
      };
    } catch { /* primo avvio */ }
  }

  function save() {
    const temporary = `${filePath}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(state));
    fs.renameSync(temporary, filePath);
  }

  async function download(url) {
    const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'generic-client' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > MAX_BYTES) throw new Error('Risposta troppo grande.');
    return body;
  }

  /** I mesi richiesti dalla fonte di riserva, nella stessa forma di quella principale. */
  async function smardPrices(wanted) {
    const from = new Date(Number(wanted[0].slice(0, 4)), Number(wanted[0].slice(5)) - 1, 1).getTime();
    const index = JSON.parse(await download(`${SMARD_URL}/index_hour.json`)).timestamps;
    const weeks = (Array.isArray(index) ? index : []).filter((at) => Number.isSafeInteger(at) && at > from - WEEK_MS && at <= now()).slice(-MAX_WEEKS);
    const body = { unit: 'EUR / MWh', unix_seconds: [], price: [] };
    for (const week of weeks) {
      const { series } = JSON.parse(await download(`${SMARD_URL}/255_DE_hour_${week}.json`));
      for (const entry of Array.isArray(series) ? series : []) {
        if (!Array.isArray(entry) || typeof entry[1] !== 'number' || entry[0] < from) continue;
        body.unix_seconds.push(entry[0] / 1_000);
        body.price.push(entry[1]);
      }
    }
    return body;
  }

  const quarters = () => ({ ...KNOWN_QUARTERS, ...state.quarters });
  /** Le voci del trimestre, o dell'ultimo pubblicato prima. */
  function quarterFor(month) {
    const all = quarters(), wanted = quarterOf(month), keys = Object.keys(all).sort();
    return all[wanted] || all[keys.filter((key) => key < wanted).at(-1) || keys[0]];
  }

  /** Un mese in corso invecchia dopo sei ore; uno chiuso si rilegge solo se la media era parziale. */
  function stale(month) {
    const known = state.months[month];
    if (!known) return true;
    return month === monthKey() ? now() - known.at >= MARKET_MS : known.at < nextMonth(month);
  }

  async function refresh() {
    try {
      const wanted = now() < retryAt ? [] : [...new Set([...months(), monthKey()])].filter((month) => /^\d{4}-\d{2}$/.test(month) && stale(month)).sort();
      if (wanted.length) {
        // Una richiesta sola per tutti i mesi: la fonte limita quelle ravvicinate.
        const end = `${monthKey()}-${String(new Date(now()).getDate()).padStart(2, '0')}`;
        const read = async (source) => { const averages = marketAverages(await source()); return wanted.filter((month) => month in averages).map((month) => [month, averages[month]]); };
        let found = await read(async () => JSON.parse(await download(`${MARKET_URL}?bzn=IT-North&start=${wanted[0]}-01&end=${end}`))).catch(() => []);
        if (!found.length) found = await read(() => smardPrices(wanted));
        if (!found.length) throw new Error('Prezzi di borsa non validi.');
        for (const [month, market] of found) state.months[month] = { market, at: now() };
        save();
        failures = 0;
      }
    } catch (error) {
      retryAt = now() + Math.min(RETRY_MAX_MS, STEP_MS * 2 ** failures) - STEP_MS / 2;
      failures += 1;
      // Un avviso solo per ogni interruzione: ripeterlo riempirebbe il registro senza aggiungere nulla.
      if (failures === 1) logger?.warn?.('Prezzo di borsa non aggiornato: resta l’ultimo.', { error: error?.message });
    }
    if (now() - state.areraAt < ARERA_MS) return;
    try {
      const table = parseArera(await download(ARERA_URL));
      if (!Object.keys(table).length) throw new Error('Tabella non riconosciuta.');
      state.quarters = table;
      state.areraAt = now();
      save();
    } catch (error) { logger?.warn?.('Tabella ARERA non aggiornata: resta l’ultima.', { error: error?.message }); }
  }

  return {
    start() {
      if (timer) return;
      load();
      // La rete può arrivare dopo il servizio: primo tentativo tra poco, poi ogni dieci minuti solo se serve.
      first = setTimeout(() => void this.refresh(), 10_000);
      timer = setInterval(() => void this.refresh(), STEP_MS);
      first.unref?.();
      timer.unref?.();
    },
    stop() { clearTimeout(first); clearInterval(timer); timer = null; },
    refresh() { running ||= refresh().finally(() => { running = null; }); return running; },
    /** Prezzo del mese: dalla borsa se la media è nota, altrimenti quello di riferimento ARERA. */
    at(month = monthKey()) {
      const quarter = quarterFor(month), known = state.months[month];
      if (known) return { cents: homePrice(known.market, quarter), market: cent(known.market), source: 'market', updatedAt: known.at };
      return { cents: cent(quarter.energy + quarter.network + quarter.charges + quarter.taxes), market: null, source: 'arera', updatedAt: state.areraAt };
    }
  };
}

// #endregion

module.exports = { createPowerPrice, homePrice, marketAverages, parseArera };
