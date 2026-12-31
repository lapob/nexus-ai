/**
 * @module voice/speech-tones
 * @description Il tono delle frasi: chi risponde lo segna tra parentesi quadre, il segno non si vede e non si legge, si sente.
 */

/** La voce di ogni giorno: parla, non legge. Niente guida forzata: accorciava le parole e chiudeva le frasi a metà suono. */
const PLAIN = Object.freeze({ 'delivery.conversational': 1 });

/** Intensità scelte ascoltando il motore: l’emozione si riconosce e le parole restano nitide. */
const TONES = Object.freeze({
  joyful: Object.freeze({ 'expressive.expressive': 3, 'delivery.conversational': 1 }),
  curious: Object.freeze({ 'expressive.expressive': 4, 'delivery.conversational': 1 }),
  surprised: Object.freeze({ 'emotions.surprised': 2, 'expressive.expressive': 3 }),
  sad: Object.freeze({ 'emotions.sad': 1.5, 'delivery.conversational': 1 }),
  soothing: Object.freeze({ 'emotions.serene': 3 }),
  playful: Object.freeze({ 'expressive.expressive': 4, 'delivery.conversational': 2 }),
  relieved: Object.freeze({ 'emotions.relieved': 2.5 }),
  fond: Object.freeze({ 'emotions.adoring': 1.5 }),
  whisper: Object.freeze({ 'delivery.whisper': 1.5 })
});

const NAMES = Object.freeze([
  [/^(?:gioi|felic|allegr|content|entusias)/, 'joyful'], [/^(?:curios|interess)/, 'curious'], [/^(?:sorpr|stup|meravigl)/, 'surprised'],
  [/^(?:trist|dispiac|empati|malincon)/, 'sad'], [/^(?:calm|seren|dolc|rassicur|tranquill)/, 'soothing'], [/^(?:ironi|scherz|gioc|divert)/, 'playful'],
  [/^(?:solliev|sollev)/, 'relieved'], [/^(?:affett|tener|caro|cara)/, 'fond'],
  [/^(?:sottovoc|sussurr|piano)/, 'whisper']
]);
const toneNamed = (word) => NAMES.find(([pattern]) => pattern.test(word))?.[1] || '';

const letters = (value) => String(value || '').toLocaleLowerCase('it').replace(/[^\p{L}\p{N}]+/gu, '');
/** Quanto dura un tono, in lettere: poi la voce torna la sua, come succede a chiunque. */
const LASTS = 220;

/** Toglie i segni da una risposta che nasce a pezzi e ricorda dove erano. */
function createToneTrack() {
  const marks = [];
  let held = '', heard = '', swallow = false, found = 0;

  function mark(word) { marks.push({ at: heard.length, tone: toneNamed(word) }); }

  function feed(token, last = false) {
    held += String(token || '');
    let out = '';
    while (held) {
      if (swallow) { held = held.replace(/^ +/, ''); if (!held) break; swallow = false; }
      const start = held.indexOf('[');
      if (start !== 0) { const plain = start < 0 ? held : held.slice(0, start); out += plain; heard += letters(plain); held = held.slice(plain.length); continue; }
      const sign = /^\[ ?([a-zà-ù]{3,16}) ?\]/i.exec(held);
      if (sign) { mark(sign[1].toLowerCase()); held = held.slice(sign[0].length); swallow = true; continue; }
      // Forse il segno non è ancora arrivato tutto.
      if (!last && /^\[ ?[a-zà-ù]{0,16} ?$/i.test(held)) break;
      out += '['; held = held.slice(1);
    }
    return out;
  }

  /** Il tono della frase che sta per essere detta; vuoto se non ne ha uno. */
  function toneOf(sentence) {
    const key = letters(sentence).slice(0, 32);
    if (!key) return '';
    let at = heard.indexOf(key, found);
    if (at < 0) at = heard.indexOf(key);
    if (at < 0) return '';
    found = at;
    const known = marks.filter((entry) => entry.at <= at).at(-1);
    return known && at - known.at < LASTS ? known.tone : '';
  }

  return Object.freeze({ feed, toneOf });
}

/** Una risposta intera senza i segni del tono. */
const withoutTones = (value) => createToneTrack().feed(value, true);

module.exports = { PLAIN, TONES, createToneTrack, withoutTones };