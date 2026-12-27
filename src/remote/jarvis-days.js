/**
 * @module remote/jarvis-days
 * @description Il filo di ciò che ci si dice con Jarvis: una conversazione al giorno, la stessa dal telefono e dal polso. Il
 * discorso di ieri continua oggi; delle giornate più lontane restano i ricordi.
 */

const PREFIX = 'jarvis-';
const CONTEXT_TURNS = 24;
const KEPT_DAYS = 14;
const DAY_MS = 86_400_000;

function createJarvisDays({ store, now = Date.now }) {
  const idOf = (time) => { const day = new Date(time); return `${PREFIX}${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; };
  /** Da qui in poi si è cambiato discorso: ciò che c'era prima non si trascina. */
  let since = 0;

  function today() {
    const at = now(), id = idOf(at), known = store.get(id);
    if (known) return known;
    const kept = new Set(Array.from({ length: KEPT_DAYS }, (_, index) => idOf(at - index * DAY_MS)));
    for (const entry of store.list()) if (entry.id.startsWith(PREFIX) && !kept.has(entry.id)) store.remove?.(entry.id);
    const title = `Jarvis, ${new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(at)}`;
    return { id, title, createdAt: at, updatedAt: at, incomplete: false, turns: [] };
  }

  /** Le ultime battute, anche di ieri: Jarvis non riparte da zero a mezzanotte. */
  function recent(limit = CONTEXT_TURNS) {
    let turns = [];
    for (let back = 0; back < 7 && turns.length < limit; back += 1) turns = [...(store.get(idOf(now() - back * DAY_MS))?.turns || []), ...turns];
    return turns.filter((turn) => turn.createdAt >= since).slice(-limit);
  }

  /** @param {object[]} turns battute nuove, già complete */
  function add(turns) {
    const day = today();
    return store.save({ ...day, updatedAt: now(), incomplete: false, turns: [...day.turns, ...turns] });
  }

  const said = (question, answer) => add([{ role: 'user', content: question, createdAt: now() }, { role: 'assistant', content: answer, createdAt: now() }]);

  return Object.freeze({ add, afresh: () => { since = now(); }, lastAt: () => recent(1)[0]?.createdAt || 0, recent, said, today });
}

module.exports = { createJarvisDays };