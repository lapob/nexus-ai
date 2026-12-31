/**
 * @module research/site-icons
 * @description Il logo dei siti trovati, accanto alle fonti. Lo prende il server con gli stessi confini delle pagine: chi legge non
 * contatta mai quei siti. Una volta trovato, resta in memoria.
 */
const { KNOWN_HOSTS, fetchPage, pageUrl, tagEnd } = require('./page-reader');

const MAX_BYTES = 48 * 1024;
const WAIT_MS = 3_000;
const KEEP_MS = 24 * 60 * 60_000;
const FORGET_MS = 60 * 60_000;
const MAX_KNOWN = 300;
const known = new Map();

/** Che immagine è davvero, qualunque cosa dica il sito. */
function iconMime(bytes) {
  const start = bytes.subarray(0, 12).toString('latin1');
  if (start.startsWith('\x89PNG')) return 'image/png';
  if (start.startsWith('\0\0\x01\0')) return 'image/x-icon';
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (start.startsWith('GIF8')) return 'image/gif';
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp';
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(bytes.subarray(0, 600).toString('utf8')) ? 'image/svg+xml' : '';
}

/** Indirizzi dichiarati dalla pagina iniziale, prima i più adatti a uno schermo nitido. */
function declaredIcons(html, base) {
  const head = html.slice(0, 200_000), found = [];
  for (let at = head.search(/<link\b/i); at >= 0 && found.length < 12;) {
    const end = tagEnd(head, at + 5);
    if (end < 0) break;
    const tag = head.slice(at, end), rel = /\brel\s*=\s*["']?([^"'>]*)/i.exec(tag)?.[1] || '', href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
    if (/\b(?:icon|apple-touch-icon)\b/i.test(rel) && href) {
      const size = Number(/\bsizes\s*=\s*["']?(\d+)/i.exec(tag)?.[1]) || (/apple/i.test(rel) ? 180 : 24);
      try { found.push({ url: new URL((href[1] ?? href[2] ?? href[3]).replace(/&amp;/g, '&'), base).href, far: Math.abs(size - 64) }); } catch { /* indirizzo rotto */ }
    }
    const next = head.slice(end).search(/<link\b/i);
    at = next < 0 ? -1 : end + next;
  }
  return found.sort((one, two) => one.far - two.far).map((icon) => icon.url).slice(0, 2);
}

/** @returns {Promise<string>} l'icona pronta da mostrare, o vuoto */
async function siteIcon(host, { signal, allows = () => true, read = fetchPage } = {}) {
  const kept = known.get(host);
  if (kept && Date.now() < kept.until) return kept.icon;
  const load = async (url) => {
    try {
      const bytes = await read(url, { signal, allows, binary: true, maxBytes: MAX_BYTES });
      const mime = iconMime(bytes);
      return mime ? `data:${mime};base64,${bytes.toString('base64')}` : '';
    } catch { return ''; }
  };
  const home = `https://${host}/`;
  let icon = '';
  try { for (const url of declaredIcons(await read(home, { signal, allows }), home)) if ((icon = await load(url))) break; } catch { /* resta l'indirizzo classico */ }
  icon ||= await load(`${home}favicon.ico`);
  if (known.size >= MAX_KNOWN) known.delete(known.keys().next().value);
  if (!signal?.aborted || icon) known.set(host, { icon, until: Date.now() + (icon ? KEEP_MS : FORGET_MS) });
  return icon;
}

/** Ogni logo parte appena c'è, senza trattenere la risposta. Per gli altri si aprono solo siti noti, come per le pagine. */
function siteIcons(sources, { onIcon, anywhere = false, signal, read } = {}) {
  const allows = anywhere ? () => true : (host) => KNOWN_HOSTS.test(host);
  const limit = AbortSignal.any([AbortSignal.timeout(WAIT_MS), ...(signal ? [signal] : [])]);
  const hosts = new Set(sources.map((source) => pageUrl(source.url)?.hostname).filter((host) => host && allows(host)));
  return Promise.all([...hosts].slice(0, 8).map(async (host) => { const icon = await siteIcon(host, { signal: limit, allows, read }); if (icon) onIcon(host, icon); }));
}

module.exports = { declaredIcons, iconMime, siteIcon, siteIcons };