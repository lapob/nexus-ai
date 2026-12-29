/**
 * @module remote/assistant-clock
 * @description Sveglie, timer e promemoria detti all’assistente. Li tiene l'orologio del telefono o del polso: suonano anche a PC spento.
 */

// #region Ore e durate dette a parole

const UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
const TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta'];
const WORDS = new Map([...UNITS.map((word, index) => [word, index]), ['un', 1], ['una', 1]]);
for (let ten = 2; ten < TENS.length; ten += 1) {
  WORDS.set(TENS[ten], ten * 10);
  for (let unit = 1; unit < 10; unit += 1) WORDS.set(`${unit === 1 || unit === 8 ? TENS[ten].slice(0, -1) : TENS[ten]}${UNITS[unit]}`, ten * 10 + unit);
}
const N = `(?:\\d{1,3}|${[...WORDS.keys()].sort((left, right) => right.length - left.length).join('|')})`;
const LASTING = `(?:mezz ora|(?:un )?quarto d ora|(?:tre )?quarti d ora|(?:un ora|${N} or[ae])(?: e (?:mezz[ao]|un quarto|${N}(?: minut[oi])?))?|${N} minut[oi](?: e (?:mezzo|${N} second[oi]))?|${N} second[oi])`;
const MOMENT = `(?:mezzanotte|mezzogiorno|${N}(?:(?: e|[ .])? ?(?:mezz[ao]|un quarto|tre quarti|${N})| meno (?:un quarto|${N}))?)(?: (?:di|del|della) (?:mattina|mattino|pomeriggio|sera|notte))?`;
/** Prima dell'alba «domani» è ancora la mattina che viene. */
const NIGHT_END = 5 * 60;
const LONGEST_S = 24 * 60 * 60;

const count = (word) => (/^\d+$/.test(word) ? Number(word) : WORDS.get(word));

function seconds(text) {
  if (text === 'mezz ora') return 1_800;
  if (/^(?:un )?quarto d ora$/.test(text)) return 900;
  if (/quarti d ora$/.test(text)) return 2_700;
  let match = text.match(new RegExp(`^(?:un ora|(${N}) or[ae])(?: e (.+))?$`));
  if (match) {
    const hours = match[1] ? count(match[1]) : 1, rest = match[2] || '';
    return hours * 3_600 + (/^mezz/.test(rest) ? 1_800 : rest === 'un quarto' ? 900 : rest ? count(rest.split(' ')[0]) * 60 : 0);
  }
  match = text.match(new RegExp(`^(${N}) minut[oi](?: e (.+))?$`));
  if (match) return count(match[1]) * 60 + (match[2] === 'mezzo' ? 30 : match[2] ? count(match[2].split(' ')[0]) : 0);
  match = text.match(new RegExp(`^(${N}) second[oi]$`));
  return match ? count(match[1]) : 0;
}

/** L'ora detta, come prossima occasione: «alle 7» detto di sera è domattina. null se non è un'ora. */
function moment(text, { tomorrow, waking, now }) {
  const [, spoken, part = ''] = text.match(/^(.+?)(?: (?:di|del|della) (mattina|mattino|pomeriggio|sera|notte))?$/);
  let hour, minute = 0;
  if (spoken === 'mezzanotte') hour = 0;
  else if (spoken === 'mezzogiorno') hour = 12;
  else {
    const match = spoken.match(new RegExp(`^(${N})(?:(?: e|[ .])? ?(mezz[ao]|un quarto|tre quarti|${N})| meno (un quarto|${N}))?$`));
    if (!match) return null;
    hour = count(match[1]);
    if (match[2]) minute = /^mezz/.test(match[2]) ? 30 : match[2] === 'un quarto' ? 15 : match[2] === 'tre quarti' ? 45 : count(match[2]);
    if (match[3]) { minute = 60 - (match[3] === 'un quarto' ? 15 : count(match[3])); hour = (hour + 23) % 24; }
  }
  if (!(hour <= 24 && minute < 60)) return null;
  hour %= 24;
  if ((part === 'pomeriggio' || part === 'sera') && hour < 12) hour += 12;
  const today = new Date(now), clock = today.getHours() * 60 + today.getMinutes();
  // «Alle 6» detto alle tre del pomeriggio è stasera; una sveglia invece è domattina.
  if (!part && !tomorrow && !waking && hour > 0 && hour < 12 && hour * 60 + minute <= clock && (hour + 12) * 60 + minute > clock) hour += 12;
  return { hour, minute };
}

const simple = (word) => word.normalize('NFD').replace(/[\u0300-\u036f]|[^\p{L}\p{N}]/gu, '').toLowerCase();
/** Il promemoria con le parole come sono state dette: accenti e nomi propri compresi. */
function title(text, spoken) {
  const said = new Map(String(spoken || '').split(/[\s'’]+/).map((word) => [simple(word), word.replace(/[.,;:!?]+$/, '')]));
  const clean = String(text || '').trim().slice(0, 80).split(' ').map((word) => said.get(word) || word).join(' ');
  return clean ? clean[0].toUpperCase() + clean.slice(1) : '';
}
/** Promettere un avviso che suonerebbe il giorno sbagliato è peggio che dirlo. */
const TOO_FAR = 'Posso avvisarti entro le prossime ventiquattro ore. Ripetimelo più tardi, oppure me lo segno e basta.';
function ringsWrongDay(text, { hour, minute }, now) {
  if (/\b(?:dopodomani|(?:lune|marte|mercole|giove|vener)d[iì]|sabato|domenica|settimana|mese)(?![\p{L}])/iu.test(text)) return true;
  const today = new Date(now), clock = today.getHours() * 60 + today.getMinutes();
  return /\bdomani\b/i.test(text) && clock >= NIGHT_END && hour * 60 + minute > clock;
}
const face = ({ hour, minute }) => `${hour}:${String(minute).padStart(2, '0')}`;

function lasting(total) {
  const hours = Math.floor(total / 3_600), minutes = Math.floor((total % 3_600) / 60), rest = total % 60, parts = [];
  if (hours) parts.push(hours === 1 ? 'un’ora' : `${hours} ore`);
  if (minutes) parts.push(minutes === 1 ? 'un minuto' : `${minutes} minuti`);
  if (rest) parts.push(`${rest} secondi`);
  return parts.join(' e ');
}

// #endregion
// #region Frasi

/** Che cosa si dice di una sveglia o di un timer appena messi. */
function clockSaying(command) {
  if (command.do === 'timer') return command.label ? `Tra ${lasting(command.seconds)} te lo ricordo.` : `Timer di ${lasting(command.seconds)}.`;
  return command.label ? `Alle ${face(command)} te lo ricordo.` : `Sveglia alle ${face(command)}.`;
}

const answer = (command) => ({ commands: [command], say: clockSaying(command) });

const TIMERS = [
  new RegExp(`^(?:(?:metti|imposta|avvia|fai partire|fammi|mi metti) )?(?:un |il )?(?:timer|conto alla rovescia) (?:di |da |per |a )?(?<time>${LASTING})(?: (?:per|di) (?<what>.+))?$`),
  new RegExp(`^(?:svegliami|avvisami|ricordami|avvertimi|chiamami) (?:tra|fra) (?<time>${LASTING})(?: (?:di|che|per) (?<what>.+))?$`),
  new RegExp(`^(?:ricordami|avvisami|avvertimi) (?:di|che) (?<what>.+) (?:tra|fra) (?<time>${LASTING})$`),
  new RegExp(`^(?:tra|fra) (?<time>${LASTING}) (?:svegliami|(?:ricordami|avvisami|avvertimi)(?: (?:di|che) (?<what>.+))?)$`)
];
const DAY = '(?:(?<day>domani|oggi|stasera|stanotte)(?: (?:mattina|sera|pomeriggio))? )?';
const ALARMS = [
  new RegExp(`^(?:svegliami|sveglia|(?:metti|imposta|mi metti|fammi)(?: la| una)? sveglia|ricordami|avvisami|avvertimi) ${DAY}(?:alle|all|per le|a|per l) (?<time>${MOMENT})(?: (?:di|che|per) (?<what>.+))?$`),
  new RegExp(`^(?:ricordami|avvisami|avvertimi) (?:di|che) (?<what>.+?) ${DAY}(?:alle|all|a) (?<time>${MOMENT})$`),
  new RegExp(`^${DAY}(?:alle|all|a) (?<time>${MOMENT}) (?:svegliami|(?:ricordami|avvisami|avvertimi)(?: (?:di|che) (?<what>.+))?)$`)
];

/**
 * @param {string} text frase già ripulita dalle cortesie
 * @returns {{commands: object[], say: string}|null}
 */
function clockOrder(said, { now = Date.now(), spoken = '' } = {}) {
  const text = said.replace(/\s*,\s*/g, ' ');
  for (const pattern of TIMERS) {
    const found = text.match(pattern)?.groups;
    if (!found) continue;
    const total = seconds(found.time), label = title(found.what, spoken);
    if (!(total > 0 && total <= LONGEST_S)) return null;
    return answer({ do: 'timer', seconds: total, label });
  }
  for (const pattern of ALARMS) {
    const found = text.match(pattern)?.groups;
    if (!found) continue;
    const evening = found.day === 'stasera' && !/ (?:di|del|della) /.test(found.time) ? `${found.time} di sera` : found.time;
    const at = moment(evening, { tomorrow: found.day === 'domani', waking: /svegli/.test(text), now }), label = title(found.what, spoken);
    if (!at) return null;
    // L'orologio suona alla prossima occasione: domani a un'ora che oggi deve ancora passare non si può promettere.
    if (ringsWrongDay(text, at, now)) return { commands: [], say: TOO_FAR };
    return answer({ do: 'alarm', ...at, label });
  }
  return null;
}

const SWITCH = '(?<verb>spegni|spegnere|riavvia|riavviare) (?:il |questo )?(?:pc|computer|p c)';
const LATER = [
  new RegExp(`^${SWITCH} (?:tra|fra) (?<time>${LASTING})$`), new RegExp(`^(?:tra|fra) (?<time>${LASTING}) ${SWITCH}$`),
  new RegExp(`^${SWITCH} (?:stasera |stanotte |oggi )?(?:alle|all|a) (?<hour>${MOMENT})$`), new RegExp(`^(?:stasera |stanotte |oggi )?(?:alle|all|a) (?<hour>${MOMENT}) ${SWITCH}$`)
];
/** Gli stessi limiti del timer di Control. */
const SOONEST = 5, FARTHEST = 12 * 60;

/** «Spegni il PC tra mezz'ora»: la domanda e la conferma restano di Control. */
function laterOrder(text, now) {
  for (const pattern of LATER) {
    const found = text.match(pattern)?.groups;
    if (!found) continue;
    let minutes;
    if (found.time) minutes = Math.round(seconds(found.time) / 60);
    else {
      const at = moment(/^(?:stasera|\S.* stasera)/.test(text) ? `${found.hour} di sera` : found.hour, { now });
      if (!at) return null;
      const today = new Date(now);
      minutes = (at.hour * 60 + at.minute - today.getHours() * 60 - today.getMinutes() + 1_440) % 1_440;
    }
    const restart = found.verb.startsWith('riavvi');
    if (minutes < SOONEST || minutes > FARTHEST) return { commands: [], say: 'Posso farlo tra cinque minuti e dodici ore.' };
    return { commands: [{ do: 'power', action: restart ? 'restart' : 'shutdown', minutes }], say: `${restart ? 'Riavvio' : 'Spengo'} il PC tra ${lasting(minutes * 60)}?` };
  }
  return null;
}

// #endregion

module.exports = { LONGEST_S, TOO_FAR, clockOrder, clockSaying, laterOrder, ringsWrongDay };