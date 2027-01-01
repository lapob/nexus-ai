/**
 * @module shared/letter-count
 * @description Le lettere di una parola contate dal sistema: un modello legge a pezzi più grandi di una lettera e, da solo, le sbaglia.
 */
const OPENING = 'LETTERE (contate dal sistema: usa questi numeri, non ricontarle)';
const ABOUT_LETTERS = /(?<![\p{L}\p{N}])(?:quant[ei]\s+(?:lettere|vocali|consonanti|volte|["“«']?\p{L}["”»']?\s+(?:ci\s+sono|ha|contiene|compa\p{L}+))|(?:scrivi|leggi|come\s+si\s+(?:scrive|legge))\p{L}*[^.?!]{0,60}(?:al\s+contrario|alla\s+rovescia)|how\s+many\s+(?:letters|times|\p{L}['’]?s?\s+(?:are|in)))(?![\p{L}\p{N}])/iu;
const QUOTED = /["“«]\s*(\p{L}[\p{L}'’-]{1,39})\s*["”»]/gu;
const NAMED = /(?<![\p{L}])(?:parola|nome|word)\s+(?!["“«])(\p{L}[\p{L}'’-]{1,39})/giu;
const LAST = /(?<![\p{L}])(?:in|ha|nel|nella|contiene)\s+(\p{L}[\p{L}'’-]{2,39})\s*[?!.…]*\s*$/iu;

function letterCount(question) {
  const text = String(question || '').trim();
  if (text.length > 240 || !ABOUT_LETTERS.test(text)) return '';
  const quoted = [...text.matchAll(QUOTED)].map((match) => match[1]), named = [...text.matchAll(NAMED)].map((match) => match[1]);
  const found = quoted.length ? quoted : named.length ? named : LAST.exec(text)?.slice(1) ?? [];
  const words = [...new Set(found.map((word) => word.toLocaleLowerCase('it-IT')))].slice(0, 3);
  if (!words.length) return '';
  return `${OPENING}: ${words.map((word) => {
    const letters = [...word.normalize('NFC')].filter((letter) => /\p{L}/u.test(letter));
    const counts = letters.reduce((seen, letter) => seen.set(letter, (seen.get(letter) || 0) + 1), new Map());
    return `«${word}» = ${letters.join('-')}, ${letters.length} lettere; ${[...counts].map(([letter, count]) => `${letter}: ${count}`).join(', ')}; al contrario ${letters.toReversed().join('')}`;
  }).join('. ')}.`;
}

module.exports = { letterCount };