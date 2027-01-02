/**
 * @module shared/coming-days
 * @description Il calendario attorno a oggi, attaccato alla domanda quando parla di giorni: un modello lo legge bene,
 * ma sbaglia quasi sempre a contare. Lontano dalla domanda, in mezzo alle istruzioni, serve molto meno.
 */
const { letterCount } = require('./letter-count');
const { worldClock } = require('./world-clock');

const AHEAD = 14, BEHIND = 7;
const OPENING = 'CALENDARIO (del sistema: usa queste date, non calcolarle)';
const ABOUT_DAYS = /(?<![\p{L}\p{N}])(?:domani|dopodomani|ieri|altroieri|stasera|stanotte|giorn[oi]|settiman[ae]|weekend|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica|prossim[oaie]|scors[oaie]|scadenz[ae]|appuntament[oi]|ricordami|promemoria|tomorrow|yesterday|days?|weeks?|(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?![\p{L}\p{N}])/iu;

function comingDays(now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const [year, month, day] = today.split('-').map(Number);
  // Scritti come si dicono: «domenica 3 gennaio 2027», così tornano uguali nella risposta.
  const spoken = new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  // Si conta sul calendario, non sulle ore: il cambio dell'ora legale non sposta i giorni.
  const at = (offset) => spoken.format(new Date(Date.UTC(year, month - 1, day + offset)));
  const ahead = Array.from({ length: AHEAD }, (_, index) => `${index === 0 ? 'domani' : index === 1 ? 'dopodomani' : `tra ${index + 1} giorni`} ${at(index + 1)}`);
  const behind = Array.from({ length: BEHIND }, (_, index) => `${index === 0 ? 'ieri' : `${index + 1} giorni fa`} ${at(-index - 1)}`);
  return `${OPENING}: oggi ${at(0)}; ${ahead.join('; ')}. Passati: ${behind.join('; ')}.`;
}

/** Il testo con in coda ciò che il sistema sa già contare: giorni, ore delle altre città, lettere di una parola. */
function withCalendar(content, { question = content, now, timeZone } = {}) {
  const clock = worldClock(question, { now, timeZone });
  const text = [String(content || ''), clock, String(content || '').includes('LETTERE (contate') ? '' : letterCount(question)].filter(Boolean).join('\n\n');
  return ABOUT_DAYS.test(String(question || '')) && !text.includes(OPENING) ? `${text}\n\n${comingDays(now, timeZone)}` : text;
}

module.exports = { comingDays, withCalendar };