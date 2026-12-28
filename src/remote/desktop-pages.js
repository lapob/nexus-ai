/**
 * @module remote/desktop-pages
 * @description Le pagine che l’assistente può aprire nel browser del PC: un elenco chiuso di siti, con la ricerca dentro il sito. Dal
 * telefono arrivano solo il nome del sito e le parole da cercare; l'indirizzo lo compone il PC.
 */

const MAX_QUERY = 120;
/** Nome, indirizzo, ricerca e come lo si chiama a voce. */
const SITES = Object.freeze({
  google: ['Google', 'https://www.google.com/', 'https://www.google.com/search?q=', 'google|gugol|gugl'],
  youtube: ['YouTube', 'https://www.youtube.com/', 'https://www.youtube.com/results?search_query=', 'you ?tube|iutub|iu tub|utub'],
  maps: ['Maps', 'https://www.google.com/maps', 'https://www.google.com/maps/search/?api=1&query=', '(?:google )?maps|(?:google )?mappe|mappa'],
  wikipedia: ['Wikipedia', 'https://it.wikipedia.org/', 'https://it.wikipedia.org/w/index.php?search=', 'wikipedia|vikipedia'],
  amazon: ['Amazon', 'https://www.amazon.it/', 'https://www.amazon.it/s?k=', 'amazon'],
  netflix: ['Netflix', 'https://www.netflix.com/', 'https://www.netflix.com/search?q=', 'netflix|netflics'],
  primevideo: ['Prime Video', 'https://www.primevideo.com/', 'https://www.primevideo.com/search?phrase=', 'prime video|amazon prime'],
  twitch: ['Twitch', 'https://www.twitch.tv/', 'https://www.twitch.tv/search?term=', 'twitch|tuic'],
  github: ['GitHub', 'https://github.com/', 'https://github.com/search?q=', 'git ?hub'],
  reddit: ['Reddit', 'https://www.reddit.com/', 'https://www.reddit.com/search/?q=', 'reddit'],
  gmail: ['Gmail', 'https://mail.google.com/', '', 'gmail|g mail'],
  whatsapp: ['WhatsApp Web', 'https://web.whatsapp.com/', '', 'whats ?app(?: web)?|uozzap'],
  instagram: ['Instagram', 'https://www.instagram.com/', '', 'instagram'],
  news: ['Google News', 'https://news.google.com/?hl=it&gl=IT', 'https://news.google.com/search?hl=it&gl=IT&q=', 'google news|(?:le )?notizie']
});
const SITE_IDS = Object.freeze(Object.keys(SITES));

function cleanQuery(value) { return String(value || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY); }

const siteLabel = (site) => (Object.hasOwn(SITES, site) ? SITES[site][0] : '');
const searches = (site) => Object.hasOwn(SITES, site) && Boolean(SITES[site][2]);

/** L'indirizzo da aprire; '' se il sito non è nell'elenco o non si può cercare al suo interno. */
function pageUrl(site, query = '') {
  if (!Object.hasOwn(SITES, site)) return '';
  const words = cleanQuery(query), [, home, search] = SITES[site];
  return !words ? home : search ? `${search}${encodeURIComponent(words)}` : '';
}

const SPOKEN = SITE_IDS.map((site) => [site, new RegExp(`^(?:il sito (?:di )?|la pagina (?:di )?|la |il )?(?:${SITES[site][3]})$`, 'i')]);
const siteNamed = (name) => SPOKEN.find(([, pattern]) => pattern.test(String(name || '').trim()))?.[0] || '';

const ANY = SITE_IDS.map((site) => SITES[site][3]).join('|');
const HERE = '(?:internet|(?:sul )?web|(?:nel |sul )?browser|online|rete)';
const SEARCHES = [
  new RegExp(`^(?:cerca(?:mi)?|cercare|trova(?:mi)?|metti(?:mi)?|mostra(?:mi)?|fammi (?:vedere|sentire|ascoltare)|guarda|apri(?:mi)?)\\s+(?:su|in|sul|sulla|dentro)\\s+(?:sito (?:di )?)?(?<site>${ANY}|${HERE})\\s+(?<query>.+)$`, 'i'),
  new RegExp(`^(?:cerca(?:mi)?|cercare|trova(?:mi)?|metti(?:mi)?|mostra(?:mi)?|fammi (?:vedere|sentire|ascoltare)|guarda|apri(?:mi)?)\\s+(?<query>.+?)\\s+(?:su|in|sul|sulla)\\s+(?:sito (?:di )?)?(?<site>${ANY}|${HERE})$`, 'i')
];

/**
 * «Cerca i Pink Floyd su YouTube». Le parole cercate restano come sono state dette, accenti compresi.
 * @returns {{do: 'page', site: string, query: string, label: string}|null}
 */
function pageOrder(spoken) {
  const text = String(spoken || '').trim().replace(/[\s.!?,;:]+$/, '').replace(/^(?:(?:ehi|ok|senti|nexus(?: ?nxs)?|per favore|mi (?:puoi|potresti)|puoi|potresti)[\s,]+)+/i, '').replace(/[\s,]+(?:per favore|grazie|sul (?:pc|computer))$/i, '');
  if (text.length > 170) return null;
  for (const pattern of SEARCHES) {
    const found = text.match(pattern)?.groups;
    if (!found) continue;
    const site = siteNamed(found.site) || 'google', query = cleanQuery(found.query.replace(/^(?:un video (?:di|dei|del|della|su)|dei video (?:di|su)|la canzone|il brano)\s+/i, ''));
    if (query && searches(site)) return { do: 'page', site, query, label: siteLabel(site) };
  }
  return null;
}

module.exports = { MAX_QUERY, SITE_IDS, cleanQuery, pageOrder, pageUrl, searches, siteLabel, siteNamed };