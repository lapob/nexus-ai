/**
 * @module remote/public-ingress
 * @description I due ingressi non si toccano. Da quello pubblico esiste soltanto l'elenco qui sotto: tutto il resto, anche ciò
 * che si aggiungerà domani, risponde come inesistente. Da quello privato non passa chi arriva con un nome che non è del PC.
 */
const { isIP } = require('node:net');
const { CSP_REPORT_PATH } = require('./csp-report');

const READ = ['GET', 'HEAD'];
/** Pagina, icone e segnali di vita. */
const PAGE = new Set(['/', '/index.html', '/manifest.webmanifest', '/service-worker.js', '/nexus-icon.png', '/nexus-icon-full.png', '/favicon.ico', '/favicon.svg', '/livez', '/readyz', '/healthz', '/next']);
const PAGE_BELOW = /^\/(?:assets|next)\//;
/** Ciò che serve alla chat di un visitatore, con il solo verbo che usa. */
const CHAT = new Map([
  ['/api/status', 'GET'], ['/api/capabilities', 'GET'], ['/api/models', 'GET'], ['/api/guest/activity', 'GET'], ['/api/guest/memory', 'DELETE'],
  ...['bootstrap', 'messages', 'messages/stream', 'messages/cancel', 'agent/step', 'voice/transcribe', 'voice/synthesize', 'images/search', 'images/warm', 'images/generate', 'rating', 'feedback', 'search/embed', 'translate']
    .map((route) => [`/api/guest/${route}`, 'POST'])
]);

/** @returns {'page' | 'chat' | 'report' | ''} vuoto: da fuori non esiste */
function publicRoute(method, pathname) {
  if (pathname === CSP_REPORT_PATH) return method === 'POST' ? 'report' : '';
  if (CHAT.get(pathname) === method) return 'chat';
  return READ.includes(method) && (PAGE.has(pathname) || PAGE_BELOW.test(pathname)) ? 'page' : '';
}

/**
 * Nomi con cui si arriva all'ingresso privato: indirizzi, questo PC e la rete privata. Un sito che facesse puntare il proprio
 * dominio qui dentro verrebbe riconosciuto dal nome.
 */
function privateHost(value) {
  const host = String(value || '').toLowerCase().replace(/:\d{1,5}$/, '').replace(/^\[(.*)\]$/, '$1');
  return !host || isIP(host) !== 0 || /^[a-z0-9-]+$/.test(host) || /^(?:[a-z0-9-]+\.)+ts\.net$/.test(host);
}

/** Quanto può fare insieme un solo visitatore, e tutti quanti: nessuno occupa il posto degli altri né quello del proprietario. */
const LIMITS = Object.freeze({ connections: 256, together: 12, everyone: 160, bodyMs: 120_000, headersMs: 10_000 });

function createCrowd({ together = LIMITS.together, everyone = LIMITS.everyone } = {}) {
  const inside = new Map();
  let all = 0;
  return Object.freeze({
    /** Falso se è già troppo; altrimenti il posto si libera da solo quando la risposta finisce. */
    enter(address, response) {
      const mine = inside.get(address) || 0;
      if (mine >= together || all >= everyone) return false;
      inside.set(address, mine + 1);
      all += 1;
      response.once('close', () => {
        const left = inside.get(address) - 1;
        if (left > 0) inside.set(address, left); else inside.delete(address);
        all -= 1;
      });
      return true;
    },
    size: () => all
  });
}

module.exports = { LIMITS, createCrowd, privateHost, publicRoute };