/**
 * @module shared/world-clock
 * @description L'ora nelle altre città, dal sistema e non a memoria: fusi e ora legale sono la cosa che un modello sbaglia più
 * spesso con più sicurezza.
 */
const OPENING = 'ORE NEL MONDO (del sistema: usa queste, non calcolarle)';
const ABOUT_TIME = /(?<![\p{L}\p{N}])(?:che or[ae]|a che ora|or[ae]rio|fus[oi]|ora locale|ore avanti|ore indietro|sono le|what time|time ?zone|time in)(?![\p{L}\p{N}])/iu;
const PLACES = {
  'Asia/Tokyo': 'tokyo|giappone|osaka|kyoto|japan', 'America/New_York': 'new york|washington|boston|miami|filadelfia|atlanta', 'America/Chicago': 'chicago|dallas|houston', 'America/Denver': 'denver',
  'America/Los_Angeles': 'los angeles|san francisco|california|las vegas|seattle|san diego', 'America/Toronto': 'toronto|montreal', 'America/Mexico_City': 'città del messico|messico', 'America/Sao_Paulo': 'san paolo|rio de janeiro|brasile',
  'America/Argentina/Buenos_Aires': 'buenos aires|argentina', 'America/Bogota': 'bogot[aà]|colombia', 'America/Lima': 'lima|perù', 'America/Santiago': 'santiago del cile|cile', 'America/Havana': 'cuba|l[’\']avana',
  'Europe/Rome': 'roma|milano|italia|napoli|torino', 'Europe/London': 'londra|inghilterra|regno unito|london', 'Europe/Lisbon': 'lisbona|portogallo', 'Europe/Madrid': 'madrid|barcellona|spagna', 'Atlantic/Canary': 'canarie|tenerife',
  'Europe/Paris': 'parigi|francia', 'Europe/Berlin': 'berlino|germania', 'Europe/Athens': 'atene|grecia', 'Europe/Istanbul': 'istanbul|turchia', 'Europe/Moscow': 'mosca', 'Europe/Kyiv': 'kiev|ucraina', 'Atlantic/Reykjavik': 'islanda|reykjavik',
  'Africa/Cairo': 'il cairo|cairo|egitto', 'Africa/Casablanca': 'marocco|marrakech|casablanca', 'Africa/Nairobi': 'nairobi|kenya|zanzibar', 'Africa/Johannesburg': 'johannesburg|sudafrica|cape town|città del capo',
  'Asia/Dubai': 'dubai|abu dhabi|emirati', 'Asia/Jerusalem': 'gerusalemme|tel aviv|israele', 'Asia/Kolkata': 'india|mumbai|delhi|nuova delhi', 'Asia/Shanghai': 'pechino|shanghai|cina', 'Asia/Hong_Kong': 'hong kong', 'Asia/Singapore': 'singapore',
  'Asia/Bangkok': 'bangkok|thailandia|phuket', 'Asia/Seoul': 'seul|corea|seoul', 'Asia/Makassar': 'bali', 'Asia/Manila': 'manila|filippine', 'Indian/Maldives': 'maldive', 'Australia/Sydney': 'sydney|melbourne', 'Australia/Perth': 'perth',
  'Pacific/Auckland': 'auckland|nuova zelanda', 'Pacific/Honolulu': 'hawaii|honolulu'
};
const CITIES = Object.entries(PLACES).map(([zone, names]) => [zone, new RegExp(`(?<![\\p{L}\\p{N}])(${names})(?![\\p{L}\\p{N}])`, 'iu')]);

/** Minuti di differenza da Greenwich in quel momento, ora legale compresa. */
function offsetAt(timeZone, now) {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  return Math.round((Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) - Math.floor(now.getTime() / 60_000) * 60_000) / 60_000);
}

const hours = (minutes) => `${Math.floor(minutes / 60)}${minutes % 60 ? ` ore e ${minutes % 60} minuti` : minutes === 60 ? ' ora' : ' ore'}`;

function worldClock(question, { now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone } = {}) {
  const text = String(question || '');
  if (!ABOUT_TIME.test(text)) return '';
  const here = offsetAt(timeZone, now);
  const lines = CITIES.flatMap(([zone, names]) => {
    const name = names.exec(text)?.[1];
    if (!name || zone === timeZone) return [];
    const ahead = offsetAt(zone, now) - here;
    const local = new Intl.DateTimeFormat('it-IT', { timeZone: zone, weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(now);
    return [`${name}: adesso ${local}, ${ahead ? `${hours(Math.abs(ahead))} ${ahead > 0 ? 'avanti' : 'indietro'} rispetto a qui` : 'la stessa ora di qui'}`];
  }).slice(0, 6);
  if (!lines.length) return '';
  return `${OPENING}: qui adesso ${new Intl.DateTimeFormat('it-IT', { timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(now)} (${timeZone}); ${lines.join('; ')}.`;
}

module.exports = { worldClock };