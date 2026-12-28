/**
 * @module voice/heard-names
 * @description Rimette a posto i nomi dei programmi trascritti a orecchio: «apri stim», «apristi in» → «apri Steam». Agisce
 * solo dopo un verbo che vuole un programma e solo se il suono è quasi lo stesso.
 */
const VERBS = 'apri|aprimi|riapri|avvia|avviami|lancia|chiudi|chiudimi';
const VERB = new RegExp(`\\b(${VERBS})\\b(\\s+|$)`, 'giu');
/** Verbo attaccato al nome: «apristim». Le parole vere che iniziano così non si toccano. */
const GLUED = new RegExp(`\\b(${VERBS})(?!(?:l[oaei]|tel[oa]|mi|ti|ci|re|rl[oaei]|le|t[oaei]|te|amo|ò|r?à|rò|rai|rebbe|mo|no|r|sti|ste|va|vo)\\b)([\\p{L}]{2,})`, 'giu');
const STOPS = new Set(['e', 'ed', 'poi', 'o', 'su', 'con', 'adesso', 'ora', 'subito']);

/** Come suona a un orecchio italiano. */
function sound(value) {
  return String(value).toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/g, '')
    .replace(/ea|ee|ie/g, 'i').replace(/oo|ou/g, 'u').replace(/ph/g, 'f').replace(/sh/g, 's').replace(/ck|ch|q|c(?![ei])/g, 'k').replace(/y|j/g, 'i').replace(/w/g, 'u')
    .replace(/x/g, 'ks').replace(/h/g, '').replace(/(.)\1+/g, '$1');
}

/** Un nome inglese si dice anche all'inglese: «Brave» arriva come «breiv». */
const soundsOf = (label) => [...new Set([sound(label), sound(label.replace(/a([^aeiou\W])e\b/gi, 'ei$1'))])];

function distance(left, right) {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= right.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
    row = next;
  }
  return row[right.length];
}

const slack = (length) => (length < 4 ? 0 : length < 8 ? 1 : 2);

function closest(words, names) {
  let best = null;
  for (let count = Math.min(3, words.length); count >= 1; count -= 1) {
    const heard = sound(words.slice(0, count).join(''));
    if (heard.length < 2) continue;
    for (const name of names) {
      if (name.sound[0] !== heard[0]) continue;
      const far = distance(heard, name.sound);
      if (far <= slack(name.sound.length) && (!best || far < best.far)) best = { far, count, label: name.label };
    }
  }
  return best;
}

/** @param {string} text @param {string[]} labels nomi dei programmi del PC */
function mendNames(text, labels) {
  const names = labels.flatMap((label) => soundsOf(label).map((heard) => ({ label, sound: heard }))).filter((name) => name.sound.length >= 3);
  if (!names.length) return text;
  const loose = String(text).replace(GLUED, (whole, verb, rest) => (closest(rest.split(/\s+/), names) || /^sti$/i.test(rest) ? `${verb} ${rest}` : whole))
    .replace(new RegExp(`\\b(${VERBS})sti(?=\\s+(?:in|im)\\b)`, 'giu'), '$1 sti');
  let out = '', from = 0;
  for (const match of loose.matchAll(VERB)) {
    const start = match.index + match[0].length;
    if (start < from) continue;
    const words = [];
    for (const word of loose.slice(start).matchAll(/[\p{L}\p{N}'’.+-]+/gu)) {
      if (words.length === 3 || STOPS.has(word[0].toLowerCase()) || words.length && /[,.;!?]/.test(loose.slice(start + words.at(-1).end, start + word.index))) break;
      words.push({ text: word[0].replace(/[.]+$/, ''), end: word.index + word[0].replace(/[.]+$/, '').length });
    }
    const found = closest(words.map((word) => word.text), names);
    if (!found) continue;
    out += loose.slice(from, start) + found.label;
    from = start + words[found.count - 1].end;
  }
  return out ? out + loose.slice(from) : loose === text ? text : loose;
}

module.exports = { mendNames };