/**
 * @module voice/spoken-italian
 * @description Numeri, orari, date, prezzi e misure scritti come li direbbe una persona, per una voce che legge solo parole.
 */

// #region 01 — Numeri a parole

const UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
const TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

function underThousand(value) {
  const hundreds = Math.floor(value / 100), rest = value % 100;
  let word = hundreds ? `${hundreds > 1 ? UNITS[hundreds] : ''}cento` : '';
  if (!rest) return word;
  if (rest < 20) return word + UNITS[rest];
  const tens = TENS[Math.floor(rest / 10)], unit = rest % 10;
  if (!unit) return word + tens;
  word += unit === 1 || unit === 8 ? tens.slice(0, -1) : tens;
  return word + (unit === 3 ? 'tré' : UNITS[unit]);
}

/** Un numero intero a parole; oltre i miliardi si leggono le cifre. */
function integerWords(input) {
  const digits = String(input).replace(/^0+(?=\d)/, '');
  if (digits.length > 12) return digitWords(digits);
  let value = Number(digits);
  if (!value) return UNITS[0];
  const parts = [];
  for (const [size, one, many] of [[1e9, 'un miliardo', 'miliardi'], [1e6, 'un milione', 'milioni']]) {
    const count = Math.floor(value / size);
    if (count) parts.push(count === 1 ? one : `${underThousand(count)} ${many}`);
    value %= size;
  }
  const thousands = Math.floor(value / 1_000), rest = value % 1_000;
  const small = (thousands ? (thousands === 1 ? 'mille' : `${underThousand(thousands).replace(/tré$/, 'tre')}mila`) : '') + (rest ? underThousand(rest) : '');
  if (small) parts.push(small);
  return parts.join(' ');
}

const digitWords = (digits) => [...String(digits)].map((digit) => UNITS[digit]).join(' ');

/** «1.250», «12,5», «0,05», «-3». */
function numberWords(text) {
  const negative = /^[-−]/.test(text), clean = text.replace(/^[-−+]/, '');
  const [whole, decimals = ''] = clean.replace(/\.(?=\d{3}(?:\D|$))/g, '').split(',');
  const tail = decimals ? ` virgola ${decimals.length > 3 || decimals.startsWith('0') ? digitWords(decimals) : integerWords(decimals)}` : '';
  return `${negative ? 'meno ' : ''}${integerWords(whole)}${tail}`;
}

// #endregion

// #region 02 — Misure, orari, date e prezzi

const MEASURES = Object.freeze({
  '%': ['per cento', 'per cento'], '°C': ['grado', 'gradi'], '°': ['grado', 'gradi'], TB: ['terabyte', 'terabyte'], GB: ['gigabyte', 'gigabyte'], MB: ['megabyte', 'megabyte'], KB: ['kilobyte', 'kilobyte'], kB: ['kilobyte', 'kilobyte'],
  'GB/s': ['gigabyte al secondo', 'gigabyte al secondo'], 'MB/s': ['megabyte al secondo', 'megabyte al secondo'], Mbps: ['megabit al secondo', 'megabit al secondo'], Gbps: ['gigabit al secondo', 'gigabit al secondo'],
  'km/h': ['chilometro all’ora', 'chilometri all’ora'], km: ['chilometro', 'chilometri'], cm: ['centimetro', 'centimetri'], mm: ['millimetro', 'millimetri'], m: ['metro', 'metri'], kg: ['chilo', 'chili'], g: ['grammo', 'grammi'],
  ml: ['millilitro', 'millilitri'], l: ['litro', 'litri'], kWh: ['chilowattora', 'chilowattora'], kW: ['chilowatt', 'chilowatt'], W: ['watt', 'watt'], GHz: ['gigahertz', 'gigahertz'], MHz: ['megahertz', 'megahertz'], Hz: ['hertz', 'hertz'],
  ms: ['millisecondo', 'millisecondi'], min: ['minuto', 'minuti'], h: ['ora', 'ore'], fps: ['fotogramma al secondo', 'fotogrammi al secondo']
});
const MEASURE = Object.keys(MEASURES).sort((a, b) => b.length - a.length).join('|');
const MONEY = Object.freeze({ '€': ['euro', 'euro'], $: ['dollaro', 'dollari'], '£': ['sterlina', 'sterline'] });
const NUMBER = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:,\\d+)?';

const counted = (text, [one, many]) => {
  if (text !== '1') return `${numberWords(text)} ${many}`;
  if (one === 'per cento') return `uno ${one}`;
  return one.endsWith('a') && one !== 'chilowattora' ? (/^[aeiou]/.test(one) ? `un’${one}` : `una ${one}`) : `un ${one}`;
};

function price(amount, sign) {
  const [whole, cents = ''] = amount.split(',');
  const words = counted(whole, MONEY[sign]);
  const rest = Number(cents.padEnd(2, '0').slice(0, 2));
  if (!rest) return words;
  return Number(whole.replace(/\./g, '')) ? `${words} e ${integerWords(rest)}` : `${integerWords(rest)} centesimi`;
}

function hour(hours, minutes) {
  const start = Number(hours) === 1 ? 'una' : Number(hours) === 0 ? 'zero' : integerWords(hours);
  return Number(minutes) ? `${start} e ${integerWords(minutes)}` : Number(hours) === 0 ? 'zero e zero' : start;
}

function day(number, month, year) {
  const known = MONTHS[Number(month) - 1];
  if (!known || Number(number) < 1 || Number(number) > 31) return null;
  return `${Number(number) === 1 ? 'primo' : integerWords(number)} ${known}${year ? ` ${integerWords(year.length === 2 ? `20${year}` : year)}` : ''}`;
}

/** Il nome dopo «1» decide tra uno, un e una; solo parole comuni, per non sbagliare il resto. */
const SINGLES = Object.freeze({ ora: 'un’', volta: 'una ', settimana: 'una ', persona: 'una ', pagina: 'una ', scheda: 'una ', domanda: 'una ', immagine: 'un’', email: 'un’', notifica: 'una ',
  giorno: 'un ', mese: 'un ', anno: 'un ', minuto: 'un ', secondo: 'un ', euro: 'un ', grado: 'un ', file: 'un ', messaggio: 'un ', programma: 'un ', gioco: 'un ', chilo: 'un ', litro: 'un ', metro: 'un ', chilometro: 'un ', gigabyte: 'un ', milione: 'un ', miliardo: 'un ' });

// #endregion

// #region 03 — Una frase intera

const SHORT = Object.freeze([[/\becc\.(?=\s*$)/giu, 'eccetera.'], [/\becc\.?(?![\p{L}])/giu, 'eccetera'], [/\bad es\./giu, 'ad esempio'], [/\bes\.(?=\s)/giu, 'esempio'], [/\bsig\.ra\b/giu, 'signora'], [/\bsig\./giu, 'signor'],
  [/\bdott\.ssa\b/giu, 'dottoressa'], [/\bdott\./giu, 'dottor'], [/\bcirca\s+~/giu, 'circa '], [/~\s?(?=\d)/gu, 'circa '], [/\s&\s/gu, ' e ']]);
const alone = (pattern, flags = 'gu') => new RegExp(`(?<![\\p{L}\\d.,/:])(?:${pattern})(?![\\p{L}\\d]|[.,/:]\\d)`, flags);

function spokenItalian(value) {
  let text = String(value || '');
  for (const [pattern, word] of SHORT) text = text.replace(pattern, word);
  if (!/\d/.test(text)) return text;
  return text
    .replace(alone('(\\d{4})-(\\d{2})-(\\d{2})'), (all, year, month, number) => day(number, month, year) || all)
    .replace(alone('(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}|\\d{2})'), (all, number, month, year) => (all.includes('/') || year.length === 4 ? day(number, month, year) : null) || all)
    .replace(/(?<=\b(?:il|dal|al|del|entro il|lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica) )(\d{1,2})\/(\d{1,2})(?![\d/])/giu, (all, number, month) => day(number, month) || all)
    .replace(alone('([01]?\\d|2[0-4]):([0-5]\\d)(?::[0-5]\\d)?'), (_all, hours, minutes) => hour(hours, minutes))
    .replace(alone('\\d+(?:\\.\\d+){2,}'), (all) => (/^\d{1,3}(?:\.\d{3})+$/.test(all) ? integerWords(all.replace(/\./g, '')) : all.split('.').map(integerWords).join(' punto ')))
    .replace(new RegExp(`(?<![\\p{L}\\d.,])(${NUMBER})\\s?([€$£])(?![\\p{L}\\d])`, 'gu'), (_all, amount, sign) => price(amount, sign))
    .replace(new RegExp(`([€$£])\\s?(${NUMBER})(?![\\p{L}\\d])`, 'gu'), (_all, sign, amount) => price(amount, sign))
    .replace(new RegExp(`(?<![\\p{L}\\d.,])([-−]?(?:${NUMBER}))\\s?(${MEASURE})(?![\\p{L}\\d/])`, 'gu'), (_all, amount, unit) => counted(amount, MEASURES[unit]))
    .replace(/(?<![\p{L}\d.,])1°(?=\s)/gu, 'primo')
    .replace(new RegExp(`(?<![\\p{L}\\d.,])1 (${MONTHS.join('|')})\\b`, 'giu'), 'primo $1')
    .replace(/(?<![\p{L}\d.,/:])1 (\p{L}+)/gu, (all, noun) => (Object.hasOwn(SINGLES, noun) ? `${SINGLES[noun]}${noun}` : all))
    .replace(/(?<=\d)\s*[x×]\s*(?=\d)/gu, ' per ').replace(/(?<=\d)\s*\+\s*(?=\d)/gu, ' più ').replace(/(?<=\d)\s*÷\s*(?=\d)/gu, ' diviso ').replace(/(?<=\d)\s*=\s*(?=[-−]?\d)/gu, ' uguale ').replace(/(?<=\d)\s+[-−]\s+(?=\d)/gu, ' meno ')
    .replace(/(?<![\p{L}\d.,/:])(\d+)[-–](\d+)(?![\p{L}\d.,/:-]*\d)/gu, '$1 a $2')
    .replace(/(?<![\p{L}\d.,/:])(\d+)\.(\d{1,2})(?![\d.]*\d)/gu, (_all, whole, rest) => `${integerWords(whole)} punto ${rest.startsWith('0') ? digitWords(rest) : integerWords(rest)}`)
    .replace(/(?<![\p{L}\d.,/:])(?:0\d{2,}|\d{9,})(?![\d,]|\.\d)/gu, digitWords)
    .replace(new RegExp(`(?<![\\p{L}\\d.,/:])[-−]?(?:${NUMBER})(?![\\p{L}\\d/]|[.,:]\\d)`, 'gu'), numberWords);
}

// #endregion

module.exports = { integerWords, spokenItalian };