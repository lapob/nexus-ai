/**
 * @module infrastructure/windows/output-memory
 * @description Ogni uscita di Voicemeeter ha la sua curva e il suo livello: si imparano da come la si regola, e tornano da soli quando quel
 * dispositivo si ritrova su un'altra uscita del mixer. Ricorda anche quali uscite si ascoltano, così togliere il muto non le
 * riaccende tutte. Sul disco vanno solo impronte dei dispositivi e numeri, mai i nomi.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

// #region 01 — Curve, livelli e lettura dal disco

const MOST = 32;
const TRIES = 3;
const SETTLE_MS = 1_000;
const deviceKey = (name) => crypto.createHash('sha256').update(String(name)).digest('hex').slice(0, 12);
const tenth = (value) => Math.round((Number(value) || 0) * 10) / 10;
const near = (one, two) => Math.abs(one - two) < 0.11;
/** Il livello di un'uscita, e la sua curva se questa versione del mixer ce l'ha. */
const curveOf = ({ gain, eq }) => ({ level: tenth(gain), ...(typeof eq?.on === 'boolean' && Array.isArray(eq.gains) && { on: eq.on, gains: eq.gains.map(tenth) }) });
const same = (one, two) => near(one.level, two.level) && one.on === two.on && one.gains?.length === two.gains?.length && (one.gains || []).every((value, band) => near(value, two.gains[band]));
const sound = (curve) => Number.isFinite(curve?.level) && curve.level >= -60 && curve.level <= 12
  && (curve.gains === undefined ? curve.on === undefined : typeof curve.on === 'boolean' && Array.isArray(curve.gains) && curve.gains.length <= 6 && curve.gains.every((value) => Number.isFinite(value) && Math.abs(value) <= 12));

function readMemory(filePath) {
  const empty = { on: [], slots: {}, curves: {} };
  if (!filePath) return empty;
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      on: Array.isArray(saved.on) ? saved.on.filter((id) => /^b[0-4]$/.test(id)) : [],
      slots: Object.fromEntries(Object.entries(saved.slots || {}).filter(([id, key]) => /^b[0-4]$/.test(id) && /^[0-9a-f]{12}$/.test(key))),
      curves: Object.fromEntries(Object.entries(saved.curves || {}).filter(([key, curve]) => /^[0-9a-f]{12}$/.test(key) && sound(curve)).slice(-MOST))
    };
  } catch { return empty; }
}

// #endregion

// #region 02 — Imparare e rimettere

function createOutputMemory({ filePath = '' } = {}) {
  const memory = readMemory(filePath), tries = new Map();
  let written = JSON.stringify(memory), timer = null;

  function save() {
    clearTimeout(timer);
    timer = null;
    const now = JSON.stringify(memory);
    if (!filePath || now === written) return;
    try {
      fs.writeFileSync(`${filePath}.tmp`, now, { mode: 0o600 });
      fs.renameSync(`${filePath}.tmp`, filePath);
      written = now;
    } catch { /* si riprova al prossimo cambiamento */ }
  }

  function learn(key, curve) {
    if (memory.curves[key] && same(memory.curves[key], curve)) return;
    delete memory.curves[key];
    memory.curves[key] = curve;
    for (const old of Object.keys(memory.curves).slice(0, -MOST)) delete memory.curves[old];
  }

  /** Guarda le uscite vere del mixer; se su una è arrivato un dispositivo già conosciuto, restituisce curva e livello da rimettere. */
  function follow(mixer) {
    const real = (mixer?.buses || []).filter((bus) => bus.device && /^b[0-4]$/.test(bus.id));
    if (!real.length) return null;
    const on = real.filter((bus) => bus.muted !== true).map((bus) => bus.id);
    if (on.length) memory.on = on;
    let restore = null;
    for (const bus of real) {
      const key = deviceKey(bus.device), now = curveOf(bus), known = memory.curves[key];
      const arrived = memory.slots[bus.id] !== undefined && memory.slots[bus.id] !== key;
      if (arrived && known && !same(known, now) && (tries.get(bus.id) || 0) < TRIES) {
        if (!restore) { tries.set(bus.id, (tries.get(bus.id) || 0) + 1); restore = { id: bus.id, ...known }; }
        continue;
      }
      tries.delete(bus.id);
      memory.slots[bus.id] = key;
      learn(key, now);
    }
    if (filePath && !timer && JSON.stringify(memory) !== written) { timer = setTimeout(save, SETTLE_MS); timer.unref?.(); }
    return restore;
  }

  return { follow, save, listening: () => [...memory.on] };
}

// #endregion

module.exports = { createOutputMemory };