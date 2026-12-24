/**
 * @module application/text-facts
 * @description Risposte esatte su lettere, parole e ordinamenti. Un modello linguistico legge gruppi di lettere, non lettere:
 * contare e rovesciare spetta al codice. Riconosce solo domande intere e inequivocabili; il resto va al modello.
 */

const WORD = "[\\p{L}\\p{M}\\d'’-]{1,60}";
const QUOTED = `["“«'‘]?(${WORD})["”»'’]?`;
const END = '[?!.\\s]*';
const LETTER_COUNT = new RegExp(`^(?:quante\\s+volte\\s+(?:compare|c['’]è|appare|si\\s+trova)\\s+la\\s+lettera\\s+["“«'‘]?(\\p{L})["”»'’]?\\s+(?:nella\\s+parola|in)|quante\\s+(?:lettere\\s+)?["“«'‘]?(\\p{L})["”»'’]?\\s+(?:ci\\s+sono|ha|contiene)\\s+(?:nella\\s+parola|la\\s+parola|in)|how\\s+many\\s+(?:letter\\s+)?["“'‘]?(\\p{L})["”'’]?(?:['’]?s)?\\s+(?:are\\s+)?(?:there\\s+)?in(?:\\s+the\\s+word)?)\\s+${QUOTED}${END}$`, 'iu');
const LENGTH = new RegExp(`^(?:di\\s+)?quante\\s+lettere\\s+(?:ha|contiene|ci\\s+sono\\s+(?:nella|in)|è\\s+composta)\\s*(?:la\\s+)?(?:parola\\s+)?${QUOTED}${END}(solo\\s+il\\s+numero)?${END}$`, 'iu');
const REVERSE = new RegExp(`^(?:(?:mi\\s+)?(?:scrivi(?:mi)?|dimmi)\\s+(?:la\\s+parola\\s+)?${QUOTED}\\s+al\\s+contrario|(?:rovescia|inverti|reverse)\\s+(?:la\\s+parola\\s+|the\\s+word\\s+)?${QUOTED})${END}$`, 'iu');
const SORT = /^(?:(?:mi\s+)?(?:metti|ordina|disponi)(?:mi)?\s+(?:in\s+ordine\s+alfabetico|alfabeticamente)|sort\s+alphabetically)\s*(?:queste\s+parole|questi\s+nomi|these\s+words)?\s*:?\s*([^:\n?]{3,2000}?)[.\s]*$/iu;
const OCCURRENCES = /^quante\s+volte\s+(?:compare|c['’]è|appare)\s+(?:la\s+parola\s+)?["“«]([\p{L}\d'’-]{1,60})["”»](?:\s+(?:in|nel)\s+(?:questo\s+testo|questa\s+frase|testo|seguente\s+testo))?\s*[?:]\s*([\s\S]{3,60000})$/iu;

const letters = (word) => [...new Intl.Segmenter('it', { granularity: 'grapheme' }).segment(word)].map((part) => part.segment);
const base = (letter) => letter.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('it');
const times = (count) => (count === 1 ? 'una volta' : `${count} volte`);

/** @returns {string|null} risposta esatta, oppure null se la domanda non è una di queste. */
function deterministicTextReply(question = '') {
  const text = String(question || '').normalize('NFC').trim();
  if (!text || text.length > 61_000 || /```/u.test(text)) return null;

  const count = text.length < 220 && text.match(LETTER_COUNT);
  if (count) {
    const letter = count[1] || count[2] || count[3]; const word = count[4];
    const positions = letters(word).flatMap((item, index) => (base(item) === base(letter) ? [index + 1] : []));
    if (/^how/iu.test(text)) return `The letter "${letter}" appears ${positions.length} ${positions.length === 1 ? 'time' : 'times'} in "${word}".`;
    if (!positions.length) return `La lettera «${letter}» non compare in «${word}»: 0 volte.`;
    return `La lettera «${letter}» compare **${positions.length}** ${positions.length === 1 ? 'volta' : 'volte'} in «${word}» (posizion${positions.length === 1 ? 'e' : 'i'} ${positions.join(', ')}).`;
  }
  const length = text.length < 220 && text.match(LENGTH);
  if (length) {
    const total = letters(length[1]).filter((item) => /\p{L}/u.test(item)).length;
    return length[2] ? String(total) : `«${length[1]}» ha **${total}** letter${total === 1 ? 'a' : 'e'}.`;
  }
  const reverse = text.length < 220 && text.match(REVERSE);
  if (reverse) return letters(reverse[1] || reverse[2]).reverse().join('');

  const sort = text.match(SORT);
  if (sort) {
    const items = sort[1].split(/\s*[,;]\s*/u).map((item) => item.trim()).filter(Boolean);
    // Solo elenchi veri separati da virgole: una frase o un'altra richiesta in coda va al modello.
    if (items.length < 2 || items.length > 200 || items.some((item) => item.split(/\s+/u).length > 4)) return null;
    return items.sort(new Intl.Collator(/^sort/iu.test(text) ? 'en' : 'it', { sensitivity: 'base', numeric: true }).compare).join(', ');
  }
  const occurrences = text.match(OCCURRENCES);
  if (occurrences) {
    const wanted = occurrences[1].toLocaleLowerCase('it');
    const total = (occurrences[2].toLocaleLowerCase('it').match(/[\p{L}\p{M}\d]+(?:['’-][\p{L}\p{M}\d]+)*/gu) || []).filter((word) => word === wanted).length;
    return `La parola «${occurrences[1]}» compare **${times(total)}**${total === 1 ? ' (1)' : ''}.`;
  }
  return null;
}

module.exports = { deterministicTextReply };