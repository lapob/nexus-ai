/**
 * @module research/research-orchestrator
 * @description Applica policy, budget e deduplicazione alla ricerca web del motore NexusNXS.
 */

const { webResearchPolicy } = require('./research-policy');
const { newsTopic } = require('./web-research-service');

// #region 01 — Query pubblica minima

function normalizedQuery(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 500);
}

// Richiesta colloquiale → argomento: «Spiegami in breve cos'è X» cerca «X». `è` non è una lettera per \b: lookahead.
function conversationalTopic(text) {
  return text
    .replace(/^(?:e\s+)?(?:spiegami|dimmi|mostrami|indicami|raccontami|parlami(?:\s+(?:di|del|della|dello|dei|delle|degli))?|tell\s+me(?:\s+about)?|explain|show\s+me)(?=\s|$)\s*/iu, '')
    .replace(/^(?:in\s+una\s+sola\s+frase|in\s+breve|brevemente|in\s+poche\s+parole)(?=\s|$)\s*/iu, '')
    .replace(/^(?:che\s+cosa\s+significa|cosa\s+significa|che\s+cos['’]?è|cos['’]?è|chi\s+è|qual\s+è|quali\s+sono|com['’]?è|what\s+is|what\s+does|who\s+is)(?=\s|$)\s*/iu, '')
    // «…? Cita la fonte» è un'istruzione per la risposta, non l'argomento da cercare.
    .replace(/[,;.?!]?\s*(?:e\s+)?cita(?:ndo)?\s+(?:la|le|una|delle)?\s*font[ei]\b[\s\S]*$/iu, '')
    .replace(/[,;]?\s+in\s+(?:\p{L}+|\d+)\s+(?:punti|righe|frasi|parole)[.!?]*$/iu, '')
    .replace(/[?!.]+$/u, '');
}

// «Quali sono le notizie di oggi? Cerca sul web e rispondi in tre punti»: dopo il comando resta solo la forma della risposta.
const ANSWER_FORM = /^[\s.,;:!?]*(?:(?:e|poi|and|then|per\s+favore|please)\s+)*(?:$|(?:rispondi(?:mi)?|riassumi(?:mi)?|elenca(?:mi)?|scrivi(?:mi)?|dammi|fammi|answer|reply|summari[sz]e|list|write|give\s+me)(?=\s|$)[\s\S]{0,20}(?:$|\b(?:in|con|un[ao]?|as|with|an?)\s))/iu;

function lastSentence(text) {
  return text.split(/(?<=[?!.])\s+/u).map((part) => part.trim()).filter((part) => /\p{L}{3}/u.test(part)).at(-1) || '';
}

function publicQuerySeed(question) {
  const original = normalizedQuery(question);
  if (!original) return '';
  // Quando ricerca e lavoro locale convivono nello stesso turno, inviamo al
  // provider soltanto la clausola iniziata dal verbo di ricerca. Allegati,
  // cronologia, workspace e memoria non vengono mai concatenati qui.
  const command = original.match(/\b(?:cerca(?:mi)?|ricerca|verifica|controlla|consulta|browse|search|look\s+up)\b[\s\S]*/iu);
  const explicit = command?.[0];
  if (!explicit) return normalizedQuery(conversationalTopic(original)) || original;
  const object = explicit
    .replace(/^(?:cerca(?:mi)?|ricerca|verifica|controlla|consulta|browse|search|look\s+up)\b\s*/iu, '')
    .replace(/^(?:sul\s+web|su\s+internet|online|on\s+the\s+web|the\s+web)\b\s*/iu, '');
  const before = ANSWER_FORM.test(object) ? normalizedQuery(conversationalTopic(lastSentence(original.slice(0, command.index).replace(/[\s,;:]+(?:e|and)?\s*$/iu, '')))) : '';
  if (before) return before;
  return normalizedQuery(explicit
    .replace(/^(?:cerca(?:mi)?|ricerca|verifica|controlla|consulta|browse|search|look\s+up)\b\s*/iu, '')
    .replace(/^(?:sul\s+web|su\s+internet|online)\b\s*/iu, '')
    // Comando /fonti: «e confronta cosa dicono fonti diverse, indicando…, su X» cerca soltanto «X».
    .replace(/^(?:e\s+)?confronta\s+(?:cosa\s+dicono\s+)?(?:le\s+)?fonti\b[\s\S]*?\bsu\s+/iu, '')
    .replace(/^(?:e\s+)?(?:spiegami|dimmi|mostrami|indicami|tell\s+me|explain|show\s+me)\b\s*/iu, '')
    .replace(/(?:[.,;?!]\s*(?:e\s+)?|\s+e\s+)(?:rispondi(?:mi)?|riassumi(?:mi)?)\s+(?:in|con)\s[\s\S]*$/iu, '')
    .replace(/[,;]?\s+in\s+(?:\p{L}+|\d+)\s+(?:punti|righe|frasi|parole)[.!?]*$/iu, '')
    .replace(/^(?:in\s+una\s+sola\s+frase|in\s+breve|brevemente)\b\s*/iu, '')
    .replace(/^(?:che\s+cosa\s+significa|cosa\s+significa|che\s+cos['’]?è|cos['’]?è|qual\s+è|what\s+is|what\s+does)\b\s*/iu, '')
    .replace(/[,;]\s*(?:e\s+)?(?:spiega(?:mi|le)?|riassumi|descrivi|mostra|indica)\b[\s\S]*$/iu, '')
    .replace(/[,;]?\s*(?:e\s+)?cita\s+(?:la|le)?\s*font[ei]\b[\s\S]*$/iu, '')
    .replace(/[,;]?\s*(?:e\s+)?cita\s+(?:la\s+pagina|il\s+sito)\s+ufficiale\b[\s\S]*$/iu, '')
    .replace(/[,;]?\s+(?:e\s+)?(?:indicami|indica|mostrami|mostra|forniscimi|fornisci|dammi|aggiungi|includi)\s+(?:(?:un[ao]?|il|la|i|le|delle?|alcun[ei])\s+)?(?:link|collegament[oi]|font[ei]|citazion[ei]|riferiment[oi])(?:\s+(?:verificat[oaie]|ufficial[ei]|autorevol[ei]|affidabil[ei]))*[.!?]*$/iu, '')
    .replace(/[,;]?\s+(?:and\s+)?(?:give|show|provide|include|add)\s+(?:me\s+)?(?:(?:a|the|some)\s+)?(?:(?:verified|official|reliable)\s+)?(?:links?|sources?|citations?|references?)[.!?]*$/iu, '')
    .replace(/^(?:le?\s+)?(?:ultim[aei]|pi[uù]\s+recenti)\s+(?:informazioni|notizie|dati)(?:\s+stabili)?\s+(?:su|di)\s+/iu, '')
    .replace(/[,;]?\s*\b(?:citando\s+(?:la|le)\s+font[ei]|con\s+(?:una|le)\s+font[ei]|with\s+(?:a\s+)?citation)\b[\s\S]*$/iu, '')) || original;
}

function softwareReleaseQuery(seed) {
  seed = seed.replace(/^(?:qual\s+[eè]|what\s+is|dimmi|tell\s+me)\s+/iu, '').trim();
  const match = seed.match(/^(?:la\s+)?(?:versione|release)\s+((?:(?:stabile|attuale|corrente|ultima)\s+)+)(?:di|per)\s+(.+?)[?.!]?$/iu);
  const latest = seed.match(/^(?:l['’]\s*|la\s+)?ultima\s+(?:versione|release)\s+(?:stabile\s+|ufficiale\s+)?(?:di|per|del|della)\s+(.+?)[?.!]?$/iu);
  const english = seed.match(/^(?:the\s+)?latest\s+stable\s+(?:version|release)\s+(?:of|for)\s+(.+?)[?.!]?$/iu);
  const name = match && /\bstabile\b/iu.test(match[1]) ? match[2] : latest?.[1] || english?.[1];
  if (!name || !/^[\p{L}\p{N}][\p{L}\p{N} ._+#-]{0,79}$/u.test(name)) return '';
  return `${name.trim()} latest stable release official`;
}

function documentationQuery(seed) {
  const match = seed.match(/^(?:la\s+)?documentazione\s+ufficiale\s+(?:di|per|su)\s+(.+?)[?.!]?$/iu)
    || seed.match(/^(?:the\s+)?official\s+documentation\s+(?:for|of|on)\s+(.+?)[?.!]?$/iu);
  // Conserva soggetto, versione e vincoli di lingua senza scegliere un sito
  // o un prodotto a priori. Le query descrittive diverse restano inalterate.
  return match && match[1].length <= 180 ? `${match[1].trim()} official documentation` : '';
}

function researchLanguage(question = '') {
  const text = String(question || '').toLowerCase();
  const italian = text.match(/(?<!\p{L})(?:il|lo|la|gli|le|i|un|una|uno|di|del|della|dei|delle|e|è|con|per|su|sul|sulla|nel|nella|che|chi|come|cosa|perch[eé]|quale|quanto|quanti|quando|dove|cerca|ricerca|oggi|ultim[oaie]|prezzo|prezzi|novità|notizie|versione|migliore|migliori|confronta)(?!\p{L})/gu)?.length || 0;
  const english = text.match(/(?<!\p{L})(?:the|a|an|of|and|is|are|was|to|in|for|on|with|what|who|how|why|when|where|which|search|today|latest|price|news|best|compare)(?!\p{L})/gu)?.length || 0;
  return italian >= english && (italian > 0 || /[àèéìòù]/u.test(text)) ? 'it' : 'en';
}

function researchTimeRange(question = '') {
  const text = String(question || '');
  if (/\b(?:ultime\s+24\s+ore|ultim[oa]\s+giorno|last\s+24\s+hours|past\s+day)\b/iu.test(text)) return 'day';
  // SearXNG documenta solo day/month/year. Le altre finestre restano nella
  // query e richiedono verifica sulle date delle fonti, senza filtro simulato.
  if (/\b(?:ultimo\s+mese|ultimi\s+30\s+giorni|past\s+month|last\s+month)\b/iu.test(text)) return 'month';
  if (/\b(?:ultimo\s+anno|ultimi\s+12\s+mesi|past\s+year|last\s+year)\b/iu.test(text)) return 'year';
  return '';
}

function deriveResearchQueries(question, maxQueries = 1) {
  const seed = publicQuerySeed(question);
  const original = softwareReleaseQuery(seed) || documentationQuery(seed) || seed;
  if (!original) return [];
  const queries = [original];
  if (maxQueries > 1) {
    const withoutRequestWords = normalizedQuery(original
      .replace(/\b(?:cerca(?:mi)?|ricerca|verifica|controlla|consulta|approfondisci|confronta|sul\s+web|su\s+internet|con\s+fonti)\b/giu, ' '));
    if (withoutRequestWords && withoutRequestWords.toLowerCase() !== original.toLowerCase()) queries.push(withoutRequestWords);
    if (queries.length === 1) queries.push(normalizedQuery(`${original} ${researchLanguage(question) === 'it' ? 'fonti ufficiali' : 'official sources'}`));
  }
  return [...new Set(queries)].slice(0, Math.max(1, maxQueries));
}

// #endregion

// #region 02 — Fonti e citazioni

function deduplicateSources(groups, limit) {
  const seen = new Set();
  const merged = [];
  for (const group of groups) {
    for (const source of group || []) {
      const key = String(source.url || '').replace(/#.*$/, '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push({
        ...source,
        text: `Titolo pubblico: ${source.title}\nURL pubblico: ${source.url}\n${source.retrievedAt ? `Consultato: ${source.retrievedAt}\n` : ''}Estratto: ${source.snippet}`
      });
      if (merged.length >= limit) return merged;
    }
  }
  return merged;
}

function publicCitations(sources) {
  return (sources || []).filter((source) => source.sourceKind === 'web' && source.url).map((source) => ({
    title: source.title,
    url: source.url,
    snippet: source.snippet,
    sourceKind: 'web',
    status: 'external',
    provider: source.provider,
    ...(source.retrievedAt ? { retrievedAt: source.retrievedAt } : {}),
    ...(source.timeRange ? { timeRange: source.timeRange } : {})
  }));
}

function canonicalCitationUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    url.hash = '';
    return url.href.replace(/\/$/, '');
  } catch {
    return '';
  }
}

function enforcePublicCitationUrls(text, citations = []) {
  const value = String(text || '');
  const allowed = new Set(citations.map((source) => canonicalCitationUrl(source.url)).filter(Boolean));
  const citationByUrl = new Map(citations.map((source) => [canonicalCitationUrl(source.url), source]).filter(([url]) => Boolean(url)));
  let rejected = 0;
  let accepted = 0;
  const normalizedParenthetical = value.replace(/(?<!\])\((https:\/\/[^)\s]+)\)/giu, (match, url) => {
    const canonical = canonicalCitationUrl(url);
    if (!allowed.has(canonical)) {
      rejected += 1;
      return '';
    }
    const label = String(citationByUrl.get(canonical)?.title || 'Fonte').replace(/[\[\]]/g, '').trim() || 'Fonte';
    return `[${label}](${url})`;
  });
  const normalized = normalizedParenthetical.replace(/\[([^\],]{1,100}),?\s*(https:\/\/[^\]\s]+)\]/giu, (match, label, url) => {
    if (allowed.has(canonicalCitationUrl(url))) {
      return `[${String(label || 'Fonte').trim()}](${url})`;
    }
    rejected += 1;
    return String(label || '').trim();
  });
  const linked = normalized.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/giu, (match, label, url) => {
    if (allowed.has(canonicalCitationUrl(url))) {
      accepted += 1;
      return match;
    }
    rejected += 1;
    return String(label || '').trim();
  });
  const safe = linked.replace(/(?<!\]\()https:\/\/[^\s<>()\]]+/giu, (match) => {
    const punctuation = match.match(/[.,;!?]+$/u)?.[0] || '';
    const url = punctuation ? match.slice(0, -punctuation.length) : match;
    if (allowed.has(canonicalCitationUrl(url))) {
      accepted += 1;
      return match;
    }
    rejected += 1;
    return punctuation;
  });
  return { text: safe, changed: safe !== value, rejected, accepted };
}

/** «Domani, venerdì 1° gennaio 2027»: la data la dà il calendario, non la pagina. */
function withoutNearDates(text, now = Date.now()) {
  let value = String(text);
  for (let offset = -1; offset <= 7; offset += 1) {
    const date = new Date(now + offset * 86_400_000), day = date.getDate(), year = date.getFullYear();
    for (const month of ['it', 'en'].map((language) => date.toLocaleDateString(language, { month: 'long' }))) {
      value = value.replace(new RegExp(`(?<!\\d)${day}°?\\s+${month}(?:\\s+${year})?|${month}\\s+${day}(?:,?\\s+${year})?(?!\\d)`, 'giu'), ' ');
    }
  }
  return value;
}

/** Numeri e nomi propri detti nella risposta e non già nella domanda: ciò che una fonte può confermare. */
function claimsOf(text, question) {
  const numbers = (value) => (String(value).match(/\d(?:[\d.,:]*\d)?/g) || []).map((number) => number.replace(/[.,]00$/, '').replace(/\D/g, '').replace(/^0+(?=\d)/, ''));
  const names = (value) => String(value).match(/(?<![.!?:]\s|^|\n|[\p{L}])\p{Lu}[\p{L}’'-]{2,}/gu) || [];
  const asked = String(question).toLowerCase(), askedNumbers = new Set(numbers(question));
  return {
    numbers: [...new Set(numbers(text).filter((number) => number.length > 1 && !askedNumbers.has(number)))],
    names: [...new Set(names(text).map((name) => name.toLowerCase()).filter((name) => !asked.includes(name)))],
    in: (value) => { const found = new Set(numbers(value)), lower = String(value).toLowerCase(); return { number: (claim) => found.has(claim), name: (claim) => lower.includes(claim) }; }
  };
}

/** Le fonti che contengono davvero i dati della risposta: due al massimo, di più solo per un riassunto di molte notizie; e solo se insieme ne coprono la gran parte. */
function supportingSources(text, sources = [], question = '') {
  const claims = claimsOf(withoutNearDates(text), question), total = claims.numbers.length + claims.names.length;
  if (!total) return [];
  const rated = sources.map((source) => {
    const has = claims.in(source.title + '\n' + (source.text || source.snippet || ''));
    return { source, covers: new Set([...claims.numbers.filter(has.number), ...claims.names.filter(has.name)]) };
  });
  const chosen = [], covered = new Set(), most = sources.length > 4 ? 6 : 2;
  while (chosen.length < most) {
    const gain = (entry) => [...entry.covers].filter((claim) => !covered.has(claim)).length;
    const best = rated.reduce((one, two) => (gain(two) > gain(one) ? two : one), rated[0]);
    if (!best || !gain(best)) break;
    chosen.push(best); best.covers.forEach((claim) => covered.add(claim));
  }
  // Un numero che nessuna fonte riporta non si può far passare per verificato.
  if (claims.numbers.some((number) => !covered.has(number)) || covered.size / total < 0.6) return [];
  return chosen.map((entry) => entry.source);
}

function ensurePublicCitation(text, citations = [], { sources: read = [], question = '' } = {}) {
  const checked = enforcePublicCitationUrls(text, citations);
  if (!citations.length || checked.accepted > 0) return { ...checked, added: false };
  const italian = researchLanguage(`${question} ${checked.text}`) === 'it';
  const linked = new Set(citations.map((source) => canonicalCitationUrl(source.url)));
  const supports = supportingSources(checked.text, read.filter((source) => linked.has(canonicalCitationUrl(source.url))), question);
  if (supports.length) {
    const links = supports.map((source) => `[${String(source.title || 'Fonte').replace(/[\[\]\r\n]/g, ' ').trim()}](${source.url})`).join(', ');
    return { ...checked, text: `${checked.text.trim()}\n\n${italian ? (supports.length > 1 ? 'Fonti' : 'Fonte') : 'Source'}: ${links}`, changed: true, added: true, fallback: false };
  }
  const seen = new Set();
  const sources = [];
  for (const source of citations) {
    const url = canonicalCitationUrl(source.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const label = String(source.title || new URL(url).hostname).replace(/[\[\]\r\n]/g, ' ').trim();
    sources.push(`- [${label}](${source.url})`);
    if (sources.length === 6) break;
  }
  if (!sources.length) return { ...checked, added: false };
  // Risposta scritta leggendo le pagine, ma non confermata parola per parola: si tiene, e si dice dove ricontrollarla.
  const opened = read.filter((source) => source.passage && seen.has(canonicalCitationUrl(source.url))).length;
  if ((opened || read.length > 4) && checked.text.trim()) {
    const heading = italian ? 'Da ricontrollare qui:' : 'Please double-check here:';
    return { ...checked, text: `${checked.text.trim()}\n\n${heading}\n${sources.slice(0, 3).join('\n')}`, changed: true, added: true, fallback: false, unconfirmed: true };
  }
  // La presenza di un risultato non dimostra che sostenga il testo generato.
  // Dopo una correzione senza citazioni restituiamo solo i riferimenti trovati,
  // senza attribuire arbitrariamente l'intera risposta alla prima fonte.
  const introduction = italian
    ? 'Ho recuperato queste pagine, ma non posso confermare la risposta con citazioni puntuali:'
    : 'I retrieved these pages, but could not confirm the answer with specific citations:';
  return {
    ...checked,
    text: `${introduction}\n\n${sources.join('\n')}`,
    changed: true,
    added: true,
    fallback: true
  };
}

// #endregion

// #region 03 — Orchestrazione

/** `onProgress` riceve le query appena partono e le fonti appena trovate: la ricerca si vede mentre lavora. */
async function researchQuestion({ question, mode = 'fast', hasAttachment = false, workspaceActive = false, enabled = true, language = 'it', anywhere = false, service, signal, onProgress = null } = {}) {
  const policy = webResearchPolicy({ question, mode, hasAttachment, workspaceActive, enabled: enabled && Boolean(service) });
  const progress = (event) => { try { onProgress?.(event); } catch { /* il resoconto non deve fermare la ricerca */ } };
  if (policy.level === 'none') return { policy, sources: [], citations: [], searched: false, unavailable: false, provider: 'off' };
  let queries = deriveResearchQueries(question, policy.maxQueries), limit = policy.maxResults;
  // Notizie del giorno: una sola lettura delle testate, con abbastanza titoli per un riassunto.
  if (newsTopic(queries[0]) === '') { queries = queries.slice(0, 1); limit = 8; }
  progress({ stage: 'search', queries });
  try {
    const outcomes = await Promise.allSettled(queries.map((query) => Promise.resolve().then(() => service.search(query, {
      limit: Math.max(2, Math.ceil(limit / queries.length)),
      language: softwareReleaseQuery(publicQuerySeed(question)) ? 'en' : language,
      signal,
      freshOnly: policy.reason === 'time-sensitive',
      timeRange: researchTimeRange(question)
    }))));
    // Una query secondaria non deve cancellare le fonti della prima. Lo stop
    // dell'utente, invece, invalida anche un risultato arrivato nel frattempo.
    if (signal?.aborted) throw signal.reason || new Error('Ricerca annullata.');
    const batches = outcomes.filter((outcome) => outcome.status === 'fulfilled').map((outcome) => outcome.value);
    const failures = outcomes.filter((outcome) => outcome.status === 'rejected');
    if (!batches.length && failures.length) throw failures[0].reason;
    let sources = deduplicateSources(batches.map((batch) => batch.results), limit);
    progress({ stage: 'sources', sources: sources.map((source) => ({ title: String(source.title || ''), url: String(source.url || '') })) });
    if (onProgress) void service.siteIcons?.(sources, { anywhere, signal, onIcon: (host, icon) => progress({ stage: 'icon', host, icon }) })?.catch?.(() => {});
    // Gli estratti sono due righe: il dato sta nella pagina. Per un riassunto delle notizie bastano i titoli.
    if (service.readPages && newsTopic(queries[0]) !== '') sources = await service.readPages(sources, { question, language, anywhere, signal, onRead: (url) => progress({ stage: 'read', url }) });
    if (signal?.aborted) throw signal.reason || new Error('Ricerca annullata.');
    return {
      policy,
      queries: queries.length,
      sources,
      citations: publicCitations(sources),
      searched: true,
      unavailable: sources.length === 0,
      emptyResults: sources.length === 0,
      partial: failures.length > 0,
      provider: batches.find((batch) => batch.provider)?.provider || 'off'
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { policy, queries: queries.length, sources: [], citations: [], searched: true, unavailable: true, emptyResults: false, provider: 'unavailable', error };
  }
}

// #endregion

module.exports = { deduplicateSources, deriveResearchQueries, enforcePublicCitationUrls, ensurePublicCitation, publicQuerySeed, researchLanguage, researchTimeRange, researchQuestion };
