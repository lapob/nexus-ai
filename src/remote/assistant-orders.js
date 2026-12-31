/**
 * @module remote/assistant-orders
 * @description Dalla frase detta all’assistente ai comandi da eseguire. Qui si capisce soltanto: a eseguire è il telefono, con la
 * sua firma e le stesse regole dei pulsanti di Control. Funziona anche ad AI spenta; una frase non capita per intero non
 * produce comandi e passa alla conversazione.
 */

const { clockOrder, clockSaying, laterOrder } = require('./assistant-clock');
const { pageOrder, siteLabel, siteNamed } = require('./desktop-pages');

// #region Parole

const NUMBERS = Object.freeze({ zero: 0, cinque: 5, dieci: 10, quindici: 15, venti: 20, venticinque: 25, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, settanta: 70, ottanta: 80, novanta: 90, cento: 100, minimo: 5, meta: 50, massimo: 100 });
const OPEN = '(?:ri)?apri(?:mi)?|aprire|avvia(?:mi)?|avviare|lancia(?:mi)?|lanciare|fai partire|far partire';
const CLOSE = 'chiudi(?:mi)?|chiudere|termina|terminare|esci da|uscire da';
const ON = 'accendi(?:mi)?|accendere|attiva|attivare|riaccendi|riaccendere';
const OFF = 'spegni(?:mi)?|spegnere|disattiva|disattivare';
const UP = 'alza|alzare|aumenta|aumentare|piu alto|piu forte';
const DOWN = 'abbassa|abbassare|diminuisci|diminuire|riduci|ridurre|piu basso|piu piano';
const SET = 'metti|mettere|imposta|impostare|porta|portare';
const VERB = new RegExp(`^(?:${[OPEN, CLOSE, ON, OFF, UP, DOWN, SET, 'togli', 'togliere', 'riavvia', 'riavviare', 'riproduci', 'riprendi', 'ferma', 'fermare', 'pausa', 'salta', 'passa', 'silenzia', 'muta', 'sposta', 'spostare'].join('|')})\\b`);
const AI = /^(?:l |la |il )?(?:ai|a i|intelligenza(?: artificiale)?|motore(?: ai)?|nucleo|modello)$/;
/** «Apri l'AI a tutti», «accendi il pubblico», «rendila privata»: il primo gruppo dice che si apre. */
const PUBLIC = /^(?:((?:apri|aprire|accendi|attiva|condividi) (?:(?:l |la )?(?:mia )?(?:ai|a i) (?:a tutti|al pubblico|agli altri)|(?:il |l |lo )?(?:(?:accesso|ingresso|tunnel) )?pubblico)|rendi (?:l |la )?(?:mia )?(?:ai|a i) pubblica)|(?:chiudi|chiudere|spegni|disattiva|togli) (?:(?:l |la )?(?:mia )?(?:ai|a i) (?:a tutti|al pubblico|agli altri)|(?:il |l |lo )?(?:(?:accesso|ingresso|tunnel) )?pubblico)|rendi (?:l |la )?(?:mia )?(?:ai|a i) privata)$/;
const PC = /^(?:il |questo )?(?:pc|computer|p c)$/;
const SOUND = /\b(?:volume|audio|suono)\b/;
const TRACK = /\b(?:brano|canzone|traccia|pezzo)\b/;
/** Nomi comuni dei programmi del catalogo, compresi gli errori del riconoscimento vocale. */
const ALIASES = Object.freeze({
  calculator: ['calcolatrice'], brave: ['breiv', 'breiva', 'breva', 'brav'], browser: ['internet'], files: ['esplora file', 'gestione file', 'cartelle'],
  notepad: ['blocco note'], taskmanager: ['gestione attivita', 'task manager'], terminal: ['terminale', 'powershell'], vscode: ['vs code', 'visual studio code'],
  settings: ['impostazioni', 'impostazioni di windows'], nexusnxs: ['nexus', 'nexus nxs', 'la chat', 'chat'], claude: ['cloud', 'clod', 'claud']
});

const plain = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[’'`]/g, ' ').replace(/[^\p{L}\p{N}%+ ,;.-]/gu, ' ').replace(/(?<!\d)[.-]|[.-](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();

/** Toglie ciò che si dice per cortesia: resta l'ordine. */
function bare(value) {
  let text = plain(value).replace(/[ ,;]+$/, '').replace(/\b(?:il |in |i )?(?:pi ?ci|picci|pi cci)\b/g, 'il pc'), before;
  do {
    before = text;
    text = text.replace(/^(?:ehi|hey|ei|ok|allora|senti|ascolta|nexus nxs|nexusnxs|nexus|per favore|per piacere|adesso|ora|puoi|potresti|riesci a|vorrei che|dovresti|mi)[ ,]+(?=.)/, '')
      .replace(/(?<!\b(?:mezz|d|l|un))[ ,]+(?:per favore|per piacere|grazie|adesso|ora|subito|sul pc|sul computer)$/, '');
  } while (text !== before);
  return text;
}

function number(text) {
  const digits = text.match(/\b(\d{1,3})\b/);
  if (digits) return Number(digits[1]) <= 100 ? Number(digits[1]) : null;
  const word = text.split(' ').find((entry) => Object.hasOwn(NUMBERS, entry));
  return word === undefined ? null : NUMBERS[word];
}

// #endregion
// #region Programmi

function distance(left, right) {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let at = 1; at <= left.length; at += 1) {
    const next = [at];
    for (let to = 1; to <= right.length; to += 1) next[to] = Math.min(next[to - 1] + 1, row[to] + 1, row[to - 1] + (left[at - 1] === right[to - 1] ? 0 : 1));
    row = next;
  }
  return row[right.length];
}

/** Il programma nominato: nome uguale, poi nome che lo contiene, poi un errore di pronuncia. Due candidati alla pari: nessuno. */
function findApplication(spoken, applications) {
  const wanted = plain(spoken).replace(/^(?:l |il |lo |la |i |gli |le |un |una |app |applicazione |programma )+/, '').trim();
  if (wanted.length < 2) return null;
  const names = applications.map((entry) => ({ entry, all: [plain(entry.label), ...(ALIASES[entry.id] || [])] }));
  const only = (found) => (new Set(found.map(({ entry }) => entry.id)).size === 1 ? found[0].entry : null);
  const same = names.filter(({ all }) => all.includes(wanted));
  if (same.length) return only(same) || same[0].entry;
  const part = names.filter(({ all }) => all.some((name) => ` ${name} `.includes(` ${wanted} `)));
  if (part.length) return only(part);
  if (wanted.length < 4) return null;
  return only(names.filter(({ all }) => all.some((name) => distance(name, wanted) <= Math.floor(Math.max(name.length, wanted.length) / 4))));
}

// #endregion
// #region Un ordine

const media = (op, value) => ({ do: 'media', op, ...(value === undefined ? {} : { value }) });

/** Come si chiamano a voce le uscite audio che Windows elenca con il loro nome di fabbrica. */
const OUTPUTS = Object.freeze([
  [/^(?:cuffi[ae]|auricolari|headset)$/, /cuffi|headset|headphone|auricolar|earphone/i],
  [/^(?:casse|cassa|altoparlant[ei]|speaker)$/, /altoparlant|speaker|casse/i],
  [/^(?:tv|televisore|televisione|monitor|schermo)$/, /hdmi|displayport|monitor|\btv\b|high definition/i]
]);

function outputNamed(name, outputs = []) {
  const kind = OUTPUTS.find(([said]) => said.test(name)), wanted = kind ? null : plain(name);
  if (!kind && wanted.length < 3) return null;
  const found = outputs.filter((entry) => (kind ? kind[1].test(entry.name) : plain(entry.name).includes(wanted)));
  return found.length === 1 ? { do: 'media', op: 'output', value: found[0].id, label: found[0].name.replace(/\s*\(.*$/, '') } : null;
}

const RAISE = new RegExp(`^(?:${UP})\\b`), LOWER = new RegExp(`^(?:${DOWN})\\b`);
const OF_PROGRAM = new RegExp(`^(?:${[UP, DOWN, SET, 'silenzia', 'muta', 'togli', 'riattiva', 'smuta'].join('|')}) (?:il |l |lo |la )?(?:(?:volume|audio|suono) )?(?:di |del |dello |della |d |a )?(.+?)(?: (?:al|a|di|fino al) (?:volume )?(\\d{1,3}|${Object.keys(NUMBERS).join('|')})(?: ?%| per cento)?| un (?:po|poco))?$`);

/** «Abbassa Spotify al 20», «muta Discord»: solo un programma che adesso sta suonando. */
function programOrder(text, sound) {
  const match = sound?.programs?.length ? text.match(OF_PROGRAM) : null;
  const found = match && findApplication(match[1], sound.programs.map((entry) => ({ ...entry, label: entry.name })));
  if (!found) return null;
  const change = (value) => ({ do: 'media', op: 'program', value: { id: found.id, ...value }, label: found.name });
  if (/^(?:silenzia|muta|togli)\b/.test(text)) return change({ muted: true });
  if (/^(?:riattiva|smuta)\b/.test(text)) return change({ muted: false });
  const said = match[2] === undefined ? null : number(match[2]), louder = RAISE.test(text);
  if (said !== null && !/ di \S+(?: ?%| per cento)?$/.test(text)) return change({ volume: said });
  if (!louder && !LOWER.test(text)) return null;
  const step = said ?? (/ un po(?:co)?$/.test(text) ? 10 : 20);
  return change({ volume: Math.max(0, Math.min(100, found.volume + (louder ? step : -step))) });
}

const HOURS = Object.freeze({ un: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, otto: 8, dieci: 10, dodici: 12 });

/** «Apri la mia AI a tutti per due ore»: se non si dice altro, un’ora; `minutes` 0 è senza scadenza. */
function publicOrder(text) {
  const timed = text.match(/^(.+?) (?:per (?:(mezz ora)|(\d{1,2}|[a-z]+) or[ae]|(\d{1,3}|[a-z]+) minuti)|(senza (?:scadenza|limiti?)|per sempre|finche non (?:la|lo) chiudo))$/), match = (timed ? timed[1] : text).match(PUBLIC);
  if (!match || timed && !match[1]) return null;
  if (!match[1]) return { do: 'service', action: 'public-close' };
  const [, , half, hours, minutes, ever] = timed || [], long = ever ? 0 : half ? 30 : hours ? 60 * (Number(hours) || HOURS[hours]) : minutes ? Number(minutes) || NUMBERS[minutes] : 60;
  return long === 0 || long >= 5 && long <= 1_440 ? { do: 'service', action: 'public-open', minutes: long } : null;
}

/** Un solo ordine, già senza cortesie. null se non è tutto chiaro. */
function order(text, { applications = [], sound = null }) {
  const has = (verbs) => text.match(new RegExp(`^(?:${verbs})\\b ?(.*)$`));
  let match;
  if (/^(?:muto|silenzia(?:re)?|muta|togli (?:l )?audio|togli il (?:volume|suono)|zitto)(?: (?:tutto|il pc|il computer|l audio|il volume))?$/.test(text)) return media('mute', true);
  if (/^(?:togli il muto|riattiva (?:l )?audio|ridammi (?:l )?audio|smuta)$/.test(text)) return media('mute', false);
  if (/^(?:pausa|metti (?:in )?pausa|ferma|fermare)(?: (?:la |il |tutto|musica|brano|video|canzone)+)?$/.test(text)) return sound?.playing?.active === false ? { do: 'none', say: 'È già in pausa.' } : media('toggle');
  if (/^(?:play|riproduci|riprendi|fai partire|metti|avvia)(?: (?:la |il |di |musica|brano|video|canzone|riproduzione)+)?$/.test(text) && text !== 'metti' && text !== 'avvia') return sound?.playing?.active === true ? { do: 'none', say: 'Sta già suonando.' } : media('toggle');
  if (/^(?:salta|avanti|prossim[oa]|successiv[oa]|cambia|passa a(?:l|lla)?)(?: |$)/.test(text) && (TRACK.test(text) || /^(?:salta|prossim[oa]|avanti)$/.test(text))) return media('next');
  if (/^(?:il |la )?(?:brano|canzone|traccia|pezzo) (?:dopo|successiv[oa]|seguente)$/.test(text)) return media('next');
  if (/\b(?:precedente|indietro)\b/.test(text) && TRACK.test(text)) return media('previous');
  if ((match = text.match(new RegExp(`^(${ON}|${OFF}) (?:la )?torcia(?: del telefono)?$`)))) return { do: 'torch', on: new RegExp(`^(?:${ON})$`).test(match[1]) };
  if (/^(?:annulla|ferma|blocca) (?:lo |il )?(?:spegnimento|riavvio|timer di spegnimento)(?: del (?:pc|computer))?$|^(?:non spegnere|lascia acceso)(?: piu)?(?: il (?:pc|computer))?$/.test(text)) return { do: 'keep-on' };
  if ((match = text.match(/^(?:riduci|ridurre|metti|abbassa|manda) (.+?) (?:a|ad|in|come) icona$/) || text.match(/^(?:minimizza|minimizzare) (.+)$/))) {
    const found = findApplication(match[1], applications);
    return found ? { do: 'tuck', id: found.id, label: found.label } : null;
  }
  if ((match = text.match(/^(?:sposta|spostare|metti|porta) (.+?) (?:sull altro|nell altro|su un altro|sul secondo|sull altr[oa]) (?:monitor|schermo|display)$/))) {
    const found = findApplication(match[1], applications);
    return found ? { do: 'move', id: found.id, label: found.label } : null;
  }
  if ((match = text.match(/^(?:passa|cambia|usa|metti|sposta|porta|manda|imposta)(?: (?:l )?(?:audio|suono|musica|uscita))? ?(?:alle|agli|al|alla|sulle|sugli|sul|sulla|nelle|in|le|gli|la|il)? (.+)$/)) && sound?.outputs?.length) {
    const found = outputNamed(match[1], sound.outputs);
    if (found) return found;
  }
  // «Un po’ più basso», «alza la musica»: è il volume di tutto.
  const nudge = text.match(/^(?:ancora )?(un po(?:co)? )?(?:di )?(?:piu (alto|forte|basso|piano)|(meno) forte)(?: ancora)?$/) || text.match(new RegExp(`^(?:(${UP})|${DOWN}) la musica( un po(?:co)?)?$`));
  if (nudge && Number.isFinite(sound?.volume)) {
    const up = nudge.length > 3 ? /alto|forte/.test(nudge[2] || '') : Boolean(nudge[1]), step = /\bun po/.test(text) ? 5 : 10;
    return media('volume', Math.max(0, Math.min(100, sound.volume + (up ? step : -step))));
  }
  if ((match = programOrder(text, sound))) return match;
  const louder = new RegExp(`^(?:${UP})\\b`).test(text) || /^volume (?:piu alto|su)$/.test(text), softer = new RegExp(`^(?:${DOWN})\\b`).test(text) || /^volume (?:piu basso|giu)$/.test(text);
  if (SOUND.test(text) || ((louder || softer) && /^\S+(?: un (?:po|poco))?$/.test(text))) {
    // Il volume di un solo programma si regola dalla sezione Audio: qui sarebbe un'altra cosa.
    if (/\b(?:di|del|dello|della) (?!pc|computer|volume|\d)\w+/.test(text)) return null;
    const value = number(text), exact = value !== null && !/\bdi \d/.test(text);
    if (exact) return media('volume', value);
    if (!louder && !softer) return null;
    if (!Number.isFinite(sound?.volume)) return null;
    const step = value ?? (/\bun po(?:co)?\b/.test(text) ? 5 : 10);
    return media('volume', Math.max(0, Math.min(100, sound.volume + (louder ? step : -step))));
  }
  if ((match = text.match(/^(?:riavvia|riavviare) (.+)$/))) return PC.test(match[1]) ? { do: 'power', action: 'restart' } : AI.test(match[1]) ? { do: 'service', action: 'ai-restart' } : null;
  if ((match = publicOrder(text))) return match;
  if ((match = has(OFF))) {
    if (PC.test(match[1])) return { do: 'power', action: 'shutdown' };
    if (AI.test(match[1])) return { do: 'service', action: 'ai-stop' };
    if (/^(?:tutto|tutta l ai)$/.test(match[1])) return { do: 'service', action: 'all-stop' };
  }
  if ((match = has(ON))) {
    if (AI.test(match[1])) return { do: 'service', action: 'ai-start' };
    if (match[1] === 'tutto') return { do: 'service', action: 'all-start' };
  }
  const opens = has(OPEN), closes = opens ? null : has(CLOSE);
  if (!opens && !closes) return null;
  const found = findApplication((opens || closes)[1], applications), site = opens && !found ? siteNamed(opens[1]) : '';
  if (site) return { do: 'page', site, query: '', label: siteLabel(site) };
  return found ? { do: opens ? 'open' : 'close', id: found.id, label: found.label } : null;
}

const SAID = Object.freeze({
  toggle: 'Fatto.', next: 'Brano successivo.', previous: 'Brano precedente.',
  shutdown: 'Spengo il PC?', restart: 'Riavvio il PC?', 'ai-start': 'Accendo l’AI.', 'search-start': 'Accendo la ricerca.', 'ai-stop': 'Spengo l’AI?', 'ai-restart': 'Riavvio l’AI?', 'all-start': 'Accendo tutto.', 'all-stop': 'Spengo tutto?', 'public-close': 'La tua AI torna solo tua.'
});

const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`);

function sentence(commands) {
  const labels = (kind) => commands.filter((entry) => entry.do === kind).map((entry) => entry.label);
  const parts = [];
  if (labels('open').length) parts.push(`Apro ${list(labels('open'))}.`);
  if (labels('close').length) parts.push(`Chiudo ${list(labels('close'))}.`);
  for (const entry of commands) {
    if (entry.do === 'none') parts.push(entry.say);
    else if (entry.do === 'page') parts.push(entry.query ? `Cerco ${entry.query} su ${entry.label}.` : `Apro ${entry.label}.`);
    else if (entry.do === 'move') parts.push(`Sposto ${entry.label} sull’altro monitor.`);
    else if (entry.do === 'tuck') parts.push(`Riduco ${entry.label} a icona.`);
    else if (entry.do === 'sweep') parts.push('Libero la scrivania.');
    else if (entry.do === 'unsweep') parts.push('Riporto su le finestre.');
    else if (entry.do === 'pair') parts.push(`Affianco ${entry.label} e ${entry.beside}.`);
    else if (entry.do === 'torch') parts.push(entry.on ? 'Torcia accesa.' : 'Torcia spenta.');
    else if (entry.do === 'route') parts.push(`Ecco la strada per ${entry.place}.`);
    else if (entry.do === 'copy') parts.push('È negli appunti del PC.');
    else if (entry.do === 'backup') parts.push('Faccio il backup.');
    else if (entry.do === 'keep-on') parts.push('Annullo lo spegnimento.');
    else if (entry.op === 'output') parts.push(`Audio su ${entry.label}.`);
    else if (entry.op === 'program') parts.push(entry.value.muted === undefined ? `${entry.label} al ${entry.value.volume} per cento.` : `${entry.label}: ${entry.value.muted ? 'silenzioso' : 'si sente di nuovo'}.`);
    else if (entry.do === 'timer' || entry.do === 'alarm') parts.push(clockSaying(entry));
    else if (entry.op === 'volume') parts.push(`Volume al ${entry.value} per cento.`);
    else if (entry.op === 'mute') parts.push(entry.value ? 'Audio spento.' : 'Audio riacceso.');
    else if (entry.action === 'public-open') parts.push(`Apro la tua AI a tutti${entry.minutes ? ` per ${span(entry.minutes * 60)}` : ''}?`);
    else if (entry.op || entry.action) parts.push(SAID[entry.op || entry.action]);
  }
  return parts.join(' ');
}

/** «Apri Brave e Spotify, poi volume al 30»: tre ordini. Il verbo vale anche per i nomi che lo seguono. */
function pieces(text) {
  let verb = '';
  return text.split(/\s*[,;]\s*(?:e |poi )*|\s+e poi\s+|\s+poi\s+|\s+e\s+/).filter(Boolean).map((piece) => {
    const clean = bare(piece), own = clean.match(VERB)?.[0];
    if (own) { verb = own; return clean; }
    return verb && !SOUND.test(clean) && !/^(?:muto|play|avanti|prossim)/.test(clean) ? `${verb} ${clean}` : clean;
  });
}

const ROUTE = /^(?:(?:ehi|nexus(?: ?nxs)?|per favore|mi puoi|puoi)[\s,]+)*(?:portami|naviga(?:tore)?(?: verso| per)?|(?:dammi |dimmi )?(?:le )?indicazioni(?: stradali)?(?: per)?|(?:mostrami |dimmi )?la strada(?: per)?|come (?:ci )?arrivo(?= (?:a|ad|al|alla|in|da|dal)\b| all))\s+(?:(?:a|ad|al|allo|alla|ai|alle|in|da|dal|per|verso)\s+|all['’]\s*)?(\S.{1,90}?)[\s.!?]*$/i;

/** Ordini che si leggono interi, con le parole come sono state dette: una ricerca o un posto possono contenere qualunque cosa. */
const SWEEP = /^(?:(?:riduci|ridurre|minimizza|minimizzare|nascondi|nascondere) (?:tutto|tutte|(?:tutte )?le (?:finestre|app))|abbassa (?:tutte )?le finestre|metti (?:tutto|tutte le finestre) (?:a|in) icona|(?:mostra(?:mi)?|fammi vedere|libera(?:mi)?|torna al|vai al) (?:il |la )?(?:desktop|scrivania))(?: (?:a|ad|in) icona)?$/;
const UNSWEEP = /^(?:riporta|rimetti|ripristina|rialza|ridammi|tira|porta)(?: su| indietro)? (?:tutte )?le (?:finestre|app)(?: (?:su|indietro|sul desktop|com era(?:no)?(?: prima)?|come prima|di prima|al loro posto))?$/;

function wholeOrder(spoken, text, { applications = [], before = [], swept = null, now = Date.now() }) {
  const page = pageOrder(spoken);
  if (page) return [page];
  const route = String(spoken).trim().match(ROUTE);
  if (route) return [{ do: 'route', place: route[1].replace(/\s+/g, ' ') }];
  const both = text.match(/^(?:affianca|affiancare|metti (?:vicini|vicine|fianco a fianco|affiancat[ei])) (.+?) (?:e|a|con) (.+)$/) || text.match(/^metti (.+?) (?:e|accanto a|vicino a|di fianco a) (.+?)(?: (?:vicini|vicine|fianco a fianco|affiancat[ei]))?$/);
  if (both && /affianc|vicin|fianco|accanto/.test(text)) {
    const [left, right] = [both[1], both[2]].map((name) => findApplication(name, applications));
    if (left && right && left.id !== right.id) return [{ do: 'pair', id: left.id, label: left.label, besideId: right.id, beside: right.label }];
  }
  if (SWEEP.test(text)) return [{ do: 'sweep' }];
  if (UNSWEEP.test(text) && (swept || !BEFORE.test(text))) return swept === false ? { commands: [], say: 'Non c’è niente da riportare su.' } : [{ do: 'unsweep' }];
  if (BEFORE.test(text)) return resumeOrder(before, applications);
  if (/^(?:chiudi|chiudere) (?:tutto|tutte le (?:app|finestre|applicazioni)|tutti i programmi)$/.test(text)) {
    const open = applications.filter((entry) => entry.open && entry.canClose);
    if (!open.length) return { commands: [], say: 'Non c’è niente da chiudere.' };
    // Prima dice che cosa chiuderebbe: qualcosa potrebbe non essere salvato.
    return { commands: [], say: `Chiudo ${list(open.map((entry) => entry.label))}?`, asks: open.map(({ id, label }) => ({ do: 'close', id, label })) };
  }
  const copy = String(spoken).trim().match(/^(?:nexus(?: ?nxs)?[\s,]+)?(?:copia|metti|scrivi) (?:sul (?:pc|computer)|(?:negli|sugli) appunti(?: del (?:pc|computer))?)[\s:,]+(\S[\s\S]*)$/i);
  if (copy) return [{ do: 'copy', text: copy[1] }];
  if (/^(?:fai|esegui|avvia) (?:un |il )?(?:backup|salvataggio)(?: adesso| ora| del (?:pc|progetto))?$/.test(text)) return [{ do: 'backup' }];
  if (/^(?:accendi|attiva|avvia) la ricerca(?: (?:web|sul web|su internet))?$/.test(text)) return [{ do: 'service', action: 'search-start' }];
  return laterOrder(text, now);
}

const BEFORE = /^(?:dov ?e?r?avamo|dove eravamo|a che punto eravamo)(?: rimast[ie])?$|^(?:riapri|riaprimi|ripristina|rimetti|riprendi|riprendiamo)(?: (?:tutto|tutte le (?:app|finestre)|i programmi|le (?:app|finestre)|la (?:sessione|seduta|scrivania)))?(?: (?:di (?:prima|ieri)|com era(?: prima)?|come (?:prima|ieri|l ultima volta)|dell ultima volta|precedente|da dove eravamo(?: rimasti)?|(?:da )?dove eravamo(?: rimasti)?))$|^(?:riprendiamo|ripristina la sessione|riapri tutto)$/;

/** I programmi dell'ultima volta che adesso sono chiusi, nell'ordine in cui si vedevano. */
function resumeOrder(before = [], applications) {
  const known = before.map((id) => applications.find((entry) => entry.id === id)).filter(Boolean), closed = known.filter((entry) => !entry.open);
  if (!known.length) return { commands: [], say: 'Non ho un’ultima volta da riprendere.' };
  if (!closed.length) return { commands: [], say: 'È già tutto come l’ultima volta.' };
  return { commands: closed.map(({ id, label }) => ({ do: 'open', id, label, back: true })), say: `Riprendiamo. Riapro ${list(closed.map((entry) => entry.label))}.` };
}

/**
 * @param {string} spoken frase detta o scritta
 * @param {{applications?: Array<{id: string, label: string}>, sound?: object|null}} world programmi del PC e stato dell'audio
 * @returns {{commands: object[], say: string}|null}
 */
function interpretOrder(spoken, world = {}) {
  const text = bare(spoken), whole = text && text.length <= 200 ? wholeOrder(spoken, text, world) : null;
  if (whole) return Array.isArray(whole) ? { commands: whole, say: sentence(whole) } : whole;
  // Una domanda o un discorso lungo non è un ordine, anche se contiene un verbo.
  if (!text || text.length > 160 || /\?\s*$/.test(String(spoken).trim()) && !/^\s*(?:nexus(?: ?nxs)?[ ,]+)?(?:mi )?(?:puoi|potresti|riesci)/i.test(String(spoken))) return null;
  const clock = clockOrder(text, { ...world, spoken });
  if (clock) return clock;
  const parts = pieces(text).map((piece) => order(piece, world)), single = parts.length > 1 && parts.includes(null) ? order(text, world) : null;
  // Un nome che contiene una «e» resta intero; tutto il resto vale solo se ogni pezzo è chiaro.
  const commands = single && (single.do === 'open' || single.do === 'close') ? [single] : parts;
  if (!commands.length || commands.length > 6 || commands.some((entry) => !entry)) return null;
  // Spegnere si chiede da solo: insieme ad altro non si capirebbe che cosa si conferma.
  if (commands.length > 1 && commands.some((entry) => entry.do === 'power' || /stop|restart/.test(entry.action || ''))) return null;
  return { commands: commands.filter((entry) => entry.do !== 'none'), say: sentence(commands) };
}

// #endregion
// #region Domande sul PC

const degrees = (value) => (Number(value) > 0 ? `${Math.round(value)} gradi` : '');
const percent = (value) => `${Math.round(Number(value) || 0)} per cento`;

function span(seconds) {
  const minutes = Math.round(seconds / 60), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (days) return `${days === 1 ? 'un giorno' : `${days} giorni`}${hours % 24 ? ` e ${hours % 24 === 1 ? 'un’ora' : `${hours % 24} ore`}` : ''}`;
  if (hours) return `${hours === 1 ? 'un’ora' : `${hours} ore`}${minutes % 60 ? ` e ${minutes % 60} minuti` : ''}`;
  return minutes === 1 ? 'un minuto' : `${minutes} minuti`;
}

/** Che cosa si chiede del PC: serve a leggere solo ciò che occorre. '' se la domanda è un'altra. */
function questionAbout(spoken) {
  const text = bare(spoken);
  if (text.length > 90) return '';
  if (/^(?:che or[ae] (?:sono|e|si e fatta|abbiamo fatto)|(?:dimmi )?l ora|che ore)$/.test(text)) return 'time';
  if (/^(?:che giorno (?:e|siamo)(?: oggi)?|oggi che giorno e|quanti ne abbiamo(?: oggi)?|che data e(?: oggi)?)$/.test(text)) return 'date';
  if (/^(?:che|quali) (?:app|applicazioni|programmi) (?:sono|ci sono|ho) apert[ei]|^cosa (?:e|c e) aperto/.test(text)) return 'open';
  if (/^(?:che|quale) (?:canzone|brano|musica)|^cosa sta suonando|^cosa (?:sto ascoltando|suona)/.test(text)) return 'song';
  if (/^(?:da )?quanto (?:tempo )?(?:e )?(?:e acceso|il pc e acceso|e acceso il pc)/.test(text)) return 'uptime';
  if (/^(?:quanto spazio|come (?:sto|siamo|stiamo) (?:a|con lo|di) spazio|spazio (?:libero|sul disco))\b/.test(text) && !/\btelefono|casa|macchina\b/.test(text)) return 'space';
  if (/^(?:quanto|quanta corrente) (?:ho|abbiamo|ha) (?:speso|consumato)(?: (?:di corrente|di luce|di elettricita|il (?:pc|computer)))?(?: oggi)?$/.test(text)) return 'spent';
  if (/^(?:che cosa|cosa|chi|quale (?:app|programma)|quali (?:app|programmi)) (?:sta |stanno )?(?:occupa|occupando|usa|usando|consuma|consumando|mangia|mangiando) (?:piu |tutta la |la |tanta )?(?:memoria|ram)/.test(text)) return 'heavy';
  if (/^(?:che cosa|cosa|chi|(?:che|quale) (?:app|applicazione|programma)) (?:sta |mi sta )?(?:pesa|pesando|rallenta|rallentando|affatica|affaticando|lavora|lavorando|consuma|consumando)\b(?: (?:di )?piu)?(?: (?:il|sul) (?:pc|computer)| adesso| ora)*$/.test(text)) return 'busy';
  const pc = /\b(?:pc|computer|gpu|cpu|processore|scheda (?:video|grafica)|ram)\b/.test(text);
  if (/\btemperatur[ae]\b|\bquanto scalda|\bgradi\b/.test(text) && (pc || /^(?:che |le |la )?temperatur[ae]$/.test(text))) return 'heat';
  if (/\bconsum[ao]\b|\bcorrente\b/.test(text) && pc) return 'energy';
  if (pc && /^(?:come (?:sta|va|e messo)|stato|com e|tutto (?:bene|ok)|quanta|quanto)\b/.test(text)) return 'state';
  return '';
}

const decimal = (value) => String(Math.round(value * 10) / 10).replace('.', ',');
const giga = (bytes) => (bytes >= 1e12 ? `${decimal(bytes / 1024 ** 4)} tera` : `${bytes < 10 * 1024 ** 3 ? decimal(bytes / 1024 ** 3) : Math.round(bytes / 1024 ** 3)} giga`);

function describe(about, { telemetry = {}, presence = null, sound = null, drives = [], now = Date.now() } = {}) {
  if (about === 'space') return drives.length ? `Liberi ${list(drives.map((drive) => `${giga(drive.freeBytes)} su ${drive.name[0]}`))}.` : 'Non riesco a leggere i dischi.';
  if (about === 'spent') {
    const { todayWh, cents } = telemetry.energy || {}, cost = Math.round(todayWh / 1_000 * cents);
    return todayWh > 0 ? `Oggi il PC ha usato ${decimal(todayWh / 1_000)} chilowattora${cost > 0 ? `, circa ${cost >= 100 ? `${decimal(cost / 100)} euro` : `${cost} centesimi`}` : ''}.` : '';
  }
  if (about === 'heavy') {
    const heaviest = (presence?.applications || []).filter((entry) => entry.memoryMb > 0).sort((one, two) => two.memoryMb - one.memoryMb).slice(0, 3);
    return heaviest.length ? `${heaviest.map((entry) => `${entry.label} ${giga(entry.memoryMb * 1024 ** 2)}`).join(', ')}.` : 'Nessun programma aperto occupa molta memoria.';
  }
  if (about === 'busy') {
    const { cpu = [], gpu = [] } = telemetry.activity?.programs || {}, first = (rows) => rows.filter((row) => row.value >= 3).sort((one, two) => two.value - one.value)[0], on = first(cpu), drawn = first(gpu);
    if (!on && !drawn) return 'Nessun programma sta pesando.';
    const parts = [on ? `${on.name}, ${Math.round(on.value)} per cento del processore` : '', drawn ? `${on ? 'sulla scheda grafica ' : ''}${drawn.name}, ${Math.round(drawn.value)} per cento${on ? '' : ' della scheda grafica'}` : ''].filter(Boolean);
    return `${parts.join('; ')}.`;
  }
  if (about === 'time') { const at = new Date(now), minutes = at.getMinutes(); return `${at.getHours() === 1 ? 'È l’una' : `Sono le ${at.getHours()}`}${minutes ? ` e ${minutes}` : ''}.`; }
  if (about === 'date') return `Oggi è ${new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(now)}.`;
  const activity = telemetry.activity || {}, cpu = telemetry.cpu || {}, memory = telemetry.memory || {};
  if (about === 'open') {
    const names = [presence?.fullApp === 'open' ? 'NexusNXS' : '', presence?.claude === 'open' ? 'Claude' : '',
      ...(presence?.applications || []).filter((entry) => entry.state === 'open' && !entry.background).map((entry) => entry.label)].filter(Boolean);
    if (!presence?.available) return 'Non riesco a vedere le finestre del PC.';
    return names.length ? `${names.length === 1 ? 'È aperto' : 'Sono aperti'} ${names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`}.` : 'Non c’è nessun programma aperto.';
  }
  if (about === 'song') return sound?.playing ? `${sound.playing.title}${sound.playing.artist ? `, di ${sound.playing.artist}` : ''}${sound.playing.active ? '' : ', in pausa'}.` : 'Non sta suonando nulla.';
  if (about === 'uptime') return telemetry.uptimeSeconds > 0 ? `Il PC è acceso da ${span(telemetry.uptimeSeconds)}.` : '';
  if (about === 'heat') {
    const parts = [['processore', activity.cpuTemperatureC], ['scheda grafica', activity.gpuTemperatureC]].filter(([, value]) => degrees(value)).map(([name, value]) => `${name} ${degrees(value)}`);
    return parts.length ? `${parts.join(', ').replace(/^./, (first) => first.toUpperCase())}.` : '';
  }
  if (about === 'energy') return telemetry.energy?.watts > 0 ? `Il PC consuma ${Math.round(telemetry.energy.watts)} watt.` : '';
  const used = Number(memory.usedPercent ?? memory.percent), parts = [`processore al ${percent(cpu.percent)}`, `scheda grafica al ${percent(activity.gpuPercent)}`];
  if (Number.isFinite(used)) parts.push(`memoria al ${percent(used)}`);
  const hot = Math.max(Number(activity.cpuTemperatureC) || 0, Number(activity.gpuTemperatureC) || 0);
  return `${hot >= 90 ? `Scalda: ${degrees(hot)}. ` : ''}${parts.join(', ').replace(/^./, (first) => first.toUpperCase())}.`;
}

// #endregion

module.exports = { describe, findApplication, interpretOrder, questionAbout, resumeOrder, sentence };