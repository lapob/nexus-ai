/**
 * @module infrastructure/windows/output-memory
 * @description Ogni uscita di Voicemeeter ha la sua curva: si impara da come la si regola, e torna da sola quando quel
 * dispositivo si ritrova su un'altra uscita del mixer. Ricorda anche quali uscite si ascoltano, così togliere il muto non le
 * riaccende tutte. Sul disco vanno solo impronte dei dispositivi e numeri, mai i nomi.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

const MOST = 32;
const TRIES = 3;
const SETTLE_MS = 1_000;
const deviceKey = (name) => crypto.createHash('sha256').update(String(name)).digest('hex').slice(0, 12);
const curveOf = (eq) => ({ on: eq.on === true, gains: eq.gains.map((value) => Math.round((Number(value) || 0) * 10) / 10) });
const same = (one, two) => one.on === two.on && one.gains.length === two.gains.length && one.gains.every((value, band) => Math.abs(value - two.gains[band]) < 0.11);
const sound = (curve) => curve && typeof curve.on === 'boolean' && Array.isArray(curve.gains) && curve.gains.length <= 6 && curve.gains.every((value) => Number.isFinite(value) && Math.abs(value) <= 12);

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

  /** Guarda le uscite vere del mixer; se su una è arrivato un dispositivo già conosciuto, restituisce la curva da rimettere. */
  function follow(mixer) {
    const real = (mixer?.buses || []).filter((bus) => bus.device && /^b[0-4]$/.test(bus.id));
    if (!real.length) return null;
    const on = real.filter((bus) => bus.muted !== true).map((bus) => bus.id);
    if (on.length) memory.on = on;
    let restore = null;
    for (const bus of real) {
      if (typeof bus.eq?.on !== 'boolean' || !Array.isArray(bus.eq.gains)) continue;
      const key = deviceKey(bus.device), now = curveOf(bus.eq), known = memory.curves[key];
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

module.exports = { createOutputMemory };