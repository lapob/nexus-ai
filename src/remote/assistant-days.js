/**
 * @module remote/assistant-days
 * @description Il filo di ciò che ci si dice con l’assistente, lo stesso dal telefono e dal polso. Il discorso continua per sempre:
 * le ultime ore arrivano parola per parola, tutto il resto si ritrova nell'archivio quando serve. Ogni giorno resta anche una
 * conversazione, da rileggere nell'app.
 */
const { formatUntrustedData } = require('../application/prompt-security');
const { asksAboutTalk, namedTime } = require('../application/talk-when');

const PREFIX = 'nexus-';
/** Il giorno di una conversazione a voce, qualunque nome avesse allora; vuoto per tutte le altre. */
const dayOf = (id) => /^[a-z]{4,8}-(\d{4}-\d{2}-\d{2})$/.exec(String(id))?.[1] || '';
const KEPT_DAYS = 14;
const DAY_MS = 86_400_000;
/**
 * Caratteri di discorso che il modello rilegge per intero. Quando superano il massimo si torna al minimo in un colpo solo:
 * nel mezzo l'inizio non cambia, e il modello non deve rileggere tutto a ogni frase.
 */
const ROOM = Object.freeze({ most: 36_000, least: 18_000 });
const LONGEST = 12_000;
const SHOWN = 600;

const clip = (value) => { const text = String(value).replace(/\s+/g, ' ').trim(); return text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text; };

function createAssistantDays({ store, archive = null, embed = null, now = Date.now }) {
  const idOf = (time) => { const day = new Date(time); return `${PREFIX}${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; };
  /** Da qui in poi si è cambiato discorso: ciò che c'era prima non si trascina, ma resta ricordato. */
  let since = 0;
  /** Primo scambio che il modello rilegge per intero. */
  let first = 0;
  let indexing = null;

  if (archive && archive.count() === 0) {
    // Le giornate già salvate entrano nell'archivio una volta sola.
    for (const day of store.list().filter((entry) => dayOf(entry.id)).sort((a, b) => a.createdAt - b.createdAt)) {
      for (let index = 0; index + 1 < day.turns.length; index += 1) {
        const [asked, said] = [day.turns[index], day.turns[index + 1]];
        if (asked.role === 'user' && said.role === 'assistant') archive.add(asked.content, said.content, asked.createdAt);
      }
    }
  }

  function today() {
    const at = now(), id = idOf(at), known = store.get(id);
    if (known) return known;
    const kept = new Set(Array.from({ length: KEPT_DAYS }, (_, index) => dayOf(idOf(at - index * DAY_MS))));
    for (const entry of store.list()) if (dayOf(entry.id) && !kept.has(dayOf(entry.id))) store.remove?.(entry.id);
    const title = `A voce, ${new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(at)}`;
    return { id, title, createdAt: at, updatedAt: at, incomplete: false, turns: [] };
  }

  const turnsOf = (rows) => rows.flatMap((row) => [{ role: 'user', content: row.question.slice(0, LONGEST), createdAt: row.at }, { role: 'assistant', content: row.answer.slice(0, LONGEST), createdAt: row.at }]);

  // #region 01 — Il discorso in corso

  /** Il discorso in corso, parola per parola: anche di ieri, perché a mezzanotte non si riparte da zero. */
  function recent(limit = Infinity) {
    let turns = [];
    if (archive) {
      let rows = archive.tail({ since, from: first, room: ROOM.most });
      const used = rows.reduce((sum, row) => sum + row.question.length + row.answer.length, 0);
      if (rows.length && (rows[0].id > first && first || !first || used > ROOM.most)) {
        rows = archive.tail({ since, room: ROOM.least });
        first = rows[0]?.id || 0;
      }
      turns = turnsOf(rows);
    } else {
      for (let back = 0; back < 7; back += 1) turns = [...(store.get(idOf(now() - back * DAY_MS))?.turns || []), ...turns];
      turns = turns.filter((turn) => turn.createdAt >= since);
    }
    return Number.isFinite(limit) ? turns.slice(-limit) : turns;
  }

  /** Lo stesso discorso con le date al posto giusto: chi legge sa che cosa è di ieri. Non cambiano mai, quindi il modello non rilegge. */
  function told() {
    const stamp = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    let day = '';
    return recent().map((turn) => {
      const known = idOf(turn.createdAt);
      if (turn.role !== 'user' || known === day) return turn;
      day = known;
      return { ...turn, content: `[${stamp.format(turn.createdAt)}]\n${turn.content}` };
    });
  }

  function said(question, answer) {
    const at = now(), day = today();
    archive?.add(question, answer, at);
    return store.save({ ...day, updatedAt: at, incomplete: false, turns: [...day.turns, { role: 'user', content: question, createdAt: at }, { role: 'assistant', content: answer, createdAt: at }] });
  }

  // #endregion

  // #region 02 — Ciò che si ricorda

  /** Dà un significato agli scambi nuovi, a piccoli gruppi e solo quando l'AI è libera. */
  function index() {
    if (!archive || !embed || indexing) return indexing;
    indexing = (async () => {
      for (;;) {
        const model = embed.model();
        const rows = model ? archive.missing(model) : [];
        if (!rows.length) return;
        const result = await embed.texts(rows.map((row) => `${row.question}\n${row.answer}`.slice(0, 2_000)));
        if (result?.vectors?.length !== rows.length) return;
        let stored = 0;
        rows.forEach((row, at) => { if (archive.setVector(row.id, result.vectors[at], result.model)) stored += 1; });
        if (!stored) return;
      }
    })().catch(() => {}).finally(() => { indexing = null; });
    return indexing;
  }

  /** Ciò che ci si era detti e che ora serve, pronto per il modello; vuoto se non c'entra nulla. */
  function recall(question, { vector = null, model = '' } = {}) {
    if (!archive) return '';
    const before = first || Infinity, about = asksAboutTalk(question), when = about ? namedTime(question, now()) : null;
    let rows = when ? archive.recall(question, { vector, model, from: when.from, to: when.to, limit: 6 }) : archive.recall(question, { vector, model, before, limit: about ? 6 : 3 });
    if (when && rows.length < 3) { const known = new Set(rows.map((row) => row.id)); rows = [...rows, ...archive.period(when.from, when.to).filter((row) => !known.has(row.id))].sort((a, b) => a.id - b.id); }
    const stamp = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    if (!rows.length) return when ? 'Nell’archivio dei vostri discorsi non c’è nulla per il giorno che ha nominato: dillo con semplicità.' : '';
    const text = rows.map((row) => `[${stamp.format(row.at)}]\nLa persona: ${clip(row.question)}\nTu: ${clip(row.answer)}`).join('\n\n');
    return `${when ? 'Ecco che cosa vi siete detti nel periodo che ha nominato, parola per parola: rispondi da qui.' : 'Dai vostri discorsi passati, parola per parola. Usali solo se c’entrano; per date e fatti valgono più delle tue supposizioni.'}\n${formatUntrustedData('DISCORSI_PASSATI', text, 9_000)}`;
  }

  // #endregion

  // #region 03 — Ciò che si cancella

  /** «Dimentica…»: sparisce anche dalle parole dette. */
  function forget(content) {
    if (!archive) return { removed: 0, many: 0 };
    const outcome = archive.forget(content);
    if (!outcome.removed) return outcome;
    const left = new Set(archive.tail({ since: now() - KEPT_DAYS * DAY_MS }).map((row) => `${row.at}\n${row.question.trim()}`));
    for (const day of store.list().filter((entry) => dayOf(entry.id))) {
      const turns = day.turns.filter((turn, at) => left.has(`${turn.createdAt}\n${(turn.role === 'user' ? turn : day.turns[at - 1])?.content?.trim()}`));
      if (turns.length !== day.turns.length) store.save({ ...day, turns });
    }
    first = 0;
    return outcome;
  }

  /** Il proprietario ha cancellato la conversazione di un giorno: l'archivio lo segue. */
  function removed(id) {
    const day = dayOf(id);
    if (!day || !archive) return 0;
    const [year, month, date] = day.split('-').map(Number), from = new Date(year, month - 1, date), to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    first = 0;
    return archive.forgetPeriod(from.getTime(), to.getTime());
  }

  // #endregion

  return Object.freeze({ afresh: () => { since = now(); first = 0; }, forget, index, lastAt: () => recent(1)[0]?.createdAt || 0, recall, recent, removed, said, today, told });
}

module.exports = { createAssistantDays };