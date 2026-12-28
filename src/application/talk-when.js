/**
 * @module application/talk-when
 * @description «Che cosa ci siamo detti martedì?»: riconosce quando si chiede di un discorso passato e di quale giorno.
 */
const DAY = 86_400_000;
const WEEKDAYS = ['domenica', 'lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const NUMBERS = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, quindici: 15, venti: 20, trenta: 30 };
const COUNT = `(\\d{1,3}|${Object.keys(NUMBERS).join('|')})`;

const plain = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[’`]/g, "'");
const midnight = (time, shift = 0) => { const day = new Date(time); return new Date(day.getFullYear(), day.getMonth(), day.getDate() + shift).getTime(); };
const count = (word) => Number(word) || NUMBERS[word] || 1;

/** La domanda riguarda ciò che ci si è detti, non il mondo. */
const ABOUT_TALK = /\b(?:parla(?:vamo|to|ti|vi)|dett[oaie]|dicevamo|dicev[io]|raccontat[oaie]|chiest[oaie]|ricord[iao]|rammenti|discuss[oaie]|conversazion[ei]|discors[oi]|propost[oaie]|consigliat[oaie]|promess[oaie])\b/;
const asksAboutTalk = (text) => ABOUT_TALK.test(plain(text));

/** @returns {{ from: number, to: number } | null} l'intervallo nominato, sempre nel passato */
function namedTime(text, now = Date.now()) {
  const said = plain(text), today = midnight(now);
  const span = (from, to) => ({ from, to: Math.min(to, now) });
  if (/\b(?:l'altro ieri|avantieri|ieri l'altro)\b/.test(said)) return span(midnight(now, -2), midnight(now, -1));
  if (/\bieri (?:sera|notte)\b|\bstanotte\b/.test(said)) return span(midnight(now, -1) + 17 * 3_600_000, today + 5 * 3_600_000);
  if (/\bieri mattina\b/.test(said)) return span(midnight(now, -1), midnight(now, -1) + 13 * 3_600_000);
  if (/\bieri\b/.test(said)) return span(midnight(now, -1), today);
  if (/\b(?:stamattina|stamani|questa mattina)\b/.test(said)) return span(today, today + 13 * 3_600_000);
  if (/\b(?:oggi|poco fa|prima)\b/.test(said) && !/\bprima (?:volta|di)\b/.test(said)) return span(today, now);
  let match = new RegExp(`\\b${COUNT} (giorn[oi]|settiman[ae]|mes[ei]|ann[oi]) fa\\b`).exec(said);
  if (match) {
    const many = count(match[1]);
    if (match[2].startsWith('giorn')) return span(midnight(now, -many), midnight(now, 1 - many));
    if (match[2].startsWith('settiman')) return span(midnight(now, -7 * many - 3), midnight(now, -7 * many + 4));
    const day = new Date(now);
    return match[2].startsWith('mes') ? span(new Date(day.getFullYear(), day.getMonth() - many, 1).getTime(), new Date(day.getFullYear(), day.getMonth() - many + 1, 1).getTime())
      : span(new Date(day.getFullYear() - many, 0, 1).getTime(), new Date(day.getFullYear() - many + 1, 0, 1).getTime());
  }
  const monday = midnight(now, -((new Date(now).getDay() + 6) % 7));
  if (/\bsettimana (?:scorsa|passata)\b|\bscorsa settimana\b/.test(said)) return span(midnight(monday, -7), monday);
  if (/\bquesta settimana\b/.test(said)) return span(monday, now);
  const date = new Date(now);
  if (/\bmese (?:scorso|passato)\b|\bscorso mese\b/.test(said)) return span(new Date(date.getFullYear(), date.getMonth() - 1, 1).getTime(), new Date(date.getFullYear(), date.getMonth(), 1).getTime());
  if (/\banno (?:scorso|passato)\b|\bscorso anno\b/.test(said)) return span(new Date(date.getFullYear() - 1, 0, 1).getTime(), new Date(date.getFullYear(), 0, 1).getTime());
  match = new RegExp(`\\b(?:(\\d{1,2})|primo)[°º]? (${MONTHS.join('|')})(?: (?:del )?(\\d{4}))?\\b`).exec(said);
  if (match) {
    const month = MONTHS.indexOf(match[2]), number = Number(match[1]) || 1;
    let from = new Date(Number(match[3]) || date.getFullYear(), month, number).getTime();
    if (from > now && !match[3]) from = new Date(date.getFullYear() - 1, month, number).getTime();
    return from <= now ? span(from, midnight(from, 1)) : null;
  }
  match = new RegExp(`\\b(?:a|ad|in|di|lo scorso) (${MONTHS.join('|')})\\b`).exec(said);
  if (match) {
    const month = MONTHS.indexOf(match[1]), year = month > date.getMonth() ? date.getFullYear() - 1 : date.getFullYear();
    return span(new Date(year, month, 1).getTime(), new Date(year, month + 1, 1).getTime());
  }
  match = new RegExp(`\\b(${WEEKDAYS.join('|')})\\b`).exec(said);
  if (match) {
    const back = (date.getDay() - WEEKDAYS.indexOf(match[1]) + 7) % 7 || 7;
    return span(midnight(now, -back), midnight(now, 1 - back));
  }
  return null;
}

module.exports = { asksAboutTalk, namedTime };