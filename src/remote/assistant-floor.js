/**
 * @module remote/assistant-floor
 * @description Chi ha la parola. Il discorso con l’assistente è uno solo: aprendolo da un altro dispositivo passa lì, quello di prima
 * tace, e una risposta lasciata a metà riprende dalla frase che si stava ascoltando.
 */

/** Oltre questo silenzio non è più lo stesso momento: si ricomincia ascoltando. */
const SAME_MOMENT_MS = 3 * 60_000;
/** Chi torna davanti mentre altrove si sta parlando si ritira; dopo questo tempo riprende lui. */
const ELSEWHERE_MS = 2 * 60_000;
const WAIT_MS = 40_000;
/** Voce finita da più di così: chi ascoltava l'ha fermata, o l'ha sentita tutta. */
const HEARD_OUT_MS = 4_000;
/** Un avanzo di frase più corto non si ridice. */
const CRUMB_MS = 700;
const CLAIM_MS = 15_000;
/** Una frase partita prima del passaggio non si riprende la parola. */
const LATE_MS = 3_000;

const LETTER = /[\p{L}\p{N}]/u;
const letters = (value) => String(value || '').toLocaleLowerCase('it').replace(/[^\p{L}\p{N}]+/gu, '');

/** Punto del testo in cui cominciano le parole dopo le prime {@code count} lettere. */
function placeOf(text, count) {
  let seen = 0, at = 0;
  for (const sign of text) {
    if (LETTER.test(sign)) { if (seen >= count) return at; seen += 1; }
    at += sign.length;
  }
  return text.length;
}

function createAssistantFloor({ now = Date.now } = {}) {
  /** Dispositivo che ha la parola e quando l'ha usata. */
  let holder = null;
  const waiting = new Map();
  /** Ultima risposta: ciò che è arrivato, ciò che è già stato detto e chi la sta seguendo. */
  let talk = null;
  /** Risposta offerta a chi ha appena aperto. */
  let offer = null;

  // #region La parola

  function take(id) {
    const before = holder;
    holder = { id, at: now() };
    if (!before || before.id === id) return null;
    waiting.get(before.id)?.(true);
    return before;
  }

  /** Parla o ascolta: la parola è sua, a meno che non l'abbia appena presa un altro. */
  function use(id) {
    if (holder && holder.id !== id && now() - holder.at < LATE_MS) return;
    take(id);
  }

  /** Aspetta che la parola passi altrove: true se è passata. */
  function wait(id, signal) {
    if (holder && holder.id !== id && now() - holder.at < ELSEWHERE_MS) return Promise.resolve(true);
    if (holder?.id !== id) take(id);
    waiting.get(id)?.(false);
    return new Promise((resolve) => {
      const settle = (moved) => { clearTimeout(timer); signal?.removeEventListener('abort', gone); if (waiting.get(id) === settle) waiting.delete(id); resolve(moved); };
      const gone = () => settle(false), timer = setTimeout(gone, WAIT_MS);
      timer.unref?.();
      waiting.set(id, settle);
      signal?.addEventListener('abort', gone, { once: true });
      if (signal?.aborted) gone();
    });
  }

  // #endregion
  // #region La risposta

  /** Comincia una risposta. Si ferma solo se chi la segue se ne va: non se è passata a un altro. */
  function begin(id) {
    const mine = talk = { owner: id, text: '', done: false, failed: false, endedAt: 0, voiced: [], heard: 0, listeners: new Set(), controller: new AbortController() };
    offer = null;
    const tell = (event) => { for (const listener of mine.listeners) listener(event); };
    return Object.freeze({
      signal: mine.controller.signal,
      abort: () => mine.controller.abort(),
      left(who) { if (mine.owner === who && !mine.done) mine.controller.abort(); },
      token(plain) { mine.text += plain; tell({ type: 'token', token: plain }); },
      phase(event) { tell(event); },
      end(message, failed = false) {
        if (mine.done) return;
        if (!mine.text && message) { mine.text = message; tell({ type: 'token', token: message }); }
        Object.assign(mine, { done: true, failed, endedAt: now() });
        tell({ type: failed ? 'error' : 'complete' });
      }
    });
  }

  /** Si è detto altro: la risposta di prima non si riprende più. */
  function past() { talk = null; }

  /** Una frase della risposta che comincia a sentirsi; torna chi segna quando sarà finita. Null se è altro. */
  function voice(sentence) {
    const mine = talk, key = letters(sentence);
    if (!mine || !key) return null;
    const all = letters(mine.text);
    let from = all.indexOf(key.slice(0, 48), mine.heard);
    if (from < 0) from = all.indexOf(key.slice(0, 48));
    if (from < 0) return null;
    mine.heard = from;
    const entry = { from, to: from + key.length, begins: Math.max(now(), mine.voiced.at(-1)?.ends || 0), ends: Infinity };
    mine.voiced = [...mine.voiced.slice(-40), entry];
    return (lastsMs) => { entry.ends = entry.begins + lastsMs; };
  }

  /** Da che lettera riprende la risposta in corso; -1 se non c'è nulla da riprendere. */
  function cut() {
    if (!talk || talk.failed) return -1;
    const at = now(), playing = talk.voiced.find((entry) => entry.ends > at), last = talk.voiced.at(-1);
    const from = playing ? (playing.ends - at < CRUMB_MS ? playing.to : playing.from) : last?.to || 0;
    if (!talk.done) return from;
    if (at > Math.max(talk.endedAt, last?.ends || 0) + HEARD_OUT_MS) return -1;
    return letters(talk.text).length > from ? from : -1;
  }

  // #endregion
  // #region Il passaggio

  /** Apre un dispositivo. {@code answer}: c'è una risposta da riprendere; {@code same}: il discorso era altrove un momento fa. */
  function open(id) {
    const before = take(id), same = Boolean(before && now() - before.at < SAME_MOMENT_MS);
    offer = null;
    const from = same && talk?.owner === before.id ? cut() : -1;
    if (from < 0) return { same, answer: false };
    const mine = talk;
    mine.owner = id;
    // Quelle frasi si ridicono: non sono più già dette.
    mine.voiced = mine.voiced.filter((entry) => entry.to <= from && entry.ends <= now());
    mine.heard = from;
    const mineOffer = offer = { id, talk: mine, from: placeOf(mine.text, from) };
    // Offerta e mai raccolta: nessuno la sta ascoltando.
    setTimeout(() => { if (offer === mineOffer) { offer = null; if (!mine.done) mine.controller.abort(); } }, CLAIM_MS).unref?.();
    return { same, answer: true };
  }

  /** Il resto della risposta, da dove si era interrotta. False se non c'è più nulla per questo dispositivo. */
  function follow(id, listener) {
    const mine = offer?.id === id ? offer.talk : null;
    if (!mine) return false;
    const rest = mine.text.slice(offer.from);
    offer = null;
    if (rest) listener({ type: 'token', token: rest });
    if (mine.done) { listener({ type: mine.failed ? 'error' : 'complete' }); return () => {}; }
    mine.listeners.add(listener);
    return () => { mine.listeners.delete(listener); if (mine.owner === id && !mine.done) mine.controller.abort(); };
  }

  // #endregion

  return Object.freeze({ begin, follow, open, past, use, voice, wait, forget: (id) => { waiting.get(id)?.(true); if (holder?.id === id) holder = null; } });
}

module.exports = { SAME_MOMENT_MS, createAssistantFloor };