/**
 * @module research/page-reader
 * @description Apre le pagine trovate e ne prende i brani che rispondono alla domanda: gli estratti del motore di ricerca sono
 * due righe, spesso senza il dato. Solo https pubblico, senza cookie, con dimensione, tempo e rimandi limitati.
 */
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns');
const zlib = require('node:zlib');

// #region 01 — Confini di rete

const MAX_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;
/** Quanto si aspettano tutte le pagine insieme: chi è lento resta con il suo estratto. */
const READ_MS = 2_600;
/** Per le domande degli altri si aprono solo siti noti: un indirizzo qualunque vedrebbe arrivare la visita da questo PC. */
const KNOWN_HOSTS = /(?:^|\.)(?:wikipedia\.org|wikidata\.org|treccani\.it|ansa\.it|rainews\.it|ilpost\.it|corriere\.it|repubblica\.it|ilsole24ore\.com|lastampa\.it|skytg24\.it|tg24\.sky\.it|bbc\.co\.uk|bbc\.com|reuters\.com|apnews\.com|theguardian\.com|ilmeteo\.it|3bmeteo\.com|meteoam\.it|apple\.com|microsoft\.com|google\.com|mozilla\.org|github\.com|python\.org|nodejs\.org|trenitalia\.com|italotreno\.(?:com|it)|poste\.it|istat\.it|europa\.eu|nasa\.gov|who\.int|un\.org|gov\.it|gov|gov\.uk|edu)$|^(?:www\.)?comune\.[a-z-]+\.(?:[a-z]{2}\.)?it$/i;

const PRIVATE = new net.BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVATE.addSubnet(address, bits, 'ipv4');

/** Un indirizzo di Internet, mai uno di casa, di questo PC o della rete privata. IPv6: solo quelli globali, senza IPv4 nascosti dentro. */
function isPublicAddress(address) {
  if (net.isIPv4(address)) return !PRIVATE.check(address, 'ipv4');
  if (!net.isIPv6(address)) return false;
  const first = Number.parseInt(address.split(':')[0] || '0', 16);
  return first >= 0x2000 && first <= 0x3fff && !/^(?:2001:0{0,3}[:0]|2001:db8|2002:)/i.test(address);
}

/** Il controllo sta nella risoluzione usata dalla connessione: un nome non può cambiare indirizzo tra la verifica e l'apertura. */
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const allowed = addresses.filter((entry) => isPublicAddress(entry.address));
    if (!allowed.length || allowed.length !== addresses.length) return callback(Object.assign(new Error('Indirizzo non pubblico.'), { code: 'PAGE_PRIVATE_ADDRESS' }));
    return options.all ? callback(null, allowed) : callback(null, allowed[0].address, allowed[0].family);
  });
}

function pageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    const host = url.hostname.replace(/\.$/, '');
    if (net.isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.') || /\.(?:local|internal|lan|home|localhost|test|ts\.net|onion)$/i.test(host)) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

/** Una pagina HTML, o con `binary` un'immagine intera; ogni rimando è ricontrollato come il primo indirizzo. */
function fetchPage(address, { signal, language = 'it', allows = () => true, redirects = MAX_REDIRECTS, binary = false, maxBytes = MAX_BYTES } = {}) {
  const url = pageUrl(address);
  if (!url || !allows(url.hostname)) return Promise.reject(new Error('Pagina non ammessa.'));
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      lookup: publicLookup, agent: false, signal,
      // Niente che dica chi legge: né installazione né prodotto.
      headers: { Accept: binary ? 'image/*' : 'text/html', 'Accept-Encoding': 'gzip, br', 'Accept-Language': language === 'it' ? 'it,en;q=0.5' : 'en', 'User-Agent': 'Mozilla/5.0 (compatible)' }
    }, (response) => {
      const stop = (message) => { response.destroy(); reject(new Error(message)); };
      const { statusCode, headers } = response;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        response.destroy();
        if (redirects <= 0) return reject(new Error('Troppi rimandi.'));
        let next; try { next = new URL(headers.location, url).href; } catch { return reject(new Error('Rimando non valido.')); }
        return resolve(fetchPage(next, { signal, language, allows, redirects: redirects - 1, binary, maxBytes }));
      }
      if (statusCode !== 200) return stop(`Pagina non disponibile (${statusCode}).`);
      if (!binary && !/^text\/html\b/i.test(headers['content-type'] || '')) return stop('Non è una pagina di testo.');
      const encoding = String(headers['content-encoding'] || '').toLowerCase();
      const body = encoding === 'gzip' ? response.pipe(zlib.createGunzip()) : encoding === 'br' ? response.pipe(zlib.createBrotliDecompress()) : response;
      const chunks = []; let size = 0;
      body.on('data', (chunk) => {
        size += chunk.length;
        // Una pagina enorme si legge fin qui: l'inizio basta quasi sempre.
        if (size <= maxBytes) return chunks.push(chunk);
        response.destroy(); body.destroy();
        if (binary) reject(new Error('Immagine troppo grande.')); else finish();
      });
      const finish = () => { if (binary) return resolve(Buffer.concat(chunks)); const latin = /charset=["']?(?:iso-8859-1|windows-1252)/i.test(headers['content-type'] || ''); resolve(new TextDecoder(latin ? 'windows-1252' : 'utf-8').decode(Buffer.concat(chunks))); };
      body.on('end', finish); body.on('error', reject); response.on('error', reject);
    });
    request.on('error', reject);
  });
}

// #endregion

// #region 02 — Dal codice della pagina ai brani utili

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', middot: '·', deg: '°' };
const decode = (text) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (match, dec, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? match;
  const code = dec ? Number(dec) : Number.parseInt(hex, 16);
  return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
});

const SKIPPED = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'nav', 'footer', 'aside', 'button', 'select']);
const BLOCKS = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'section', 'article', 'header', 'main', 'dl', 'dt', 'dd', 'blockquote', 'br', 'title']);
const MAX_LINES = 8_000;

/** Dove finisce un'etichetta: un «>» tra virgolette, dopo un «=», è un valore. */
function tagEnd(html, from) {
  let quote = '', previous = '';
  for (let at = from; at < html.length; at += 1) {
    const char = html[at];
    if (quote) { if (char === quote) quote = ''; continue; }
    if (char === '>') return at;
    if ((char === '"' || char === "'") && previous === '=') quote = char;
    if (char > ' ') previous = char;
  }
  return -1;
}

/**
 * Testo e dati dichiarati in un solo passaggio: il tempo cresce con la pagina e basta, anche se il codice è rotto apposta.
 * @returns {{ text: string, data: string[] }}
 */
function readMarkup(html) {
  const lower = html.toLowerCase(), pieces = [], data = [], missing = new Set();
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open < 0) { pieces.push(html.slice(at)); break; }
    pieces.push(html.slice(at, open));
    if (html.startsWith('<!--', open)) { const end = html.indexOf('-->', open + 4); if (end < 0) break; at = end + 3; continue; }
    if (!/[a-z/!?]/.test(lower[open + 1] || '')) { pieces.push('<'); at = open + 1; continue; }
    const end = tagEnd(html, open + 1);
    if (end < 0) break;
    const name = lower.slice(open + 1, Math.min(end, open + 16)).match(/^\/?([a-z][a-z\d]*)/)?.[1] || '';
    at = end + 1;
    if (SKIPPED.has(name) && lower[open + 1] !== '/' && html[end - 1] !== '/' && !missing.has(name)) {
      const close = lower.indexOf('</' + name, at);
      if (close < 0) { missing.add(name); continue; }
      if (name === 'script' && data.length < 20 && lower.slice(open, end).includes('application/ld+json')) data.push(html.slice(at, close));
      at = close;
    } else pieces.push(BLOCKS.has(name) ? '\n' : name === 'td' || name === 'th' ? ' | ' : ' ');
  }
  return { text: decode(pieces.join('')), data };
}

/** Prezzi e orari che le pagine dichiarano ai motori di ricerca: il dato esatto, anche quando a schermo lo scrive uno script. */
function declaredFacts(blocks) {
  const facts = new Set();
  for (const block of blocks) {
    let data; try { data = JSON.parse(block); } catch { continue; }
    const pending = [data];
    for (let steps = 0; pending.length && steps < 4_000 && facts.size < 12; steps += 1) {
      const node = pending.pop();
      if (!node || typeof node !== 'object') continue;
      const price = node.price ?? node.lowPrice, name = typeof node.name === 'string' ? decode(node.name).slice(0, 90) : '';
      if (price && node.priceCurrency) facts.add([node.lowPrice ? 'Prezzo da' : 'Prezzo', ': ', price, ' ', node.priceCurrency, name ? ' (' + name + ')' : ''].join('').slice(0, 200));
      if (typeof node.openingHours === 'string' || Array.isArray(node.openingHours)) facts.add(('Orari: ' + [].concat(node.openingHours).slice(0, 7).join('; ')).slice(0, 300));
      if (node.opens && node.closes) facts.add(('Orari: ' + [].concat(node.dayOfWeek || []).map((day) => String(day).split('/').pop()).join(', ') + ' ' + node.opens + '–' + node.closes).slice(0, 200));
      if (typeof node.dateModified === 'string') facts.add('Pagina aggiornata: ' + node.dateModified.slice(0, 10));
      pending.push(...Object.values(node).filter((value) => value && typeof value === 'object').slice(0, 200));
    }
  }
  return [...facts];
}

/** Righe di testo vero: niente doppioni né pezzi di codice rimasti a schermo. */
function pageLines(text) {
  const seen = new Set();
  return text.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').split('\n', MAX_LINES)
    .map((line) => line.replace(/\s+/g, ' ').replace(/^[\s|]+/, '').replace(/[\s|]+$/, ''))
    .filter((line) => line.length > 2 && !/[{}]\s*[,"'\]]|["']\s*:\s*[["'{]/.test(line) && !seen.has(line) && seen.add(line));
}

const COMMON = new Set('alla alle allo anche avere che chi come con cosa costa costano cui dal dalla dalle dei del della delle dello dimmi dove due era fra gli hai loro nel nella nelle non per perché più poi qual quale quali quando quanta quanto quanti questa questo sono sul sulla tra una uno what when where which with from the and for how much does who is are adesso oggi ora'.split(' '));
const stem = (word) => (word.length > 5 ? word.slice(0, -1) : word);
const wordsOf = (text) => (String(text).toLowerCase().normalize('NFC').match(/[\p{L}\d]{3,}/gu) || []).filter((word) => !COMMON.has(word)).map(stem);

/** Che forma ha il dato chiesto: un prezzo, un orario o niente di particolare. */
function wantedShape(question) {
  if (/\b(?:cost|prezz|quotaz|price|cheap|tariff|bigliett)/iu.test(question)) return /(?:€|\beuro?\b|\$|£|\bEUR\b|\bUSD\b)\s*\d|\d\s*(?:€|\beuro?\b|\$|£|\bEUR\b)/iu;
  if (/\b(?:orari?|apre|aprono|apert|chiud|chius|a\s+che\s+ora|open|clos|hours)/iu.test(question)) return /\b\d{1,2}[:.]\d{2}\b|\b(?:chius|apert|closed|open)/iu;
  return null;
}

/** I brani che parlano di ciò che si chiede, nell'ordine della pagina. */
function relevantPassages(html, question, budget = 1_600) {
  const { text, data } = readMarkup(html);
  const lines = [...declaredFacts(data), ...pageLines(text)];
  const wanted = new Set(wordsOf(question)), shape = wantedShape(question);
  const scored = lines.map((line, index) => {
    const near = new Set(wordsOf(`${lines[index - 1] || ''} ${line}`)), own = new Set(wordsOf(line));
    let score = 0;
    for (const word of wanted) score += own.has(word) ? 2 : near.has(word) ? 0.6 : 0;
    if (shape?.test(line)) score += 3;
    if (index < 25 && line.length > 90) score += 0.8;
    return { index, line: line.slice(0, 600), score: line.length < 12 && !shape?.test(line) ? score * 0.4 : score };
  }).filter((entry) => entry.score >= 1.4).sort((one, two) => two.score - one.score || one.index - two.index);
  const chosen = []; let size = 0;
  for (const entry of scored) {
    if (size + entry.line.length > budget) continue;
    chosen.push(entry); size += entry.line.length + 1;
  }
  return chosen.sort((one, two) => one.index - two.index).map((entry) => entry.line).join('\n');
}

/**
 * Le stesse fonti, con i brani di quelle lette in tempo.
 * @param {object[]} sources
 * @param {{ question: string, signal?: AbortSignal, anywhere?: boolean, language?: string, read?: Function, waitMs?: number, onRead?: (url: string) => void }} options
 */
async function readSources(sources, { question, signal, anywhere = false, language = 'it', read = fetchPage, waitMs = READ_MS, onRead = () => {} } = {}) {
  const allows = anywhere ? () => true : (host) => KNOWN_HOSTS.test(host);
  const limit = AbortSignal.any([AbortSignal.timeout(waitMs), ...(signal ? [signal] : [])]);
  return Promise.all(sources.map(async (source, index) => {
    if (index >= 4 || !pageUrl(source.url) || !allows(new URL(source.url).hostname)) return source;
    try {
      const passage = relevantPassages(await read(source.url, { signal: limit, language, allows }), question);
      if (passage) onRead(source.url);
      return passage ? { ...source, passage, text: `${source.text}\nDalla pagina:\n${passage}` } : source;
    } catch { return source; }
  }));
}

// #endregion

module.exports = { KNOWN_HOSTS, fetchPage, isPublicAddress, pageUrl, readSources, relevantPassages, tagEnd, wordsOf };