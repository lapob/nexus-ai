/**
 * @module research/research-policy
 * @description Decide se una richiesta richiede dati pubblici aggiornati senza inviare contesto privato sul web.
 */

// #region 01 — Segnali deterministici

// Verification alone can refer to maths, code, or an output marker, not the web.
const EXPLICIT_WEB_PATTERN = /\b(?:cerca|cercami|ricerca|naviga|browse|search|look\s*up|find\s+online|(?:verifica|controlla|consulta)\s+online|sul\s+web|su\s+internet|font[ei]\s+(?:online|web|pubblic[aoe])|citazioni)\b/iu;
const TIME_SENSITIVE_PATTERN = /\b(?:(?:che|quale)\s+tempo\s+(?:fa\b(?!\s+(?:hai|sei|era|avev))|far|c)|piover|nevicher|(?:piove|nevica)\s+(?:a|in|domani|stasera)|oggi|adesso|attuale|attualmente|corrente|correnti|ultimo|ultima|ultimi|ultime|pi[uù]\s+recente|novit[aà]|news|prezzo|prezzi|quotazione|meteo|risultat[oi]\s+(?:sportiv[oi]|elettoral[ei]|della\s+(?:partita|gara|corsa|votazione))|classifica|calendario|versione|release|legge|normativa|regolamento|presidente|ceo|latest|current|today|recent|news|price|weather|score|standings|schedule|version|release|law|regulation)\b/iu;
const RESEARCH_PATTERN = /\b(?:approfondisci|confronta|letteratura|studi|paper|ricerca\s+scientifica|prove|evidenze|benchmark|deep\s+research|research)\b/iu;
const LOCAL_OPERATION_PATTERN = /\b(?:quest[oa]\s+(?:pc|computer|cartella|file|progetto)|workspace|repository\s+locale|desktop|disco|volume|terminale|powershell|prompt|apri|chiudi|avvia|spegni|riavvia|modifica|elimina|sposta|rinomina)\b/iu;
const PRIVATE_LITERAL_PATTERN = /(?:\b[A-Z]:\\|\/(?:Users|home)\/|\b(?:api[_ -]?key|token|password|secret|chiave\s+privata)\s*[:=]\s*[^\s]{6,}|\b(?:sk|pk|ghp|github_pat)_[A-Za-z0-9_-]{12,})/iu;
// A date in a personal planning request is not a request for public facts.
// Keep external subjects eligible even when the same request also asks for a plan.
const PERSONAL_PLANNING_PATTERN = /\bpriorit[aà](?=\s|[,.!?;:]|$)|\b(?:priorities|to-do|(?:mia|tua|my|your)\s+agenda|(?:mia|tua)\s+giornata|(?:my|your)\s+day)\b/iu;
const PUBLIC_FACT_PATTERN = /\b(?:meteo|tempo\s+(?:fa|far)|piove\w*|nevic\w*|notizie|news|prezz\w*|quotaz\w*|partita|elezion\w*|classifica|version\w*|release|legge|normativ\w*|regolament\w*|presidente|ceo|weather|forecast|price\w*|stock\w*|election\w*|standings|law|regulation\w*|event\w*|scioper\w*|strike\w*|traffico|traffic)\b/iu;

// «Oggi ho avuto una giornata pesante»: chi racconta di sé non chiede un dato pubblico, anche se nomina oggi o una partita.
const ABOUT_ME_PATTERN = /(?<![\p{L}])(?:ho|io|mi|mio|mia|miei|mie|me|sto|stavo|devo|dovrei|vorrei|voglio|posso|abbiamo|siamo|ci\s+siamo|sono\s+(?:stat|stanc|andat|tornat|uscit|arrabbiat|trist|felic|content|nervos|preoccupat|gi[uù]|in\s+ritardo|a\s+casa|al\s+lavoro)\p{L}*|i|i['’]m|my|we)(?![\p{L}])/iu;
const NARRATES_PATTERN = /(?<![\p{L}])(?:ho|abbiamo|stavo|sono\s+\p{L}+[aoie]|i\s+(?:was|had|have|went|feel|felt))(?![\p{L}])/iu;
const WANTS_FACT_PATTERN = /\?|\b(?:sapere|dimmi|dammi|mostrami|cercami|trovami|fammi|aggiornami|elencami|tell\s+me|show\s+me|give\s+me|know)\b/iu;
function isPersonalTalk(text) {
  const wants = WANTS_FACT_PATTERN.test(text);
  // «Ok, adesso puoi parlare»: un solo «oggi» o «adesso» in una frase che non chiede nulla.
  if (!wants && !PUBLIC_FACT_PATTERN.test(text) && !TIME_SENSITIVE_PATTERN.test(text.replace(/\b(?:oggi|adesso|today)\b/giu, ' '))) return true;
  if (!ABOUT_ME_PATTERN.test(text)) return false;
  if (PUBLIC_FACT_PATTERN.test(text)) return !wants && NARRATES_PATTERN.test(text);
  return !wants || !/\b(?:successo|succede|capitat|happen)\w*/iu.test(text);
}

// «Qual è la capitale del Kazakistan oggi?»: il dato cambia di rado. Si cerca, ma senza fonti risponde il modello.
const STABLE_FACT_PATTERN = /\b(?:capitale|capoluogo|confina\w*|lingu[ae]\s+ufficial[ei]|significat[oi]|significa|definizione|sinonim[oi]|fiume|montagna|monte|pianet[ai]|capital\s+(?:city\s+)?of|meaning|definition)\b/iu;

// Unione di due rami: tutto il testo è già nella richiesta. «citazioni» e le date al suo interno non chiedono il web.
const PROVIDED_TEXT_PATTERN = /^\s*Unisci in una risposta sola le parti qui sotto\b/iu;

// «Buongiorno, come va oggi?»: un saluto, non una notizia da cercare.
const SMALL_TALK_PATTERN = /^(?:(?:ciao|ehi|hey|buon\s?(?:giorno|asera|dì)|salve|nexus|allora|senti)[\s,.!]+)*(?:e\s+)?(?:tu\s+)?(?:come\s+(?:va|stai|ti\s+senti|butta|andiamo)|(?:che|cosa)\s+(?:si\s+dice|si\s+fa|facciamo|fai|racconti|mi\s+racconti)|(?:sei|stai|ti\s+senti)\s+(?:pront[oa]|svegli[oa]|in\s+forma|bene|qui)|tutto\s+bene|(?:e\s+)?(?:adesso|oggi))(?:\s+(?:di\s+bello|bene|oggi|adesso|stamattina|stasera|nexus))*[\s?!.]*$/iu;

const DAY = 'oggi|domani|dopodomani|stasera|stanotte|(?:luned|marted|mercoled|gioved|venerd)[iì]|sabato|domenica';
/** «E a Roma?», «e domani?» dopo una domanda sul meteo: la domanda di prima, col posto o il giorno nuovo. Le altre frasi restano come sono. */
function continuedQuestion(question, history = []) {
  const text = String(question || '').trim(), before = String([...history].reverse().find((turn) => turn?.role === 'user')?.content || '').replace(/^\[[^\]\n]+\]\n/, '');
  const match = text.match(new RegExp(`^e\\s+(?:invece\\s+)?(?:per\\s+)?(?:(?:a|ad|in)\\s+(\\p{Lu}[\\p{L}'’ ]{1,40}?))?\\s*(${DAY})?(?:\\s+invece)?\\s*[?.!]*$`, 'iu'));
  if (!before || !match || !(match[1] || match[2]) || before.length > 200 || !PUBLIC_FACT_PATTERN.test(before)) return text;
  let next = before.trim().replace(/[?.!\s]+$/, '');
  if (match[2]) { const day = new RegExp(`(?<![\\p{L}])(?:${DAY})(?![\\p{L}])`, 'iu'); next = day.test(next) ? next.replace(day, match[2]) : `${next} ${match[2]}`; }
  if (match[1]) { const place = /(?<![\p{L}])(?:a|ad|in)\s+\p{Lu}[\p{L}'’]*(?:\s+\p{Lu}[\p{L}'’]*)*/u; next = place.test(next) ? next.replace(place, `a ${match[1]}`) : `${next} a ${match[1]}`; }
  return `${next}?`;
}

// Data, ora e conteggi di giorni vengono dall'orologio di sistema, non dal web.
// Prima «che giorno è oggi?» richiedeva la ricerca e, con SearXNG spento,
// produceva una risposta "non verificabile" senza consultare il modello.
const CLOCK_QUESTION_PATTERN = /\b(?:che\s+(?:giorno|data|ore|ora)\b|giorno\s+della\s+settimana|data\s+(?:di\s+)?oggi|oggi\s+che\s+giorno|quanti\s+giorni\s+(?:mancano|ci\s+sono|sono\s+passati)|tra\s+quanti\s+giorni|what\s+(?:day|date|time)\b|today['’]?s\s+date|day\s+of\s+the\s+week|how\s+many\s+days\s+(?:until|till|since|left))/iu;

function isClockQuestion(question = '') {
  const text = String(question || '');
  return CLOCK_QUESTION_PATTERN.test(text) && !PUBLIC_FACT_PATTERN.test(text) && !EXPLICIT_WEB_PATTERN.test(text);
}

function researchIntent(question = '') {
  const text = String(question || '').trim();
  return {
    explicit: EXPLICIT_WEB_PATTERN.test(text),
    timeSensitive: TIME_SENSITIVE_PATTERN.test(text) && !isClockQuestion(text) && !SMALL_TALK_PATTERN.test(text) && !isPersonalTalk(text) && !(PERSONAL_PLANNING_PATTERN.test(text) && !PUBLIC_FACT_PATTERN.test(text)),
    research: RESEARCH_PATTERN.test(text),
    localOperation: LOCAL_OPERATION_PATTERN.test(text),
    containsPrivateLiteral: PRIVATE_LITERAL_PATTERN.test(text)
  };
}

// #endregion

// #region 02 — Politica e budget

/** `force`: l'utente ha acceso «Web» nel compositore: si cerca sempre, con più query e fonti, tranne con dati privati nel testo. */
function webResearchPolicy({ question, mode = 'fast', hasAttachment = false, workspaceActive = false, enabled = true, force = false } = {}) {
  const intent = researchIntent(question);
  if (!enabled) return { level: 'none', reason: 'disabled', maxQueries: 0, maxResults: 0, intent };
  if (!String(question || '').trim()) return { level: 'none', reason: 'empty', maxQueries: 0, maxResults: 0, intent };
  if (intent.containsPrivateLiteral) return { level: 'none', reason: 'privacy-boundary', maxQueries: 0, maxResults: 0, intent };
  if (PROVIDED_TEXT_PATTERN.test(question)) return { level: 'none', reason: 'provided-text', maxQueries: 0, maxResults: 0, intent };
  // Senza fonti, una domanda di attualità resta senza risposta inventata; le altre ripiegano su ciò che il modello sa.
  if (force) return { level: intent.timeSensitive || intent.explicit ? 'required' : 'preferred', reason: 'user-web', maxQueries: mode === 'deep' ? 3 : 2, maxResults: mode === 'deep' ? 8 : 6, intent };
  if (intent.timeSensitive && !intent.explicit && STABLE_FACT_PATTERN.test(question) && !PUBLIC_FACT_PATTERN.test(question)) {
    return { level: 'preferred', reason: 'stable-fact', maxQueries: 1, maxResults: 4, intent };
  }
  if ((hasAttachment || workspaceActive || intent.localOperation) && !intent.explicit && !intent.timeSensitive) {
    return { level: 'none', reason: 'local-context', maxQueries: 0, maxResults: 0, intent };
  }
  if (intent.explicit || intent.timeSensitive || (mode === 'deep' && intent.research)) {
    return {
      level: 'required',
      reason: intent.timeSensitive ? 'time-sensitive' : intent.explicit ? 'explicit' : 'deep-research',
      maxQueries: mode === 'deep' ? 2 : 1,
      maxResults: mode === 'deep' ? 6 : 4,
      intent
    };
  }
  return { level: 'none', reason: 'model-sufficient', maxQueries: 0, maxResults: 0, intent };
}

module.exports = {
  continuedQuestion,
  isClockQuestion,
  PRIVATE_LITERAL_PATTERN,
  TIME_SENSITIVE_PATTERN,
  researchIntent,
  webResearchPolicy
};
