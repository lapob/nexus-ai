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

// Domande che il web risponde meglio della memoria anche senza dire «oggi»: persone e cose con un nome, prezzi, orari, acquisti, uscite, anni recenti.
// Si cerca una volta sola; senza fonti risponde comunque il modello.
// Anche chi ricopre una carica: «chi è il sindaco di Bologna» cambia, e a memoria si sbaglia.
const LOOKUP_PATTERN = /(?<![\p{L}])(?:chi\s+(?:è|e['’]|sono)\s+(?:oggi\s+|adesso\s+|ora\s+)?(?:(?:il|la|lo|i|gli|le)\s+|l['’]\s*)(?:(?:nuov|attual|prim)\p{L}+\s+)?(?:sindac|president|ministr|premier|governator|assessor|direttor|amministrator|ceo|papa|re\b|regina|segretari|rettor|allenator|capitan|vescov|campion|leader|proprietari|fondator|titolar)\p{L}*|who\s+is\s+the\s+(?:current\s+)?(?:mayor|president|prime\s+minister|minister|governor|ceo|pope|king|queen|coach|captain|leader|owner|founder)|quanto\s+(?:costa|costano|guadagna|vale)|dove\s+(?:si\s+)?(?:compr\p{L}*|trov\p{L}*\s+in\s+vendita|(?:posso\s+)?veder\p{L}*|si\s+vede)|(?:conviene|vale\s+la\s+pena)\s+(?:comprar|acquistar|prender)\p{L}*|(?:miglior[ei]?|consigliami)\s+(?:\p{L}+\s+){0,3}?(?:smartphone|telefon\p{L}*|portatil\p{L}*|notebook|tablet|cuffi\p{L}*|monitor|tv|televisor\p{L}*|auto|macchin\p{L}*|bici\p{L}*|hotel|alberg\p{L}*|ristorant\p{L}*|voli?|assicurazion\p{L}*|scheda\s+(?:video|grafica)|process\p{L}+)|orar[io]\s+(?:di|del|dei|degli|della|delle|apertura)|a\s+che\s+ora\s+(?:apre|chiude|gioca|inizia)|recensioni|quando\s+(?:esc[eo]\p{L}*|uscir\p{L}*|gioca\p{L}*|si\s+(?:gioca|vota|tiene))|quanti\s+abitanti|popolazione\s+(?:di|del|della)|numero\s+di\s+telefono\s+(?:di|del|della)|how\s+much\s+(?:is|does|are)\s+(?:the|an?)|where\s+can\s+i\s+(?:buy|watch)|when\s+(?:does|is|will)\s+\p{L}[^?]{0,40}\b(?:come\s+out|release|open)|reviews?\s+of|population\s+of)(?![\p{L}])/iu;
// Quello che succede nel mondo: partite, spettacoli, uscite, scioperi, quotazioni, scadenze. A memoria si può solo sbagliare.
const HAPPENING = String.raw`partit[ae]|giornata|gara|gran\s+premio|derby|finale|serie\s+[ab]|champions(?:\s+league)?|europa\s+league|coppa|mondiali|europei|olimpiadi|formula\s+(?:1|uno)|motogp|moto\s*gp|giro\s+d['’]italia|tour\s+de\s+france|sanremo|super\s+bowl|oscar|concert[oi]|tour|festival|mostr[ae]|fier[ae]|event[oi]|spettacol[oi]|puntat[ae]|episodi[oi]?|stagion[ei]|film|elezion[ei]|scioper[oi]|eclissi|sald[oi]|match|game|race|concerts?|events?|episode|season|movies?`;
const HAPPENING_PATTERN = new RegExp([
  String.raw`(?:prossim[oaie]|next|upcoming)\s+(?:\p{L}+\s+){0,2}?(?:${HAPPENING})`,
  String.raw`(?:quando|a\s+che\s+ora|dove|when)\s+(?:(?:è|e['’]|sono|c['’]è|ci\s+sono|inizia\p{L}*|comincia\p{L}*|finisc\p{L}*|si\s+gioca\p{L}*|is|are|does)\s+)(?:(?:il|la|lo|i|gli|le|the)\s+|l['’]\s*)?(?:\p{L}+\s+)?(?:${HAPPENING})`,
  String.raw`(?:c['’]è|ci\s+sono|c['’]è\s+stat[oa]|ci\s+sono\s+stat[ei])\s+(?:(?:un[oa]?|degli|dei|delle|qualche)\s+)?(?:scioper\p{L}*|terremot\p{L}*|concert\p{L}*|event[oi]|mostr[ae]|partit[ae])`,
  String.raw`(?:event[oi]|concert[oi]|mostr[ae]|spettacol[oi]|ristorant[ei]|farmaci[ae]|hotel|alberg(?:o|hi)|mercatin[oi])\s+(?:ci\s+sono\s+)?(?:a|ad|in|vicino\s+a|near)\s+\p{Lu}\p{L}+`,
  String.raw`chi\s+(?:ha\s+vinto|vince|gioca|è\s+morto|canta\s+a)(?!\s+(?:la\s+nostra|tra\s+noi|a\s+(?:tris|carte)))|who\s+(?:won|is\s+playing)|(?:è|e['’])\s+mort[oa]\s+\p{L}+`,
  String.raw`com(?:e\s+(?:è|e['’])|['’]è)\s+(?:finit[oa]|andat[oa])\s+(?:(?:il|la)\s+|l['’]\s*)?(?:\p{Lu}\p{L}+\s*-\s*\p{Lu}\p{L}*|${HAPPENING})|come\s+ha\s+fatto\s+(?:il|la|l['’])\s*\p{Lu}\p{L}+|quanto\s+(?:ha|hanno)\s+fatto\s+(?:il|la|l['’])\s*\p{Lu}`,
  String.raw`film\s+(?:\p{L}+\s+){0,3}?al\s+cinema|(?:stasera|oggi|domani)\s+(?:in|alla)\s+(?:tv|televisione)|dove\s+(?:si\s+)?ved\p{L}*\s+(?:la|il)\s+(?:${HAPPENING})`,
  String.raw`(?:a\s+)?quanto\s+(?:sta|stanno|è\s+(?:arrivat[oa]|quotat[oa]))\s+(?:(?:il|la|lo|i|le)\s+|l['’]\s*)?(?:bitcoin|ethereum|euro|dollaro|sterlina|yen|oro|argento|petrolio|gas|benzina|diesel|btp|spread|ftse|nasdaq|azion\p{L}*)|(?:debito|pil|inflazione|tasso|disoccupazione|spread)\s+(?:di\s+\p{L}+\s+)?(?:italian[oa]|europe[oa]|bce|tedesc[oa]|frances[e]|american[oa])`,
  String.raw`quando\s+(?:scad\p{L}*|si\s+(?:paga|presenta)\p{L}*|(?:apr|chiud)\p{L}*)\s+(?:(?:il|la|lo|i|gli|le)\s+|l['’]\s*)`,
  String.raw`(?:smartphone|telefon\p{L}*|portatil\p{L}*|notebook|tablet|cuffie|monitor|tv|televisor\p{L}*|aut[oa]|bici|scheda\s+video)\s+miglior[ei]?(?:\s+da\s+comprare)?|(?:tren[oi]|vol[oi]|autobus|aere[oi])\s+(?:per|da|delle)\s+[^?]{1,50}(?:ritardo|orari|cancellat)`
].map((part) => `(?<![\\p{L}])(?:${part})(?![\\p{L}])`).join('|'), 'iu');

/** «Chi è Nome Cognome», «parlami di Nome»: un nome proprio, con la maiuscola. */
const NAMED_PATTERN = /(?:^|[\s,.!?])(?:[Cc]hi\s+(?:è|e['’]|sono|ha\s+(?:fondato|vinto|inventato|scritto|diretto))|[Cc](?:he\s+c)?os(?:a\s+(?:è|sono|fa)|['’]è)|(?:[Pp]arlami|[Dd]immi\s+(?:qualcosa|tutto))\s+(?:di|del|della|dello|dei|degli|su)|[Ww]ho\s+(?:is|are|founded|won|invented)|[Ww]hat\s+is|[Tt]ell\s+me\s+about)\s+(?:(?:l['’]\s*|il\s+|la\s+|lo\s+|i\s+|gli\s+|le\s+|the\s+))?\p{Lu}[\p{L}\d'’-]+/u;
const RECENT_YEAR_PATTERN = /(?<![\d.,])20(?:2[4-9]|3\d)(?![\d.,]*\d)/u;
const CREATES_PATTERN = /^\s*(?:(?:per\s+favore|please)[\s,]+)?(?:scriv\p{L}*|crea\p{L}*|genera\p{L}*|inventa\p{L}*|disegna\p{L}*|traduc\p{L}*|riscriv\p{L}*|corregg\p{L}*|riassum\p{L}*|calcola\p{L}*|risolv\p{L}*|immagina\p{L}*|write|create|translate|rewrite|fix|summari[sz]e|imagine|calculate|solve)(?![\p{L}])/iu;
const WORKS_OUT_PATTERN = /\b(?:sconto|percentual\p{L}*|in\s+tutto|totale|se\s+(?:compro|ne\s+compro|un[ao]?))(?![\p{L}])/iu;

/** Fatti che cambiano e richieste di cercare nelle altre lingue: tempo, notizie, prezzi, cambi, cariche, risultati. */
const WORLD_FRESH_PATTERN = new RegExp([
  String.raw`(?<![\p{L}])(?:${[
    'qué tiempo', 'el tiempo (?:en|de|hoy|mañana)', 'pronóstico', 'noticias', 'cuánto cuesta', 'precio actual', 'quién es el president\\p{L}*', 'quién ganó', 'resultados? del? partido',
    'quel temps', 'météo', 'actualités', 'dernières nouvelles', 'combien coûte', 'prix actuel', 'qui est le président', 'qui a gagné',
    'wetter', 'wettervorhersage', 'nachrichten', 'neuigkeiten', 'wie viel kostet', 'aktuell\\p{L}*', 'wer ist (?:der|die) (?:bundes)?(?:kanzler|präsident)\\p{L}*', 'wer hat gewonnen',
    'previsão do tempo', 'como (?:está|estará) o tempo', 'notícias', 'quanto custa', 'preço atual', 'quem é o presidente', 'quem ganhou',
    'het weer', 'weerbericht', 'nieuws', 'hoeveel kost', 'wie is de (?:president|premier)', 'pogod\\p{L}*', 'wiadomości', 'ile kosztuje', 'kto jest prezydentem', 'aktualn\\p{L}*',
    'погод\\p{L}*', 'новост\\p{L}*', 'новин\\p{L}*', 'сколько стоит', 'скільки коштує', 'курс (?:доллара|евро|валют|долара|євро)', 'кто президент', 'хто президент',
    'hava durumu', 'haberler\\p{L}*', 'dolar kuru', 'väder\\p{L}*', 'vejret', 'været', 'nyheter', 'nyheder', 'sää', 'uutiset', 'počasí', 'počasie', 'zprávy', 'správy', 'időjárás', 'hírek', 'vremea', 'știri', 'vrijeme danas', 'vijesti', 'времето', 'новини',
    'καιρός', 'νέα σήμερα', 'ειδήσεις', 'cuaca', 'berita', 'harga', 'thời tiết', 'tin tức', 'الطقس', 'طقس', 'أخبار', 'الأخبار', 'سعر', 'מזג האוויר', 'חדשות', 'آب و هوا', 'اخبار', 'قیمت'
  ].join('|')})(?![\p{L}\p{M}])`,
  '天気|ニュース|最新|株価|為替|値段はいくら|天气|天氣|新闻|新聞|股价|股價|汇率|匯率|날씨|뉴스|최신|환율|주가|मौसम|समाचार|ख़बर|खबर|আবহাওয়া|খবর|อากาศ|ข่าว|ราคา|வானிலை|செய்தி|వాతావరణం|వార్తలు|हवामान|बातम्या|હવામાન|સમાચાર'
].join('|'), 'iu');
const WORLD_SEARCH_PATTERN = /(?<![\p{L}])(?:busca(?:me)?|búscame|cherche(?:-moi)?|recherche|such(?:e)? (?:im|nach|mir)|pesquis[ae]|procur[ae]|zoek|wyszukaj|poszukaj|найди|поищи|знайди|пошукай|internette|ara(?:ştır)|cari(?:kan)? di internet|tìm kiếm|ابحث|חפש|جستجو)(?![\p{L}\p{M}])|検索|調べて|搜索|搜尋|查一下|검색|찾아|खोज/iu;
/** «Scrivi», «traduci», «riassumi» nelle altre lingue: il testo lo fa il modello. */
const WORLD_CREATES_PATTERN = /^[\s¿¡]*(?:por favor,?\s+|bitte\s+|s['’]il te plaît,?\s+|пожалуйста,?\s+)?(?:escrib|crea|traduc|resum|écri|cré|tradui|résum|schreib|erstell|übersetz|fass|escrev|cri[ae]|traduz|schrijf|maak|vertaal|napisz|stwórz|przetłumacz|напиши|создай|переведи|створи|переклади|اكتب|ترجم)|書いて|訳して|翻訳|翻译|翻譯|写一|寫一|써\s?줘|번역|लिख|अनुवाद/iu;
const worldLookup = (text) => text.length <= 300 && !WORLD_CREATES_PATTERN.test(text) && (WORLD_FRESH_PATTERN.test(text) || WORLD_SEARCH_PATTERN.test(text));

function isLookup(text) {
  if (worldLookup(text)) return true;
  if (text.length > 300 || CREATES_PATTERN.test(text) || (isClockQuestion(text) && !/\ba\s+che\s+ora\b/iu.test(text)) || ABOUT_ME_PATTERN.test(text.replace(/\b(?:vorrei|voglio)\s+sapere\b|\bposso\b|\bmi\s+(?:consigli|sai|puoi|dici|trovi|cerchi)\b/giu, ' ').replace(/(?<![\p{L}])i(?=\s)/gu, ' '))) return false;
  if (NAMED_PATTERN.test(text)) return true;
  if (WORKS_OUT_PATTERN.test(text)) return false;
  return LOOKUP_PATTERN.test(text) || HAPPENING_PATTERN.test(text) || (RECENT_YEAR_PATTERN.test(text) && WANTS_FACT_PATTERN.test(text) && (text.match(/\d+/g) || []).length === 1);
}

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

function webResearchPolicy({ question, mode = 'fast', hasAttachment = false, workspaceActive = false, enabled = true } = {}) {
  const intent = researchIntent(question);
  if (!enabled) return { level: 'none', reason: 'disabled', maxQueries: 0, maxResults: 0, intent };
  if (!String(question || '').trim()) return { level: 'none', reason: 'empty', maxQueries: 0, maxResults: 0, intent };
  if (intent.containsPrivateLiteral) return { level: 'none', reason: 'privacy-boundary', maxQueries: 0, maxResults: 0, intent };
  if (PROVIDED_TEXT_PATTERN.test(question)) return { level: 'none', reason: 'provided-text', maxQueries: 0, maxResults: 0, intent };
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
  if (isLookup(String(question))) return { level: 'preferred', reason: 'lookup', maxQueries: 1, maxResults: mode === 'deep' ? 6 : 4, intent };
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
