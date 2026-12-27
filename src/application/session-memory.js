/**
 * @module application/session-memory
 * @description Che cosa era aperto l'ultima volta che il PC è stato usato, per «Dove eravamo?». Sul disco vanno solo identificatori
 * del catalogo e il numero del monitor: mai titoli, file o indirizzi. Le pagine le riporta il browser, che le conosce già.
 */
const fs = require('node:fs');
const os = require('node:os');

const MOST = 10;
/** Oltre questo silenzio il PC è stato spento o sospeso: comincia un'altra seduta. */
const QUIET_MS = 25 * 60_000;
/** Prima di smettere si chiude una cosa alla volta: ciò che era aperto poco prima faceva ancora parte del lavoro. */
const TOGETHER_MS = 20 * 60_000;
const BOOT_SLACK_MS = 2 * 60_000;
const WRITE_MS = 60_000;
const ID = /^[a-z0-9][a-z0-9:_-]{0,79}$/i;
/** Strumenti che non sono lavoro lasciato a metà. */
const APART = new Set(['server-console', 'supremo', 'amd-software']);

/** Una seduta: per ogni programma, quando si è visto l'ultima volta e su quale monitor. */
function sitting(value) {
  const entries = Array.isArray(value) ? value : [];
  return entries.filter((entry) => typeof entry?.id === 'string' && ID.test(entry.id) && !APART.has(entry.id) && Number.isFinite(entry.at)).slice(0, 40)
    .map(({ id, at, place }) => ({ id, at, ...(Number.isInteger(place) && place >= 0 && place < 8 ? { place } : {}) }));
}

function createSessionMemory({ filePath, now = Date.now, bootedAt = () => Date.now() - os.uptime() * 1_000 }) {
  let saved = {}, empty = false, writtenAt = 0, written = '';
  try { saved = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {}; } catch { /* prima volta */ }
  let current = sitting(saved.current), before = sitting(saved.before), last = Number(saved.at) || 0;
  const boot = Math.round(bootedAt());

  /** Quello di prima diventa «l'ultima volta». */
  function turn() {
    if (current.length) before = lately(current);
    current = [];
  }

  function lately(list) {
    const end = Math.max(...list.map((entry) => entry.at));
    return list.filter((entry) => end - entry.at <= TOGETHER_MS).slice(0, MOST);
  }

  if (Math.abs(boot - Number(saved.boot || 0)) > BOOT_SLACK_MS) turn();

  function save(at) {
    const names = JSON.stringify([current.map(({ id, place }) => [id, place]), before]);
    // L'ora da sola non vale una scrittura a ogni sguardo di Control.
    if (names === written && at - writtenAt < WRITE_MS) return;
    try {
      fs.writeFileSync(`${filePath}.tmp`, JSON.stringify({ boot, at, current, before }), { mode: 0o600 });
      fs.renameSync(`${filePath}.tmp`, filePath);
      written = names;
      writtenAt = at;
    } catch { /* si riprova al prossimo sguardo */ }
  }

  /** Guarda che cosa è aperto adesso. */
  function note({ open = [], places = {} }) {
    const at = now(), seen = sitting(open.map((id) => ({ id, at, place: places[id] })));
    if (at - last > QUIET_MS) turn();
    last = at;
    empty = !seen.length;
    current = [...seen, ...current.filter((entry) => !seen.some((other) => other.id === entry.id))].slice(0, 40);
    save(at);
  }

  /** Chiuso tutto senza spegnere, «prima» è ciò che si è appena chiuso. */
  const session = () => (empty && current.length ? lately(current) : before);

  return Object.freeze({ note, before: () => session().map((entry) => entry.id), placeOf: (id) => session().find((entry) => entry.id === id)?.place });
}

module.exports = { createSessionMemory };