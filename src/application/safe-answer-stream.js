/**
 * @module application/safe-answer-stream
 * @description Una risposta con fonti si mostra mentre nasce, ma solo a pezzi già controllati: un collegamento o un valore
 * riservato lasciati a metà aspettano di essere interi.
 */

const SECRET_NAME = /\b(?:password|passwd|pwd|(?:api|private)[ _-]?key|(?:access|refresh)[ _-]?token|(?:client[ _-]?)?secret|api|private|access|refresh|client)\b\s*[:=]?\s*$/iu;
/** Oltre questa lunghezza una parentesi aperta non è un collegamento. */
const LONGEST_LINK = 1_200;

/** Fin dove il testo è sicuramente completo: dopo l’ultimo spazio che non sta dentro qualcosa di aperto. */
function settledLength(text) {
  const key = text.indexOf('-----BEGIN'), sealed = key < 0 ? null : /^[\s\S]*?-----END [^\n]*?-----/.exec(text.slice(key));
  let limit = key >= 0 && !sealed ? key : text.length;
  const open = text.lastIndexOf('[', limit - 1);
  if (open >= 0 && limit - open < LONGEST_LINK) {
    const close = text.indexOf(']', open);
    if (close < 0 || close === text.length - 1 || text[close + 1] === '(' && text.indexOf(')', close) < 0) limit = Math.min(limit, open);
  }
  const settled = /^[\s\S]*\s/u.exec(text.slice(0, limit))?.[0].length || 0;
  if (sealed && settled > key && settled < key + sealed[0].length) return key;
  const secret = SECRET_NAME.exec(text.slice(0, settled));
  return secret ? secret.index : settled;
}

/** @param {{ clean: (text: string) => string, publish: (text: string) => void }} options */
function createSafeAnswerStream({ clean, publish }) {
  let waiting = '';
  const release = (length) => {
    const text = clean(waiting.slice(0, length));
    waiting = waiting.slice(length);
    if (text) publish(text);
  };
  return Object.freeze({
    push(token) {
      waiting += String(token || '');
      if (!/\s/u.test(waiting)) return;
      const length = settledLength(waiting);
      if (length) release(length);
    },
    end() { if (waiting) release(waiting.length); }
  });
}

module.exports = { createSafeAnswerStream, settledLength };