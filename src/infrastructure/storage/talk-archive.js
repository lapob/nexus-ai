/**
 * @module infrastructure/storage/talk-archive
 * @description Tutto ciò che ci si è detti con l’assistente, per sempre e solo su questo PC. Nessun limite di giorni o di battute:
 * si ritrova per parole, per significato e per data. Si cancella solo quando lo chiede il proprietario.
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { closeDatabase, configureDatabase } = require('./sqlite-durability');
const { meaningScale } = require('../../ai/meaning-models');

const MAX_TEXT = 60_000;
const FORGOTTEN_AT_ONCE = 40;
const STOPS = new Set(('che chi cosa come con del della delle degli dei per una uno sono sei era erano hai abbiamo avevo avevi aveva questo questa quello quella quelli quelle mio mia tuo tua suo sua nel nella nelle '
  + 'sul sulla alla alle allo agli dal dalla quando dove perche piu meno molto poco tutto tutti tutta anche ancora adesso ora poi gia non mai sempre solo bene male fare fatto fai dire detto dimmi puoi vorrei voglio '
  + 'ultimo ultima ultime ultimi parlato parlavamo parlami ricordi ricorda ricordami volta cose ieri oggi nexus nexusnxs the and').split(' '));

const plain = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
const wordsOf = (value) => [...new Set(plain(value).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3 && !STOPS.has(word)))];
/** Radice: «vacanza» trova «vacanze», «cane» trova «cani». */
const rootOf = (word) => (word.length > 4 ? word.slice(0, -1) : word);

/** Bastano le prime dimensioni, in un byte l'una; quante, dipende dal modello. */
function packed(vector, model) {
  if (!Array.isArray(vector) || vector.length < 16 || vector.some((value) => !Number.isFinite(value))) return null;
  const head = vector.slice(0, meaningScale(model).dimensions), norm = Math.sqrt(head.reduce((sum, value) => sum + value * value, 0)) || 1;
  return Int8Array.from(head, (value) => Math.max(-127, Math.min(127, Math.round(value / norm * 127))));
}

function closeness(left, right) {
  if (left.length !== right.length) return 0;
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) sum += left[index] * right[index];
  return sum / 16_129;
}

class TalkArchive {
  constructor({ filePath }) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const database = new DatabaseSync(filePath);
    try {
      configureDatabase(database);
      database.exec(`CREATE TABLE IF NOT EXISTS talk (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, vector BLOB, model TEXT);
        CREATE INDEX IF NOT EXISTS talk_at ON talk(at);
        CREATE VIRTUAL TABLE IF NOT EXISTS talk_words USING fts5(question, answer, content='talk', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
        CREATE TRIGGER IF NOT EXISTS talk_added AFTER INSERT ON talk BEGIN INSERT INTO talk_words(rowid,question,answer) VALUES (new.id,new.question,new.answer); END;
        CREATE TRIGGER IF NOT EXISTS talk_gone AFTER DELETE ON talk BEGIN INSERT INTO talk_words(talk_words,rowid,question,answer) VALUES ('delete',old.id,old.question,old.answer); END;`);
      this.database = database;
    } catch (error) {
      try { database.close(); } catch { /* conta l'errore di apertura */ }
      throw error;
    }
    /** Vettori in memoria: id → byte. Si leggono dal disco una volta sola. */
    this.vectors = null;
    this.model = '';
  }

  add(question, answer, at = Date.now()) {
    const asked = String(question || '').trim().slice(0, MAX_TEXT), said = String(answer || '').trim().slice(0, MAX_TEXT);
    if (!asked || !said) return 0;
    return Number(this.database.prepare('INSERT INTO talk(at,question,answer) VALUES(?,?,?)').run(at, asked, said).lastInsertRowid);
  }

  count() { return Number(this.database.prepare('SELECT COUNT(*) AS n FROM talk').get().n); }

  /** Gli scambi più recenti, dal più vecchio, finché stanno nello spazio dato. */
  tail({ since = 0, from = 0, room = Infinity } = {}) {
    const kept = [];
    let used = 0;
    for (const row of this.database.prepare('SELECT id,at,question,answer FROM talk WHERE at>=? AND id>=? ORDER BY id DESC').iterate(since, from)) {
      used += row.question.length + row.answer.length;
      if (kept.length && used > room) break;
      kept.push(row);
    }
    return kept.reverse();
  }

  // #region Vettori

  missing(model, limit = 16) { return this.database.prepare('SELECT id,question,answer FROM talk WHERE vector IS NULL OR model IS NOT ? ORDER BY id DESC LIMIT ?').all(String(model), limit); }

  setVector(id, vector, model) {
    const bytes = packed(vector, model);
    if (!bytes) return false;
    const changed = this.database.prepare('UPDATE talk SET vector=?, model=? WHERE id=?').run(new Uint8Array(bytes.buffer), String(model), id).changes > 0;
    if (changed && this.vectors && this.model === model) this.vectors.set(id, bytes);
    return changed;
  }

  #vectorsOf(model) {
    if (!this.vectors || this.model !== model) {
      this.model = model;
      this.vectors = new Map();
      for (const row of this.database.prepare('SELECT id,vector FROM talk WHERE vector IS NOT NULL AND model=?').iterate(model)) this.vectors.set(row.id, new Int8Array(row.vector.buffer, row.vector.byteOffset, row.vector.byteLength));
    }
    return this.vectors;
  }

  // #endregion
  // #region Ritrovare

  /**
   * Gli scambi che c'entrano con la domanda, dal più vecchio.
   * @param {{ vector?: number[]|null, model?: string, before?: number, from?: number, to?: number, limit?: number }} options `before`: id da cui in poi il discorso è già davanti al modello
   */
  recall(question, { vector = null, model = '', before = Infinity, from = 0, to = Infinity, limit = 4 } = {}) {
    const scores = new Map(), words = wordsOf(question);
    const top = Number.isFinite(before) ? before : Number.MAX_SAFE_INTEGER, last = Number.isFinite(to) ? to : Number.MAX_SAFE_INTEGER;
    const vote = (id, rank, weight = 1) => scores.set(id, (scores.get(id) || 0) + weight / (20 + rank));
    if (words.length) {
      const query = words.slice(0, 12).map((word) => `"${rootOf(word)}"*`).join(' OR '), needed = words.length > 2 ? 2 : 1;
      this.database.prepare(`SELECT talk.id AS id, talk.question AS question, talk.answer AS answer FROM talk_words JOIN talk ON talk.id=talk_words.rowid
        WHERE talk_words MATCH ? AND talk.id<? AND talk.at>=? AND talk.at<? ORDER BY bm25(talk_words, 2.0, 1.0) LIMIT 40`).all(query, top, from, last)
        .filter((row) => { const text = plain(`${row.question} ${row.answer}`); return words.filter((word) => text.includes(rootOf(word))).length >= needed; })
        .forEach((row, rank) => vote(row.id, rank));
    }
    const wanted = vector && model ? packed(vector, model) : null, { talk: enough } = meaningScale(model);
    if (wanted) {
      const near = [];
      for (const [id, bytes] of this.#vectorsOf(model)) if (id < top) { const close = closeness(wanted, bytes); if (close >= enough) near.push([id, close]); }
      near.sort((left, right) => right[1] - left[1]).slice(0, 40).forEach(([id], rank) => vote(id, rank, 1.5));
    }
    const read = this.database.prepare('SELECT id,at,question,answer FROM talk WHERE id=? AND at>=? AND at<?');
    return [...scores].sort((left, right) => right[1] - left[1] || right[0] - left[0]).map(([id]) => read.get(id, from, last)).filter(Boolean).slice(0, limit).sort((left, right) => left.id - right.id);
  }

  /** Un periodo intero in poche righe: gli scambi distribuiti dall'inizio alla fine. */
  period(from, to, { limit = 14, before = Infinity } = {}) {
    const rows = this.database.prepare('SELECT id,at,question,answer FROM talk WHERE at>=? AND at<? AND id<? ORDER BY id').all(from, to, Number.isFinite(before) ? before : Number.MAX_SAFE_INTEGER);
    if (rows.length <= limit) return rows;
    return Array.from({ length: limit }, (_, index) => rows[Math.round(index * (rows.length - 1) / (limit - 1))]);
  }

  // #endregion
  // #region Dimenticare

  #remove(ids) {
    const statement = this.database.prepare('DELETE FROM talk WHERE id=?');
    this.database.exec('BEGIN IMMEDIATE');
    try { for (const id of ids) statement.run(id); this.database.exec('COMMIT'); }
    catch (error) { this.database.exec('ROLLBACK'); throw error; }
    for (const id of ids) this.vectors?.delete(id);
    return ids.length;
  }

  /**
   * Toglie gli scambi che parlano di tutto ciò che è nominato. Una parola capita male non deve cancellare mesi di discorsi:
   * se sono troppi non tocca nulla e dice quanti sono.
   * @returns {{ removed: number, many: number }}
   */
  forget(content) {
    const words = wordsOf(content);
    if (!words.length) return { removed: 0, many: 0 };
    const rows = this.database.prepare('SELECT talk.id AS id, talk.question AS question, talk.answer AS answer FROM talk_words JOIN talk ON talk.id=talk_words.rowid WHERE talk_words MATCH ?').all(words.map((word) => `"${rootOf(word)}"*`).join(' AND '));
    if (rows.length > FORGOTTEN_AT_ONCE) return { removed: 0, many: rows.length };
    return { removed: this.#remove(rows.map((row) => row.id)), many: 0 };
  }

  forgetPeriod(from, to) { return this.#remove(this.database.prepare('SELECT id FROM talk WHERE at>=? AND at<?').all(from, to).map((row) => row.id)); }

  // #endregion

  close() { closeDatabase(this.database); }
}

module.exports = { TalkArchive };