/**
 * @module remote/remote-session-gateway
 * @description Gateway HTTP locale per riprendere sessioni NexusNXS da dispositivi associati.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const { isIP } = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { imageSubject } = require('../ai/image-prompt');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { extractPdfText } = require('./pdf-extraction');
const { energyReport } = require('../infrastructure/windows/energy-report');
const controlUpdateChannel = require('./control-update-channel');
const { awaitMedia, createOnce, followLevels, stamped } = require('./media-watch');
const { SecurityEventStore } = require('../security/security-event-store');
const { PersistentQuotaStore, extractionRisk } = require('../security/abuse-guard');
const { ownerProfile, profileSafetyLimit, resolveAccessProfile } = require('../security/access-profile-policy');
const { createActionReceipt } = require('../security/action-receipt');
const {
  DeviceIdentityChallengeStore,
  canonicalChallengePayload
} = require('../security/device-identity');
const {
  PRESENCE_PROTOCOL_VERSION,
  PRESENCE_ACTIONS,
  compactPresenceStatus,
  normalizeDesktopPresenceStatus,
  normalizePresenceAction,
  assertPresenceActionAuthorized,
  presenceActionChangesState,
  presencePostconditionSatisfied,
  presenceActionPreview
} = require('./desktop-presence-contract');
const { PersistentRequestLedger } = require('./persistent-request-ledger');
const { createCapabilityManifest } = require('../core/capability-registry');
const { ToolBus } = require('../agents/tool-bus');
const { normalizeArtifacts } = require('../application/artifact-stream');
const { translationRequest } = require('../application/text-translation');
const { effortOf } = require('../application/intelligence-routing');
const { MODEL_CATALOG, canonicalModelId, publicModelName } = require('../ai/model-manifest');
const { normalizeConversationPreferences } = require('../shared/conversation-preferences');
const { deviceGraph } = require('./device-graph');
const { DeviceNotificationHub } = require('./device-notification-hub');
const { MAX_SPEECH_TEXT, MAX_SPEECH_AUDIO } = require('../voice/speech-segments');
const { createAssistantDesk } = require('./assistant-desk');
const { PRIVATE_LITERAL_PATTERN } = require('../research/research-policy');
const { LIMITS: PUBLIC_LIMITS, createCrowd, privateHost, publicRoute } = require('./public-ingress');
const { servePublicWebApp, loadPublicWebApp, withNonce, webAppCsp } = require('./public-web-app');
const { CSP_REPORT_PATH, MAX_REPORT_BYTES, parseCspReports, cspReportDetail } = require('./csp-report');
const { sharedSensorSampler } = require('./windows-sensor-sampler');
const { createLoadAdvisor } = require('./load-advisor');
const { createWindowsSystemInfo } = require('./windows-system-info');
const { RESOURCE_ACTIONS } = require('./resource-monitor');

const execFileAsync = promisify(execFile);

const DEFAULT_PORT = 32145;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** Solo dispositivi associati del proprietario: allegati in base64 senza limite di numero (tetto tecnico di memoria). */
const MAX_DEVICE_MESSAGE_BYTES = 256 * 1024 * 1024;
const MAX_DEVICE_TEXT_CHARS = 48_000;
const MAX_PRIVATE_VOICE_BYTES = 512 * 1024;
const PRIVATE_VOICE_SAMPLE_RATE = 16_000;
const PRIVATE_VOICE_MAX_SECONDS = 12;
// Codice a 6 cifre: vita breve e tetto globale ai tentativi errati, così nemmeno molti indirizzi
// diversi insieme possono provare più di una minima frazione del milione di combinazioni.
const { DeviceAdmission } = require('./device-admission');
const { createPrivateDoor } = require('./private-door');
const PAIRING_TTL_MS = 2 * 60 * 1000;
const PAIRING_MAX_FAILURES = 10;
const REQUEST_WINDOW_MS = 60 * 1000;
/** «Chiedi» da Control: domanda breve e contesto delle ultime battute. */
const MAX_CONSOLE_ASK_CHARS = 2_000;
const CONSOLE_ASK_CONTEXT_TURNS = 12;
const REQUEST_LIMIT = 180;
/**
 * Control rilegge i valori di continuo e ogni comando firmato vale quattro richieste (due sfide, piano, esecuzione): letture e
 * comandi hanno conti separati, larghi per una mano veloce. A proteggere i comandi è la firma del dispositivo, non il numero.
 */
const CONSOLE_READ_LIMIT = 900;
const CONSOLE_COMMAND_LIMIT = 480;
/** Un cursore audio sotto il dito manda molti piccoli comandi: hanno un conto loro, così non chiudono fuori il resto di Control. */
const MEDIA_REQUEST_LIMIT = 1_200;
const STREAM_HEADERS = Object.freeze({
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store, no-transform',
  'Connection': 'keep-alive',
  'Content-Security-Policy': "default-src 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Accel-Buffering': 'no'
});
const ADMIN_TICKET_TTL_MS = 60 * 1000;
const GUEST_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
/** Un collegamento mai usato per un mese si chiude: chi ha la chiave protetta rientra da solo firmando. */
const DEVICE_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
const GUEST_REQUEST_LIMIT = 24;
/** Un compito dell'agente è fatto di molti passi brevi: conteggio proprio, senza toccare quello dei messaggi. */
const AGENT_STEP_LIMIT = 40;
const TRANSLATION_LIMIT = 40;
const MAX_AGENT_STEP_BYTES = 768 * 1024;
const GUEST_BOOTSTRAP_WINDOW_MS = 60 * 60 * 1000;
const MAX_QUEUED_GUEST_REQUESTS = 24;
const GUEST_QUEUE_TIMEOUT_MS = 90 * 1000;
const FAST_QUEUE_PRIORITY = 1;
const DEEP_QUEUE_PRIORITY = 0;
const DEEP_QUEUE_MAX_WAIT_MS = 12 * 1000;
const SESSION_ROTATION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const SESSION_ROTATION_GRACE_MS = 10 * 60 * 1000;
const READINESS_CACHE_TTL_MS = 2_000;
const READINESS_PROBE_TIMEOUT_MS = 1_000;
const STREAM_HEARTBEAT_MS = 10_000;
const GUEST_RECONNECT_GRACE_MS = 15_000;
// La conferma con sblocco è già avvenuta: cinque secondi bastano per ripensarci da Control o dal PC.
const POWER_ACTION_DELAY_SECONDS = 5;
// «Spegni quando l'AI ha finito»: controllo ogni 5 s, al massimo 2 ore di attesa poi si rinuncia.
const IDLE_POWER_POLL_MS = 5_000;
const IDLE_POWER_MAX_WAIT_MS = 2 * 60 * 60 * 1000;
/** Spegnimento a tempo: durata accettata e quanto prima della fine l'avviso con «Annulla» compare sul PC. */
const TIMER_POWER_MINUTES = { min: 5, max: 12 * 60 };
const TIMER_POWER_NOTICE_MS = 60_000;
const MAX_ADMIN_TICKETS = 64;
// Due flussi separati: il motore AI si spegne, si riaccende e si riavvia da solo, mentre il server (e con
// lui il collegamento di Control al PC: alimentazione, app, file, risorse) resta acceso. «stop» arresta tutto.
const SERVICE_ACTIONS = Object.freeze({
  stop: { risk: 'critical', event: 'service.stopped', verification: 'shutdown-scheduled', rollback: 'manual-start-required',
    preview: 'Arresta il server NexusNXS. Le connessioni resteranno offline fino al prossimo avvio manuale o accesso a Windows.' },
  'ai-stop': { risk: 'high', event: 'service.ai', verification: 'ai-paused', rollback: 'ai-start',
    preview: 'Spegne il motore AI e la ricerca web e libera la memoria video. Control resta collegato al PC.' },
  'ai-start': { risk: 'low', event: 'service.ai', verification: 'ai-starting', rollback: 'ai-stop',
    preview: 'Riaccende il motore AI e la ricerca web sul PC, solo per i tuoi dispositivi.' },
  'ai-restart': { risk: 'high', event: 'service.ai', verification: 'ai-restarting', rollback: 'not-needed',
    preview: 'Riavvia il motore AI: le risposte in corso si interrompono. Control resta collegato al PC.' },
  // Ricerca locale (SearXNG, un processo da circa 100 MB): parte solo su richiesta del proprietario.
  'search-start': { risk: 'low', event: 'service.search', verification: 'search-starting', rollback: 'search-stop',
    preview: 'Accende la ricerca web locale sul PC (SearXNG): pronta in pochi secondi.' },
  'search-stop': { risk: 'low', event: 'service.search', verification: 'search-stopping', rollback: 'search-start',
    preview: 'Spegne la ricerca web locale: le risposte usano Wikipedia.' },
  // Tutto insieme, tranne il PC e il server (che tiene collegato Control): motore AI, ricerca locale e immagini.
  'all-start': { risk: 'low', event: 'service.all', verification: 'all-starting', rollback: 'all-stop',
    preview: 'Accende motore AI, ricerca web locale e immagini.' },
  'all-stop': { risk: 'high', event: 'service.all', verification: 'all-stopping', rollback: 'all-start',
    preview: 'Spegne motore AI, ricerca web locale e generatore di immagini: memoria video e RAM tornano libere. Il PC e Control restano accesi.' },
  // Ingresso pubblico: decide il proprietario. Chiuso, dal tunnel non risponde nulla; il suo telefono, l'orologio e il suo PC entrano comunque.
  'public-open': { risk: 'high', event: 'service.public', verification: 'public-open', rollback: 'public-close',
    preview: 'Apre la tua AI a chiunque, dal sito e dall’app. I tuoi dispositivi hanno sempre la precedenza.' },
  'public-close': { risk: 'low', event: 'service.public', verification: 'public-closed', rollback: 'public-open',
    preview: 'Chiude la tua AI agli altri e interrompe le loro richieste.' },
  // Che cosa possono usare gli altri quando è aperta. Il proprietario ha sempre tutto.
  'share-search': { risk: 'low', event: 'service.public', verification: 'search-shared', rollback: 'keep-search',
    preview: 'Quando la tua AI è aperta, anche gli altri possono cercare sul web.' },
  'keep-search': { risk: 'low', event: 'service.public', verification: 'search-kept', rollback: 'share-search',
    preview: 'La ricerca sul web resta solo tua.' },
  'share-images': { risk: 'low', event: 'service.public', verification: 'images-shared', rollback: 'keep-images',
    preview: 'Quando la tua AI è aperta, anche gli altri possono creare immagini.' },
  'keep-images': { risk: 'low', event: 'service.public', verification: 'images-kept', rollback: 'share-images',
    preview: 'La creazione di immagini resta solo tua.' }
});
const PUBLIC_PARTS = Object.freeze(['search', 'images']);
const VISITOR_ACTIVE_MS = 5 * 60_000;
const MAX_GUEST_SESSIONS = 5_000;
const GUEST_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const MAX_RATE_LIMIT_BUCKETS = 5_000;
const MAX_PAIRING_BUCKETS = 2_000;
const MAX_PRIVATE_ACTION_TICKETS = 256;
const MAX_PRESENCE_TICKETS = 64;
const DEVICE_IDENTITY_ALGORITHMS = Object.freeze(['ed25519', 'ecdsa-p256-sha256']);
const SENSITIVE_DEVICE_PURPOSES = new Set([
  'action-plan', 'action-execute', 'power-plan', 'power-execute', 'power-abort', 'device-revoke', 'device-confirm', 'device-admit', 'presence-plan', 'presence-execute',
  'service-plan', 'service-execute', 'model-plan', 'model-execute', 'backup-plan', 'backup-execute',
  'workflow-create', 'workflow-next', 'workflow-decide', 'workflow-cancel', 'voice-transcribe',
  'clipboard', 'window-preview', 'assistant'
]);

const AUTHENTICATED_ROUTE_LIMITS = Object.freeze([
  Object.freeze({ id: 'power', method: 'POST', pattern: /^\/api\/system\/power\/(?:plan|execute)$/, limit: 30 }),
  Object.freeze({ id: 'window-preview', method: 'POST', pattern: /^\/api\/presence\/preview$/, limit: 24 }),
  Object.freeze({ id: 'service', method: 'POST', pattern: /^\/api\/system\/service\/(?:plan|execute)$/, limit: 120 }),
  Object.freeze({ id: 'models', method: 'POST', pattern: /^\/api\/system\/models\/(?:plan|execute|keep|download|download\/cancel)$/, limit: 60 }),
  Object.freeze({ id: 'backups', method: 'POST', pattern: /^\/api\/system\/backups\/(?:run|plan|execute)$/, limit: 20 }),
  Object.freeze({ id: 'device-challenge', method: 'POST', pattern: /^\/api\/device\/challenge$/, limit: 300 }),
  Object.freeze({ id: 'action-plan', method: 'POST', pattern: /^\/api\/actions\/plan$/, limit: 12 }),
  Object.freeze({ id: 'action-execute', method: 'POST', pattern: /^\/api\/actions\/execute$/, limit: 24 }),
  Object.freeze({ id: 'workflow-write', method: 'POST', pattern: /^\/api\/workflows\/(?:create|[0-9a-f-]{36}\/(?:next|decide|cancel))$/i, limit: 24 }),
  Object.freeze({ id: 'presence-plan', method: 'POST', pattern: /^\/api\/presence\/plan$/, limit: 90 }),
  Object.freeze({ id: 'presence-execute', method: 'POST', pattern: /^\/api\/presence\/execute$/, limit: 90 }),
  Object.freeze({ id: 'voice-transcribe', method: 'POST', pattern: /^\/api\/voice\/transcribe$/, limit: 8 }),
  Object.freeze({ id: 'conversation-write', method: 'POST', pattern: /^\/api\/conversations(?:\/[^/]+\/messages)?$/, limit: 30 }),
  Object.freeze({ id: 'project-write', method: 'PUT', pattern: /^\/api\/projects\/[^/]+$/, limit: 60 }),
  Object.freeze({ id: 'project-remove', method: 'DELETE', pattern: /^\/api\/projects\/[^/]+$/, limit: 30 })
]);

function authenticatedRouteLimit(method, pathname) {
  return AUTHENTICATED_ROUTE_LIMITS.find((rule) => rule.method === method && rule.pattern.test(pathname)) || null;
}

function slidingWindowAllowed(buckets, key, { limit, windowMs, maximumBuckets = MAX_RATE_LIMIT_BUCKETS, now = Date.now() }) {
  const safeLimit = Math.max(1, Number(limit) || 1);
  if (!buckets.has(key) && buckets.size >= maximumBuckets) {
    for (const [bucketKey, values] of buckets) {
      const active = values.filter((time) => now - time < windowMs);
      if (active.length) buckets.set(bucketKey, active.slice(-safeLimit));
      else buckets.delete(bucketKey);
    }
    if (buckets.size >= maximumBuckets) return false;
  }
  const recent = (buckets.get(key) || []).filter((time) => now - time < windowMs).slice(-safeLimit);
  if (recent.length >= safeLimit) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  return true;
}
let previousCpuTimes = null;

function runtimeGuestConcurrency(value = process.env.NEXUS_INFERENCE_CONCURRENCY || process.env.OLLAMA_NUM_PARALLEL || 1) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.max(1, Math.min(8, parsed)) : 1;
}

function publicModelEntries(models) {
  const available = (Array.isArray(models) ? models : [])
    .some((model) => model?.capabilities?.chat !== false && model?.available !== false);
  if (!available) return [];
  // I client pubblici scelgono un profilo di risposta, non un artefatto della
  // workstation. Il router interno resta libero di selezionare il modello
  // migliore per qualita, latenza e carico senza rivelarne identita o taglia.
  return [
    { internalId: 'automatic', public: { id: 'nexus-fast', name: publicModelName('gemma4:26b-a4b-it-qat'), mode: 'fast', available: true } },
    { internalId: 'automatic', public: { id: 'nexus-deep', name: publicModelName('qwen4:35b-a3b-iq3'), mode: 'deep', available: true } }
  ];
}

/** Il modello che risponde solo al proprietario dal suo PC, se c'è: ai visitatori non se ne dice nulla. */
function ownerModelEntry(models) {
  const own = (Array.isArray(models) ? models : []).find((model) => MODEL_CATALOG[canonicalModelId(model)]?.role === 'peak');
  return own ? [{ id: 'nexus-peak', name: publicModelName(own.id), mode: 'peak', available: true }] : [];
}

/** Fonti pubbliche per il client: solo titolo e indirizzo https, al massimo 8, senza estratti. */
function publicSourceList(sources) {
  if (!Array.isArray(sources)) return [];
  const seen = new Set();
  return sources.flatMap((source) => {
    let url;
    try { url = new URL(String(source?.url || '')); } catch { return []; }
    if (url.protocol !== 'https:' || url.username || url.password) return [];
    url.hash = '';
    const key = url.toString();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ title: String(source?.title || url.hostname).slice(0, 160), url: key.slice(0, 600) }];
  }).slice(0, 8);
}

/** Fasi che il client sa pesare: quelle di circostanza non si raccontano, «note» resta nella traccia. */
const PHASE_STEPS = new Set(['understand', 'plan', 'retrieve', 'verify', 'respond', 'note']);

/** Ricerca dal vivo per il client: parole cercate, siti trovati e loro loghi, pagina letta. */
function researchFrame(event) {
  if (event?.stage === 'search') return { type: 'research', stage: 'search', queries: (event.queries || []).slice(0, 4).map((query) => plainText(query).slice(0, 160)) };
  if (event?.stage === 'icon') return /^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]{16,70000}$/.test(event.icon) ? { type: 'research', stage: 'icon', host: String(event.host).slice(0, 253), icon: event.icon } : null;
  const sources = publicSourceList(event?.stage === 'read' ? [{ url: event.url }] : event?.sources);
  if (!sources.length) return null;
  return event.stage === 'read' ? { type: 'research', stage: 'read', url: sources[0].url } : { type: 'research', stage: 'sources', sources };
}

function requestFailure(message, code, status = 400) {
  return Object.assign(new Error(message), { code, status });
}

/** Un campo di testo è testo: un oggetto o un elenco al suo posto vale come vuoto, mai «[object Object]». */
const plainText = (value) => (typeof value === 'string' ? value : '');

const GUEST_UNAVAILABLE = 'Il servizio non ha potuto completare la richiesta. Riprova tra poco.';
/** Errore pensato per l'ospite: codice GUEST_* oppure richiesta rifiutata (4xx) con codice esplicito. */
function guestSafeError(error) {
  if (!error?.message) return false;
  const code = String(error.code || '');
  if (code.startsWith('GUEST_')) return true;
  return Boolean(code) && Number.isInteger(error.status) && error.status >= 400 && error.status <= 499;
}

function privateVoiceWaveInfo(buffer, { maximumBytes = MAX_PRIVATE_VOICE_BYTES, maximumSeconds = PRIVATE_VOICE_MAX_SECONDS } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44 || buffer.length > maximumBytes
    || buffer.subarray(0, 4).toString('ascii') !== 'RIFF'
    || buffer.subarray(8, 12).toString('ascii') !== 'WAVE') {
    throw requestFailure('Registrazione WAV non valida.', 'VOICE_INVALID_AUDIO', 400);
  }
  let format = null; let dataBytes = 0; let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.subarray(offset, offset + 4).toString('ascii');
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (size > buffer.length - start) throw requestFailure('Registrazione WAV incompleta.', 'VOICE_INVALID_AUDIO', 400);
    if (id === 'fmt ' && size >= 16) {
      format = {
        encoding: buffer.readUInt16LE(start), channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4), bitsPerSample: buffer.readUInt16LE(start + 14)
      };
    } else if (id === 'data') dataBytes += size;
    offset = start + size + (size % 2);
  }
  if (!format || format.encoding !== 1 || format.channels !== 1
    || format.sampleRate !== PRIVATE_VOICE_SAMPLE_RATE || format.bitsPerSample !== 16 || dataBytes < 6_400) {
    throw requestFailure('La registrazione deve essere PCM mono a 16 kHz e 16 bit.', 'VOICE_FORMAT_UNSUPPORTED', 415);
  }
  const durationSeconds = dataBytes / (format.sampleRate * format.channels * (format.bitsPerSample / 8));
  if (durationSeconds > maximumSeconds + 0.1) {
    throw requestFailure('La registrazione supera la durata consentita.', 'VOICE_AUDIO_TOO_LONG', 413);
  }
  return { durationSeconds, dataBytes };
}

function operationIdentifier(value) {
  const candidate = String(value || '').trim().toLowerCase();
  if (!candidate) return crypto.randomUUID();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(candidate)) {
    throw requestFailure('Identificatore operazione non valido.', 'INVALID_OPERATION_ID');
  }
  return candidate;
}

async function guestAttachments(value, { signal } = {}) {
  if (!Array.isArray(value)) return { context: '', images: [] };
  const contexts = []; const images = [];
  for (const item of value.slice(0, 2)) {
    const name = path.basename(String(item?.name || 'allegato')).replace(/[\r\n]/g, ' ').slice(0, 120);
    const mime = String(item?.mime || 'application/octet-stream').toLowerCase().slice(0, 80);
    if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) throw new Error('Tipo allegato non valido.');
    const encoded = String(item?.data || '');
    if (!encoded || encoded.length > 2_050_000 || !/^[A-Za-z0-9+/]+=*$/.test(encoded)) throw new Error('Allegato non valido o troppo grande.');
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > 1_500_000) throw new Error('Allegato non valido o troppo grande.');
    if (mime.startsWith('image/')) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('Formato immagine non supportato.');
      images.push(encoded); contexts.push(`IMMAGINE: ${name}`); continue;
    }
    if (mime.startsWith('text/') || ['application/json', 'application/xml'].includes(mime)) {
      const text = bytes.toString('utf8').replace(/\u0000/g, '').trim().slice(0, 120_000);
      contexts.push(`FILE: ${name}\n${text}`); continue;
    }
    if (mime === 'application/pdf') {
      const extracted = await extractPdfText(bytes, { signal });
      const text = String(extracted?.text || '').replace(/\u0000/g, '').trim().slice(0, 120_000);
      contexts.push(text ? `PDF: ${name}\n${text}` : `PDF: ${name}\nTesto non estraibile; il documento potrebbe contenere soltanto immagini.`);
    }
    else throw new Error('Formato allegato non supportato.');
  }
  return { context: contexts.join('\n\n'), images };
}

const SENSITIVE_ATTACHMENT_NAME = /^(?:\.env(?:\..*)?|id_(?:rsa|dsa|ecdsa|ed25519)|.*\.(?:pem|pfx|p12|key|kdbx))$/i;
/** Il provider accetta al massimo 2 immagini da ~1,5 MB per messaggio: le altre vengono dichiarate, non scartate in silenzio. */
const MAX_DEVICE_IMAGES = 2;

/**
 * Allegati dal telefono associato del proprietario: nessun limite di numero o
 * di dimensione per file oltre al corpo della richiesta; testo e PDF letti per
 * intero (profilo PDF "owner"). Il contesto viene poi adattato alla domanda.
 */
async function deviceAttachments(value, { signal, extractPdf = extractPdfText } = {}) {
  if (!Array.isArray(value)) return { context: '', images: [] };
  const contexts = []; const images = [];
  for (const item of value) {
    const name = path.basename(String(item?.name || 'allegato')).replace(/[\r\n]/g, ' ').slice(0, 120);
    const mime = String(item?.mime || 'application/octet-stream').toLowerCase().slice(0, 80);
    const encoded = String(item?.data || '');
    if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) || !encoded || !/^[A-Za-z0-9+/]+=*$/.test(encoded)) throw new Error('Allegato non valido.');
    if (SENSITIVE_ATTACHMENT_NAME.test(name)) { contexts.push(`FILE: ${name}\nContenuto non incluso (file sensibile).`); continue; }
    if (mime.startsWith('image/')) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('Formato immagine non supportato.');
      if (images.length < MAX_DEVICE_IMAGES && encoded.length <= 2_050_000) { images.push(encoded); contexts.push(`IMMAGINE: ${name}`); }
      else contexts.push(`IMMAGINE: ${name}\nNon inclusa: il modello visivo legge al massimo ${MAX_DEVICE_IMAGES} immagini fino a ~1,5 MB per messaggio.`);
      continue;
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length) throw new Error('Allegato vuoto.');
    if (mime.startsWith('text/') || ['application/json', 'application/xml'].includes(mime)) {
      contexts.push(`FILE: ${name}\n${bytes.toString('utf8').replace(/\u0000/g, '').trim()}`);
      continue;
    }
    if (mime === 'application/pdf') {
      try {
        const extracted = await extractPdf(bytes, { profile: 'owner', signal });
        const text = String(extracted?.text || '').replace(/\u0000/g, '').trim();
        contexts.push(text ? `PDF: ${name}\n${text}` : `PDF: ${name}\nTesto non estraibile; il documento potrebbe contenere soltanto immagini.`);
      } catch { contexts.push(`PDF: ${name}\nContenuto non incluso (PDF non leggibile o protetto).`); }
      continue;
    }
    throw new Error('Formato allegato non supportato.');
  }
  return { context: contexts.join('\n\n========\n\n'), images };
}

/** Carico medio e di ogni thread dalla lettura precedente: nessun processo esterno, solo contatori di Node. */
function cpuUtilization() {
  const current = os.cpus().map(({ times }) => ({ idle: times.idle, kernel: times.sys + times.irq, total: Object.values(times).reduce((sum, time) => sum + time, 0) }));
  const previous = previousCpuTimes?.length === current.length ? previousCpuTimes : null;
  previousCpuTimes = current;
  if (!previous) return { percent: 0, kernelPercent: 0, threads: [] };
  const load = (idle, total) => total > 0 ? Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100))) : 0;
  const deltas = current.map((core, index) => ({ idle: core.idle - previous[index].idle, kernel: core.kernel - previous[index].kernel, total: core.total - previous[index].total }));
  const sum = (field) => deltas.reduce((total, core) => total + core[field], 0);
  return {
    percent: load(sum('idle'), sum('total')),
    // Quota spesa da Windows stesso (driver, dischi, rete), compresa nel totale.
    kernelPercent: sum('total') > 0 ? Math.max(0, Math.min(100, Math.round(sum('kernel') / sum('total') * 100))) : 0,
    threads: deltas.map((core) => load(core.idle, core.total))
  };
}

const sensorSampler = sharedSensorSampler();
const windowsSystemInfo = createWindowsSystemInfo();

/** All'avvio del server: sensori compilati e inventario già letto, così la prima apertura di Control non li aspetta. */
function warmSystemReadings() {
  sensorSampler.read();
  void windowsSystemInfo.read().catch(() => null);
}

async function systemSnapshot() {
  const { gpus, storage, physicalDisks, windows, commit, hardware } = await windowsSystemInfo.read();
  const total = os.totalmem();
  const free = os.freemem();
  const network = Object.values(os.networkInterfaces()).flat().filter((entry) => entry && !entry.internal && entry.family === 'IPv4');
  const cpu = cpuUtilization();
  return {
    displayName: os.hostname(),
    hostname: os.hostname(),
    platform: os.platform(),
    release: os.release(),
    architecture: os.arch(),
    windows,
    hardware,
    uptimeSeconds: Math.floor(os.uptime()),
    cpu: { model: os.cpus()[0]?.model?.trim() || 'CPU', logicalCores: os.cpus().length, speedMhz: os.cpus()[0]?.speed || 0, percent: cpu.percent, kernelPercent: cpu.kernelPercent, threads: cpu.threads },
    memory: { usedBytes: total - free, freeBytes: free, totalBytes: total, percent: total ? Math.round(((total - free) / total) * 100) : 0, commit },
    gpu: gpus[0] || { available: false },
    gpus,
    storage,
    physicalDisks,
    // Attività dal campionatore persistente: finché si sveglia lo dice (`waiting`), così nessuno mostra uno zero finto.
    activity: { gpuPercent: 0, diskPercent: 0, networkBytesPerSecond: 0, ...(process.platform === 'win32' ? sensorSampler.read() || { waiting: true } : null) },
    network: { online: network.length > 0, interfaces: network.length, addresses: network.map((entry) => entry.address).slice(0, 4) },
    updatedAt: Date.now()
  };
}

async function windowsProcesses() {
  if (process.platform !== 'win32') return [];
  const script = "Get-Process | Sort-Object CPU -Descending | Select-Object -First 24 Id,ProcessName,CPU,WorkingSet64 | ConvertTo-Json -Compress";
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 5000, maxBuffer: 512 * 1024 });
  const parsed = JSON.parse(stdout || '[]');
  return (Array.isArray(parsed) ? parsed : [parsed]).map((item) => ({ id: item.Id, name: item.ProcessName, cpuSeconds: Math.round(Number(item.CPU || 0)), memoryBytes: Number(item.WorkingSet64 || 0) }));
}

async function executePowerAction(action, delaySeconds = POWER_ACTION_DELAY_SECONDS) {
  if (process.platform !== 'win32') throw new Error('Comando di alimentazione disponibile soltanto su Windows.');
  const delay = String(delaySeconds);
  const args = action === 'shutdown' ? ['/s', '/t', delay, '/c', 'Operazione autorizzata da NexusNXS Control'] : ['/r', '/t', delay, '/c', 'Operazione autorizzata da NexusNXS Control'];
  await execFileAsync('shutdown.exe', args, { windowsHide: true, timeout: 5000 });
  return {
    message: action === 'shutdown' ? `Spegnimento programmato tra ${delay} secondi.` : `Riavvio programmato tra ${delay} secondi.`,
    delaySeconds
  };
}

/** Annulla uno spegnimento o riavvio ancora nel conto alla rovescia (shutdown /a). */
async function abortPowerAction() {
  if (process.platform !== 'win32') throw new Error('Comando di alimentazione disponibile soltanto su Windows.');
  await execFileAsync('shutdown.exe', ['/a'], { windowsHide: true, timeout: 5000 });
  return { message: 'Annullato: il PC resta acceso.' };
}

// #region Stato, persistenza e sicurezza

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function sameHash(left, right) {
  const a = Buffer.from(String(left), 'hex');
  const b = Buffer.from(String(right), 'hex');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function cleanDeviceName(value) {
  return String(value || 'Dispositivo remoto').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Dispositivo remoto';
}

function deviceIdentityFailure(message, code, status = 400) {
  return Object.assign(new Error(message), { code, status });
}

function decodeBase64Url(value, { name, minimumBytes = 1, maximumBytes = 4096 } = {}) {
  const encoded = String(value || '').trim();
  if (!encoded || encoded.length > maximumBytes * 2 || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw deviceIdentityFailure(`${name || 'Il valore'} non e valido.`, 'DEVICE_IDENTITY_INVALID');
  }
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.length < minimumBytes || bytes.length > maximumBytes || bytes.toString('base64url') !== encoded) {
    throw deviceIdentityFailure(`${name || 'Il valore'} non e valido.`, 'DEVICE_IDENTITY_INVALID');
  }
  return bytes;
}

function parseDeviceIdentityEnrollment(value, enrolledAt = Date.now()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw deviceIdentityFailure('La chiave pubblica del dispositivo non e valida.', 'DEVICE_IDENTITY_INVALID');
  }
  const der = decodeBase64Url(value.publicKey, { name: 'La chiave pubblica', minimumBytes: 32, maximumBytes: 1024 });
  let publicKey;
  try { publicKey = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' }); }
  catch { throw deviceIdentityFailure('La chiave pubblica del dispositivo non e valida.', 'DEVICE_IDENTITY_INVALID'); }
  let algorithm = '';
  if (publicKey.asymmetricKeyType === 'ed25519') algorithm = 'ed25519';
  else if (publicKey.asymmetricKeyType === 'ec' && ['prime256v1', 'secp256r1'].includes(publicKey.asymmetricKeyDetails?.namedCurve)) {
    algorithm = 'ecdsa-p256-sha256';
  }
  if (!algorithm || (value.algorithm && String(value.algorithm) !== algorithm)) {
    throw deviceIdentityFailure('Algoritmo della chiave dispositivo non supportato.', 'DEVICE_IDENTITY_ALGORITHM_UNSUPPORTED');
  }
  const canonicalDer = publicKey.export({ format: 'der', type: 'spki' });
  const keyId = crypto.createHash('sha256').update('nexusnxs-device-public-key-v1\0').update(canonicalDer).digest('hex');
  return {
    version: 1,
    algorithm,
    publicKey: canonicalDer.toString('base64url'),
    keyId,
    enrolledAt: Number(enrolledAt) > 0 ? Number(enrolledAt) : Date.now()
  };
}

function normalizeStoredDeviceIdentity(value) {
  if (!value) return undefined;
  try {
    const identity = parseDeviceIdentityEnrollment(value, value.enrolledAt);
    if (value.keyId && value.keyId !== identity.keyId) return undefined;
    return identity;
  } catch { return undefined; }
}

function verifyDevicePublicKeySignature(identity, payload, signature) {
  if (!identity || !Buffer.isBuffer(payload)) return false;
  let bytes;
  try { bytes = decodeBase64Url(signature, { name: 'La firma dispositivo', minimumBytes: 32, maximumBytes: 512 }); }
  catch { return false; }
  let publicKey;
  try {
    publicKey = crypto.createPublicKey({
      key: Buffer.from(identity.publicKey, 'base64url'),
      format: 'der',
      type: 'spki'
    });
    if (identity.algorithm === 'ed25519') return crypto.verify(null, payload, publicKey, bytes);
    if (identity.algorithm === 'ecdsa-p256-sha256') {
      if (crypto.verify('sha256', payload, publicKey, bytes)) return true;
      return crypto.verify('sha256', payload, { key: publicKey, dsaEncoding: 'ieee-p1363' }, bytes);
    }
  } catch { return false; }
  return false;
}

function legacyDeviceSubject(deviceId) {
  return crypto.createHash('sha256')
    .update('nexusnxs-legacy-device-subject-v1\0')
    .update(String(deviceId || ''))
    .digest('hex');
}

function deviceActionBinding(device, identity = null) {
  return identity
    ? { subjectId: identity.subjectId, keyFingerprint: identity.keyFingerprint, verified: true }
    : { subjectId: legacyDeviceSubject(device?.id), keyFingerprint: '', verified: false };
}

function privateAddresses(port, networkInterfaces = os.networkInterfaces()) {
  const lan = [];
  const fallbackLan = [];
  const mesh = [];
  const virtualAdapter = /(?:virtualbox|vbox|vmware|hyper-v|vethernet|wsl|docker|podman|nordlynx|wireguard|vpn|tunnel|loopback|\btun\d*\b|\btap\d*\b)/i;
  for (const [interfaceName, interfaces] of Object.entries(networkInterfaces)) {
    for (const entry of interfaces || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const url = `http://${entry.address}:${port}`;
      // Tailscale e diverse VPN mesh usano 100.64.0.0/10. Questi indirizzi
      // non sono pubblicamente instradabili e permettono di raggiungere NexusNXS
      // dall'estero senza aprire la porta sul router.
      if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(entry.address)) mesh.push(url);
      else if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)) {
        // Gli adattatori host-only e i tunnel VPN espongono IP privati ma non
        // sono raggiungibili dal telefono sulla Wi-Fi di casa. Restano come
        // fallback soltanto se il sistema non espone una scheda fisica.
        (virtualAdapter.test(interfaceName) ? fallbackLan : lan).push(url);
      }
    }
  }
  return [...new Set([...mesh, ...lan, ...fallbackLan])];
}

function defaultState() {
  return { schemaVersion: 5, enabled: false, allowLan: false, port: DEFAULT_PORT, publicUrl: '', preferences: {}, devices: [], blockedKeys: [], knownKeys: [], owners: [], publicKept: [], publicOpen: false };
}

function normalizeSyncedPreferences(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const output = {};
  if (['auto', 'it', 'en', 'es', 'fr', 'de'].includes(input.language)) output.language = input.language;
  if (['fast', 'deep'].includes(input.responseMode)) output.responseMode = input.responseMode;
  if (['automatic', 'saturn', 'assistant', 'neural'].includes(input.visualizer)) output.visualizer = input.visualizer;
  if (['system', 'dark'].includes(input.theme)) output.theme = input.theme;
  if (typeof input.voiceEnabled === 'boolean') output.voiceEnabled = input.voiceEnabled;
  return output;
}

function cleanPublicUrl(value, configuredUrl = process.env.NEXUS_PUBLIC_URL) {
  const text = String(value || '').trim().replace(/\/$/, '');
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') return '';
    if (parsed.port && parsed.port !== '8443' && parsed.port !== '10000') return '';
    if (/^[a-z0-9.-]+\.ts\.net$/i.test(parsed.hostname)) return parsed.origin;
    const configured = configuredUrl ? new URL(String(configuredUrl).trim()) : null;
    return configured?.protocol === 'https:' && configured.hostname === parsed.hostname ? parsed.origin : '';
  } catch { return ''; }
}

function requestAddress(request, { trustedCloudflare = false } = {}) {
  const peer = String(request.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  // Only the explicitly configured public loopback listener trusts cloudflared.
  // Never use forwarded headers to authorize private console access.
  if (trustedCloudflare && isLoopbackRequest(request)) {
    const visitor = request.headers?.['cf-connecting-ip'];
    if (typeof visitor === 'string' && isIP(visitor)) return visitor.replace(/^::ffff:/, '').toLowerCase();
  }
  return peer;
}

/** Indirizzo privato da cui arriva chi chiede: lo si dice solo a lui, non autorizza nulla. L'orologio ci riconosce il telefono da cui passa. */
function homewardAddress(request) {
  const peer = isLoopbackRequest(request) ? String(request.headers?.['x-forwarded-for'] || '').split(',').pop().trim() : requestAddress(request);
  return isIP(peer) === 4 && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(peer) ? peer : '';
}

const seenFrom = (request, snapshot) => snapshot?.home ? { ...snapshot, home: { ...snapshot.home, from: homewardAddress(request) } } : snapshot;

function isLoopbackRequest(request) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(request?.socket?.remoteAddress || ''));
}

function pseudonymousAccessId(address, secret) {
  const normalized = String(address || '').replace(/^::ffff:/, '').trim();
  if (!normalized) return '';
  return crypto.createHmac('sha256', secret).update(normalized).digest('hex').slice(0, 12);
}

function isTrustedConsoleBootstrap(request) {
  const peer = String(request?.socket?.remoteAddress || '');
  const login = String(request?.headers?.['tailscale-user-login'] || '').trim();
  const host = String(request?.headers?.host || '').trim();
  const publicProxy = ['cf-ray', 'cf-connecting-ip', 'cf-visitor', 'cdn-loop']
    .some((header) => request?.headers?.[header] !== undefined);
  const trustedHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net(?::\d{1,5})?$/i.test(host)
    || /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(host)
    || /^\[::1\](?::\d{1,5})?$/.test(host);
  // Tailscale Serve injects an authenticated identity while proxying to the
  // loopback backend. Il dominio Serve e l'assenza di marcatori CDN evitano
  // che un tunnel pubblico configurato per errore sul listener privato possa
  // trasformare un header fornito dal client in un bootstrap Console.
  // Un direct mesh peer o un client loopback senza Serve deve usare pairing.
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)
    && trustedHost
    && !publicProxy
    && login.length > 2
    && login.length <= 320
    && !/[\u0000-\u001f\u007f]/.test(login);
}

/** Account della rete privata, solo come impronta. */
const ownerHash = (request) => crypto.createHash('sha256').update('nexusnxs-tailnet-owner-v1\0').update(String(request.headers['tailscale-user-login'] || '').trim().toLowerCase()).digest('hex');

function readState(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      ...defaultState(),
      enabled: parsed.enabled === true,
      allowLan: parsed.allowLan === true,
      port: Number.isInteger(parsed.port) && parsed.port >= 1024 && parsed.port <= 65535 ? parsed.port : DEFAULT_PORT,
      publicUrl: cleanPublicUrl(parsed.publicUrl),
      preferences: normalizeSyncedPreferences(parsed.preferences),
      devices: Array.isArray(parsed.devices) ? parsed.devices
        .filter((device) => device?.id && /^[a-f0-9]{64}$/.test(device.tokenHash || ''))
        .map((device) => ({
          id: String(device.id).slice(0, 128),
          name: cleanDeviceName(device.name),
          // A display name is never an authorization signal. Legacy records
          // without an explicit scope migrate fail-closed to chat.
          scope: device.scope === 'remote' ? 'remote' : device.scope === 'console' ? 'console' : 'chat',
          tokenHash: device.tokenHash,
          createdAt: Number(device.createdAt || Date.now()),
          lastSeenAt: Number(device.lastSeenAt || device.createdAt || Date.now()),
          rotatedAt: Number(device.rotatedAt || device.createdAt || Date.now()),
          previousTokenHash: /^[a-f0-9]{64}$/.test(device.previousTokenHash || '') ? device.previousTokenHash : undefined,
          previousTokenExpiresAt: Number(device.previousTokenExpiresAt || 0),
          identity: normalizeStoredDeviceIdentity(device.identity)
        }))
        .slice(-20) : [],
      blockedKeys: Array.isArray(parsed.blockedKeys) ? parsed.blockedKeys
        .filter((entry) => /^[a-f0-9]{64}$/.test(entry?.keyId || ''))
        .map((entry) => ({ keyId: entry.keyId, name: cleanDeviceName(entry.name), at: Number(entry.at || 0) }))
        .slice(-50) : [],
      // Chiavi già approvate: rientrano firmando. Prima di questa versione valevano quelle dei dispositivi collegati.
      knownKeys: (Array.isArray(parsed.knownKeys) ? parsed.knownKeys : (parsed.devices || []).filter((device) => device?.scope !== 'chat').map((device) => device?.identity?.keyId))
        .filter((keyId) => /^[a-f0-9]{64}$/.test(keyId || '')).slice(-40),
      owners: (Array.isArray(parsed.owners) ? parsed.owners : []).filter((owner) => /^[a-f0-9]{64}$/.test(owner || '')).slice(-4),
      publicKept: PUBLIC_PARTS.filter((part) => Array.isArray(parsed.publicKept) && parsed.publicKept.includes(part)),
      publicOpen: parsed.publicOpen === true,
      publicUntil: parsed.publicOpen === true && Number.isFinite(parsed.publicUntil) ? Math.max(0, parsed.publicUntil) : 0
    };
  } catch { return defaultState(); }
}

// #endregion

// #region Client remoto incorporato

const PUBLIC_BRAND_ICON_PNG = fs.readFileSync(path.resolve(__dirname, '../../build/icon.png'));
/** Fondo fino al bordo: telefoni e tablet la ritagliano nella propria forma. */
const PUBLIC_BRAND_FULL_PNG = fs.readFileSync(path.resolve(__dirname, '../../build/icon-full.png'));
const PUBLIC_AI_MANIFEST = JSON.stringify({
  id: '/',
  name: 'NexusNXS AI',
  short_name: 'NexusNXS AI',
  description: 'An open source AI assistant, in your language.',
  lang: 'en',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'any',
  background_color: '#020405',
  theme_color: '#020405',
  icons: [
    { src: '/nexus-icon.png?v=4', sizes: '1024x1024', type: 'image/png', purpose: 'any' },
    { src: '/nexus-icon-full.png?v=4', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]
});
// Web app pubblica unica (web/ → web-dist): lo stesso documento è servito dal
// gateway, incorporato dall'edge Cloudflare (sync-ai-shell) e usato offline.
const PUBLIC_AI_FALLBACK_HTML = '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>NexusNXS AI</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#020405;color:#abbabb;font:15px system-ui,sans-serif}</style></head><body><p>NexusNXS AI si sta aggiornando. Riprova tra qualche istante.</p></body></html>';
const PUBLIC_AI_HTML = (() => {
  try { return loadPublicWebApp() || PUBLIC_AI_FALLBACK_HTML; } catch { return PUBLIC_AI_FALLBACK_HTML; }
})();
const PUBLIC_AI_BUILT = PUBLIC_AI_HTML !== PUBLIC_AI_FALLBACK_HTML;

// La vecchia interfaccia registrava un service worker con la propria cache. Questo
// worker la rimuove, si disinstalla e lascia la rete servire la web app attuale.
const PUBLIC_AI_SERVICE_WORKER = `'use strict';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith('nexusnxs-ai-shell-')).map(key=>caches.delete(key)));
  await self.registration.unregister();
  const clients=await self.clients.matchAll({type:'window'});
  for(const client of clients)client.navigate(client.url).catch(()=>{});
})()));`;


const CONSOLE_HTML = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#020607"><title>NexusNXS Control</title><style>
:root{color-scheme:dark;font:15px "Geist Variable",Geist,system-ui,-apple-system,sans-serif;background:#020607;color:#dce8e8}*{box-sizing:border-box}body{margin:0;min-height:100dvh;background:radial-gradient(circle at 50% -20%,rgba(31,115,117,.13),transparent 40%),#020607}.shell{width:min(780px,100%);min-height:100dvh;margin:auto;padding:max(18px,env(safe-area-inset-top)) 18px max(18px,env(safe-area-inset-bottom));display:flex;flex-direction:column}.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;padding:8px 0 16px;background:linear-gradient(#020607 72%,transparent)}.brand{font-weight:650;letter-spacing:.03em}.state{color:#718a8b;font-size:.72rem}.state:before{content:'';display:inline-block;width:.38rem;height:.38rem;margin-right:.4rem;border-radius:50%;background:#58d5a7;box-shadow:0 0 9px rgba(88,213,167,.4)}.state[data-offline=true]:before{background:#536364;box-shadow:none}.intro{padding:clamp(28px,8vh,68px) 2px 26px}.eyebrow{color:#527879;font:600 .65rem ui-monospace,monospace;letter-spacing:.15em;text-transform:uppercase}h1{margin:.55rem 0;color:#e3ecec;font-size:clamp(1.8rem,7vw,2.7rem);font-weight:420;letter-spacing:-.045em}.muted{color:#75898a;line-height:1.55}.pair{display:grid;gap:10px;margin:auto;width:min(470px,100%)}input,textarea,button{font:inherit}.field,.command{width:100%;border:1px solid rgba(120,184,186,.13);border-radius:16px;color:#e4eeee;background:rgba(10,25,26,.9);outline:0}.field{height:50px;padding:0 14px}.primary{height:50px;border:0;border-radius:16px;color:#bce9e7;background:rgba(74,184,185,.14)}.terminal{display:flex;min-height:0;flex:1;flex-direction:column}.feed{min-height:0;flex:1;overflow:auto;padding:4px 2px 126px}.entry{padding:14px 0;border-bottom:1px solid rgba(117,176,178,.065)}.entry small{display:block;margin-bottom:.45rem;color:#527879;font:600 .62rem ui-monospace,monospace;letter-spacing:.12em}.entry pre{margin:0;color:#b9caca;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.62 ui-monospace,SFMono-Regular,Consolas,monospace}.entry[data-phase=work] small:after{content:' ···';animation:pulse 1s steps(3) infinite}.proposal{margin-top:.75rem;padding:12px;border-radius:14px;background:rgba(74,151,153,.06);color:#9fb7b8}.actions{display:flex;gap:8px;margin-top:10px}.actions button{padding:.65rem .8rem;border:0;border-radius:12px;color:#aee0de;background:rgba(75,177,178,.12)}.composer{position:sticky;bottom:0;display:grid;grid-template-columns:1fr 46px;gap:8px;align-items:end;padding-top:26px;background:linear-gradient(transparent,#020607 28%)}.command{min-height:52px;max-height:140px;padding:14px;resize:none}.send{width:46px;height:46px;margin-bottom:3px;border:0;border-radius:50%;color:#9be0dd;background:rgba(75,183,185,.15)}.hidden{display:none!important}@keyframes pulse{50%{opacity:.35}}@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style></head><body><main class="shell"><header class="top"><span class="brand">NexusNXS Control</span><span id="state" class="state" data-offline="false">Workstation</span></header><section id="intro" class="intro"><div class="eyebrow">Sessione operativa</div><h1>Lavora sul tuo computer, ovunque.</h1><p class="muted">Ogni operazione viene prima preparata, mostrata e autorizzata. Nessuna shell viene esposta direttamente alla rete.</p></section><section id="pair" class="pair"><input id="code" class="field" inputmode="numeric" maxlength="6" placeholder="Codice di collegamento"><input id="name" class="field" maxlength="80" placeholder="Nome di questo dispositivo"><button id="pairButton" class="primary">Collega dispositivo</button></section><section id="terminal" class="terminal hidden"><div id="feed" class="feed"></div><div class="composer"><textarea id="command" class="command" rows="1" maxlength="4000" placeholder="Descrivi cosa deve fare NexusNXS…"></textarea><button id="send" class="send" aria-label="Prepara operazione">↑</button></div></section></main><script>
const $=id=>document.getElementById(id);let token=localStorage.getItem('nexus.remote.token')||'',pending=null;const state=(text,offline=false)=>{$('state').textContent=text;$('state').dataset.offline=String(offline)};async function api(url,options={}){const r=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});const data=await r.json().catch(()=>({error:'Risposta non valida'}));if(!r.ok)throw new Error(data.error||'Richiesta non riuscita');return data}function entry(label,text,phase='done'){const node=document.createElement('article');node.className='entry';node.dataset.phase=phase;const small=document.createElement('small');small.textContent=label;const pre=document.createElement('pre');pre.textContent=text;node.append(small,pre);$('feed').append(node);node.scrollIntoView({behavior:'smooth',block:'end'});return node}function ready(){state('Online');$('intro').classList.add('hidden');$('pair').classList.add('hidden');$('terminal').classList.remove('hidden')}$('pairButton').onclick=async()=>{try{state('Collegamento…');const result=await api('/api/pair',{method:'POST',body:JSON.stringify({code:$('code').value,deviceName:$('name').value||'Console mobile'})});token=result.token;localStorage.setItem('nexus.remote.token',token);ready()}catch(error){state(error.message,true)}};$('send').onclick=async()=>{const text=$('command').value.trim();if(!text||pending)return;$('command').value='';const work=entry('NEXUSNXS','Comprendo l’operazione e preparo un piano verificabile…','work');try{const result=await api('/api/actions/plan',{method:'POST',body:JSON.stringify({instruction:text})});work.remove();entry('TU',text);if(!result.proposal){entry('NEXUSNXS',result.message||'Serve una richiesta più precisa.');return}pending=result.proposal;const node=entry('PROPOSTA',pending.preview||pending.summary);const box=document.createElement('div');box.className='actions';const approve=document.createElement('button');approve.textContent='Autorizza';const cancel=document.createElement('button');cancel.textContent='Annulla';box.append(approve,cancel);node.append(box);cancel.onclick=()=>{pending=null;node.remove()};approve.onclick=async()=>{box.remove();node.dataset.phase='work';const proposal=pending;pending=null;try{const output=await api('/api/actions/execute',{method:'POST',body:JSON.stringify({ticketId:proposal.id,approved:true})});node.dataset.phase='done';entry('RISULTATO',[output.message,output.stdout,output.stderr].filter(Boolean).join('\\n\\n')||'Operazione completata.')}catch(error){node.dataset.phase='error';entry('ERRORE',error.message)}}}catch(error){work.dataset.phase='error';work.querySelector('pre').textContent=error.message;state('Riconnessione necessaria',true)}};$('command').onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();$('send').click()}};addEventListener('online',()=>{state('Online');if(token)ready()});addEventListener('offline',()=>state('Riconnessione…',true));const fragment=new URLSearchParams(location.hash.slice(1));if(fragment.get('pair')){$('code').value=fragment.get('pair');$('name').value='Console mobile';$('pairButton').click()}else if(token)ready();
</script></body></html>`;

const CONSOLE_STREAM_BRIDGE = `<script>
let nexusConsoleAbort=null,nexusConsoleRetry=null,nexusConsoleEntry=null;
function startConsoleStream(){clearTimeout(nexusConsoleRetry);if(!token)return;nexusConsoleAbort?.abort();nexusConsoleAbort=new AbortController();fetch('/api/events',{headers:{Authorization:'Bearer '+token},signal:nexusConsoleAbort.signal}).then(async response=>{if(!response.ok||!response.body)throw new Error('stream unavailable');const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';for(;;){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});let boundary;while((boundary=buffer.indexOf('\\n\\n'))>=0){const frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);const raw=frame.split('\\n').find(line=>line.startsWith('data:'))?.slice(5).trim();if(!raw)continue;const event=JSON.parse(raw);if(event.type!=='console-output')continue;if(!nexusConsoleEntry||nexusConsoleEntry.dataset.operation!==event.operationId){nexusConsoleEntry=entry('OUTPUT','',event.phase);nexusConsoleEntry.dataset.operation=event.operationId}const pre=nexusConsoleEntry.querySelector('pre');if(event.stream==='status'&&pre.textContent)pre.textContent+='\\n';pre.textContent+=event.text;nexusConsoleEntry.dataset.phase=event.phase;nexusConsoleEntry.scrollIntoView({behavior:'smooth',block:'end'})}}}).catch(error=>{if(error.name!=='AbortError')nexusConsoleRetry=setTimeout(startConsoleStream,2500)})}
const nexusConsoleReady=ready;ready=()=>{nexusConsoleReady();startConsoleStream()};if(token)startConsoleStream();
</script>`;
const CONSOLE_STREAM_HTML = CONSOLE_HTML.replace('</body>', `${CONSOLE_STREAM_BRIDGE}</body>`);

// #endregion

// #region Gateway e API

function sanitizeRuntimeHealth(phase, raw) {
  const runtime = { phase };
  if (!raw || typeof raw !== 'object') return runtime;
  const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
  const bytes = (value) => Math.max(0, Number(value) || 0);
  const time = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);
  if (typeof raw.managed === 'boolean') runtime.managed = raw.managed;
  if (typeof raw.reachable === 'boolean') runtime.reachable = raw.reachable;
  if (raw.last24h && typeof raw.last24h === 'object') {
    runtime.last24h = {
      slow: count(raw.last24h.slow),
      blocked: count(raw.last24h.blocked),
      recovered: count(raw.last24h.recovered),
      recoveryFailed: count(raw.last24h.recoveryFailed)
    };
  }
  if ('lastRecoveryAt' in raw) runtime.lastRecoveryAt = time(raw.lastRecoveryAt);
  if (Array.isArray(raw.models)) {
    runtime.models = raw.models.slice(0, 8).map((entry) => ({
      name: String(entry?.name || '').replace(/[^\w.:/+-]/g, '').slice(0, 80),
      sizeBytes: bytes(entry?.sizeBytes),
      vramBytes: bytes(entry?.vramBytes)
    }));
  }
  if ('vramBytes' in raw) runtime.vramBytes = bytes(raw.vramBytes);
  if ('watchdog' in raw) {
    runtime.watchdog = raw.watchdog && typeof raw.watchdog === 'object'
      ? { failures: count(raw.watchdog.failures), restartsLastHour: count(raw.watchdog.restartsLastHour), checkedAt: time(raw.watchdog.checkedAt) }
      : null;
  }
  // Eccezioni di sicurezza del runtime: stato, conteggi e prossima scadenza; mai advisory o binari.
  if (raw.securityExceptions && typeof raw.securityExceptions === 'object') {
    const exceptions = raw.securityExceptions;
    runtime.securityExceptions = {
      state: ['none', 'ok', 'expiring', 'expired', 'invalid'].includes(exceptions.state) ? exceptions.state : 'invalid',
      active: count(exceptions.active),
      expired: count(exceptions.expired),
      nextExpiresAt: time(exceptions.nextExpiresAt),
      daysLeft: exceptions.daysLeft === null || exceptions.daysLeft === undefined ? null : count(exceptions.daysLeft)
    };
    // Esito dell'ultima ammissione per lo Scudo AI: stato, versione numerica, conteggi e ascolto locale.
    const admission = exceptions.runtime;
    if (admission && typeof admission === 'object') {
      runtime.securityExceptions.runtime = {
        state: admission.state === 'admitted' ? 'admitted' : 'blocked',
        version: /^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(String(admission.version || '')) ? String(admission.version) : '',
        waived: count(admission.waived),
        blocking: count(admission.blocking),
        loopbackOnly: admission.loopbackOnly === true
      };
    }
  }
  // Solo etichette e conteggi: da quale disco girano chat e immagini e se la copia portatile è completa.
  if (raw.storage && typeof raw.storage === 'object') {
    const label = (value, allowed) => (allowed.includes(value) ? value : 'unknown');
    runtime.storage = {
      chat: label(raw.storage.chat, ['fast', 'portable']),
      images: label(raw.storage.images, ['fast', 'portable']),
      portableInSync: raw.storage.portableInSync === true,
      missingModels: count(raw.storage.missingModels),
      missingBytes: bytes(raw.storage.missingBytes),
      checkedAt: time(raw.storage.checkedAt)
    };
  }
  return runtime;
}

class RemoteSessionGateway {
  constructor({ agentApprovals = null, resourceMonitor = null, statePath, conversationStore, talkArchive = null, textEmbeddingModel = null, voiceWarmUp = null, performanceStore = null, telemetry = null, communityFeedbackStore = null, securityEventStore = null, requestLedger = null, deviceChallengeStore = null, receiptSigner = null, logger = console, onMessage = null, onActionPlan = null, onActionExecute = null, onWorkflowCreate = null, onWorkflowNext = null, onWorkflowDecide = null, onWorkflowCancel = null, onWorkflowStatus = null, voiceTranscriber = null, voiceSynthesizer = null, voiceCapabilityProvider = null, voiceInputCapabilityProvider = null, imageGenerationService = null, webImageSearch = null, modelProvider = null, readinessProvider = null, runtimeHealthProvider = null, researchAvailable = false, researchCapabilityProvider = null, researchProbe = null, imageCapabilityProvider = null, systemSnapshotProvider = systemSnapshot, processProvider = windowsProcesses, powerExecutor = executePowerAction, powerAbortExecutor = abortPowerAction, serviceControlExecutor = null, presenceStatusProvider = null, presenceLibraryProvider = null, presenceActionExecutor = null, publicPort = 0, guestConcurrency, readinessProbeTimeoutMs = READINESS_PROBE_TIMEOUT_MS, streamHeartbeatMs = STREAM_HEARTBEAT_MS, deviceNotificationHub = null, textEmbedder = null, admissionDirectory = '', requireDeviceKeys = false, publicSwitch = false, privateDoorPath = ''} = {}) {
    this.statePath = statePath;
    /** Vettori per la ricerca per significato dal web: solo testi della richiesta, nulla viene salvato. */
    this.textEmbedder = textEmbedder;
    this.activeEmbeddings = 0;
    /** Conversazione aperta da Control per dispositivo: "Chiedi" dalla notifica la continua. */
    this.controlThreads = new Map();
    this.conversationStore = conversationStore;
    this.talkArchive = talkArchive;
    this.textEmbeddingModel = textEmbeddingModel;
    this.voiceWarmUp = voiceWarmUp;
    /** Progetti condivisi con il desktop (ProjectStore); null finché il bootstrap non lo assegna. */
    this.projectStore = null;
    this.logger = logger;
    this.onMessage = onMessage;
    /** Passo successivo per l'agente dell'app desktop: il server sceglie, l'app esegue sul computer dell'utente. */
    this.onAgentStep = null;
    this.onTranslate = null;
    this.onActionPlan = onActionPlan;
    this.onActionExecute = onActionExecute;
    this.toolBus = new ToolBus({ audience: 'private' })
      .register({
        id: 'device-action-plan', risk: 'medium',
        invoke: (input) => {
          if (typeof this.onActionPlan !== 'function') throw Object.assign(new Error('Il controllo operativo non è pronto.'), { code: 'TOOL_UNAVAILABLE' });
          return this.onActionPlan(input);
        }
      })
      .register({
        id: 'device-action-execute', risk: 'critical', requiresConsent: true,
        invoke: (input) => {
          if (typeof this.onActionExecute !== 'function') throw Object.assign(new Error('Il controllo operativo non è pronto.'), { code: 'TOOL_UNAVAILABLE' });
          return this.onActionExecute(input);
        }
      });
    this.onWorkflowCreate = onWorkflowCreate;
    this.onWorkflowNext = onWorkflowNext;
    this.onWorkflowDecide = onWorkflowDecide;
    this.onWorkflowCancel = onWorkflowCancel;
    this.onWorkflowStatus = onWorkflowStatus;
    this.onWorkflowList = null;
    this.voiceTranscriber = typeof voiceTranscriber === 'function' ? voiceTranscriber : null;
    this.voiceSynthesizer = typeof voiceSynthesizer === 'function' ? voiceSynthesizer : null;
    this.voiceCapabilityProvider = typeof voiceCapabilityProvider === 'function' ? voiceCapabilityProvider : null;
    this.voiceInputCapabilityProvider = typeof voiceInputCapabilityProvider === 'function' ? voiceInputCapabilityProvider : null;
    this.imageGenerationService = imageGenerationService && typeof imageGenerationService.generate === 'function'
      ? imageGenerationService
      : null;
    /** ({ prompt, signal }) => Promise<string>: impostato dal runtime chat, null finché non è pronto. */
    this.onImagePrompt = null;
    this.modelProvider = modelProvider;
    this.readinessProvider = typeof readinessProvider === 'function' ? readinessProvider : null;
    this.runtimeHealthProvider = typeof runtimeHealthProvider === 'function' ? runtimeHealthProvider : null;
    this.webImageSearch = typeof webImageSearch === 'function' ? webImageSearch : null;
    this.activeWebImageRequests = new Map();
    this.researchAvailable = researchAvailable === true;
    this.researchCapabilityProvider = typeof researchCapabilityProvider === 'function' ? researchCapabilityProvider : null;
    this.researchProbe = typeof researchProbe === 'function' ? researchProbe : null;
    this.imageCapabilityProvider = typeof imageCapabilityProvider === 'function' ? imageCapabilityProvider : null;
    this.performanceStore = performanceStore;
    this.telemetry = telemetry && typeof telemetry.emit === 'function' ? telemetry : null;
    this.communityFeedbackStore = communityFeedbackStore;
    this.systemSnapshotProvider = systemSnapshotProvider;
    this.processProvider = processProvider;
    this.loadAlertProvider = null;
    this.hostBusyProvider = null;
    /** Spiega le attese quando il computer è davvero sotto carico. */
    this.loadAdvisor = createLoadAdvisor({ readActivity: () => (process.platform === 'win32' ? sensorSampler.read() : null) });
    // Archivio delle APK di Control firmate e taggate: il canale privato di aggiornamento le legge da qui.
    this.controlReleaseDirectory = controlUpdateChannel.DEFAULT_DIRECTORY;
    this.controlVersionReporter = null;
    this.powerExecutor = powerExecutor;
    this.powerAbortExecutor = powerAbortExecutor;
    /**
     * Spegnimento o riavvio confermato e ancora annullabile: { action, deviceId, mode, until }.
     * mode 'countdown': shutdown.exe è già partito; mode 'idle': si aspetta che l'AI finisca (al massimo fino a until);
     * mode 'timer': si ferma a until. Vive solo in memoria: se il server riparte il timer decade e il PC resta acceso.
     */
    this.pendingPower = null;
    this.idlePowerTimer = null;
    this.localAbortTimer = null;
    this.idlePowerPollMs = IDLE_POWER_POLL_MS;
    this.timerPowerPollMs = 1_000;
    /** true finché il motore AI risponde o le immagini lavorano: «Spegni quando l'AI ha finito» aspetta. */
    this.aiBusyProvider = null;
    /** Registro accensioni e spegnimenti del PC (createPowerLedger), facoltativo. */
    this.powerLedger = null;
    /** Scatola nera (createFlightRecorder), facoltativa. */
    this.flightRecorder = null;
    this.programHistory = null;
    this.modelExam = null;
    /** Audio del PC (ponte desktop) e scambio di file con il telefono (createFileExchange), facoltativi. */
    this.mediaExecutor = null;
    /** Interpreta con il modello gli ordini a voce che le regole non riconoscono. */
    this.onOrder = null;
    this.onTalkAhead = null;
    this.assistant = createAssistantDesk({ gateway: this, checkVoice: privateVoiceWaveInfo, plainText });
    this.mediaOnce = createOnce();
    /** Testo copiato tra PC e telefono (ponte desktop), facoltativo. */
    this.clipboardExecutor = null;
    /** Immagine di una sola finestra aperta (ponte desktop) e file in arrivo sul PC (createArrivalWatch), facoltativi. */
    this.previewExecutor = null;
    this.previewLogged = new Map();
    this.arrivalProvider = null;
    /** Corrente usata dal PC (createEnergyLedger), facoltativa. */
    this.energyLedger = null;
    /** Watt misurati di processore e scheda grafica (createEnergyMeter), facoltativi. */
    this.energyMeter = null;
    this.fileExchange = null;
    /** Controllo dopo un aggiornamento (createUpdateCheck), facoltativo. */
    this.updateCheck = null;
    this.serviceControlExecutor = typeof serviceControlExecutor === 'function' ? serviceControlExecutor : null;
    // Il Core conosce solo questo contratto. L'implementazione concreta puo
    // usare un bridge locale autenticato verso il processo --presence, ma non
    // viene importata qui e non puo ricevere comandi shell arbitrari.
    this.presenceStatusProvider = typeof presenceStatusProvider === 'function' ? presenceStatusProvider : null;
    this.presenceLibraryProvider = typeof presenceLibraryProvider === 'function' ? presenceLibraryProvider : null;
    // Ponte verso le richieste di consenso dell'agente aperte nella finestra desktop: lettura e solo rifiuto.
    this.resourceMonitor = resourceMonitor && typeof resourceMonitor.snapshot === 'function' && typeof resourceMonitor.act === 'function' ? resourceMonitor : null;
    this.agentApprovals = agentApprovals && typeof agentApprovals.snapshot === 'function' && typeof agentApprovals.requestDenial === 'function' ? agentApprovals : null;
    this.presenceActionExecutor = typeof presenceActionExecutor === 'function' ? presenceActionExecutor : null;
    this.securityEvents = securityEventStore || new SecurityEventStore({ filePath: path.join(path.dirname(statePath), 'logs', 'security-audit.jsonl') });
    this.adminTickets = new Map();
    this.privateActionTickets = new Map();
    this.presenceTickets = new Map();
    this.receiptSigner = typeof receiptSigner === 'function' ? receiptSigner : null;
    this.remoteReceiptPath = path.join(path.dirname(statePath), 'logs', 'remote-action-receipts.jsonl');
    this.completedRemoteMessages = new Map();
    this.guestSessions = new Map();
    /** Con `publicSwitch` l'ingresso pubblico si apre e si chiude da Control, e nasce chiuso. */
    this.publicSwitch = publicSwitch === true;
    this.choices = {};
    this.privateDoor = createPrivateDoor({ filePath: privateDoorPath });
    this.publicConnections = new Set();
    this.crowd = createCrowd();
    this.guestSweepTimer = null;
    this.cspViolations = 0;
    this.guestBootstrapBuckets = new Map();
    this.guestConcurrency = runtimeGuestConcurrency(guestConcurrency);
    this.guestQueueLimit = Math.min(MAX_QUEUED_GUEST_REQUESTS, this.guestConcurrency * 6);
    this.activeGuestRequests = 0;
    this.activeGuests = new Set();
    this.guestQueue = [];
    this.activeGuestExecutions = new Map();
    this.activeVoiceRequests = new Set();
    this.activeConsoleOperations = new Map();
    this.deviceRequestContexts = new WeakMap();
    this.activeDeviceRequests = new Map();
    this.state = readState(statePath);
    this.deviceChallenges = deviceChallengeStore || new DeviceIdentityChallengeStore({
      verifySignature: ({ deviceId, keyId, payload, signature }) => {
        const device = this.state.devices.find((entry) => entry.id === deviceId);
        return Boolean(device?.identity?.keyId === keyId
          && verifyDevicePublicKeySignature(device.identity, payload, signature));
      }
    });
    this.server = null;
    this.publicServer = null;
    this.publicPort = Number.isInteger(Number(publicPort)) && Number(publicPort) >= 1024 && Number(publicPort) <= 65535
      ? Number(publicPort)
      : 0;
    this.trustPublicCloudflare = process.env.NEXUS_TRUST_PUBLIC_CLOUDFLARE === '1';
    // Sfide per chiavi non ancora ammesse: la chiave pubblica arriva con la richiesta e deve corrispondere al suo identificativo.
    this.admissionChallenges = new DeviceIdentityChallengeStore({
      verifySignature: ({ publicIdentity, keyId, payload, signature }) => publicIdentity?.keyId === keyId && verifyDevicePublicKeySignature(publicIdentity, payload, signature)
    });
    this.admission = new DeviceAdmission({
      directory: admissionDirectory,
      onChange: (entry, step) => {
        this.securityEvents.append(`device.admission.${step}`, { severity: step === 'allowed' ? 'info' : 'warning', deviceName: entry.name, detail: entry.foreign ? 'Account diverso da quello del proprietario' : 'Dispositivo nuovo' });
        if (step === 'requested') this.deviceNotifications?.publish?.('device-request', { reference: `admission:${entry.id}`, expiresAt: entry.expiresAt });
        else this.deviceNotifications?.resolve?.(`admission:${entry.id}`);
      }
    });
    this.requireDeviceKeys = requireDeviceKeys === true;
    this.pairing = null;
    this.failedPairings = new Map();
    this.blockedAttempts = new Map();
    this.requestBuckets = new Map();
    this.persistentQuotas = new PersistentQuotaStore({ filePath: `${statePath}.quotas` });
    this.requestLedger = requestLedger || new PersistentRequestLedger({ filePath: `${statePath}.requests`, persistContent: false });
    this.activities = new Map();
    this.eventStreams = new Set();
    this.telemetryStreams = new Set();
    this.telemetryCache = { expiresAt: 0, value: null };
    this.telemetryProbe = null;
    this.runtimeHealthCache = null;
    // Notifiche opache per NexusNXS Control: viaggiano sugli stream Console già
    // aperti e, con l'app in background, su un long-poll autenticato.
    this.deviceNotifications = deviceNotificationHub || new DeviceNotificationHub();
    this.deviceNotifications.subscribe((notification, instance) => this.pushDeviceNotification(notification, instance));
    // Chiave soltanto in memoria: consente di correlare gli accessi nella
    // sessione corrente senza conservare o mostrare l'indirizzo originale.
    this.observabilitySecret = crypto.randomBytes(32);
    this.connections = new Set();
    this.stopping = false;
    this.disposed = false;
    this.lifecyclePromise = Promise.resolve();
    this.stopPromise = null;
    this.readinessCache = { expiresAt: 0, ready: false };
    this.readinessProbe = null;
    const requestedReadinessTimeout = Number(readinessProbeTimeoutMs);
    this.readinessProbeTimeoutMs = Number.isFinite(requestedReadinessTimeout)
      ? Math.max(25, Math.min(5_000, requestedReadinessTimeout))
      : READINESS_PROBE_TIMEOUT_MS;
    const requestedHeartbeat = Number(streamHeartbeatMs);
    this.streamHeartbeatMs = Number.isFinite(requestedHeartbeat)
      ? Math.max(25, Math.min(30_000, requestedHeartbeat))
      : STREAM_HEARTBEAT_MS;
  }

  lifecycle(operation) {
    const pending = this.lifecyclePromise.then(operation, operation);
    this.lifecyclePromise = pending.catch(() => {});
    return pending;
  }

  assertNotDisposed() {
    if (!this.disposed) return;
    throw Object.assign(new Error('Sessione remota arrestata definitivamente.'), { code: 'GATEWAY_DISPOSED' });
  }

  assertServing() {
    if (!this.disposed && !this.stopping) return;
    throw Object.assign(new Error('Servizio in arresto.'), { code: 'GATEWAY_STOPPED' });
  }

  guestCapacity() { return { active: this.activeGuestRequests, queued: this.guestQueue.length, concurrency: this.guestConcurrency, queueLimit: this.guestQueueLimit }; }

  invalidateReadiness() {
    this.readinessCache = { expiresAt: 0, ready: false };
  }

  notifyGuestQueue() {
    const now = Date.now();
    const ordered = [...this.guestQueue].sort((left, right) => {
      if (Boolean(left.guest.owner) !== Boolean(right.guest.owner)) return left.guest.owner ? -1 : 1;
      const leftOverdue = left.priority === DEEP_QUEUE_PRIORITY && now - left.queuedAt >= DEEP_QUEUE_MAX_WAIT_MS;
      const rightOverdue = right.priority === DEEP_QUEUE_PRIORITY && now - right.queuedAt >= DEEP_QUEUE_MAX_WAIT_MS;
      if (leftOverdue !== rightOverdue) return leftOverdue ? -1 : 1;
      if (Boolean(left.guest.owner) !== Boolean(right.guest.owner)) return left.guest.owner ? -1 : 1;
      if (left.priority !== right.priority) return right.priority - left.priority;
      return left.queuedAt - right.queuedAt;
    });
    for (let index = 0; index < ordered.length; index += 1) {
      const entry = ordered[index];
      const position = index + 1;
      if (entry.lastPosition === position) continue;
      entry.lastPosition = position;
      try { entry.onQueued?.(position); } catch { /* il client può essersi disconnesso */ }
    }
  }

  nextGuestQueueIndex(now = Date.now()) {
    if (!this.guestQueue.length) return -1;
    // Il proprietario non aspetta dietro agli altri.
    const own = this.guestQueue.findIndex((entry) => entry.guest.owner);
    if (own >= 0) return own;
    // I turni rapidi non devono restare dietro a un ragionamento lungo, ma un
    // turno approfondito già in attesa ottiene precedenza dopo una soglia
    // breve. In questo modo la UI resta reattiva senza affamare il lavoro Pro.
    const overdueDeep = this.guestQueue.findIndex((entry) => entry.priority === DEEP_QUEUE_PRIORITY
      && now - entry.queuedAt >= DEEP_QUEUE_MAX_WAIT_MS);
    if (overdueDeep >= 0) return overdueDeep;
    const fast = this.guestQueue.findIndex((entry) => entry.priority === FAST_QUEUE_PRIORITY);
    return fast >= 0 ? fast : 0;
  }

  async isReady() {
    const now = Date.now();
    const canServe = typeof this.onMessage === 'function' && !this.stopping && !this.disposed;
    if (!canServe) {
      this.readinessCache = { expiresAt: now + READINESS_CACHE_TTL_MS, ready: false };
      return false;
    }
    if (this.readinessCache.expiresAt > now) return this.readinessCache.ready;
    if (!this.readinessProbe) {
      const probe = Promise.resolve()
        .then(() => this.readinessProvider ? this.readinessProvider() : true)
        .then(async (runtimeReady) => {
          const ready = runtimeReady === true || runtimeReady?.ready === true;
          // Fase dichiarata dal runtime ("warming" durante preload o autoriparazione): la legge /readyz.
          this.readinessPhase = typeof runtimeReady?.status === 'string' ? runtimeReady.status : null;
          if (!ready) return false;
          if (!this.modelProvider) return true;
          const models = await this.modelProvider();
          return Array.isArray(models) && models.some((model) => model?.capabilities?.chat !== false);
        })
        .catch(() => false);
      this.readinessProbe = probe;
      probe.then((ready) => {
        this.readinessCache = { expiresAt: Date.now() + READINESS_CACHE_TTL_MS, ready };
      }).finally(() => {
        if (this.readinessProbe === probe) this.readinessProbe = null;
      });
    }

    let timeout;
    const timedOut = new Promise((resolve) => {
      timeout = setTimeout(() => resolve(false), this.readinessProbeTimeoutMs);
      timeout.unref?.();
    });
    const ready = await Promise.race([this.readinessProbe, timedOut]);
    clearTimeout(timeout);
    if (!ready && this.readinessProbe) {
      // Il probe sottostante resta singleflight: le richieste successive non
      // ne accumulano altri mentre il provider e ancora bloccato.
      this.readinessCache = { expiresAt: Date.now() + Math.min(250, READINESS_CACHE_TTL_MS), ready: false };
    }
    return ready;
  }

  async resolvePublicModel(value) {
    const requested = String(value || 'automatic');
    if (requested === 'automatic' || !this.modelProvider) return requested;
    try {
      const entry = publicModelEntries(await this.modelProvider()).find((candidate) => candidate.public.id === requested);
      return entry?.internalId || 'automatic';
    } catch {
      return 'automatic';
    }
  }

  guestRelease(guest) {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      guest.inFlight = false;
      this.activeGuests.delete(guest);
      this.activeGuestRequests = Math.max(0, this.activeGuestRequests - 1);
      const nextIndex = this.nextGuestQueueIndex();
      const next = nextIndex >= 0 ? this.guestQueue.splice(nextIndex, 1)[0] : null;
      this.notifyGuestQueue();
      if (!next) return;
      clearTimeout(next.timer);
      next.signal?.removeEventListener('abort', next.onAbort);
      this.activeGuestRequests += 1;
      this.activeGuests.add(next.guest);
      next.resolve(this.guestRelease(next.guest));
    };
  }

  acquireGuestSlot(guest, onQueued = null, signal = null, priority = DEEP_QUEUE_PRIORITY) {
    if (this.disposed || this.stopping) {
      return Promise.reject(Object.assign(new Error('Servizio in arresto.'), { code: 'GUEST_STOPPED' }));
    }
    if (signal?.aborted) return Promise.reject(Object.assign(new Error('Richiesta annullata.'), { name: 'AbortError', code: 'ABORT_ERR' }));
    if (guest.inFlight) return Promise.reject(Object.assign(new Error('Una richiesta è già attiva per questa sessione.'), { code: 'GUEST_BUSY' }));
    guest.inFlight = true;
    if (this.activeGuestRequests < this.guestConcurrency) {
      this.activeGuestRequests += 1;
      this.activeGuests.add(guest);
      return Promise.resolve(this.guestRelease(guest));
    }
    if (this.guestQueue.length >= this.guestQueueLimit) {
      guest.inFlight = false;
      return Promise.reject(Object.assign(new Error('Il servizio è temporaneamente pieno.'), { code: 'GUEST_QUEUE_FULL' }));
    }
    return new Promise((resolve, reject) => {
      const entry = {
        guest, resolve, reject, timer: null, signal, onAbort: null,
        priority: priority === FAST_QUEUE_PRIORITY ? FAST_QUEUE_PRIORITY : DEEP_QUEUE_PRIORITY,
        queuedAt: Date.now(), onQueued, lastPosition: 0
      };
      entry.onAbort = () => {
        const index = this.guestQueue.indexOf(entry);
        if (index >= 0) this.guestQueue.splice(index, 1);
        this.notifyGuestQueue();
        clearTimeout(entry.timer);
        guest.inFlight = false;
        reject(Object.assign(new Error('Richiesta annullata.'), { name: 'AbortError', code: 'ABORT_ERR' }));
      };
      entry.timer = setTimeout(() => {
        const index = this.guestQueue.indexOf(entry);
        if (index >= 0) this.guestQueue.splice(index, 1);
        this.notifyGuestQueue();
        signal?.removeEventListener('abort', entry.onAbort);
        guest.inFlight = false;
        reject(Object.assign(new Error('Attesa troppo lunga.'), { code: 'GUEST_QUEUE_TIMEOUT' }));
      }, GUEST_QUEUE_TIMEOUT_MS);
      entry.timer.unref?.();
      signal?.addEventListener('abort', entry.onAbort, { once: true });
      this.guestQueue.push(entry);
      this.notifyGuestQueue();
    });
  }

  guestRequestIdentity(guest, body) {
    const clientMessageId = String(body.clientMessageId || '');
    if (clientMessageId && !/^[a-f0-9-]{20,80}$/i.test(clientMessageId)) {
      throw requestFailure('Identificativo messaggio non valido.', 'GUEST_INVALID_ID');
    }
    const text = plainText(body.text).trim();
    if (!text || text.length > 12_000) throw requestFailure('Messaggio non valido.', 'GUEST_INVALID_MESSAGE');
    const history = Array.isArray(body.history)
      ? body.history.slice(-24).map((turn) => ({ role: turn?.role === 'assistant' ? 'assistant' : 'user', content: String(turn?.content || '').slice(0, 4_000) }))
      : [];
    const mode = ['deep', 'peak'].includes(body.mode) ? 'deep' : 'fast', peak = body.mode === 'peak' && guest.owner === true;
    const requestedModel = /^[a-z0-9._:/-]{1,128}$/i.test(String(body.model || '')) ? String(body.model) : 'automatic';
    const attachmentDigest = crypto.createHash('sha256').update(JSON.stringify(Array.isArray(body.attachments) ? body.attachments : [])).digest('hex');
    const conversationPreferences = normalizeConversationPreferences(body.conversationPreferences);
    const effort = effortOf(body.effort);
    // L'immagine la crea poi il client, con la sua richiesta e i suoi limiti: qui si dice soltanto al modello che può chiederla.
    const canDraw = body.canDraw === true && Boolean(this.imageGenerationService?.available) && this.shares(guest, 'images');
    const canSave = body.canSave === true;
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ text, history, mode, ...(peak ? { peak } : {}), requestedModel, attachmentDigest, conversationPreferences, effort, ...(canDraw ? { canDraw } : {}), ...(canSave ? { canSave } : {}) })).digest('hex');
    const logicalId = clientMessageId || crypto.randomUUID();
    const key = crypto.createHash('sha256').update(`${guest.installationHash}:${logicalId}`).digest('hex');
    return { key, fingerprint, clientMessageId, text, history, mode, peak, requestedModel, conversationPreferences, effort, canDraw, canSave };
  }

  prepareGuestExecution(guest, body) {
    const descriptor = this.guestRequestIdentity(guest, body);
    const known = this.requestLedger.inspect(descriptor.key, descriptor.fingerprint);
    if (known.state === 'conflict') throw requestFailure('Identificativo già usato per una richiesta diversa.', 'GUEST_IDEMPOTENCY_CONFLICT', 409);
    if (known.state === 'complete' || known.state === 'interrupted') return { descriptor, state: known.state, entry: known.entry, execution: null };
    const active = this.activeGuestExecutions.get(descriptor.key);
    if (active) return { descriptor, state: 'running', entry: known.entry, execution: active };
    if (known.state === 'running') throw requestFailure('La richiesta è ancora in elaborazione.', 'GUEST_IN_FLIGHT', 409);
    if (!this.guestAllowed(`guest:${guest.id}`)) throw requestFailure('Troppe richieste. Attendi qualche secondo.', 'GUEST_RATE_LIMITED', 429);
    const risk = extractionRisk(descriptor.text);
    guest.extractionWarnings = Math.max(0, Number(guest.extractionWarnings || 0) + risk - (risk === 0 ? 1 : 0));
    if (risk >= 2 || guest.extractionWarnings >= 3) {
      this.securityEvents.append('knowledge.extraction.blocked', { severity: 'critical', detail: 'Pattern di estrazione progressiva', sessionId: guest.id });
      throw requestFailure('Questa richiesta non può accedere alla struttura interna del servizio.', 'GUEST_EXTRACTION_BLOCKED', 403);
    }
    const requestCost = (descriptor.mode === 'deep' ? 4 : 2) * (['extra', 'max'].includes(descriptor.effort) ? 2 : 1);
    if (!this.guestDailyAllowed(guest, 'message', requestCost, 240)) {
      throw requestFailure('Limite giornaliero raggiunto. Riprova più tardi.', 'GUEST_DAILY_LIMIT', 429);
    }
    this.requestLedger.begin(descriptor.key, descriptor.fingerprint, guest.installationHash);
    this.countChoice(descriptor);
    const execution = this.startGuestExecution(guest, body, descriptor);
    return { descriptor, state: 'started', entry: null, execution };
  }

  /** Quale modello e quanto ragionamento si scelgono, per Control: solo quante volte, mai chi né che cosa. */
  countChoice({ mode, peak, effort }) {
    const mind = peak ? 'peak' : mode;
    this.choices[mind] = (this.choices[mind] || 0) + 1;
    this.choices[effort] = (this.choices[effort] || 0) + 1;
  }

  /** Stessi confini di un messaggio: frequenza, quota giornaliera propria e tentativi di estrazione del servizio. */
  assertGuestAgentStep(guest, body) {
    if (!Array.isArray(body.messages) || !body.messages.length) throw requestFailure('Conversazione dell’agente non valida.', 'GUEST_INVALID_MESSAGE');
    if (!this.guestAllowed(`agent:${guest.id}`, AGENT_STEP_LIMIT)) throw requestFailure('Troppe richieste. Attendi qualche secondo.', 'GUEST_RATE_LIMITED', 429);
    const text = plainText(body.messages.findLast((message) => message?.role === 'user')?.content);
    if (extractionRisk(text) >= 2) {
      this.securityEvents.append('knowledge.extraction.blocked', { severity: 'critical', detail: 'Pattern di estrazione progressiva', sessionId: guest.id });
      throw requestFailure('Questa richiesta non può accedere alla struttura interna del servizio.', 'GUEST_EXTRACTION_BLOCKED', 403);
    }
    if (!this.guestDailyAllowed(guest, 'agent-step', 1, 240)) throw requestFailure('Limite giornaliero raggiunto. Riprova più tardi.', 'GUEST_DAILY_LIMIT', 429);
  }

  startGuestExecution(guest, body, descriptor) {
    const controller = new AbortController();
    const execution = {
      key: descriptor.key,
      owner: guest.installationHash,
      visitor: !guest.owner,
      controller,
      listeners: new Set(),
      subscribers: 0,
      settled: false,
      disconnectTimer: null,
      promise: null
    };
    execution.emit = (event) => {
      for (const listener of [...execution.listeners]) {
        try { listener(event); } catch { execution.listeners.delete(listener); }
      }
    };
    execution.promise = this.measureStage('guest.response', { component: 'gateway', operation: 'message', transport: 'ndjson', tier: descriptor.mode }, async () => {
      const startedAt = Date.now();
      let release, load = null, firstToken = true, guestSources = [];
      try {
        release = await this.measureStage('guest.queue', { component: 'gateway', operation: 'queue', tier: descriptor.mode }, () => this.acquireGuestSlot(guest, (position) => {
          const activity = { text: `In attesa · posizione ${position}`, phase: 'queued', step: 'queued', updatedAt: Date.now() };
          guest.activity = activity;
          execution.emit({ type: 'phase', activity });
        }, controller.signal, descriptor.mode === 'fast' ? FAST_QUEUE_PRIORITY : DEEP_QUEUE_PRIORITY));
        this.assertServing();
        const report = (message, phase = 'work', step = '') => {
          guest.activity = { text: String(message || '').slice(0, 160), phase, ...(PHASE_STEPS.has(step) ? { step } : {}), updatedAt: Date.now() };
          execution.emit({ type: 'phase', activity: guest.activity });
        };
        report('Comprendo la richiesta…', 'work', 'understand');
        load = this.loadAdvisor.watch({ notify: report });
        const attachments = await this.measureStage('guest.attachments', { component: 'gateway', operation: 'attachments', tier: descriptor.mode },
          () => guestAttachments(body.attachments, { signal: controller.signal }));
        this.assertServing();
        if (controller.signal.aborted) throw Object.assign(new Error('Richiesta annullata.'), { name: 'AbortError', code: 'ABORT_ERR' });
        const now = Date.now();
        const conversation = { id: `guest-${guest.id}`, title: 'Chat locale', createdAt: now, updatedAt: now, incomplete: false, turns: descriptor.history };
        const updated = await this.onMessage({
          conversation,
          text: descriptor.text,
          mode: descriptor.mode,
          peak: descriptor.peak,
          conversationPreferences: descriptor.conversationPreferences,
          effort: descriptor.effort,
          canDraw: descriptor.canDraw,
          canSave: descriptor.canSave,
          research: this.shares(guest, 'search'),
          requestedModel: await this.resolvePublicModel(descriptor.requestedModel),
          ephemeral: true,
          signal: controller.signal,
          report,
          // Fonti appena trovate: il client le mostra mentre la risposta si scrive.
          onSources: (sources) => {
            const list = publicSourceList(sources);
            if (list.length && !controller.signal.aborted) { guestSources = list; execution.emit({ type: 'sources', sources: list }); }
          },
          // Pensiero e ricerca dal vivo: si guardano mentre succedono, non si conservano qui.
          onThought: (text) => { load.settle(); execution.emit({ type: 'thought', text }); },
          onResearch: (event) => { const view = researchFrame(event); if (view && !controller.signal.aborted) execution.emit(view); },
          onToken: (token) => {
            if (controller.signal.aborted) return;
            const text = String(token || '');
            if (text && firstToken) {
              firstToken = false;
              load.settle();
              this.telemetry?.emit({ name: 'guest.first-token', startedAt, endedAt: Date.now(),
                attributes: { component: 'gateway', operation: 'first-token', outcome: 'success', tier: descriptor.mode } });
            }
            const cursor = this.requestLedger.append(descriptor.key, text);
            if (text) execution.emit({ type: 'token', token: text, cursor });
          },
          attachments
        });
        if (controller.signal.aborted) throw Object.assign(new Error('Richiesta annullata.'), { name: 'AbortError', code: 'ABORT_ERR' });
        const finalTurn = updated.turns.at(-1) || {};
        const artifacts = normalizeArtifacts(finalTurn.artifacts, { publicAudience: true });
        const result = {
          message: finalTurn.content || '',
          completedAt: updated.updatedAt,
          ...(artifacts.length ? { artifacts } : {}),
          ...(guestSources.length ? { sources: guestSources } : {})
        };
        this.requestLedger.complete(descriptor.key, result);
        report('Risposta pronta', 'done');
        execution.emit({ type: 'complete', ...result, cursor: result.message.length });
        return result;
      } catch (error) {
        this.requestLedger.fail(descriptor.key);
        this.logger?.warn?.('Risposta pubblica non completata.', {
          code: String(error?.code || 'UNEXPECTED_ERROR').slice(0, 80),
          name: String(error?.name || 'Error').slice(0, 80),
          detail: String(error?.message || 'Errore senza dettaglio.').slice(0, 240),
          mode: descriptor.mode
        });
        const aborted = error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
        const explained = aborted ? 'Richiesta annullata.' : load?.failure('La risposta non è stata completata.') ?? 'La risposta non è stata completata.';
        execution.emit({ type: 'error', error: explained });
        throw error;
      } finally {
        load?.settle();
        execution.settled = true;
        clearTimeout(execution.disconnectTimer);
        execution.disconnectTimer = null;
        release?.();
        this.activeGuestExecutions.delete(descriptor.key);
      }
    });
    // Evita una rejection non osservata se il client sparisce nello stesso tick.
    execution.promise.catch(() => {});
    this.activeGuestExecutions.set(descriptor.key, execution);
    return execution;
  }

  measureStage(name, attributes, operation) {
    return typeof this.telemetry?.measure === 'function' ? this.telemetry.measure(name, attributes, operation) : operation();
  }

  subscribeGuestExecution(execution, response, listener = null) {
    clearTimeout(execution.disconnectTimer);
    execution.disconnectTimer = null;
    execution.subscribers += 1;
    if (listener) execution.listeners.add(listener);
    let active = true;
    const detach = () => {
      if (!active) return;
      active = false;
      if (listener) execution.listeners.delete(listener);
      execution.subscribers = Math.max(0, execution.subscribers - 1);
      if (!execution.settled && execution.subscribers === 0 && !execution.disconnectTimer) {
        execution.disconnectTimer = setTimeout(() => {
          execution.disconnectTimer = null;
          if (!execution.settled && execution.subscribers === 0) execution.controller.abort();
        }, GUEST_RECONNECT_GRACE_MS);
        execution.disconnectTimer.unref?.();
      }
    };
    const disconnected = () => { if (!response.writableEnded) detach(); };
    response.once('close', disconnected);
    return () => { response.off('close', disconnected); detach(); };
  }

  guestError(response, error) {
    if (response.destroyed || response.writableEnded) return;
    // All'ospite arrivano solo errori scritti per lui (codice GUEST_* o richiesta non valida con codice 4xx):
    // un guasto interno (runtime, rete locale, fornitore) non deve mai mostrare indirizzi, nomi o dettagli.
    if (!guestSafeError(error)) return this.json(response, 503, { error: GUEST_UNAVAILABLE });
    const status = Number(error?.status) || (['GUEST_QUEUE_FULL', 'GUEST_QUEUE_TIMEOUT', 'GUEST_BUSY', 'GUEST_RATE_LIMITED', 'GUEST_DAILY_LIMIT'].includes(error?.code) ? 429 : 400);
    return this.json(response, status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
  }

  deviceCapabilities(device) {
    const privateScope = this.hasScope(device, 'console');
    return {
      version: 1,
      scope: device?.scope || 'none',
      chat: this.hasScope(device, 'chat'),
      console: privateScope,
      deviceIdentity: {
        supported: privateScope,
        enrolled: Boolean(device?.identity),
        requiredForSensitiveActions: privateScope && Boolean(device?.identity),
        mode: device?.identity ? 'signed-challenge-v1' : privateScope ? 'legacy-token-bound' : 'not-applicable',
        upgradeRecommended: privateScope && !device?.identity,
        enrollment: 'private-pairing-only',
        publicKeyFormat: 'spki-base64url',
        algorithms: [...DEVICE_IDENTITY_ALGORITHMS],
        signatureFormats: ['der', 'ieee-p1363']
      },
      actionReceipts: {
        supported: privateScope,
        contents: 'metadata-only',
        integrity: this.receiptSigner ? 'signed-digest' : 'digest'
      },
      workflows: {
        history: privateScope && typeof this.onWorkflowList === 'function',
        supported: privateScope && [
          this.onWorkflowCreate, this.onWorkflowNext, this.onWorkflowDecide,
          this.onWorkflowCancel, this.onWorkflowStatus
        ].every((handler) => typeof handler === 'function'),
        maximumSteps: 8,
        consent: 'every-step',
        tickets: 'single-use-device-bound',
        receipts: 'metadata-only'
      },
      desktopPresence: {
        supported: privateScope && Boolean(this.presenceStatusProvider),
        mutations: privateScope && Boolean(this.presenceStatusProvider && this.presenceActionExecutor),
        protocolVersion: PRESENCE_PROTOCOL_VERSION,
        status: 'aggregate-v1',
        workflow: 'plan-approval-execute-receipt-v1',
        actions: privateScope && this.presenceStatusProvider && this.presenceActionExecutor
          ? [...PRESENCE_ACTIONS]
          : []
      }
    };
  }

  voiceOutputAvailable() {
    try { return Boolean(this.voiceSynthesizer) && (!this.voiceCapabilityProvider || this.voiceCapabilityProvider() === true); }
    catch { return false; }
  }

  voiceInputAvailable() {
    try { return Boolean(this.voiceTranscriber) && (!this.voiceInputCapabilityProvider || this.voiceInputCapabilityProvider() === true); }
    catch { return false; }
  }

  researchState() {
    try {
      const value = this.researchCapabilityProvider?.();
      if (value && typeof value === 'object') return { state: String(value.state || 'unavailable'), mode: String(value.mode || 'off') };
      return { state: value === 'available' || this.researchAvailable ? 'available' : 'unavailable', mode: 'live' };
    } catch { return { state: 'unavailable', mode: 'off' }; }
  }

  capabilityManifest({ publicIngress = false, device = null, visitor = false } = {}) {
    const privateScope = !publicIngress && this.hasScope(device, 'console');
    const workflowsAvailable = privateScope && [
      this.onWorkflowCreate, this.onWorkflowNext, this.onWorkflowDecide,
      this.onWorkflowCancel, this.onWorkflowStatus
    ].every((handler) => typeof handler === 'function');
    let researchCapability = this.researchAvailable ? 'available' : 'unavailable';
    try {
      if (this.researchCapabilityProvider) researchCapability = this.researchCapabilityProvider();
    } catch {
      researchCapability = 'unavailable';
    }
    let imageCapability = Boolean(this.imageGenerationService?.available);
    try {
      if (this.imageGenerationService && this.imageCapabilityProvider) imageCapability = this.imageCapabilityProvider();
    } catch {
      imageCapability = 'unavailable';
    }
    if (visitor && !this.shares(null, 'search')) researchCapability = 'unavailable';
    if (visitor && !this.shares(null, 'images')) imageCapability = 'unavailable';
    return createCapabilityManifest({
      audience: publicIngress ? 'public' : 'private',
      features: {
        chat: Boolean(this.onMessage),
        attachments: true,
        'voice-input': this.voiceInputAvailable() ? 'available' : 'degraded',
        'voice-output': this.voiceOutputAvailable() ? 'available' : 'degraded',
        'web-research': researchCapability,
        'image-generation': imageCapability,
        artifacts: Boolean(this.onMessage),
        continuity: publicIngress
          ? { state: 'degraded', mode: 'session-resume' }
          : { state: 'available', mode: 'encrypted-device' },
        'device-actions': { state: privateScope && Boolean(this.onActionPlan && this.onActionExecute) ? 'available' : 'unavailable', requiresConsent: true },
        workflows: { state: workflowsAvailable ? 'available' : 'unavailable', requiresConsent: true },
        plugins: 'unavailable'
      }
    });
  }

  async desktopPresenceStatus(device, request) {
    if (!this.presenceStatusProvider) {
      return normalizeDesktopPresenceStatus({ available: false }, { mutationsAvailable: false });
    }
    const context = Object.freeze({
      version: PRESENCE_PROTOCOL_VERSION,
      device: Object.freeze({ id: String(device?.id || ''), scope: String(device?.scope || '') })
    });
    let value;
    try {
      value = await this.presenceStatusProvider(context);
    } catch (error) {
      this.logger.warn?.('Presenza desktop non raggiungibile.', { error });
      return normalizeDesktopPresenceStatus({ available: false }, { mutationsAvailable: false });
    }
    if (request) this.assertRequestAuthorized(request);
    return normalizeDesktopPresenceStatus(value, { mutationsAvailable: Boolean(this.presenceActionExecutor) });
  }

  rememberPresenceTicket(request, device, identity) {
    this.assertDeviceAuthorized(device);
    const now = Date.now();
    for (const [ticketId, ticket] of this.presenceTickets) {
      if (ticket.expiresAt <= now) this.presenceTickets.delete(ticketId);
    }
    if (this.presenceTickets.size >= MAX_PRESENCE_TICKETS) {
      throw requestFailure('Troppe modifiche della presenza in attesa.', 'PRESENCE_TICKET_LIMIT', 429);
    }
    const binding = deviceActionBinding(device, identity);
    const ticket = Object.freeze({
      id: crypto.randomUUID(),
      action: request.action,
      displayId: request.displayId || '',
      applicationId: request.applicationId || '',
      besideId: request.besideId || '',
      restore: request.restore === true,
      site: request.site || '',
      query: request.query || '',
      deviceId: device.id,
      subjectId: binding.subjectId,
      keyFingerprint: binding.keyFingerprint,
      identityBound: binding.verified,
      createdAt: now,
      expiresAt: now + ADMIN_TICKET_TTL_MS
    });
    this.presenceTickets.set(ticket.id, ticket);
    return ticket;
  }

  consumePresenceTicket(ticketId, device, identity) {
    const id = String(ticketId || '').trim();
    const ticket = this.presenceTickets.get(id);
    this.presenceTickets.delete(id);
    const binding = deviceActionBinding(device, identity);
    if (!ticket || ticket.expiresAt <= Date.now()
      || ticket.deviceId !== device.id
      || ticket.subjectId !== binding.subjectId
      || ticket.keyFingerprint !== binding.keyFingerprint
      || ticket.identityBound !== binding.verified) {
      throw requestFailure('La modifica della presenza non appartiene a questo dispositivo o e scaduta.', 'PRESENCE_TICKET_IDENTITY_MISMATCH', 400);
    }
    return { ticket, binding };
  }

  /**
   * Ammissione di un dispositivo Control. Primo passo: riceve una sfida. Secondo: la firma. Chiave già approvata → entra;
   * chiave nuova → aspetta il sì del proprietario, sul PC o da un dispositivo già collegato.
   */
  async admitConsole(request, response) {
    const address = requestAddress(request);
    if (!this.guestAllowed('admission:all', 120, REQUEST_WINDOW_MS)) return this.json(response, 429, { error: 'Troppe richieste. Riprova tra poco.' });
    const body = await this.body(request);
    let identity;
    try { identity = parseDeviceIdentityEnrollment(body.deviceIdentity); }
    catch (error) { return this.json(response, error.status || 400, { error: error.message, code: error.code }); }
    const { keyId } = identity;
    const name = cleanDeviceName(body.deviceName || 'NexusNXS Control');
    const blocked = this.state.blockedKeys.find((entry) => entry.keyId === keyId);
    if (blocked) {
      // Un'app rimasta aperta riprova ogni pochi secondi: nel registro basta una riga all'ora.
      if (Date.now() - (this.blockedAttempts.get(keyId) || 0) > 3_600_000) {
        this.blockedAttempts.set(keyId, Date.now());
        this.securityEvents.append('console.bootstrap.revoked', { severity: 'warning', address, deviceName: blocked.name, detail: 'Chiave revocata' });
      }
      return this.json(response, 403, { error: 'L’accesso di questo dispositivo è stato revocato.', code: 'DEVICE_REVOKED' });
    }
    const challenge = () => {
      const issued = this.admissionChallenges.issue({ deviceId: identity.publicKey.slice(-64), keyId, purpose: 'device-admission' });
      return { challengeId: issued.challengeId, payload: canonicalChallengePayload(issued).toString('base64url') };
    };
    const proof = body.deviceProof;
    if (!proof || typeof proof !== 'object') return this.json(response, 202, { status: 'proof-required', challenge: challenge() });
    try {
      await this.admissionChallenges.verify({ challengeId: proof.challengeId, deviceId: identity.publicKey.slice(-64), keyId, purpose: 'device-admission', signature: proof.signature, publicIdentity: identity });
    } catch (error) {
      this.securityEvents.append('device.identity.denied', { severity: 'critical', address, deviceName: name, detail: 'Ammissione' });
      return this.json(response, 401, { error: 'La firma del dispositivo non è valida.', code: error?.code || 'DEVICE_SIGNATURE_INVALID' });
    }
    const owner = ownerHash(request);
    const foreign = this.state.owners.length > 0 && !this.state.owners.includes(owner);
    if (!this.state.knownKeys.includes(keyId) || foreign) {
      const outcome = this.admission.outcome(keyId);
      if (outcome === 'refused') return this.json(response, 403, { error: 'Collegamento rifiutato.', code: 'DEVICE_REFUSED' });
      if (outcome !== 'allowed') {
        const entry = this.admission.request({ keyId, name, foreign });
        if (!entry) return this.json(response, 429, { error: 'Troppe richieste di collegamento. Riprova più tardi.', code: 'DEVICE_ADMISSION_LIMIT' });
        return this.json(response, 202, { status: 'approval-required', code: entry.code, expiresAt: entry.expiresAt, serverTime: Date.now(), challenge: challenge() });
      }
    }
    this.assertServing();
    // La firma prova che è lo stesso dispositivo: la voce precedente si ritira, senza doppioni.
    for (const previous of this.state.devices.filter((entry) => entry.identity?.keyId === keyId)) this.revokeDevice(previous.id);
    this.state.knownKeys = [...this.state.knownKeys.filter((entry) => entry !== keyId), keyId].slice(-40);
    this.state.owners = [...this.state.owners.filter((entry) => entry !== owner), owner].slice(-4);
    const token = crypto.randomBytes(32).toString('base64url');
    const at = Date.now();
    const device = { id: crypto.randomUUID(), name, scope: 'console', tokenHash: tokenHash(token), createdAt: at, lastSeenAt: at, rotatedAt: at, identity };
    this.state.devices = [...this.state.devices, device].slice(-20);
    this.persist();
    this.securityEvents.append('device.paired', { address, deviceId: device.id, deviceName: device.name, detail: 'Control approvato, chiave verificata' });
    this.deviceNotifications?.publish?.('device-paired', { reference: `device:${device.id}` });
    return this.json(response, 201, { token, device: { id: device.id, name: device.name }, identity: { enrolled: true, keyId, algorithm: identity.algorithm }, capabilities: this.deviceCapabilities(device) });
  }

  async verifySensitiveDevice(device, purpose, proof, request) {
    this.assertDeviceAuthorized(device);
    if (request) this.assertRequestAuthorized(request);
    if (!SENSITIVE_DEVICE_PURPOSES.has(purpose)) {
      throw deviceIdentityFailure('Scopo della prova dispositivo non consentito.', 'DEVICE_CHALLENGE_PURPOSE_INVALID');
    }
    if (!device?.identity) {
      // Migrazione compatibile: i dispositivi già associati conservano scope,
      // token, consenso esplicito e binding al device preesistenti. Soltanto un
      // device che si è iscritto con una chiave può entrare nel percorso forte;
      // per quel percorso una prova mancante o errata fallisce sempre chiusa.
      return null;
    }
    if (!proof || typeof proof !== 'object' || Array.isArray(proof)) {
      throw deviceIdentityFailure('Serve una prova firmata del dispositivo.', 'DEVICE_IDENTITY_PROOF_REQUIRED', 401);
    }
    let identity;
    try {
      identity = await this.deviceChallenges.verify({
        challengeId: proof.challengeId,
        deviceId: device.id,
        keyId: device.identity.keyId,
        purpose,
        signature: proof.signature
      });
    } catch (error) {
      this.securityEvents.append('device.identity.denied', {
        severity: 'critical',
        deviceId: device.id,
        deviceName: device.name,
        detail: purpose
      });
      throw deviceIdentityFailure('La prova firmata del dispositivo non e valida o e scaduta.', error?.code || 'DEVICE_SIGNATURE_INVALID', 401);
    }
    this.assertDeviceAuthorized(device);
    if (request) this.assertRequestAuthorized(request);
    this.securityEvents.append('device.identity.verified', { deviceId: device.id, deviceName: device.name, detail: purpose });
    return identity;
  }

  rememberPrivateActionTicket(proposal, device, identity) {
    this.assertDeviceAuthorized(device);
    const id = String(proposal?.id || '').trim();
    if (!id || id.length > 128) return;
    const now = Date.now();
    for (const [ticketId, ticket] of this.privateActionTickets) {
      if (ticket.expiresAt <= now) this.privateActionTickets.delete(ticketId);
    }
    if (this.privateActionTickets.size >= MAX_PRIVATE_ACTION_TICKETS) {
      throw requestFailure('Troppe proposte operative in attesa.', 'ACTION_TICKET_LIMIT', 429);
    }
    const proposalExpiry = Number(proposal.expiresAt);
    const binding = deviceActionBinding(device, identity);
    this.privateActionTickets.set(id, {
      deviceId: device.id,
      subjectId: binding.subjectId,
      keyFingerprint: binding.keyFingerprint,
      identityBound: binding.verified,
      expiresAt: Number.isFinite(proposalExpiry)
        ? Math.min(proposalExpiry, now + 5 * 60 * 1000)
        : now + 5 * 60 * 1000
    });
  }

  consumePrivateActionTicket(ticketId, device, identity) {
    const id = String(ticketId || '').trim();
    const ticket = this.privateActionTickets.get(id);
    this.privateActionTickets.delete(id);
    const binding = deviceActionBinding(device, identity);
    if (!ticket || ticket.expiresAt <= Date.now()
      || ticket.deviceId !== device.id
      || ticket.subjectId !== binding.subjectId
      || ticket.keyFingerprint !== binding.keyFingerprint
      || ticket.identityBound !== binding.verified) {
      throw requestFailure('La proposta non appartiene a questo dispositivo o non e piu valida.', 'ACTION_TICKET_IDENTITY_MISMATCH', 400);
    }
  }

  recordRemoteReceipt(input) {
    const receipt = createActionReceipt(input, { signer: this.receiptSigner });
    let persisted = true;
    try {
      fs.mkdirSync(path.dirname(this.remoteReceiptPath), { recursive: true });
      fs.appendFileSync(this.remoteReceiptPath, `${JSON.stringify(receipt)}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      persisted = false;
      this.logger.warn?.('Ricevuta remota non persistita.', { error });
    }
    return { receipt, receiptPersisted: persisted };
  }

  persist() {
    fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
    const temporary = `${this.statePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.copyFileSync(temporary, this.statePath);
    fs.chmodSync(this.statePath, 0o600);
    fs.rmSync(temporary, { force: true });
  }

  reportActivity(conversationId, text, phase = 'work') {
    const key = String(conversationId || '');
    if (!key) return;
    const activity = { text: String(text || '').slice(0, 160), phase, updatedAt: Date.now() };
    this.activities.set(key, activity);
    this.broadcast({ type: 'activity', conversationId: key, activity });
  }

  broadcast(event, audience = 'chat', deviceId = '') {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const stream of [...this.eventStreams]) {
      if (!stream.scopes.has(audience)) continue;
      if (deviceId && stream.deviceId !== deviceId) continue;
      this.writeDeviceStream(stream, frame, audience);
    }
  }

  pushDeviceNotification(notification, instance) {
    const frame = `data: ${JSON.stringify({ type: 'notification', instance, notification })}\n\n`;
    for (const stream of [...this.eventStreams, ...this.telemetryStreams]) {
      if (stream.scopes.has('console')) this.writeDeviceStream(stream, frame, 'console');
    }
  }

  closeDeviceStream(stream) {
    if (stream.closed) return;
    stream.closed = true;
    clearInterval(stream.heartbeat);
    clearInterval(stream.telemetry);
    this.eventStreams.delete(stream);
    this.telemetryStreams.delete(stream);
    try { stream.response.end(); } catch {}
  }

  canWriteDeviceStream(stream, audience) {
    const device = this.state.devices.find((entry) => entry.id === stream.deviceId);
    const registered = this.eventStreams.has(stream) || this.telemetryStreams.has(stream);
    const authorized = device && (audience
      ? stream.scopes.has(audience) && this.hasScope(device, audience)
      : [...stream.scopes].some((scope) => this.hasScope(device, scope)));
    if (stream.closed || !registered || !authorized || stream.response.destroyed || stream.response.writableEnded) {
      this.closeDeviceStream(stream);
      return false;
    }
    return true;
  }

  writeDeviceStream(stream, frame, audience) {
    if (!this.canWriteDeviceStream(stream, audience)) return false;
    try { stream.response.write(frame); return true; }
    catch { this.closeDeviceStream(stream); return false; }
  }

  watchDeviceStream(request, stream) {
    const close = () => this.closeDeviceStream(stream);
    request.once('close', close);
    stream.response.once('close', close);
    stream.response.once('error', close);
    stream.heartbeat = setInterval(() => this.writeDeviceStream(stream, ': keepalive\n\n'), 20_000);
    stream.heartbeat.unref?.();
  }

  // Salute del runtime AI ridotta ai soli conteggi e nomi dei modelli: e l'unica
  // forma che lascia il PC, sia verso /internal/observability sia verso Control.
  runtimePhase(aiReady) {
    return aiReady ? 'ready' : ['warming', 'paused'].includes(this.readinessPhase) ? this.readinessPhase : 'not_ready';
  }

  /** Il proprietario ha spento il motore AI da Control: il server resta acceso. */
  aiPaused() {
    return this.readinessPhase === 'paused';
  }

  /** Control è aperto e il motore è spento: il runtime si verifica in anticipo, così l'accensione è rapida. */
  prepareQuickStart() {
    if (typeof this.aiPrepareHint !== 'function') return;
    try { void Promise.resolve(this.aiPrepareHint()).catch(() => null); } catch { /* facoltativo */ }
  }

  notReadyMessage(fallback) {
    return this.aiPaused() ? 'L’AI è spenta in questo momento. Riprova più tardi.' : fallback;
  }

  async runtimeHealth(phase, { fresh = false } = {}) {
    const now = Date.now();
    let raw = null;
    if (!fresh && this.runtimeHealthCache && this.runtimeHealthCache.expiresAt > now) raw = this.runtimeHealthCache.value;
    else {
      try { raw = this.runtimeHealthProvider ? await this.runtimeHealthProvider() : null; } catch { raw = null; }
      this.runtimeHealthCache = { expiresAt: Date.now() + 5_000, value: raw };
    }
    return sanitizeRuntimeHealth(phase, raw);
  }

  aiBusy() {
    try { return typeof this.aiBusyProvider === 'function' && this.aiBusyProvider() === true; } catch { return false; }
  }

  /** Parte il conto alla rovescia di Windows e lo rende annullabile da chi l'ha confermato. */
  async startPowerCountdown(action, deviceId, { seconds = POWER_ACTION_DELAY_SECONDS, shared = false } = {}) {
    const result = await this.powerExecutor(action, seconds);
    const delaySeconds = Number(result?.delaySeconds) || 0;
    this.pendingPower = delaySeconds > 0 ? { action, deviceId, mode: 'countdown', shared, until: Date.now() + delaySeconds * 1000 } : null;
    this.powerLedger?.noteRequested?.(action, this.pendingPower?.until || 0);
    if (this.pendingPower) this.watchLocalAbort();
    return result;
  }

  /**
   * Durante il conto alla rovescia ascolta l'«Annulla» premuto sull'avviso del PC (Desktop Bridge): Windows è già
   * fermato da lì, qui si chiude lo stato così anche Control mostra subito «annullato dal PC».
   */
  watchLocalAbort() {
    clearInterval(this.localAbortTimer);
    this.localAbortTimer = setInterval(() => {
      const pending = this.pendingPower;
      if (!pending || pending.mode !== 'countdown' || pending.until < Date.now()) {
        clearInterval(this.localAbortTimer);
        this.localAbortTimer = null;
        return;
      }
      if (!this.powerLedger?.consumeLocalAbort?.()) return;
      clearInterval(this.localAbortTimer);
      this.localAbortTimer = null;
      this.pendingPower = null;
      this.powerLedger?.noteAborted?.();
      // Senza deviceId: anche il telefono che l'aveva chiesto riceve l'avviso «annullato da chi è al PC».
      this.securityEvents.append('power.aborted', { severity: 'warning', deviceName: 'chi è al PC', detail: `${pending.action}:pc` });
    }, 500);
    this.localAbortTimer.unref?.();
  }

  /** Controlla ogni pochi secondi: dopo due letture di fila con l'AI ferma parte il conto alla rovescia. */
  watchIdlePower() {
    this.clearIdlePower();
    let quiet = 0;
    this.idlePowerTimer = setInterval(() => {
      const pending = this.pendingPower;
      if (!pending || pending.mode !== 'idle') return this.clearIdlePower();
      if (Date.now() > pending.until) {
        // L'AI non ha finito in tempo: non si spegne nulla a sorpresa.
        this.clearIdlePower();
        this.pendingPower = null;
        this.securityEvents.append('power.idle-expired', { severity: 'warning', deviceId: pending.deviceId, detail: pending.action });
        return;
      }
      quiet = this.aiBusy() ? 0 : quiet + 1;
      if (quiet < 2) return;
      this.clearIdlePower();
      this.startPowerCountdown(pending.action, pending.deviceId).catch((error) => {
        this.pendingPower = null;
        this.logger.warn?.('Spegnimento dopo l’AI non avviato.', { error: error?.message || String(error) });
      });
    }, this.idlePowerPollMs);
    this.idlePowerTimer.unref?.();
  }

  /** Spegnimento a tempo: nell'ultimo minuto parte il conto alla rovescia di Windows, con l'avviso sul PC. */
  watchTimerPower() {
    this.clearIdlePower();
    this.idlePowerTimer = setInterval(() => {
      const pending = this.pendingPower;
      if (!pending || pending.mode !== 'timer') return this.clearIdlePower();
      const left = pending.until - Date.now();
      if (left > TIMER_POWER_NOTICE_MS) return;
      this.clearIdlePower();
      const device = this.state.devices.find((entry) => entry.id === pending.deviceId);
      // PC in sospensione oltre l'ora scelta, o dispositivo revocato nel frattempo: nulla si spegne a sorpresa.
      if (left < -TIMER_POWER_NOTICE_MS || !device) {
        this.pendingPower = null;
        this.securityEvents.append('power.timer-expired', { severity: 'warning', deviceId: pending.deviceId, detail: pending.action });
        return;
      }
      this.securityEvents.append('power.executed', { severity: 'critical', deviceId: device.id, deviceName: device.name, detail: `${pending.action}:timer` });
      const seconds = Math.max(POWER_ACTION_DELAY_SECONDS, Math.round(left / 1000));
      this.startPowerCountdown(pending.action, pending.deviceId, { seconds, shared: true }).catch((error) => {
        this.pendingPower = null;
        this.logger.warn?.('Spegnimento a tempo non avviato.', { error: error?.message || String(error) });
      });
    }, this.timerPowerPollMs);
    this.idlePowerTimer.unref?.();
  }

  clearIdlePower() {
    if (this.idlePowerTimer) clearInterval(this.idlePowerTimer);
    this.idlePowerTimer = null;
    // Chiamato anche all'arresto del gateway: nessun timer di alimentazione sopravvive.
    if (this.stopping && this.localAbortTimer) { clearInterval(this.localAbortTimer); this.localAbortTimer = null; }
  }

  /** Stato pubblico per Control: niente id di dispositivo, solo azione, modo e scadenza. */
  powerState() {
    const pending = this.pendingPower && this.pendingPower.until > Date.now()
      ? { action: this.pendingPower.action, mode: this.pendingPower.mode || 'countdown', until: this.pendingPower.until }
      : null;
    let history = [];
    try { history = this.powerLedger?.entries?.(5) || []; } catch { history = []; }
    let availability = null;
    try { availability = this.powerLedger?.availability?.(30) || null; } catch { availability = null; }
    return { pending, history, availability, aiBusy: this.aiBusy() };
  }

  /** L'istantanea completa: se i sensori si stanno svegliando li aspetta, per poco. */
  async settledTelemetry() {
    const snapshot = await this.telemetrySnapshot();
    if (!snapshot.activity?.waiting) return snapshot;
    await sensorSampler.next({ timeoutMs: 1_500, pollMs: 25 });
    this.telemetryCache = { value: null, expiresAt: 0 };
    return this.telemetrySnapshot();
  }

  async telemetrySnapshot() {
    const now = Date.now();
    if (this.telemetryCache.value && this.telemetryCache.expiresAt > now) return this.telemetryCache.value;
    if (this.telemetryProbe) return this.telemetryProbe;
    this.telemetryProbe = Promise.resolve().then(async () => {
      const system = await this.systemSnapshotProvider();
      // Watt misurati: riempiono solo ciò che il campionatore non ha letto da HWiNFO.
      const energy = this.energyMeter?.peek();
      if (energy && system?.activity) {
        system.activity.cpuPowerW ||= Math.round(energy.cpuW) || null;
        system.activity.gpuPowerW ||= Math.round(energy.gpuW) || null;
      }
      if (this.energyLedger && system) system.energy = this.energyLedger.brief();
      // Ieri a quest'ora, per il segno sugli anelli di Control; assente se il PC era spento.
      const yesterday = system && this.resourceMonitor?.yesterday?.();
      if (yesterday) system.yesterday = yesterday;
      const aiReady = await this.isReady();
      // Stato misurato della ricerca locale: se la prova tarda oltre 0,3 s la telemetria parte lo stesso.
      await Promise.race([Promise.resolve(this.researchProbe?.()).catch(() => null), new Promise((resolve) => { setTimeout(resolve, 300).unref?.(); })]);
      const value = {
        ...system,
        nexusService: {
          status: aiReady ? 'online' : this.aiPaused() ? 'paused' : 'not_ready',
          aiReady,
          aiLoading: aiReady && this.aiStartHistory?.loading?.() === true,
          aiPaused: this.aiPaused(),
          // Pausa a tempo: istante in cui il motore si riaccende da solo (0 = finché il proprietario non lo riaccende).
          aiPausedUntil: this.aiPaused() && typeof this.aiPauseUntilProvider === 'function' ? Number(this.aiPauseUntilProvider()) || 0 : 0,
          // 'boot': spento all'accensione del PC (risorse libere finché non lo accendi); 'owner': spento da Control.
          aiPauseReason: this.aiPaused() && typeof this.aiPauseReasonProvider === 'function' ? (this.aiPauseReasonProvider() === 'boot' ? 'boot' : 'owner') : '',
          // Motore spento ma già verificato: «Accendi» richiede pochi secondi (vedi ManagedOllamaRuntime.prepareAdmission).
          aiQuickStart: this.aiPaused() && typeof this.aiQuickStartProvider === 'function' ? this.aiQuickStartProvider() === true : false,
          uptimeSeconds: Math.round(process.uptime()),
          requests: this.guestCapacity(),
          choices: this.choices,
          anonymousSessions: this.guestSessions.size,
          connectedStreams: this.eventStreams.size + this.telemetryStreams.size,
          // Centro di comando: stato misurato di ricerca locale e immagini, insieme al motore AI (solo stati, niente indirizzi).
          // Ingresso pubblico: aperto o chiuso, e quante persone lo stanno usando.
          public: this.publicSwitch ? { open: this.publicOpen(), until: this.publicOpen() ? this.state.publicUntil || 0 : 0, visitors: this.visitors(), parts: this.publicParts() } : null,
          research: this.researchState(),
          images: (typeof this.imageStateProvider === 'function' && this.imageStateProvider()) || null
        },
        // Scheda di rete cablata del PC per riaccenderlo dal telefono in Wi-Fi di casa (Wake-on-LAN). Solo scope console.
        wake: (typeof this.wakeTargetProvider === 'function' && this.wakeTargetProvider()) || null,
        // Ingresso cifrato dalla rete di casa: indirizzo e impronta da riconoscere. Solo scope console.
        home: (typeof this.homeTargetProvider === 'function' && this.homeTargetProvider()) || null,
        runtime: await this.runtimeHealth(this.runtimePhase(aiReady)),
        performance: this.performanceStore?.summary?.() || null,
        // Ultimo carico alto prolungato (processore, GPU o RAM), con il processo più pesante: solo scope console.
        loadAlert: (typeof this.loadAlertProvider === 'function' && this.loadAlertProvider()) || null,
        // Profilo "PC occupato": un altro programma satura la CPU e i lavori in background aspettano. Solo scope console.
        hostBusy: (typeof this.hostBusyProvider === 'function' && this.hostBusyProvider()) || null,
        // Alimentazione del PC: spegnimento in corso o in attesa dell'AI, e ultime accensioni/spegnimenti. Solo scope console.
        power: this.powerState(),
        // Download e giochi in arrivo sul PC, e quelli appena finiti: nomi senza percorsi. Solo scope console.
        arrivals: (typeof this.arrivalProvider === 'function' && this.arrivalProvider()) || null,
        // Pulizia settimanale dei log: valori dell'ultimo giro (nessuna lettura del disco qui).
        logs: this.logMaintenance?.status?.() || null
      };
      this.telemetryCache = { expiresAt: Date.now() + 1_000, value };
      return value;
    }).finally(() => { this.telemetryProbe = null; });
    return this.telemetryProbe;
  }

  openEventStream(request, response, scope, deviceId = '') {
    response.writeHead(200, STREAM_HEADERS);
    const scopes = new Set(scope === 'remote' ? ['chat', 'console'] : [scope]);
    const stream = { response, scopes, deviceId, heartbeat: null };
    this.eventStreams.add(stream);
    this.watchDeviceStream(request, stream);
    this.writeDeviceStream(stream, `data: ${JSON.stringify({ type: 'ready', at: Date.now() })}\n\n`);
  }

  /** Un flusso per dispositivo: quello nuovo chiude il precedente. In silenzio non parte nulla, solo un battito ogni tanto. */
  openLevelStream(request, response, deviceId) {
    for (const stream of [...this.telemetryStreams]) if (stream.levels && stream.deviceId === deviceId) this.closeDeviceStream(stream);
    response.writeHead(200, STREAM_HEADERS);
    const stream = { response, deviceId, scopes: new Set(['console']), heartbeat: null, telemetry: null, levels: true };
    this.telemetryStreams.add(stream);
    this.watchDeviceStream(request, stream);
    this.writeDeviceStream(stream, ': pronto\n\n', 'console');
    void followLevels({
      read: () => this.mediaExecutor({ op: 'levels' }),
      open: () => this.canWriteDeviceStream(stream, 'console'),
      write: (batch) => this.writeDeviceStream(stream, batch ? `data: ${JSON.stringify({ type: 'levels', ...batch })}\n\n` : ': keepalive\n\n', 'console')
    });
  }

  /** `everyMs`: Control chiede dati più radi quando nessuno tocca lo schermo, per non tenere sveglia la radio. */
  openTelemetryStream(request, response, deviceId, everyMs = 1_000) {
    response.writeHead(200, STREAM_HEADERS);
    const stream = { response, deviceId, scopes: new Set(['console']), heartbeat: null, telemetry: null, inFlight: false };
    this.telemetryStreams.add(stream);
    this.watchDeviceStream(request, stream);
    const push = async () => {
      if (!this.canWriteDeviceStream(stream, 'console')) return;
      // Istantanea lenta (PC sotto carico): un battito per ogni passo tiene vivo il flusso e il rilevamento rapido.
      if (stream.inFlight) { this.writeDeviceStream(stream, ': keepalive\n\n', 'console'); return; }
      stream.inFlight = true;
      try {
        let snapshot = await this.telemetrySnapshot();
        this.writeDeviceStream(stream, `data: ${JSON.stringify({ type: 'telemetry', snapshot: seenFrom(request, snapshot) })}\n\n`, 'console');
        // Sensori al risveglio: i loro valori partono appena pronti, non al passo dopo.
        if (snapshot.activity?.waiting) {
          snapshot = await this.settledTelemetry();
          this.writeDeviceStream(stream, `data: ${JSON.stringify({ type: 'telemetry', snapshot: seenFrom(request, snapshot) })}\n\n`, 'console');
        }
      } catch (error) {
        this.logger.warn?.('Telemetria live non disponibile.', { error: error?.message || String(error) });
        // Anche senza istantanea il flusso resta vivo: Control considera spento il PC dopo pochi secondi di silenzio.
        this.writeDeviceStream(stream, ': keepalive\n\n', 'console');
      } finally { stream.inFlight = false; }
    };
    stream.telemetry = setInterval(push, Math.max(1_000, Math.min(10_000, Math.round(everyMs) || 1_000)));
    stream.telemetry.unref?.();
    void push();
  }

  status() {
    return {
      enabled: this.state.enabled,
      running: Boolean(this.server?.listening),
      publicRunning: Boolean(this.publicServer?.listening),
      publicPort: this.publicPort,
      allowLan: this.state.allowLan,
      port: this.state.port,
      localUrl: `http://127.0.0.1:${this.state.port}`,
      publicUrl: this.state.publicUrl || '',
      addresses: this.state.allowLan ? privateAddresses(this.state.port) : [],
      devices: this.state.devices.map(({ id, name, createdAt, lastSeenAt }) => ({ id, name, createdAt, lastSeenAt }))
    };
  }

  async configure({ enabled, allowLan = false, port = DEFAULT_PORT } = {}) {
    const nextPort = Number(port);
    if (!Number.isInteger(nextPort) || nextPort < 1024 || nextPort > 65535) throw new Error('Porta remota non valida.');
    return this.lifecycle(async () => {
      this.assertNotDisposed();
      await this.stopOwned({ final: false });
      this.assertNotDisposed();
      this.state.enabled = enabled === true;
      this.state.allowLan = allowLan === true;
      this.state.port = nextPort;
      this.persist();
      if (this.state.enabled) return this.startOwned();
      this.stopping = false;
      return this.status();
    });
  }

  setPublicUrl(url) {
    this.assertNotDisposed();
    this.state.publicUrl = cleanPublicUrl(url);
    this.persist();
    return this.status();
  }

  createPairingCode({ scope = 'chat' } = {}) {
    if (!this.server?.listening) throw new Error('Attiva prima la sessione remota.');
    const pairingScope = ['chat', 'console', 'remote'].includes(scope) ? scope : 'chat';
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    this.pairing = { hash: tokenHash(code), scope: pairingScope, expiresAt: Date.now() + PAIRING_TTL_MS, failures: 0 };
    const bases = [
      ...(this.state.publicUrl ? [this.state.publicUrl] : []),
      ...(this.state.allowLan ? privateAddresses(this.state.port) : [`http://127.0.0.1:${this.state.port}`])
    ];
    return {
      code,
      scope: pairingScope,
      expiresAt: this.pairing.expiresAt,
      deviceIdentity: {
        supported: pairingScope !== 'chat',
        requiredForSensitiveActions: pairingScope !== 'chat',
        enrollment: 'pairing-only',
        publicKeyFormat: 'spki-base64url',
        algorithms: [...DEVICE_IDENTITY_ALGORITHMS]
      },
      urls: bases.map((base) => `${base}/#pair=${code}&device=Telefono`)
    };
  }

  /**
   * `block`: revoca decisa altrove dal proprietario. Anche la chiave hardware viene rifiutata, altrimenti l'app si
   * riassocerebbe da sola dalla rete privata. Scollegare se stessi o ritirare un doppione non blocca nulla.
   */
  revokeDevice(id, { block = false } = {}) {
    const revoked = this.state.devices.find((device) => device.id === String(id));
    const before = this.state.devices.length;
    this.state.devices = this.state.devices.filter((device) => device.id !== String(id));
    if (before !== this.state.devices.length) {
      const keyId = revoked?.identity?.keyId;
      this.previewLogged.delete(String(id));
      this.assistant.forget(id);
      // La stessa chiave ha ancora un accesso valido: era solo una voce vecchia dello stesso dispositivo.
      if (block && keyId && !this.state.devices.some((device) => device.identity?.keyId === keyId)) {
        this.state.blockedKeys = [...this.state.blockedKeys.filter((entry) => entry.keyId !== keyId), { keyId, name: revoked.name, at: Date.now() }].slice(-50);
        this.state.knownKeys = this.state.knownKeys.filter((entry) => entry !== keyId);
      }
      for (const stream of [...this.eventStreams, ...this.telemetryStreams]) {
        if (stream.deviceId === String(id)) this.closeDeviceStream(stream);
      }
      this.cancelConsoleOperationsForDevice(String(id), 'Sessione del dispositivo revocata.');
      for (const tickets of [this.presenceTickets, this.privateActionTickets, this.adminTickets]) {
        for (const [ticketId, ticket] of tickets) {
          if (ticket.deviceId === String(id)) tickets.delete(ticketId);
        }
      }
      for (const [request, context] of this.activeDeviceRequests) {
        if (context.device.id === String(id)) {
          context.controller.abort();
          context.response.destroy();
          request.destroy();
        }
      }
      this.persist();
      this.securityEvents.append('device.revoked', { severity: 'warning', deviceId: revoked?.id, deviceName: revoked?.name });
    }
    return this.status();
  }

  start() {
    return this.lifecycle(() => this.startOwned());
  }

  async startOwned() {
    this.assertNotDisposed();
    if (!this.state.enabled || this.server?.listening) return this.status();
    this.stopping = false;
    const host = this.state.allowLan ? '0.0.0.0' : '127.0.0.1';
    try {
      this.server = http.createServer((request, response) => this.handle(request, response));
      this.server.on('connection', (socket) => {
        this.connections.add(socket);
        socket.once('close', () => this.connections.delete(socket));
      });
      this.server.requestTimeout = 300_000;
      this.server.headersTimeout = 10_000;
      await new Promise((resolve, reject) => {
        this.server.once('error', reject);
        this.server.listen(this.state.port, host, () => { this.server.off('error', reject); resolve(); });
      });
      this.assertNotDisposed();
      if (this.publicPort && this.publicPort !== this.state.port) {
        this.publicServer = http.createServer((request, response) => this.handle(request, response, { publicIngress: true }));
        this.publicServer.on('connection', (socket) => {
          this.connections.add(socket);
          this.publicConnections.add(socket);
          socket.once('close', () => { this.connections.delete(socket); this.publicConnections.delete(socket); });
        });
        this.publicServer.requestTimeout = PUBLIC_LIMITS.bodyMs;
        this.publicServer.headersTimeout = PUBLIC_LIMITS.headersMs;
        this.publicServer.maxConnections = PUBLIC_LIMITS.connections;
        await new Promise((resolve, reject) => {
          this.publicServer.once('error', reject);
          this.publicServer.listen(this.publicPort, '127.0.0.1', () => { this.publicServer.off('error', reject); resolve(); });
        });
        this.assertNotDisposed();
      }
    } catch (error) {
      await this.stopOwned({ final: this.disposed });
      throw error;
    }
    this.logger.info?.('Sessione remota NexusNXS disponibile.', { host, port: this.state.port });
    try { this.privateDoor.open(this.state.port); } catch (error) { this.logger.warn?.('Porta privata del PC non scritta.', { code: error?.code }); }
    // Le sessioni ospite scadute non restano in memoria fino al tetto: pulizia periodica, conteggi onesti.
    clearInterval(this.guestSweepTimer);
    this.guestSweepTimer = setInterval(() => this.sweepGuestSessions(), GUEST_SWEEP_INTERVAL_MS);
    this.guestSweepTimer.unref?.();
    this.watchPublicEnd();
    return this.status();
  }

  // #region Ingresso pubblico

  /** Scaduto il tempo è chiuso, anche se il timer è in ritardo o il PC dormiva. */
  publicOpen() { return !this.publicSwitch || this.state.publicOpen && !(this.state.publicUntil && Date.now() >= this.state.publicUntil); }

  /** Alla fine del tempo scelto l'ingresso si richiude da solo, anche dopo un riavvio del server. */
  watchPublicEnd() {
    clearTimeout(this.publicEndTimer);
    this.publicEndTimer = null;
    if (!this.publicSwitch || !this.state.publicOpen || !this.state.publicUntil) return;
    this.publicEndTimer = setTimeout(() => {
      if (!this.state.publicOpen) return;
      if (this.publicOpen()) { this.watchPublicEnd(); return; }
      this.setPublicOpen(false);
      this.securityEvents.append('service.public', { severity: 'low', detail: 'public-close:scaduto' });
    }, Math.max(0, this.state.publicUntil - Date.now()) + 50);
    this.publicEndTimer.unref?.();
  }

  /** Chi sta usando l'AI dall'ingresso pubblico negli ultimi minuti. */
  visitors(now = Date.now()) {
    let count = 0;
    for (const session of this.guestSessions.values()) if (!session.owner && now - (session.seenAt || 0) < VISITOR_ACTIVE_MS) count += 1;
    return count;
  }

  /** @param {boolean} open @param {{ minutes?: number, parts?: string[] | null }} [options] `minutes` 0: aperto finché non lo si chiude; `parts`: solo queste, oltre alla chat */
  setPublicOpen(open, { minutes = 0, parts = null } = {}) {
    if (!this.publicSwitch) throw Object.assign(new Error('Ingresso pubblico non gestito da questo server.'), { code: 'SERVICE_ACTION_NOT_ALLOWED' });
    this.state.publicOpen = open === true;
    if (open === true && parts) this.state.publicKept = PUBLIC_PARTS.filter((part) => !parts.includes(part));
    this.state.publicUntil = open === true && minutes > 0 ? Date.now() + minutes * 60_000 : 0;
    this.telemetryCache = { expiresAt: 0, value: null };
    this.persist();
    this.watchPublicEnd();
    if (!this.state.publicOpen) this.dismissVisitors();
    return this.state.publicOpen
      ? { status: 'public-open', message: 'La tua AI è aperta a tutti.' }
      : { status: 'public-closed', message: 'La tua AI è solo tua.' };
  }

  /** Che cosa possono usare gli altri quando è aperta. */
  publicParts() { return Object.fromEntries(PUBLIC_PARTS.map((part) => [part, !this.publicSwitch || !this.state.publicKept.includes(part)])); }

  /** @param {{ owner?: boolean } | null} guest @param {'search' | 'images'} part */
  shares(guest, part) { return guest?.owner === true || this.publicParts()[part]; }

  /** @param {'search' | 'images'} part @param {boolean} shared */
  setPublicPart(part, shared) {
    if (!this.publicSwitch) throw Object.assign(new Error('Ingresso pubblico non gestito da questo server.'), { code: 'SERVICE_ACTION_NOT_ALLOWED' });
    this.state.publicKept = PUBLIC_PARTS.filter((name) => name === part ? !shared : this.state.publicKept.includes(name));
    this.telemetryCache = { expiresAt: 0, value: null };
    this.persist();
    return { status: `${part}-${shared ? 'shared' : 'kept'}`, parts: this.publicParts() };
  }

  /** Chiudere vale subito: sessioni, attese, risposte in corso e connessioni degli altri finiscono qui. */
  dismissVisitors() {
    for (const [hash, session] of this.guestSessions) if (!session.owner) this.guestSessions.delete(hash);
    for (const queued of this.guestQueue.filter((entry) => !entry.guest.owner)) queued.onAbort();
    for (const execution of this.activeGuestExecutions.values()) if (execution.visitor) execution.controller.abort();
    for (const socket of [...this.publicConnections]) socket.destroy();
  }

  // #endregion

  /** Rimuove le sessioni ospite scadute non impegnate in una richiesta; restituisce quante ne ha tolte. */
  sweepGuestSessions(now = Date.now()) {
    let removed = 0;
    for (const [hash, session] of this.guestSessions) {
      if (session.expiresAt < now && !session.inFlight) { this.guestSessions.delete(hash); removed += 1; }
    }
    return removed;
  }

  stop() {
    if (this.stopPromise) return this.stopPromise;
    this.disposed = true;
    this.stopping = true;
    this.clearIdlePower();
    this.stopPromise = this.lifecycle(() => this.stopOwned({ final: true }));
    return this.stopPromise;
  }

  dispose() { return this.stop(); }

  async stopOwned({ final = this.disposed } = {}) {
    this.stopping = true;
    this.pairing = null;
    clearInterval(this.guestSweepTimer);
    this.guestSweepTimer = null;
    clearTimeout(this.publicEndTimer);
    try { this.privateDoor.close(); } catch { /* la chiave vale solo per questo processo */ }
    const server = this.server;
    const publicServer = this.publicServer;
    this.server = null;
    this.publicServer = null;
    // Congedo esplicito sul flusso live: Control passa subito al varco invece di aspettare i tentativi falliti.
    const bye = `data: ${JSON.stringify({ type: 'bye', at: Date.now() })}\n\n`;
    for (const stream of this.telemetryStreams) this.writeDeviceStream(stream, bye, 'console');
    for (const stream of [...this.eventStreams, ...this.telemetryStreams]) this.closeDeviceStream(stream);
    if (final) this.deviceNotifications.close();
    this.telemetryCache = { expiresAt: 0, value: null };
    this.telemetryProbe = null;
    this.runtimeHealthCache = null;
    for (const queued of this.guestQueue.splice(0)) {
      clearTimeout(queued.timer);
      queued.signal?.removeEventListener('abort', queued.onAbort);
      queued.guest.inFlight = false;
      queued.reject(Object.assign(new Error('Servizio in arresto.'), { code: 'GUEST_STOPPED' }));
    }
    for (const execution of this.activeGuestExecutions.values()) execution.controller.abort();
    for (const controller of this.activeWebImageRequests.keys()) controller.abort();
    this.activeWebImageRequests.clear();
    for (const controller of this.activeVoiceRequests) controller.abort();
    this.activeVoiceRequests.clear();
    for (const operation of this.activeConsoleOperations.values()) {
      if (!operation.settled) operation.controller.abort(Object.assign(new Error('Servizio in arresto.'), { name: 'AbortError', code: 'ACTION_CANCELLED' }));
    }
    this.activeConsoleOperations.clear();
    this.adminTickets.clear();
    this.privateActionTickets.clear();
    this.presenceTickets.clear();
    for (const guest of this.activeGuests) guest.inFlight = false;
    this.activeGuests.clear();
    for (const guest of this.guestSessions.values()) guest.inFlight = false;
    this.activeGuestRequests = 0;
    const closeServer = (instance) => new Promise((resolve) => {
      if (!instance?.listening) { instance?.closeAllConnections?.(); resolve(); return; }
      instance.close(() => resolve());
      // close() da solo attende le richieste lunghe; alla chiusura esplicita
      // dell'app nessuna risposta remota deve proseguire in background.
      instance.closeAllConnections?.();
    });
    for (const socket of [...this.connections]) socket.destroy();
    this.connections.clear();
    await Promise.all([closeServer(server), closeServer(publicServer)]);
    this.requestLedger.close();
    if (!final && !this.disposed) this.stopping = false;
  }

  json(response, status, payload) {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-DNS-Prefetch-Control': 'off',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY'
    });
    response.end(JSON.stringify(payload));
  }

  async body(request, maximumBytes = MAX_BODY_BYTES) {
    this.assertServing();
    this.assertRequestAuthorized(request);
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      this.assertServing();
      this.assertRequestAuthorized(request);
      size += chunk.length;
      if (size > maximumBytes) throw requestFailure('Richiesta troppo grande.', 'REQUEST_TOO_LARGE', 413);
      chunks.push(chunk);
    }
    this.assertServing();
    this.assertRequestAuthorized(request);
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  }

  async rawBody(request, maximumBytes = MAX_BODY_BYTES) {
    this.assertServing();
    this.assertRequestAuthorized(request);
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      this.assertServing();
      this.assertRequestAuthorized(request);
      size += chunk.length;
      if (size > maximumBytes) throw requestFailure('Richiesta troppo grande.', 'REQUEST_TOO_LARGE', 413);
      chunks.push(chunk);
    }
    this.assertServing();
    this.assertRequestAuthorized(request);
    return Buffer.concat(chunks);
  }

  assertDeviceAuthorized(device) {
    // Object membership also rejects an evicted/replaced record with the same id.
    if (!device || !this.state.devices.includes(device)) {
      throw requestFailure('Sessione del dispositivo revocata.', 'DEVICE_SESSION_REVOKED', 401);
    }
  }

  trackDeviceRequest(request, response, device) {
    const context = { device, response, scope: device.scope, keyId: device.identity?.keyId, controller: new AbortController() };
    this.deviceRequestContexts.set(request, context);
    this.activeDeviceRequests.set(request, context);
    const settled = () => {
      context.controller.abort();
      this.activeDeviceRequests.delete(request);
      request.off('aborted', settled);
      response.off('finish', settled);
      response.off('close', settled);
    };
    response.once('finish', settled);
    response.once('close', settled);
    request.once('aborted', settled);
  }

  assertRequestAuthorized(request) {
    const context = this.deviceRequestContexts.get(request);
    if (!context) return; // Pairing and guest requests have separate authority.
    this.assertDeviceAuthorized(context.device);
    if (context.scope !== context.device.scope || context.keyId !== context.device.identity?.keyId
      || this.authenticate(request) !== context.device) {
      throw requestFailure('La sessione del dispositivo non e piu valida.', 'DEVICE_SESSION_REVOKED', 401);
    }
  }

  authenticate(request) {
    const token = String(request.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return null;
    const hash = tokenHash(token);
    const now = Date.now();
    const device = this.state.devices.find((entry) => sameHash(entry.tokenHash, hash)
      || (entry.previousTokenExpiresAt > now && sameHash(entry.previousTokenHash, hash)));
    if (!device || now - (Number(device.lastSeenAt) || now) > DEVICE_IDLE_MS) return null;
    // Comandare il PC richiede sempre una chiave protetta dall'hardware: un token da solo non vale.
    if (this.requireDeviceKeys && device.scope !== 'chat' && !device.identity) return null;
    device.lastSeenAt = now;
    return device;
  }

  /** GET elenco o file; POST inizio; PUT blocco; DELETE annulla. Nel registro solo il verso, mai il nome. */
  async exchangeFile({ request, response, device, url }) {
    const id = decodeURIComponent(url.pathname.slice('/api/files/'.length));
    const record = (detail) => this.securityEvents.append('files', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail });
    if (request.method === 'GET' && !id) return this.json(response, 200, this.fileExchange.list());
    if (request.method === 'GET') {
      const file = this.fileExchange.open(id);
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream', 'Content-Length': file.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`
      });
      record('verso il telefono');
      file.stream.once('error', () => response.destroy());
      response.once('close', () => file.stream.destroy());
      return file.stream.pipe(response);
    }
    if (request.method === 'POST' && !id) {
      const body = await this.body(request, 4 * 1024);
      this.assertServing();
      this.assertRequestAuthorized(request);
      const result = await this.fileExchange.begin({ deviceId: device.id, name: body.name, size: body.size });
      record('verso il PC');
      return this.json(response, 201, result);
    }
    if (request.method === 'PUT' && id) {
      this.assertRequestAuthorized(request);
      return this.json(response, 200, await this.fileExchange.append({ deviceId: device.id, id, offset: Number(url.searchParams.get('offset')), stream: request }));
    }
    if (request.method === 'DELETE' && id) {
      this.fileExchange.cancel({ deviceId: device.id, id });
      return this.json(response, 200, { cancelled: true });
    }
    return this.json(response, 405, { error: 'Metodo non consentito.' });
  }

  rotateDeviceToken(device) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    device.previousTokenHash = device.tokenHash;
    device.previousTokenExpiresAt = now + SESSION_ROTATION_GRACE_MS;
    device.tokenHash = tokenHash(token);
    device.rotatedAt = now;
    this.persist();
    this.securityEvents.append('session.rotated', { deviceId: device.id, deviceName: device.name });
    return { token, rotatedAt: now, rotateAfter: now + SESSION_ROTATION_INTERVAL_MS };
  }

  /** Dalla rete di casa entra solo un dispositivo Console già associato, con la sua chiave protetta. */
  homeDeviceAuthorized(request) {
    const device = this.authenticate(request);
    return Boolean(device?.identity && this.hasScope(device, 'console'));
  }

  hasScope(device, required) {
    return device?.scope === required || (device?.scope === 'remote' && ['chat', 'console'].includes(required));
  }

  cancelConsoleOperation(operationId, deviceId, reason = 'Annullamento richiesto dal dispositivo.') {
    const operation = this.activeConsoleOperations.get(String(operationId || ''));
    if (!operation || operation.deviceId !== String(deviceId || '') || operation.settled) return false;
    if (!operation.cancelRequestedAt) {
      operation.cancelRequestedAt = Date.now();
      operation.controller.abort(Object.assign(new Error(reason), { name: 'AbortError', code: 'ACTION_CANCELLED' }));
      this.securityEvents.append('action.cancel.requested', {
        severity: 'warning', deviceId: operation.deviceId, deviceName: operation.deviceName, detail: operation.operationId
      });
      this.broadcast({
        type: 'console-output', operationId: operation.operationId, phase: 'cancelling', stream: 'status', text: 'Annullamento richiesto.'
      }, 'console', operation.deviceId);
    }
    return true;
  }

  cancelConsoleOperationsForDevice(deviceId, reason) {
    let cancelled = 0;
    for (const operation of this.activeConsoleOperations.values()) {
      if (operation.deviceId === String(deviceId || '') && this.cancelConsoleOperation(operation.operationId, operation.deviceId, reason)) cancelled += 1;
    }
    return cancelled;
  }

  guestSession(request) {
    const token = String(request.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return null;
    const hash = tokenHash(token);
    const session = this.guestSessions.get(hash);
    if (!session || session.expiresAt < Date.now()) { if (session) this.guestSessions.delete(hash); return null; }
    session.seenAt = Date.now();
    return session;
  }

  /**
   * Creazione, modifica o ingrandimento di un'immagine (ospiti dopo le quote, Control del proprietario senza limiti):
   * il corpo porta prompt, formato e, per modifica e 4K, l'immagine di partenza in base64 (≤ 12 MB decodificati).
   */
  async serveImageGeneration(request, response, { address, event }) {
    const body = await this.body(request, 17 * 1024 * 1024);
    const mode = ['edit', 'upscale'].includes(body.mode) ? body.mode : 'generate';
    const base = String(body.base || '').trim().slice(0, 2_000);
    const prompt = plainText(body.prompt).trim() || (mode === 'upscale' ? base : '');
    const size = String(body.size || '1024x1024');
    if (!prompt || prompt.length > 2_000) return this.json(response, 400, { error: 'Descrizione immagine non valida.', code: 'IMAGE_PROMPT_INVALID' });
    let source = null;
    if (mode !== 'generate') {
      if (!this.imageGenerationService.editable) return this.json(response, 503, { error: 'La modifica delle immagini non è disponibile.', code: 'IMAGE_EDIT_UNAVAILABLE' });
      source = typeof body.image === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(body.image) ? Buffer.from(body.image, 'base64') : null;
      if (!source?.length) return this.json(response, 400, { error: 'Immagine di partenza non valida.', code: 'IMAGE_SOURCE_INVALID' });
    }
    // Zona da modificare (solo modifica): PNG in bianco e nero alle proporzioni dell'immagine.
    let mask = null;
    if (body.mask !== undefined && body.mask !== null) {
      mask = mode === 'edit' && typeof body.mask === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(body.mask) ? Buffer.from(body.mask, 'base64') : null;
      if (!mask?.length) return this.json(response, 400, { error: 'Zona da modificare non valida.', code: 'IMAGE_SOURCE_INVALID' });
    }
    const imageController = new AbortController();
    const disconnect = () => { if (!response.writableFinished) imageController.abort(); };
    response.once('close', disconnect);
    try {
      this.imageGenerationService.wake?.();
      // Ingrandimento: stessa descrizione, nessuna riscrittura. Modifica: descrizione nuova completa.
      const refined = body.enhance === false || mode === 'upscale' ? prompt : await this.refineImagePrompt(prompt, imageController.signal, mode === 'edit' ? base : '');
      const result = await this.imageGenerationService.generate({ prompt: refined, change: mode === 'edit' ? prompt : '', size, signal: imageController.signal, mode, source, mask, strength: body.strength });
      if (imageController.signal.aborted || response.destroyed) return;
      this.assertServing();
      response.writeHead(200, {
        'Content-Type': result.mimeType,
        'Content-Length': result.image.length,
        // Prompt effettivo (solo testo descrittivo, codificato): l'interfaccia lo mostra e lo riusa per le varianti.
        ...(refined !== prompt ? { 'X-Nexus-Image-Prompt': encodeURIComponent(refined.slice(0, 1_200)) } : {}),
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY'
      });
      response.end(result.image);
      this.securityEvents.append(event, { address, detail: `Formato ${size}${mode === 'generate' ? '' : ` · ${mode}`}` });
    } catch (error) {
      if (imageController.signal.aborted || response.destroyed) return;
      this.logger.warn?.('Generazione immagine non completata.', { code: error?.code });
      const invalid = ['IMAGE_PROMPT_INVALID', 'IMAGE_SIZE_INVALID', 'IMAGE_SOURCE_INVALID', 'IMAGE_MODE_INVALID'].includes(error?.code);
      return this.json(response, invalid ? 400 : 503, {
        error: error?.code === 'IMAGE_SIZE_INVALID' ? 'Formato immagine non supportato.' : 'La generazione immagini NexusNXS non è pronta.',
        code: error?.code || 'IMAGE_PROVIDER_ERROR'
      });
    } finally {
      response.off('close', disconnect);
    }
  }

  /**
   * Migliora la descrizione con il modello rapido entro 25 s; qualunque errore, timeout o risposta vuota
   * lascia il prompt originale: la generazione non dipende mai dal riscrittore.
   */
  async refineImagePrompt(prompt, signal, base = '') {
    // Finestra immagini aperta (modello linguistico fuori dalla VRAM): ricaricarlo costerebbe più del disegno,
    // e il generatore capisce già l'italiano. Si disegna subito con la richiesta così com'è.
    if (typeof this.onImagePrompt !== 'function' || this.imageGenerationService?.holdingGpu) return base ? `${base}. ${prompt}`.slice(0, 2_000) : imageSubject(prompt);
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener?.('abort', abort, { once: true });
    const timer = setTimeout(abort, 12_000);
    timer.unref?.();
    // Senza riscrittore, la modifica unisce descrizione originale e richiesta: il generatore vede entrambe.
    const fallback = base ? `${base}. ${prompt}`.slice(0, 2_000) : imageSubject(prompt);
    try {
      const refined = String(await this.onImagePrompt({ prompt, base, signal: controller.signal }) || '').trim();
      return refined && refined.length <= 2_000 ? refined : fallback;
    } catch {
      return fallback;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', abort);
    }
  }

  guestAllowed(key, limit = GUEST_REQUEST_LIMIT, windowMs = REQUEST_WINDOW_MS) {
    return slidingWindowAllowed(this.guestBootstrapBuckets, key, { limit, windowMs });
  }

  guestDailyAllowed(guest, capability, cost, baseLimit) {
    const limit = profileSafetyLimit(guest?.accessProfile, baseLimit);
    return limit === null || this.persistentQuotas.allow(
      `${String(capability || 'request')}:${guest.installationHash}`,
      { cost, limit }
    );
  }

  pairingAllowed(address) {
    const now = Date.now();
    if (!this.failedPairings.has(address) && this.failedPairings.size >= MAX_PAIRING_BUCKETS) {
      for (const [key, values] of this.failedPairings) if (!values.some((time) => now - time < 60_000)) this.failedPairings.delete(key);
      if (this.failedPairings.size >= MAX_PAIRING_BUCKETS) return false;
    }
    const attempts = (this.failedPairings.get(address) || []).filter((time) => now - time < 60_000);
    this.failedPairings.set(address, attempts);
    return attempts.length < 5;
  }

  requestAllowed(key, limit = REQUEST_LIMIT, windowMs = REQUEST_WINDOW_MS) {
    return slidingWindowAllowed(this.requestBuckets, key, { limit, windowMs });
  }

  hasTrustedOrigin(request) {
    const origin = String(request.headers.origin || '');
    if (!origin) return true;
    try {
      const parsed = new URL(origin);
      return ['http:', 'https:'].includes(parsed.protocol) && parsed.host === String(request.headers.host || '');
    } catch { return false; }
  }

  /** Ingresso pubblico chiuso. Chi aveva una sessione la rinnova, e solo allora scopre che non può: 401, poi 403. */
  refuseVisitor(request, response, pathname) {
    request.resume();
    if (/^\/api\/guest\/(?!bootstrap$)/.test(pathname)) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
    if (pathname === '/api/guest/bootstrap') {
      // Un estraneo può bussare quanto vuole: nel registro resta al più una riga all'ora per indirizzo.
      const address = requestAddress(request, { trustedCloudflare: this.trustPublicCloudflare });
      if (this.guestAllowed(`closed:${address}`, 1, 3_600_000) && this.guestAllowed('closed:all', 12, 3_600_000)) this.securityEvents.append('guest.access.closed', { address });
    }
    return this.json(response, 403, { error: 'Questa AI è privata.', code: 'OWNER_ONLY' });
  }

  async handle(request, response, { publicIngress = false } = {}) {
    try {
      if (this.disposed || this.stopping) return this.json(response, 503, { error: 'Servizio in arresto.' });
      const url = new URL(request.url, 'http://nexus.local');
      const isReadRequest = request.method === 'GET' || request.method === 'HEAD';
      const isHeadRequest = request.method === 'HEAD';
      if (!this.hasTrustedOrigin(request)) return this.json(response, 403, { error: 'Origine della richiesta non autorizzata.' });
      if (publicIngress) {
        const route = publicRoute(request.method, url.pathname);
        if (!route) { request.resume(); return this.json(response, 404, { error: 'Risorsa non disponibile.' }); }
        if (route === 'chat') {
          if (!this.publicOpen()) return this.refuseVisitor(request, response, url.pathname);
          if (!this.crowd.enter(requestAddress(request, { trustedCloudflare: this.trustPublicCloudflare }), response)) { request.resume(); return this.json(response, 429, { error: 'Troppe richieste insieme. Riprova tra poco.' }); }
        }
      } else if (this.publicServer && !privateHost(request.headers.host)) {
        request.resume();
        return this.json(response, 421, { error: 'Risorsa non disponibile.' });
      }
      // Un accesso vale solo dall'ingresso in cui è nato: quello del proprietario non apre nulla da fuori, e viceversa.
      if (this.publicSwitch && url.pathname.startsWith('/api/guest/') && this.guestSession(request)?.owner === publicIngress) {
        request.resume();
        return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
      }
      if (request.method === 'POST' && url.pathname === CSP_REPORT_PATH) {
        // Endpoint pubblico per browser sconosciuti: limiti per indirizzo e globali, corpo piccolo, risposta sempre 204.
        const address = requestAddress(request, { trustedCloudflare: publicIngress && this.trustPublicCloudflare });
        let reports = [];
        if (this.guestAllowed(`csp:${address}`, 12, REQUEST_WINDOW_MS) && this.guestAllowed('csp:all', 120, REQUEST_WINDOW_MS)) {
          try { reports = parseCspReports(await this.rawBody(request, MAX_REPORT_BYTES)); } catch { reports = []; }
        } else request.resume();
        for (const report of reports) {
          this.cspViolations += 1;
          this.securityEvents.append('csp.violation', { severity: 'info', address, detail: cspReportDetail(report) });
        }
        response.writeHead(204, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        response.end();
        return;
      }
      if (request.method === 'GET' && url.pathname === '/.well-known/assetlinks.json') {
        const fingerprints = ['C1:C2:C1:BD:C3:22:BD:BF:B2:B7:32:6F:BF:F6:4F:4E:5F:EB:E8:7D:3D:CA:1B:F8:0B:3E:88:66:E2:D2:78:C2'];
        return this.json(response, 200, [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'local.nexus.console', sha256_cert_fingerprints: fingerprints } }]);
      }
      if (request.method === 'GET' && url.pathname === '/favicon.svg') {
        response.writeHead(308, {
          Location: '/nexus-icon.png',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff'
        });
        response.end();
        return;
      }
      if (request.method === 'GET' && ['/nexus-icon.png', '/nexus-icon-full.png', '/favicon.ico'].includes(url.pathname)) {
        const icon = url.pathname === '/nexus-icon-full.png' ? PUBLIC_BRAND_FULL_PNG : PUBLIC_BRAND_ICON_PNG;
        response.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': icon.length,
          'Cache-Control': 'public, max-age=604800, immutable',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-Content-Type-Options': 'nosniff'
        });
        response.end(icon);
        return;
      }
      if (publicIngress && request.method === 'GET' && url.pathname === '/manifest.webmanifest') {
        response.writeHead(200, {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Content-Length': Buffer.byteLength(PUBLIC_AI_MANIFEST),
          'Cache-Control': 'public, max-age=3600',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-Content-Type-Options': 'nosniff'
        });
        response.end(PUBLIC_AI_MANIFEST);
        return;
      }
      if (publicIngress && request.method === 'GET' && url.pathname === '/service-worker.js') {
        response.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Content-Length': Buffer.byteLength(PUBLIC_AI_SERVICE_WORKER),
          'Cache-Control': 'no-cache',
          'Service-Worker-Allowed': '/',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-Content-Type-Options': 'nosniff'
        });
        response.end(PUBLIC_AI_SERVICE_WORKER);
        return;
      }
      // App unica su entrambi gli ingressi: pubblico (ospiti) e privato (dispositivi associati al PC).
      if (servePublicWebApp(request, response, url)) return;
      if (isReadRequest && (url.pathname === '/' || url.pathname === '/index.html')) {
        const nonce = crypto.randomBytes(18).toString('base64');
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': webAppCsp(nonce),
          'Reporting-Endpoints': `csp="${CSP_REPORT_PATH}"`,
          'Cross-Origin-Opener-Policy': 'same-origin',
          // Microfono solo sull'ingresso pubblico (voce live) e solo dopo il permesso del browser.
          'Permissions-Policy': `camera=(), microphone=${publicIngress ? '(self)' : '()'}, geolocation=(), payment=(), usb=()`,
          'Referrer-Policy': 'no-referrer',
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY'
        });
        // L'ingresso privato lo dichiara alla pagina: l'app passa in modalità associata.
        const page = publicIngress ? PUBLIC_AI_HTML : PUBLIC_AI_HTML.replace('<head>', '<head><meta name="nxs-ingress" content="private">');
        response.end(isHeadRequest ? undefined : withNonce(page, nonce));
        return;
      }
      if (isReadRequest && url.pathname === '/console') {
        const nonce = crypto.randomBytes(18).toString('base64');
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; worker-src 'self'; style-src 'nonce-${nonce}'; style-src-attr 'none'; font-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-src https://nexusnxs.com/sandbox/; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`,
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          'Referrer-Policy': 'no-referrer',
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-DNS-Prefetch-Control': 'off',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY'
        });
        response.end(isHeadRequest ? undefined : CONSOLE_STREAM_HTML
          .replace(/<style>/g, `<style nonce="${nonce}">`)
          .replace(/<script>/g, `<script nonce="${nonce}">`));
        return;
      }
      if (isReadRequest && url.pathname === '/livez') return this.json(response, 200, { status: 'alive' });
      if (isReadRequest && url.pathname === '/readyz') {
        const ready = await this.isReady();
        // "warming": il server si sta preparando o riparando da solo; il watchdog lo attende invece di riavviarlo.
        const status = ready ? 'ready' : this.stopping ? 'not_ready' : this.runtimePhase(false);
        return this.json(response, ready ? 200 : 503, { status });
      }
      // Endpoint storico mantenuto per Android e client desktop non ancora
      // aggiornati. Esprime soltanto liveness; i client nuovi usano /readyz.
      if (isReadRequest && url.pathname === '/healthz') return this.json(response, 200, { status: 'ok' });
      if (request.method === 'GET' && url.pathname === '/internal/observability') {
        if (!isLoopbackRequest(request)) return this.json(response, 404, { error: 'Risorsa non disponibile.' });
        const telemetry = await this.telemetrySnapshot();
        const security = this.securityEvents.summary({ devices: this.state.devices });
        const accesses = security.events
          .filter((event) => event.address)
          .slice(0, 24)
          .map((event) => ({
            at: event.at,
            event: event.type,
            severity: event.severity,
            client: pseudonymousAccessId(event.address, this.observabilitySecret)
          }));
        // Salute del runtime AI: fase attuale, recuperi recenti e VRAM. Un errore del fornitore non rompe l'endpoint.
        const runtime = await this.runtimeHealth(this.runtimePhase(telemetry.nexusService?.aiReady === true), { fresh: true });
        return this.json(response, 200, {
          runtime,
          generatedAt: Date.now(),
          requests: this.guestCapacity(),
          performance: telemetry.performance,
          system: {
            cpuPercent: telemetry.cpu?.percent ?? 0,
            memoryPercent: telemetry.memory?.percent ?? 0,
            gpuPercent: telemetry.activity?.gpuPercent ?? telemetry.gpuPercent ?? 0
          },
          security: {
            status: security.status,
            integrity: security.integrity,
            counts: security.counts,
            accesses
          }
        });
      }
      if (request.method === 'GET' && url.pathname === '/api/status') {
        return this.json(response, 200, publicIngress
          ? { product: 'NexusNXS', anonymousAvailable: this.publicOpen(), imageGeneration: Boolean(this.imageGenerationService?.available) && this.shares(null, 'images') }
          : { product: 'NexusNXS', anonymousAvailable: this.publicOpen(), pairingOptional: true, imageGeneration: Boolean(this.imageGenerationService?.available) });
      }
      if (publicIngress && request.method === 'GET' && url.pathname === '/api/capabilities') {
        return this.json(response, 200, this.capabilityManifest({ publicIngress, visitor: true }));
      }
      if (request.method === 'GET' && url.pathname === '/api/models') {
        const models = this.modelProvider ? await this.modelProvider() : [];
        return this.json(response, 200, { models: [...publicModelEntries(models).map((entry) => entry.public), ...(!publicIngress && this.guestSession(request)?.owner ? ownerModelEntry(models) : [])] });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/bootstrap') {
        const address = requestAddress(request, { trustedCloudflare: publicIngress && this.trustPublicCloudflare });
        const body = await this.body(request);
        const installationId = String(body.installationId || '');
        if (!/^[a-f0-9-]{20,80}$/i.test(installationId)) return this.json(response, 400, { error: 'Installazione non valida.' });
        // Dal suo PC il proprietario entra sempre.
        const owner = !publicIngress && this.privateDoor.admits(request);
        // Un visitatore nasce solo dall'ingresso pubblico, e solo quando l'AI è aperta.
        if (!owner && (!this.publicOpen() || this.publicSwitch && !publicIngress)) return this.json(response, 403, { error: 'Questa AI è privata.', code: 'OWNER_ONLY' });
        if (!owner && !this.persistentQuotas.allow(`bootstrap:${address}`, { limit: 80 })) {
          this.securityEvents.append('guest.bootstrap.blocked', { severity: 'warning', address, detail: 'Quota giornaliera superata' });
          return this.json(response, 429, { error: 'Limite giornaliero raggiunto. Riprova più tardi.' });
        }
        if (!this.guestAllowed(`bootstrap:${address}`, 20, GUEST_BOOTSTRAP_WINDOW_MS)) {
          this.securityEvents.append('guest.bootstrap.blocked', { severity: 'warning', address, detail: 'Limite orario superato' });
          return this.json(response, 429, { error: 'Attendi prima di creare una nuova sessione.' });
        }
        const token = crypto.randomBytes(32).toString('base64url');
        const accessProfile = owner ? ownerProfile() : resolveAccessProfile({
          installationId,
          secret: process.env.NEXUS_ACCESS_PROFILE_SECRET,
          bindings: process.env.NEXUS_ACCESS_PROFILE_BINDINGS
        });
        const session = { id: crypto.randomUUID(), installationHash: tokenHash(installationId), accessProfile, owner, seenAt: Date.now(), expiresAt: Date.now() + GUEST_TOKEN_TTL_MS, extractionWarnings: 0 };
        if (this.guestSessions.size >= MAX_GUEST_SESSIONS) {
          for (const [hash, candidate] of this.guestSessions) if (candidate.expiresAt < Date.now()) this.guestSessions.delete(hash);
        }
        if (this.guestSessions.size >= MAX_GUEST_SESSIONS) {
          this.securityEvents.append('guest.bootstrap.blocked', { severity: 'warning', address, detail: 'Capacità sessioni raggiunta' });
          return this.json(response, 429, { error: 'Capacità temporaneamente raggiunta. Riprova più tardi.' });
        }
        this.guestSessions.set(tokenHash(token), session);
        this.securityEvents.append('guest.session.created', { address });
        return this.json(response, 201, {
          token,
          expiresAt: session.expiresAt,
          mode: 'public-beta',
          capabilities: this.capabilityManifest({ publicIngress: true, visitor: !owner })
        });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/messages') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.onMessage) return this.json(response, 503, { error: 'Il motore conversazionale non è pronto.' });
        if (!await this.isReady()) return this.json(response, 503, { error: this.notReadyMessage('Il servizio AI si sta preparando.'), status: this.runtimePhase(false) });
        const body = await this.body(request);
        try {
          const prepared = this.prepareGuestExecution(guest, body);
          if (prepared.state === 'complete') return this.json(response, 200, prepared.entry.result);
          if (prepared.state === 'interrupted') return this.json(response, 409, { error: 'La risposta precedente è stata interrotta dopo l’inizio. Avvia un nuovo messaggio per continuare.', cursor: prepared.entry.content.length });
          const detach = this.subscribeGuestExecution(prepared.execution, response);
          let result;
          try { result = await prepared.execution.promise; }
          finally { detach(); }
          return this.json(response, 200, result);
        } catch (error) { return this.guestError(response, error); }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/agent/step') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.onAgentStep) return this.json(response, 503, { error: 'L’agente non è disponibile.' });
        if (!await this.isReady()) return this.json(response, 503, { error: this.notReadyMessage('Il servizio AI si sta preparando.'), status: this.runtimePhase(false) });
        const body = await this.body(request, MAX_AGENT_STEP_BYTES);
        const controller = new AbortController();
        const abort = () => { if (!response.writableEnded) controller.abort(); };
        response.once('close', abort);
        let release;
        try {
          return this.json(response, 200, await this.measureStage('guest.agent-step', { component: 'gateway', operation: 'agent-step', tier: body.mode === 'deep' ? 'deep' : 'fast' }, async () => {
            this.assertGuestAgentStep(guest, body);
            release = await this.acquireGuestSlot(guest, () => {}, controller.signal, FAST_QUEUE_PRIORITY);
            return this.onAgentStep({
              messages: body.messages, tools: body.tools, applications: Array.isArray(body.applications) ? body.applications : [], mode: body.mode === 'deep' ? 'deep' : 'fast',
              conversationPreferences: normalizeConversationPreferences(body.conversationPreferences), signal: controller.signal
            });
          }));
        } catch (error) {
          if (!guestSafeError(error) && !controller.signal.aborted) this.logger?.warn?.('Passo dell’agente non completato.', { code: String(error?.code || ''), error });
          return this.guestError(response, error);
        } finally { response.off('close', abort); release?.(); }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/voice/transcribe') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        const speechLanguage = String(request.headers['x-nexus-speech-language'] || 'auto');
        if (!/^(?:auto|[a-z]{2}(?:-[A-Z]{2})?)$/.test(speechLanguage)) return this.json(response, 400, { error: 'Lingua vocale non valida.', code: 'VOICE_LANGUAGE_INVALID' });
        if (!this.voiceInputAvailable()) return this.json(response, 503, { error: 'Il riconoscimento vocale NexusNXS non è pronto.', code: 'VOICE_BACKEND_UNAVAILABLE' });
        const contentType = String(request.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
        if (contentType !== 'audio/wav') return this.json(response, 415, { error: 'Formato audio non supportato.', code: 'VOICE_FORMAT_UNSUPPORTED' });
        const address = requestAddress(request, { trustedCloudflare: publicIngress && this.trustPublicCloudflare });
        const voiceAllowed = this.guestAllowed(`voice-input:${guest.id}`, 8, REQUEST_WINDOW_MS)
          && this.guestDailyAllowed(guest, 'voice-input', 2, 120)
          && this.persistentQuotas.allow(`voice-input-ip:${address}`, { cost: 2, limit: 240 });
        if (!voiceAllowed) {
          this.securityEvents.append('guest.voice-input.blocked', { severity: 'warning', address, detail: 'Quota trascrizione superata' });
          return this.json(response, 429, { error: 'Limite voce raggiunto. Riprova più tardi.' });
        }
        const audio = await this.rawBody(request, MAX_PRIVATE_VOICE_BYTES);
        this.assertRequestAuthorized(request);
        privateVoiceWaveInfo(audio);
        const controller = new AbortController();
        const cancel = () => { if (!response.writableEnded) controller.abort(); };
        response.once('close', cancel);
        this.activeVoiceRequests.add(controller);
        try {
          if (response.destroyed || this.stopping || this.disposed) { controller.abort(); return; }
          const result = await this.voiceTranscriber({ audio, language: speechLanguage, timeoutSeconds: 55, owner: guest.id, signal: controller.signal });
          if (controller.signal.aborted || response.destroyed || this.stopping || this.disposed) return;
          this.assertServing();
          const text = String(result?.text || '').trim().slice(0, 4_000);
          if (!text) return this.json(response, 422, { error: 'Nessuna frase riconosciuta.', code: 'VOICE_NO_SPEECH' });
          return this.json(response, 200, {
            text,
            language: String(result?.language || 'und').slice(0, 16),
            confidence: typeof result?.confidence === 'number' && Number.isFinite(result.confidence) ? Math.max(0, Math.min(1, result.confidence)) : null
          });
        } catch (error) {
          if (controller.signal.aborted || response.destroyed) return;
          if (error?.code === 'VOICE_NO_SPEECH') return this.json(response, 422, { error: 'Nessuna frase riconosciuta.', code: error.code });
          if (error?.code === 'VOICE_BUSY') return this.json(response, 409, { error: 'Il riconoscimento vocale è già in uso.', code: error.code });
          if (error?.code === 'VOICE_BACKEND_UNAVAILABLE') return this.json(response, 503, { error: 'Il riconoscimento vocale NexusNXS non è pronto.', code: error.code });
          throw error;
        } finally {
          response.off('close', cancel);
          this.activeVoiceRequests.delete(controller);
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/voice/synthesize') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.voiceOutputAvailable()) return this.json(response, 503, { error: 'La voce NexusNXS non è disponibile.' });
        const body = await this.body(request);
        const text = plainText(body.text).trim();
        if (!text || text.length > MAX_SPEECH_TEXT) return this.json(response, 400, { error: 'Testo vocale mancante o troppo lungo.', code: 'VOICE_TEXT_INVALID' });
        const voiceCost = 2 * Math.ceil(text.length / 520);
        const address = requestAddress(request, { trustedCloudflare: publicIngress && this.trustPublicCloudflare });
        const voiceAllowed = this.guestAllowed(`voice:${guest.id}`, 8, REQUEST_WINDOW_MS)
          && this.guestDailyAllowed(guest, 'voice', voiceCost, 120)
          && this.persistentQuotas.allow(`voice-ip:${address}`, { cost: voiceCost, limit: 240 });
        if (!voiceAllowed) {
          this.securityEvents.append('guest.voice.blocked', { severity: 'warning', address, detail: 'Quota voce superata' });
          return this.json(response, 429, { error: 'Limite voce raggiunto. Riprova più tardi.' });
        }
        const language = /^[a-z]{2}(?:-[A-Z]{2})?$/.test(String(body.language || '')) ? String(body.language) : 'it';
        const controller = new AbortController();
        const streaming = String(request.headers.accept || '').split(',').map(value => value.trim()).includes('application/x-ndjson');
        let streamBytes = 0, segmentCount = 0;
        const frame = async value => {
          if (controller.signal.aborted || response.destroyed) throw new Error('Voce annullata.');
          if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'none'" });
          if (!response.write(JSON.stringify(value) + '\n')) await new Promise((resolve, reject) => {
            const cleanup = () => { clearTimeout(timer); response.off('drain', ready); response.off('close', closed); controller.signal.removeEventListener('abort', closed); };
            const ready = () => { cleanup(); resolve(); };
            const closed = () => { cleanup(); reject(new Error('Voce annullata.')); };
            const timer = setTimeout(() => { cleanup(); controller.abort(); response.destroy(); reject(new Error('Client vocale troppo lento.')); }, 15000);
            response.once('drain', ready); response.once('close', closed); controller.signal.addEventListener('abort', closed, { once: true });
            if (response.destroyed || controller.signal.aborted) closed();
          });
        };
        const onChunk = async (result, index) => {
          const audio = Buffer.from(result?.audio || []); streamBytes += audio.length;
          if (index !== segmentCount || index >= 32 || !audio.length || audio.length > 3 * 1024 * 1024 - 1024
            || streamBytes > MAX_SPEECH_AUDIO || result?.mimeType !== 'audio/wav') throw new Error('Segmento vocale non valido.');
          await frame({ type: 'audio', index, mimeType: 'audio/wav', audio: audio.toString('base64') }); ++segmentCount;
        };
        const disconnect = () => { if (!response.writableEnded) controller.abort(); };
        response.once('close', disconnect);
        this.activeVoiceRequests.add(controller);
        try {
          if (response.destroyed || this.stopping || this.disposed) { controller.abort(); return; }
          const delivery = ['neutral', 'warm', 'calm', 'serious', 'energetic'].includes(body.delivery) ? body.delivery : 'warm';
          const result = await this.voiceSynthesizer({ text, language, delivery, gender: body.gender === 'female' ? 'female' : 'male', owner: guest.id, signal: controller.signal,
            ...(streaming ? { onChunk } : {}) });
          if (controller.signal.aborted || response.destroyed || this.stopping || this.disposed) return;
          if (streaming) {
            if (!segmentCount) await onChunk(result, 0);
            await frame({ type: 'done', segments: segmentCount }); response.end(); return;
          }
          const audio = Buffer.from(result?.audio || []);
          if (!audio.length || audio.length > 16 * 1024 * 1024) throw new Error('Audio non valido.');
          response.writeHead(200, {
            'Content-Type': String(result?.mimeType || 'audio/wav'),
            'Content-Length': audio.length,
            'Cache-Control': 'no-store',
            'Content-Security-Policy': "default-src 'none'",
            'Cross-Origin-Resource-Policy': 'same-origin',
            'X-Content-Type-Options': 'nosniff'
          });
          response.end(audio);
          return;
        } catch (error) {
          if (controller.signal.aborted || response.destroyed) return;
          if (response.headersSent) { response.end(JSON.stringify({ type: 'error', code: 'VOICE_SYNTHESIS_FAILED' }) + '\n'); return; }
          if (error?.code === 'VOICE_BUSY') return this.json(response, 429, { error: 'Voce occupata. Riprova tra poco.' });
          return this.json(response, 503, { error: 'La voce NexusNXS non è pronta.' });
        } finally {
          response.removeListener('close', disconnect);
          this.activeVoiceRequests.delete(controller);
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/images/search') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.webImageSearch || !this.shares(guest, 'search')) return this.json(response, 503, { error: 'Ricerca immagini non disponibile.' });
        if (this.activeWebImageRequests.size >= 8) return this.json(response, 429, { error: 'Ricerca immagini occupata. Riprova tra poco.' });
        const body = await this.body(request), query = String(body.query || '').trim();
        if (!query || query.length > 160 || PRIVATE_LITERAL_PATTERN.test(query)) return this.json(response, 400, { error: 'Soggetto pubblico non valido.' });
        const address = requestAddress(request, { trustedCloudflare: publicIngress && this.trustPublicCloudflare });
        if (!this.guestAllowed(`web-image:${guest.id}`, 8, REQUEST_WINDOW_MS)
          || !this.guestDailyAllowed(guest, 'web-image', 1, 30)
          || !this.persistentQuotas.allow(`web-image-ip:${address}`, { cost: 1, limit: 120 })) return this.json(response, 429, { error: 'Limite ricerca immagini raggiunto.' });
        const controller = new AbortController();
        const disconnect = () => { if (!response.writableFinished) controller.abort(); };
        response.once('close', disconnect); this.activeWebImageRequests.set(controller, guest.installationHash);
        try {
          const result = await this.webImageSearch(query, { signal: controller.signal, limit: 3 });
          if (controller.signal.aborted || response.destroyed) return;
          this.assertServing();
          return this.json(response, 200, result);
        } catch {
          if (controller.signal.aborted || response.destroyed) return;
          return this.json(response, 503, { error: 'Ricerca immagini temporaneamente non disponibile.' });
        } finally { response.off('close', disconnect); this.activeWebImageRequests.delete(controller); }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/images/warm') {
        // Preriscaldamento mentre l'utente scrive una richiesta di immagine: nessun contenuto, nessun risultato.
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.imageGenerationService?.available || !this.shares(guest, 'images') || typeof this.imageGenerationService.warm !== 'function') return this.json(response, 202, { warming: false });
        if (!this.guestAllowed(`image-warm:${guest.id}`, 2, REQUEST_WINDOW_MS)) return this.json(response, 202, { warming: false });
        return this.json(response, 202, { warming: this.imageGenerationService.warm() });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/images/generate') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.imageGenerationService?.available || !this.shares(guest, 'images')) return this.json(response, 503, { error: 'La generazione immagini NexusNXS non è disponibile.', code: 'IMAGE_BACKEND_UNAVAILABLE' });
        const address = requestAddress(request, { trustedCloudflare: publicIngress && this.trustPublicCloudflare });
        const allowed = this.guestAllowed(`image:${guest.id}`, 4, REQUEST_WINDOW_MS)
          && this.guestDailyAllowed(guest, 'image', 10, 40)
          && this.persistentQuotas.allow(`image-ip:${address}`, { cost: 10, limit: 120 });
        if (!allowed) {
          this.securityEvents.append('guest.image.blocked', { severity: 'warning', address, detail: 'Quota immagini superata' });
          return this.json(response, 429, { error: 'Limite immagini raggiunto. Riprova più tardi.' });
        }
        return this.serveImageGeneration(request, response, { address, event: 'guest.image.generated' });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/messages/cancel') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        const body = await this.body(request);
        const clientMessageId = String(body.clientMessageId || '');
        if (!/^[a-f0-9-]{20,80}$/i.test(clientMessageId)) {
          return this.json(response, 400, { error: 'Identificativo messaggio non valido.' });
        }
        const key = crypto.createHash('sha256').update(`${guest.installationHash}:${clientMessageId}`).digest('hex');
        const execution = this.activeGuestExecutions.get(key);
        if (execution && !execution.settled) execution.controller.abort();
        return this.json(response, 200, { cancelled: Boolean(execution && !execution.settled) });
      }
      if (request.method === 'DELETE' && url.pathname === '/api/guest/memory') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        for (const [controller, owner] of this.activeWebImageRequests) {
          if (owner === guest.installationHash) controller.abort();
        }
        for (const execution of this.activeGuestExecutions.values()) {
          if (execution.owner === guest.installationHash) execution.controller.abort();
        }
        this.requestLedger.forgetOwner(guest.installationHash);
        return this.json(response, 200, { cleared: true });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/messages/stream') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.onMessage) return this.json(response, 503, { error: 'Il motore conversazionale non è pronto.' });
        if (!await this.isReady()) return this.json(response, 503, { error: this.notReadyMessage('Il servizio AI si sta preparando.'), status: this.runtimePhase(false) });
        const body = await this.body(request);
        let prepared;
        try { prepared = this.prepareGuestExecution(guest, body); }
        catch (error) { return this.guestError(response, error); }
        const cursor = Math.max(0, Number(body.cursor) || 0);
        response.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
          'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin',
          'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY'
        });
        const send = (event) => { if (!response.destroyed) response.write(`${JSON.stringify(event)}\n`); };
        const replay = this.requestLedger.replay(prepared.descriptor.key, cursor);
        if (replay.token) send({ type: 'token', token: replay.token, cursor: replay.cursor, replay: true });
        if (prepared.state === 'complete') {
          send({ type: 'complete', ...prepared.entry.result, cursor: replay.cursor });
          response.end(); return;
        }
        if (prepared.state === 'interrupted') {
          send({ type: 'error', error: 'La risposta è stata interrotta dopo l’inizio.', cursor: replay.cursor, resumable: false });
          response.end(); return;
        }
        let lastCursor = replay.cursor;
        let terminal = false;
        const listener = (event) => {
          if (event.type === 'token') {
            const start = Math.max(0, Number(event.cursor || 0) - String(event.token || '').length);
            if (Number(event.cursor || 0) <= lastCursor) return;
            const token = String(event.token || '').slice(Math.max(0, lastCursor - start));
            lastCursor = Number(event.cursor || lastCursor);
            if (token) send({ ...event, token });
            return;
          }
          if (event.type === 'complete' || event.type === 'error') terminal = true;
          send(event);
        };
        const detach = this.subscribeGuestExecution(prepared.execution, response, listener);
        // Alcuni reverse proxy chiudono gli stream durante ragionamenti lunghi
        // senza token visibili. Un frame neutro mantiene vivo il trasporto e
        // non espone modello, prompt, percorsi o telemetria della workstation.
        const heartbeat = setInterval(() => send({ type: 'heartbeat' }), this.streamHeartbeatMs);
        heartbeat.unref?.();
        try {
          const result = await prepared.execution.promise;
          if (!terminal) send({ type: 'complete', ...result, cursor: result.message.length });
        } catch (error) {
          if (!terminal && !response.destroyed) send({ type: 'error', error: guestSafeError(error) ? error.message : 'La risposta non è stata completata.', cursor: lastCursor, resumable: false });
        } finally { clearInterval(heartbeat); detach(); if (!response.destroyed) response.end(); }
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/guest/activity') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        return this.json(response, 200, guest.activity || { text: '', phase: 'idle', updatedAt: 0 });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/rating') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione scaduta.' });
        const body = await this.body(request);
        if (![1, 0, -1].includes(body.rating) || typeof body.clientMessageId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(body.clientMessageId)) return this.json(response, 400, { error: 'Valutazione non valida.' });
        if (!this.persistentQuotas.allow(`rating:${guest.installationHash}`, { limit: 120 })) return this.json(response, 429, { error: 'Riprova più tardi.' });
        const key = crypto.createHash('sha256').update(`${guest.installationHash}:${body.clientMessageId}`).digest('hex');
        if (!this.requestLedger.rate(key, body.rating)) return this.json(response, 404, { error: 'Risposta non più disponibile per la valutazione.' });
        return this.json(response, 200, { status: 'received', rating: body.rating });
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/search/embed') {
        // Ricerca per significato nella cronologia del browser: i testi arrivano solo per calcolare i vettori,
        // non vengono salvati né registrati; la cronologia resta sul dispositivo.
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.textEmbedder) return this.json(response, 503, { error: 'Ricerca per significato non disponibile.' });
        const body = await this.body(request, 64 * 1024);
        const texts = Array.isArray(body.texts) ? body.texts : [];
        if (texts.length < 1 || texts.length > 16 || texts.some((text) => typeof text !== 'string' || !text.trim() || text.length > 2_000)) {
          return this.json(response, 400, { error: 'Testi non validi.' });
        }
        if (!this.guestAllowed(`embed:${guest.id}`, 40, REQUEST_WINDOW_MS)
          || !this.persistentQuotas.allow(`embed:${guest.installationHash}`, { cost: 1, limit: 600 })) return this.json(response, 429, { error: 'Ricerca per significato in pausa: riprova tra poco.' });
        if (this.activeEmbeddings >= 2) return this.json(response, 429, { error: 'Ricerca occupata: riprova tra poco.' });
        const controller = new AbortController();
        const disconnect = () => { if (!response.writableFinished) controller.abort(); };
        response.once('close', disconnect);
        this.activeEmbeddings += 1;
        try {
          const result = await this.textEmbedder(texts, { signal: controller.signal });
          if (controller.signal.aborted || response.destroyed) return;
          const vectors = Array.isArray(result?.vectors) && result.vectors.length === texts.length ? result.vectors : [];
          return this.json(response, 200, { vectors, near: Number(result?.near) || undefined });
        } catch {
          if (controller.signal.aborted || response.destroyed) return;
          return this.json(response, 200, { vectors: [] });
        } finally { response.off('close', disconnect); this.activeEmbeddings -= 1; }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/translate') {
        // Documenti tradotti: il file resta sul dispositivo, qui passano solo i suoi brani. Nessuna copia, nessun registro.
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.onTranslate) return this.json(response, 503, { error: 'Traduzione non disponibile.' });
        if (!await this.isReady()) return this.json(response, 503, { error: this.notReadyMessage('Il servizio AI si sta preparando.'), status: this.runtimePhase(false) });
        let texts;
        try { texts = translationRequest(await this.body(request, 96 * 1024)); }
        catch (error) { return this.json(response, Number(error?.status) || 400, { error: error?.code === 'TRANSLATION_INVALID' ? error.message : 'Testi da tradurre non validi.' }); }
        if (!this.guestAllowed(`translate:${guest.id}`, TRANSLATION_LIMIT)) return this.json(response, 429, { error: 'Troppe richieste. Attendi qualche secondo.', wait: true });
        if (!this.guestDailyAllowed(guest, 'translate', 1, 400)) return this.json(response, 429, { error: 'Limite giornaliero raggiunto. Riprova domani.' });
        const controller = new AbortController();
        const abort = () => { if (!response.writableEnded) controller.abort(); };
        response.once('close', abort);
        let release;
        try {
          return this.json(response, 200, await this.measureStage('guest.translate', { component: 'gateway', operation: 'translate', tier: 'fast' }, async () => {
            // Chi sta chattando passa prima: un documento lungo non rallenta le risposte.
            release = await this.acquireGuestSlot(guest, () => {}, controller.signal, DEEP_QUEUE_PRIORITY);
            this.assertServing();
            return { texts: await this.onTranslate({ ...texts, signal: controller.signal }) };
          }));
        } catch (error) {
          if (error?.code === 'TRANSLATION_INCOMPLETE') return this.json(response, 422, { error: error.message });
          if (!guestSafeError(error) && !controller.signal.aborted) this.logger?.warn?.('Traduzione non completata.', { code: String(error?.code || ''), error });
          return this.guestError(response, error);
        } finally { response.off('close', abort); release?.(); }
      }
      if (request.method === 'POST' && url.pathname === '/api/guest/feedback') {
        const guest = this.guestSession(request);
        if (!guest) return this.json(response, 401, { error: 'Sessione anonima scaduta.' });
        if (!this.communityFeedbackStore) return this.json(response, 503, { error: 'Raccolta contributi non disponibile.' });
        if (!this.persistentQuotas.allow(`feedback:${guest.installationHash}`, { cost: 8, limit: 40 })) return this.json(response, 429, { error: 'Limite contributi raggiunto.' });
        const body = await this.body(request);
        if (body.consent !== true) return this.json(response, 400, { error: 'Consenso esplicito richiesto.' });
        const prompt = plainText(body.prompt).trim().slice(0, 12_000);
        const answer = String(body.response || '').trim().slice(0, 20_000);
        if (!prompt || !answer) return this.json(response, 400, { error: 'Contributo incompleto.' });
        try {
          const saved = this.communityFeedbackStore.append({
            requestId: String(body.requestId || crypto.randomUUID()).slice(0, 128), prompt, response: answer,
            originalResponse: String(body.originalResponse || '').trim().slice(0, 20_000) || undefined,
            model: String(body.model || 'automatic').slice(0, 128), mode: body.mode === 'deep' ? 'deep' : 'fast',
            provenance: 'community-opt-in-quarantine', reviewStatus: 'quarantine', license: 'pending-review', consent: true,
            expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000
          });
          this.securityEvents.append('feedback.received', { address: requestAddress(request), detail: 'Contributo volontario in quarantena' });
          return this.json(response, 202, { status: 'received', id: saved.id });
        } catch { return this.json(response, 400, { error: 'Il contenuto non può essere raccolto.' }); }
      }
      if (request.method === 'POST' && url.pathname === '/api/console/bootstrap') {
        if (!isTrustedConsoleBootstrap(request)) {
          this.securityEvents.append('console.bootstrap.denied', { severity: 'critical', address: requestAddress(request), detail: 'Ingresso non Tailscale' });
          return this.json(response, 404, { error: 'Risorsa non disponibile.' });
        }
        return this.admitConsole(request, response);
      }
      if (request.method === 'POST' && url.pathname === '/api/pair') {
        const address = requestAddress(request);
        if (!this.pairingAllowed(address)) return this.json(response, 429, { error: 'Troppi tentativi. Riprova tra un minuto.' });
        const body = await this.body(request);
        const valid = this.pairing && this.pairing.expiresAt > Date.now() && sameHash(tokenHash(String(body.code || '')), this.pairing.hash);
        if (!valid) {
          this.failedPairings.set(address, [...(this.failedPairings.get(address) || []), Date.now()].slice(-5));
          this.securityEvents.append('pairing.failed', { severity: 'warning', address, detail: 'Codice non valido o scaduto' });
          if (this.pairing && ++this.pairing.failures >= PAIRING_MAX_FAILURES) {
            this.pairing = null;
            this.securityEvents.append('pairing.revoked', { severity: 'critical', address, detail: 'Troppi tentativi errati: codice annullato' });
          }
          return this.json(response, 403, { error: 'Codice non valido o scaduto.' });
        }
        const requestedScope = ['chat', 'console', 'remote'].includes(body.scope) ? body.scope : 'chat';
        const scope = this.pairing.scope || 'chat';
        if (body.scope && requestedScope !== scope) {
          this.pairing = null;
          this.securityEvents.append('pairing.scope_denied', { severity: 'critical', address, detail: `${requestedScope}->${scope}` });
          return this.json(response, 403, { error: 'Il collegamento non autorizza questa modalità.' });
        }
        let identity;
        if (scope !== 'chat' && body.deviceIdentity !== undefined) {
          try { identity = parseDeviceIdentityEnrollment(body.deviceIdentity); }
          catch (error) { return this.json(response, error.status || 400, { error: error.message, code: error.code }); }
        }
        if (scope === 'chat' && body.deviceIdentity !== undefined) {
          return this.json(response, 400, { error: 'Le chiavi dispositivo sono accettate soltanto nel pairing privato.', code: 'DEVICE_IDENTITY_SCOPE_INVALID' });
        }
        if (this.requireDeviceKeys && scope !== 'chat' && !identity) {
          return this.json(response, 400, { error: 'Aggiorna Control: serve la chiave protetta del dispositivo.', code: 'DEVICE_IDENTITY_REQUIRED' });
        }
        const token = crypto.randomBytes(32).toString('base64url');
        const device = { id: crypto.randomUUID(), name: cleanDeviceName(body.deviceName), scope, tokenHash: tokenHash(token), createdAt: Date.now(), lastSeenAt: Date.now(), rotatedAt: Date.now(), identity };
        this.state.devices.push(device);
        this.state.devices = this.state.devices.slice(-20);
        // Il codice lo ha dato il proprietario: riammette anche una chiave revocata.
        if (identity) {
          this.state.blockedKeys = this.state.blockedKeys.filter((entry) => entry.keyId !== identity.keyId);
          if (scope !== 'chat') this.state.knownKeys = [...this.state.knownKeys.filter((keyId) => keyId !== identity.keyId), identity.keyId].slice(-40);
        }
        this.pairing = null;
        this.persist();
        this.securityEvents.append('device.paired', { address, deviceId: device.id, deviceName: device.name, detail: `${scope}:${identity ? 'verified-capable' : 'legacy'}` });
        // Il telefono del proprietario lo sa subito: un collegamento inatteso si revoca da Control.
        this.deviceNotifications?.publish?.('device-paired', { reference: `device:${device.id}` });
        return this.json(response, 201, {
          token,
          device: { id: device.id, name: device.name },
          identity: { enrolled: Boolean(identity), ...(identity ? { keyId: identity.keyId, algorithm: identity.algorithm } : {}) },
          capabilities: this.deviceCapabilities(device)
        });
      }
      const device = this.authenticate(request);
      if (!device) {
        this.securityEvents.append('authentication.denied', { severity: 'warning', address: requestAddress(request), detail: url.pathname });
        return this.json(response, 401, { error: 'Accesso non autorizzato.' });
      }
      this.trackDeviceRequest(request, response, device);
      // L'account del proprietario si impara dai dispositivi già collegati: chi arriva con un altro si approva solo dal PC.
      if (!this.state.owners.length && device.identity && device.scope === 'console' && isTrustedConsoleBootstrap(request)) {
        this.state.owners = [ownerHash(request)];
        this.persist();
      }
      const requestKey = `${device.id}:${requestAddress(request)}`;
      const audio = url.pathname === '/api/media' && device.scope === 'console';
      // L’assistente parla e ascolta frase per frase: ha i suoi limiti, voce per voce.
      const spoken = url.pathname.startsWith('/api/console/assistant/');
      if (!spoken && !(audio ? this.requestAllowed(`${requestKey}:media`, MEDIA_REQUEST_LIMIT)
        : device.scope !== 'console' ? this.requestAllowed(requestKey)
          : request.method === 'GET' ? this.requestAllowed(`${requestKey}:read`, CONSOLE_READ_LIMIT) : this.requestAllowed(`${requestKey}:command`, CONSOLE_COMMAND_LIMIT))) {
        this.securityEvents.append('request.rate_limited', { severity: 'warning', address: requestAddress(request), deviceId: device.id, deviceName: device.name });
        return this.json(response, 429, { error: 'Troppe richieste. Attendi qualche secondo.' });
      }
      const routeLimit = authenticatedRouteLimit(request.method, url.pathname);
      if (routeLimit && !this.requestAllowed(`${requestKey}:${routeLimit.id}`, routeLimit.limit)) {
        this.securityEvents.append('request.rate_limited', {
          severity: 'warning', address: requestAddress(request), deviceId: device.id,
          deviceName: device.name, detail: routeLimit.id
        });
        return this.json(response, 429, { error: 'Troppe operazioni sensibili. Attendi prima di riprovare.' });
      }
      if (request.method === 'GET' && url.pathname === '/api/capabilities') {
        return this.json(response, 200, {
          ...this.deviceCapabilities(device),
          manifest: this.capabilityManifest({ publicIngress: false, device })
        });
      }
      if (request.method === 'GET' && url.pathname === '/api/presence/status') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, compactPresenceStatus(await this.desktopPresenceStatus(device, request)));
      }
      if (request.method === 'GET' && url.pathname === '/api/presence/library') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const { revision, applications, icons } = this.presenceLibraryProvider?.() ?? { revision: '', applications: [], icons: [] };
        return this.json(response, 200, { revision, applications, icons });
      }
      if (request.method === 'POST' && url.pathname === '/api/device/challenge') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!device.identity) {
          return this.json(response, 428, {
            error: 'Questo dispositivo deve essere associato nuovamente con una chiave protetta.',
            code: 'DEVICE_IDENTITY_ENROLLMENT_REQUIRED'
          });
        }
        const body = await this.body(request);
        const purpose = String(body.purpose || '');
        if (!SENSITIVE_DEVICE_PURPOSES.has(purpose)) {
          return this.json(response, 400, { error: 'Scopo della prova dispositivo non consentito.', code: 'DEVICE_CHALLENGE_PURPOSE_INVALID' });
        }
        try {
          const challenge = this.deviceChallenges.issue({ deviceId: device.id, keyId: device.identity.keyId, purpose });
          return this.json(response, 201, {
            ...challenge,
            algorithm: device.identity.algorithm,
            payload: canonicalChallengePayload(challenge).toString('base64url')
          });
        } catch (error) {
          const status = error?.code === 'DEVICE_CHALLENGE_LIMIT' ? 429 : 400;
          return this.json(response, status, { error: error.message, code: error.code });
        }
      }
      if (request.method === 'GET' && url.pathname === '/api/events') {
        this.openEventStream(request, response, device.scope, device.id);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/voice/transcribe') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!device.identity) return this.json(response, 428, {
          error: 'Questo dispositivo deve essere associato nuovamente con una chiave protetta.',
          code: 'DEVICE_IDENTITY_ENROLLMENT_REQUIRED'
        });
        if (!this.voiceInputAvailable()) return this.json(response, 503, { error: 'Il riconoscimento vocale NexusNXS non è pronto.', code: 'VOICE_BACKEND_UNAVAILABLE' });
        const contentType = String(request.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
        if (contentType !== 'audio/wav') return this.json(response, 415, { error: 'Formato audio non supportato.', code: 'VOICE_FORMAT_UNSUPPORTED' });
        await this.verifySensitiveDevice(device, 'voice-transcribe', {
          challengeId: request.headers['x-nexus-device-challenge'],
          signature: request.headers['x-nexus-device-signature']
        }, request);
        const audio = await this.rawBody(request, MAX_PRIVATE_VOICE_BYTES);
        this.assertRequestAuthorized(request);
        privateVoiceWaveInfo(audio);
        const controller = new AbortController();
        const cancel = () => controller.abort(Object.assign(new Error('Trascrizione annullata.'), { name: 'AbortError', code: 'VOICE_CANCELLED' }));
        request.once('aborted', cancel);
        response.once('close', cancel);
        this.activeVoiceRequests.add(controller);
        try {
          if (response.destroyed || this.stopping || this.disposed) { controller.abort(); return; }
          const result = await this.voiceTranscriber({ audio, language: 'auto', timeoutSeconds: 55, signal: controller.signal });
          this.assertServing();
          if (controller.signal.aborted || response.destroyed) return;
          const text = String(result?.text || '').trim().slice(0, 4_000);
          if (!text) return this.json(response, 422, { error: 'Nessuna frase riconosciuta.', code: 'VOICE_NO_SPEECH' });
          return this.json(response, 200, {
            text,
            language: String(result?.language || 'und').slice(0, 16),
            confidence: typeof result?.confidence === 'number' && Number.isFinite(result.confidence) ? Math.max(0, Math.min(1, result.confidence)) : null
          });
        } catch (error) {
          if (controller.signal.aborted || error?.name === 'AbortError' || error?.code === 'VOICE_CANCELLED') {
            if (response.destroyed || response.writableEnded) return;
            return this.json(response, 408, { error: 'Trascrizione annullata.', code: 'VOICE_CANCELLED' });
          }
          if (error?.code === 'VOICE_NO_SPEECH') return this.json(response, 422, { error: 'Nessuna frase riconosciuta.', code: error.code });
          if (error?.code === 'VOICE_BUSY') return this.json(response, 409, { error: 'Il riconoscimento vocale è già in uso.', code: error.code });
          if (error?.code === 'VOICE_BACKEND_UNAVAILABLE') return this.json(response, 503, { error: 'Il riconoscimento vocale NexusNXS non è pronto.', code: error.code });
          throw error;
        } finally {
          request.off('aborted', cancel);
          response.off('close', cancel);
          this.activeVoiceRequests.delete(controller);
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/session/rotate') {
        return this.json(response, 200, this.rotateDeviceToken(device));
      }
      if (request.method === 'GET' && url.pathname === '/api/devices') {
        if (device.scope !== 'remote') return this.json(response, 403, { error: 'Autorizzazione Remote richiesta.' });
        const graph = deviceGraph(this.state.devices, {
          currentDeviceId: device.id,
          capabilityResolver: (entry) => this.deviceCapabilities(entry)
        });
        return this.json(response, 200, {
          currentDeviceId: device.id,
          devices: this.state.devices.map(({ id, name, scope, createdAt, lastSeenAt }) => ({
            id, name, scope, createdAt, lastSeenAt, current: id === device.id
          })),
          graph
        });
      }
      if (request.method === 'GET' && url.pathname === '/api/system/telemetry/stream') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        this.prepareQuickStart();
        this.openTelemetryStream(request, response, device.id, Number(url.searchParams.get('every')));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/notifications/events') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const sinceParam = url.searchParams.get('since');
        const waitMs = Math.max(0, Math.min(55_000, Number(url.searchParams.get('wait')) || 0));
        const result = await this.deviceNotifications.wait({
          since: sinceParam === null ? undefined : sinceParam,
          instance: url.searchParams.get('instance') || '',
          timeoutMs: waitMs,
          signal: this.deviceRequestContexts.get(request)?.controller?.signal
        });
        if (response.destroyed || response.writableEnded) return;
        // Il token può essere stato revocato durante l'attesa.
        this.assertRequestAuthorized(request);
        return this.json(response, 200, { ...result, serverTime: Date.now() });
      }
      if (request.method === 'GET' && url.pathname === '/api/system/telemetry') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        this.prepareQuickStart();
        return this.json(response, 200, seenFrom(request, await this.settledTelemetry()));
      }
      // Canale privato di aggiornamento di Control: stesso ingresso autenticato (Tailscale o tunnel), solo scope console.
      if (request.method === 'GET' && url.pathname === '/api/console/control-update') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (url.searchParams.get('app') === 'wear') return this.json(response, 200, controlUpdateChannel.wearUpdateStatus(url.searchParams.get('current'), this.controlReleaseDirectory));
        try { this.controlVersionReporter?.(url.searchParams.get('current')); } catch { /* l'avviso è facoltativo */ }
        return this.json(response, 200, controlUpdateChannel.controlUpdateStatus(url.searchParams.get('current'), this.controlReleaseDirectory));
      }
      if (request.method === 'GET' && url.pathname === '/api/console/control-update/package') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        let item = null;
        try { item = controlUpdateChannel.readControlPackage(url.searchParams.get('version'), this.controlReleaseDirectory, url.searchParams.get('app') === 'wear' ? 'wear' : 'control'); }
        catch { return this.json(response, 409, { error: 'Pacchetto Control non valido: aggiornamento sospeso.' }); }
        if (!item) return this.json(response, 404, { error: 'Versione di Control non disponibile.' });
        return this.json(response, 200, item);
      }
      if (request.method === 'GET' && url.pathname === '/api/system/processes') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, { processes: await this.processProvider(), updatedAt: Date.now() });
      }
      if (request.method === 'GET' && url.pathname === '/api/system/service') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        // Lo stato della ricerca locale si misura (healthz in 1,5 s al massimo), non si deduce dall'ultima ricerca.
        await this.researchProbe?.().catch(() => null);
        return this.json(response, 200, {
          status: 'online',
          aiReady: await this.isReady(),
          aiPaused: this.aiPaused(),
          // Ricerca web: dal vivo, di riserva (solo enciclopedia) o spenta. Solo lo stato, nessun indirizzo.
          research: this.researchState(),
          uptimeSeconds: Math.round(process.uptime()),
          requests: this.guestCapacity(),
          anonymousSessions: this.guestSessions.size,
          connectedStreams: this.eventStreams.size + this.telemetryStreams.size,
          performance: this.performanceStore?.summary?.() || null,
          updatedAt: Date.now()
        });
      }
      if (request.method === 'POST' && url.pathname === '/api/system/service/plan') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.serviceControlExecutor) return this.json(response, 503, { error: 'Controllo servizio non disponibile.' });
        const body = await this.body(request);
        const identity = await this.verifySensitiveDevice(device, 'service-plan', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const binding = deviceActionBinding(device, identity);
        const action = String(body.action || '');
        if (!SERVICE_ACTIONS[action]) return this.json(response, 400, { error: 'Azione servizio non consentita.' });
        // A tempo: lo spegnimento del motore AI (0, 1, 2 o 4 ore) e l'ingresso pubblico (0 o da 5 minuti a un giorno).
        const minutes = action === 'ai-stop' || action === 'public-open' ? Number(body.minutes || 0) : 0;
        if (action === 'public-open' ? minutes !== 0 && !(Number.isInteger(minutes) && minutes >= 5 && minutes <= 1_440) : ![0, 60, 120, 240].includes(minutes)) return this.json(response, 400, { error: 'Durata non consentita.' });
        // Aprendo si può dire che cosa: senza elenco resta ciò che era già concesso.
        const parts = action === 'public-open' && body.parts !== undefined ? body.parts : null;
        if (parts !== null && !(Array.isArray(parts) && parts.length <= PUBLIC_PARTS.length && parts.every((part) => PUBLIC_PARTS.includes(part)))) return this.json(response, 400, { error: 'Parte non riconosciuta.' });
        for (const [id, candidate] of this.adminTickets) if (candidate.expiresAt < Date.now()) this.adminTickets.delete(id);
        if (this.adminTickets.size >= MAX_ADMIN_TICKETS) return this.json(response, 429, { error: 'Troppe conferme amministrative in attesa.' });
        const ticket = {
          id: crypto.randomUUID(), kind: 'service', action, minutes, parts, deviceId: device.id,
          subjectId: binding.subjectId, keyFingerprint: binding.keyFingerprint, identityBound: binding.verified,
          createdAt: Date.now(), expiresAt: Date.now() + ADMIN_TICKET_TTL_MS
        };
        this.adminTickets.set(ticket.id, ticket);
        return this.json(response, 200, {
          proposal: {
            id: ticket.id, action, minutes, risk: SERVICE_ACTIONS[action].risk, expiresAt: ticket.expiresAt,
            preview: action === 'public-open' && minutes ? `${SERVICE_ACTIONS[action].preview} Si richiude da sola.` : minutes
              ? `Spegne il motore AI per ${minutes / 60} ${minutes === 60 ? 'ora' : 'ore'} e libera la memoria video, poi si riaccende da solo. Control resta collegato al PC.`
              : SERVICE_ACTIONS[action].preview
          }
        });
      }
      if (request.method === 'POST' && url.pathname === '/api/system/service/execute') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.serviceControlExecutor) return this.json(response, 503, { error: 'Controllo servizio non disponibile.' });
        const body = await this.body(request);
        this.assertServing();
        if (body.approved !== true) return this.json(response, 400, { error: 'Conferma esplicita richiesta.' });
        const identity = await this.verifySensitiveDevice(device, 'service-execute', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const binding = deviceActionBinding(device, identity);
        const ticket = this.adminTickets.get(String(body.ticketId || ''));
        this.adminTickets.delete(String(body.ticketId || ''));
        if (!ticket || ticket.kind !== 'service' || !SERVICE_ACTIONS[ticket.action]
          || ticket.deviceId !== device.id || ticket.subjectId !== binding.subjectId
          || ticket.keyFingerprint !== binding.keyFingerprint || ticket.identityBound !== binding.verified
          || ticket.expiresAt < Date.now()) {
          return this.json(response, 400, { error: 'Conferma scaduta o non valida.' });
        }
        const spec = SERVICE_ACTIONS[ticket.action];
        this.securityEvents.append(spec.event, {
          severity: spec.risk, address: requestAddress(request), deviceId: device.id,
          deviceName: device.name, detail: ticket.minutes ? `${ticket.action}:${ticket.minutes}` : ticket.action
        });
        const awaited = this.publicAwaited === true;
        const { woke = false, ...result } = ticket.action.startsWith('public-')
          ? this.setPublicOpen(ticket.action === 'public-open', { minutes: ticket.minutes || 0, parts: ticket.parts })
          : /^(?:share|keep)-/.test(ticket.action) ? this.setPublicPart(ticket.action.split('-')[1], ticket.action.startsWith('share-'))
          : await this.serviceControlExecutor(ticket.action, { minutes: ticket.minutes || 0 });
        // «Pubblico» scelto ad AI spenta vale per la prossima accensione; uno spegnimento lo dimentica.
        if (ticket.action === 'public-open') { this.invalidateReadiness(); await this.isReady(); this.publicAwaited = this.aiPaused(); }
        else if (woke || /^public-close$|-stop$/.test(ticket.action) && !ticket.action.startsWith('search')) this.publicAwaited = false;
        // Spento tutto, anche l'ingresso degli altri. Riaccendendo l'AI non resta pubblico ciò che era rimasto aperto da prima.
        if ((ticket.action === 'all-stop' || woke && !awaited) && this.publicSwitch && this.state.publicOpen) this.setPublicOpen(false);
        // Lo stato dell'AI cambia subito: la prossima lettura non deve riusare quella in cache.
        this.invalidateReadiness();
        const receipt = this.recordRemoteReceipt({
          actionId: ticket.id,
          outcome: 'completed',
          tool: 'nexus_service',
          effect: ticket.action,
          verification: spec.verification,
          subjectId: binding.subjectId,
          subjectKind: binding.verified ? 'verified-device' : 'opaque-session',
          keyFingerprint: binding.keyFingerprint,
          rollbackPolicy: spec.rollback,
          transactionId: ticket.id,
          startedAt: ticket.createdAt,
          completedAt: Date.now()
        });
        return this.json(response, 200, { ...result, ...receipt });
      }
      // Stato dell'agente per Control: richieste di consenso aperte sul computer, con un riassunto delle modifiche.
      // Dal telefono si può solo rifiutare; l'approvazione resta sul computer, davanti al diff completo.
      if (request.method === 'GET' && url.pathname === '/api/agent/approvals') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const snapshot = this.agentApprovals ? this.agentApprovals.snapshot() : { approvals: [], updatedAt: 0 };
        return this.json(response, 200, { available: Boolean(this.agentApprovals), approvals: snapshot.approvals, updatedAt: snapshot.updatedAt, approveOn: 'desktop' });
      }
      if (request.method === 'POST' && url.pathname === '/api/agent/approvals/deny') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.agentApprovals) return this.json(response, 503, { error: 'Agente non collegato.', code: 'AGENT_RELAY_UNAVAILABLE' });
        const body = await this.body(request);
        this.assertRequestAuthorized(request);
        let result;
        try { result = this.agentApprovals.requestDenial(String(body.ticketId || '')); } catch { return this.json(response, 400, { error: 'Richiesta non valida.' }); }
        if (result.status === 'not-found') return this.json(response, 404, { error: 'La richiesta non è più in attesa.' });
        this.securityEvents.append('agent.denied', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: 'phone' });
        return this.json(response, 202, { status: 'requested' });
      }
      // Pannello risorse di Control: RAM, VRAM, modello caricato e generatore di immagini, con le sole azioni sicure.
      if (request.method === 'GET' && url.pathname === '/api/resources') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.resourceMonitor) return this.json(response, 200, { available: false });
        return this.json(response, 200, { available: true, ...(await this.resourceMonitor.snapshot()) });
      }
      if (request.method === 'POST' && url.pathname === '/api/resources/action') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.resourceMonitor) return this.json(response, 503, { error: 'Monitor risorse non disponibile.' });
        const body = await this.body(request);
        this.assertRequestAuthorized(request);
        const action = String(body.action || '');
        if (!RESOURCE_ACTIONS.includes(action)) return this.json(response, 400, { error: 'Azione non valida.' });
        const result = await this.resourceMonitor.act(action);
        this.securityEvents.append('resources.action', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: `${action}:${result.status}` });
        return this.json(response, 200, result);
      }
      // Modelli in uso sul PC: elenco di sola lettura per Control.
      if (request.method === 'GET' && url.pathname === '/api/system/models') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, this.modelInventory ? { available: true, ...this.modelInventory() } : { available: false, models: [] });
      }
      // Esame dei modelli: solo voti, tempi e quote per tipo di richiesta; mai testi delle conversazioni.
      if (url.pathname === '/api/system/model-exam' && ['GET', 'POST'].includes(request.method)) {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.modelExam) return this.json(response, request.method === 'GET' ? 200 : 503, { available: false, error: 'Esame non disponibile.' });
        if (request.method === 'GET') return this.json(response, 200, this.modelExam.summary());
        const body = await this.body(request);
        this.assertRequestAuthorized(request);
        if (typeof body.nightly === 'boolean') this.modelExam.setNightly(body.nightly);
        else if (body.run === true) {
          if (!this.modelExam.summary().aiOn) return this.json(response, 409, { error: 'Accendi prima il motore AI.' });
          void this.modelExam.run({ manual: true });
        } else if (body.run === false) this.modelExam.halt();
        else return this.json(response, 400, { error: 'Comando non riconosciuto.' });
        this.securityEvents.append('model-exam', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: typeof body.nightly === 'boolean' ? `nightly-${body.nightly}` : body.run ? 'run' : 'stop' });
        return this.json(response, 200, this.modelExam.summary());
      }
      // Livelli dal vivo del mixer: un flusso che vive solo mentre qualcuno guarda i canali.
      if (request.method === 'GET' && url.pathname === '/api/media/levels') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.mediaExecutor) return this.json(response, 503, { error: 'Audio del PC non disponibile.' });
        this.openLevelStream(request, response, device.id);
        return;
      }
      // Audio del PC: volume, uscita e brano in ascolto. Il titolo non entra mai nel registro.
      if (url.pathname === '/api/media' && ['GET', 'POST'].includes(request.method)) {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.mediaExecutor) return this.json(response, 200, { available: false });
        const command = request.method === 'GET' ? { op: 'status' } : await this.body(request, 1024);
        this.assertServing();
        this.assertRequestAuthorized(request);
        try {
          const reading = request.method === 'GET';
          const state = reading
            ? await awaitMedia(() => this.mediaExecutor({ op: 'status' }), { seen: url.searchParams.get('seen') || '', waitMs: url.searchParams.get('wait'), gone: () => response.destroyed })
            : await this.mediaOnce(device.id, command.ticket, () => this.mediaExecutor({ op: command.op, value: command.value }), { again: command.value !== undefined });
          if (response.destroyed || response.writableEnded) return;
          // Il dispositivo può essere stato revocato durante l'attesa.
          this.assertRequestAuthorized(request);
          this.mediaTrouble = '';
          return this.json(response, 200, reading || command.op === 'cover' ? state : stamped(state));
        }
        catch (error) {
          // Una riga quando il motivo cambia: l'orologio e il telefono chiedono ogni pochi secondi.
          const trouble = String(error?.code || 'MEDIA_FAILED');
          if (trouble !== this.mediaTrouble) { this.mediaTrouble = trouble; this.logger?.warn?.('Audio del PC non disponibile.', { code: trouble, op: command.op }); }
          if (request.method === 'GET') return this.json(response, 200, { available: false });
          return this.json(response, error.status || 503, { error: error.message, code: error.code });
        }
      }
      // Testo copiato: ogni lettura o invio porta la firma del dispositivo. Nel registro va solo il verso, mai il testo.
      if (request.method === 'POST' && url.pathname === '/api/clipboard') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const command = await this.body(request, 64 * 1024);
        this.assertServing();
        await this.verifySensitiveDevice(device, 'clipboard', command.deviceProof, request);
        this.assertRequestAuthorized(request);
        if (!this.clipboardExecutor) return this.json(response, 200, { ok: false, reason: 'offline' });
        try {
          const result = await this.clipboardExecutor({ op: command.op, text: command.text });
          if (result.ok) this.securityEvents.append('clipboard', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: command.op === 'read' ? 'dal PC' : 'al PC' });
          return this.json(response, 200, result);
        } catch (error) {
          const reason = { CLIPBOARD_EMPTY: 'empty', CLIPBOARD_TOO_LONG: 'long' }[error?.code] || 'offline';
          return this.json(response, 200, { ok: false, reason });
        }
      }
      // Immagine di una finestra aperta: firmata, una sola app per volta. Nel registro va il fatto, mai quale app.
      if (request.method === 'POST' && url.pathname === '/api/presence/preview') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const command = await this.body(request, 4 * 1024);
        this.assertServing();
        await this.verifySensitiveDevice(device, 'window-preview', command.deviceProof, request);
        this.assertRequestAuthorized(request);
        if (!this.previewExecutor) return this.json(response, 200, { ok: false, reason: 'offline' });
        try {
          const result = await this.previewExecutor(String(command.applicationId || ''), command.small === true);
          this.assertRequestAuthorized(request);
          // Guardando dal vivo arriva un'immagine ogni pochi secondi: nel registro basta una riga ogni cinque minuti.
          if (result.ok && Date.now() - (this.previewLogged.get(device.id) || 0) > 5 * 60_000) {
            this.previewLogged.set(device.id, Date.now());
            this.securityEvents.append('window.preview', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name });
          }
          return this.json(response, 200, result);
        } catch (error) {
          if (error?.code === 'DEVICE_SESSION_REVOKED') throw error;
          return this.json(response, 200, { ok: false, reason: 'offline' });
        }
      }
      // Corrente usata dal PC e prezzo al kWh scelto dal proprietario.
      if (url.pathname === '/api/system/energy' && ['GET', 'POST'].includes(request.method)) {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.energyLedger) return this.json(response, 200, { available: false });
        if (request.method === 'POST') {
          const body = await this.body(request, 1024);
          this.assertServing();
          this.assertRequestAuthorized(request);
          try { this.energyLedger.configure(body); }
          catch (error) { return this.json(response, error.status || 500, { error: error.message }); }
        }
        return this.json(response, 200, this.energyLedger.summary());
      }
      if (request.method === 'GET' && url.pathname === '/api/system/energy/history') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, this.energyLedger?.history() || { available: false });
      }
      // Riepilogo di tutti i giorni conservati, tra i file da scaricare.
      if (request.method === 'POST' && url.pathname === '/api/system/energy/report') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.energyLedger || !this.fileExchange) return this.json(response, 503, { error: 'Riepilogo non disponibile.' });
        this.assertServing();
        this.assertRequestAuthorized(request);
        return this.json(response, 200, this.fileExchange.publish('Consumi della postazione.html', energyReport(this.energyLedger.history({ days: 400 }))));
      }
      // File tra telefono e PC: una cartella sola, a blocchi, senza aprire nulla.
      if (url.pathname === '/api/files' || url.pathname.startsWith('/api/files/')) {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.fileExchange) return this.json(response, 200, { available: false });
        return this.exchangeFile({ request, response, device, url });
      }
      // Scatola nera: ultimi minuti prima di ogni arresto improvviso del PC o del server.
      if (request.method === 'GET' && url.pathname === '/api/system/black-box') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, { ...(this.flightRecorder?.summary() || { available: false, incidents: [] }), update: this.updateCheck?.trouble() || null });
      }
      // Programmi che pesavano nell'ultima ora, un punto al minuto.
      if (request.method === 'GET' && url.pathname === '/api/system/programs/hour') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, this.programHistory?.hour() || { available: false, minutes: [] });
      }
      // Storico delle accensioni del motore AI: tempi di verifica, avvio e caricamento del modello.
      if (request.method === 'GET' && url.pathname === '/api/system/ai-starts') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.aiStartHistory) return this.json(response, 200, { available: false, starts: [] });
        return this.json(response, 200, { available: true, ...this.aiStartHistory.list() });
      }
      // Backup settimanale cifrato: elenco, backup subito e ripristino con conferma firmata (si applica al riavvio).
      if (request.method === 'GET' && url.pathname === '/api/system/backups') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.weeklyBackup) return this.json(response, 200, { available: false, backups: [] });
        return this.json(response, 200, this.weeklyBackup.summary());
      }
      if (request.method === 'POST' && url.pathname === '/api/system/backups/run') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.weeklyBackup) return this.json(response, 503, { error: 'Backup non disponibile.' });
        await this.body(request);
        this.assertRequestAuthorized(request);
        try {
          const entry = this.weeklyBackup.run();
          this.securityEvents.append('backups.run', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: entry?.id || '' });
          return this.json(response, 200, { backup: entry, message: 'Backup cifrato completato.' });
        } catch (error) {
          return this.json(response, error?.code === 'BACKUP_IN_PROGRESS' ? 409 : 500, { error: error?.code === 'BACKUP_IN_PROGRESS' ? 'Backup già in corso.' : 'Backup non riuscito.', code: error?.code });
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/system/backups/plan') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.weeklyBackup || !this.backupRestoreExecutor) return this.json(response, 503, { error: 'Ripristino non disponibile.' });
        const body = await this.body(request);
        const identity = await this.verifySensitiveDevice(device, 'backup-plan', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const binding = deviceActionBinding(device, identity);
        const backup = this.weeklyBackup.list().find((item) => item.id === String(body.id || '').slice(0, 64) && item.ok);
        if (!backup) return this.json(response, 404, { error: 'Backup non trovato o non integro.' });
        for (const [id, candidate] of this.adminTickets) if (candidate.expiresAt < Date.now()) this.adminTickets.delete(id);
        if (this.adminTickets.size >= MAX_ADMIN_TICKETS) return this.json(response, 429, { error: 'Troppe conferme amministrative in attesa.' });
        const ticket = {
          id: crypto.randomUUID(), kind: 'backup', backup: backup.id, deviceId: device.id,
          subjectId: binding.subjectId, keyFingerprint: binding.keyFingerprint, identityBound: binding.verified,
          createdAt: Date.now(), expiresAt: Date.now() + ADMIN_TICKET_TTL_MS
        };
        this.adminTickets.set(ticket.id, ticket);
        return this.json(response, 200, { proposal: { id: ticket.id, backup: backup.id, createdAt: backup.createdAt, files: backup.files, risk: 'high', expiresAt: ticket.expiresAt } });
      }
      if (request.method === 'POST' && url.pathname === '/api/system/backups/execute') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.weeklyBackup || !this.backupRestoreExecutor) return this.json(response, 503, { error: 'Ripristino non disponibile.' });
        const body = await this.body(request);
        this.assertServing();
        if (body.approved !== true) return this.json(response, 400, { error: 'Conferma esplicita richiesta.' });
        const identity = await this.verifySensitiveDevice(device, 'backup-execute', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const binding = deviceActionBinding(device, identity);
        const ticket = this.adminTickets.get(String(body.ticketId || ''));
        this.adminTickets.delete(String(body.ticketId || ''));
        if (!ticket || ticket.kind !== 'backup' || ticket.deviceId !== device.id || ticket.subjectId !== binding.subjectId
          || ticket.keyFingerprint !== binding.keyFingerprint || ticket.identityBound !== binding.verified || ticket.expiresAt < Date.now()) {
          return this.json(response, 400, { error: 'Conferma scaduta o non valida.' });
        }
        try { this.backupRestoreExecutor(ticket.backup); }
        catch (error) { return this.json(response, 422, { error: error?.message || 'Il backup non si può ripristinare.', code: error?.code }); }
        this.securityEvents.append('backups.restore', { severity: 'warning', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: ticket.backup });
        return this.json(response, 202, { status: 'restarting', message: 'Ripristino pronto: il server si riavvia e lo applica. Control si ricollega da solo.' });
      }
      if (spoken && await this.assistant.handle(request, response, { device, url, address: requestAddress(request) })) return;
      if (request.method === 'POST' && url.pathname === '/api/console/ask') {
        // «Chiedi a NexusNXS» dalla notifica di Control: solo testo, risposta rapida, una conversazione
        // per dispositivo visibile nella cronologia del proprietario. Nessun allegato, nessuna azione.
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.onMessage) return this.json(response, 503, { error: 'Il motore conversazionale non è pronto.' });
        if (!await this.isReady()) return this.json(response, 503, { error: this.notReadyMessage('L’AI si sta preparando: riprova tra poco.'), status: this.runtimePhase(false) });
        const body = await this.body(request, 16 * 1024);
        this.assertServing();
        const text = plainText(body.text).replace(/\u0000/g, '').trim();
        if (!text || text.length > MAX_CONSOLE_ASK_CHARS) return this.json(response, 400, { error: 'Domanda non valida.' });
        if (!this.guestAllowed(`console-ask:${device.id}`, 12, REQUEST_WINDOW_MS)) return this.json(response, 429, { error: 'Troppe domande ravvicinate: riprova tra poco.' });
        const now = Date.now();
        const threadId = body.fresh === true ? '' : this.controlThreads.get(device.id) || '';
        const existing = threadId ? this.conversationStore.get(threadId) : null;
        const record = existing || this.conversationStore.save({ id: crypto.randomUUID(), title: `Da Control: ${text.slice(0, 80)}`, createdAt: now, updatedAt: now, incomplete: false, turns: [] });
        this.controlThreads.set(device.id, record.id);
        // Contesto breve: il telefono continua la conversazione, la cronologia completa resta sul server.
        const conversation = { ...record, turns: record.turns.slice(-CONSOLE_ASK_CONTEXT_TURNS) };
        const signal = this.deviceRequestContexts.get(request)?.controller?.signal;
        const assertAuthorized = () => { signal?.throwIfAborted(); this.assertServing(); this.assertRequestAuthorized(request); };
        assertAuthorized();
        const updated = await this.onMessage({ conversation, text, mode: 'fast', device: { id: device.id, name: device.name }, publicIngress, report: () => {}, signal, assertAuthorized, attachments: [] });
        assertAuthorized();
        if (record.turns.length > CONSOLE_ASK_CONTEXT_TURNS && Array.isArray(updated?.turns)) {
          // onMessage ha visto solo le ultime battute: si ricompone la cronologia completa.
          this.conversationStore.save({ ...updated, turns: [...record.turns.slice(0, -CONSOLE_ASK_CONTEXT_TURNS), ...updated.turns] });
        }
        const answer = [...(updated?.turns || [])].reverse().find((turn) => turn.role === 'assistant')?.content || '';
        this.securityEvents.append('console.ask', { severity: 'info', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: `${text.length} caratteri` });
        this.broadcast({ type: 'conversation', conversationId: record.id, updatedAt: Date.now() }, 'chat');
        return this.json(response, 200, { answer: String(answer).slice(0, 6_000), truncated: String(answer).length > 6_000, conversationId: record.id });
      }
      if (request.method === 'GET' && url.pathname === '/api/security/summary') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        return this.json(response, 200, { ...this.securityEvents.summary({ devices: this.state.devices }), currentDeviceId: device.id, publicOpen: this.publicOpen(), admissions: device.identity ? this.admission.list() : [] });
      }
      if (request.method === 'POST' && url.pathname === '/api/security/devices/admit') {
        // Solo un dispositivo con chiave protetta può farne entrare un altro, e firma la decisione.
        if (!this.hasScope(device, 'console') || !device.identity) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const body = await this.body(request);
        this.assertServing();
        await this.verifySensitiveDevice(device, 'device-admit', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const outcome = this.admission.decide(String(body.id || ''), body.allow === true);
        if (outcome === 'missing') return this.json(response, 404, { error: 'La richiesta è scaduta.' });
        if (outcome === 'pc-only') return this.json(response, 409, { error: 'Usa un altro account: approvalo dal PC.', code: 'ADMISSION_PC_ONLY' });
        return this.json(response, 200, { outcome });
      }
      if (request.method === 'POST' && url.pathname === '/api/device/confirm') {
        // Subito dopo l'associazione Control firma una sfida: solo chi possiede la chiave hardware la supera.
        // A quel punto le voci precedenti con la stessa chiave (app reinstallata, dati cancellati) sono lo stesso
        // telefono e si revocano: niente doppioni. Senza firma valida non si tocca nulla.
        if (!device.identity) return this.json(response, 400, { error: 'Questo dispositivo non ha una chiave hardware.' });
        const body = await this.body(request);
        this.assertServing();
        await this.verifySensitiveDevice(device, 'device-confirm', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const duplicates = this.state.devices.filter((entry) => entry.id !== device.id && entry.identity?.keyId === device.identity.keyId);
        for (const previous of duplicates) this.revokeDevice(previous.id);
        return this.json(response, 200, { confirmed: true, replaced: duplicates.length });
      }
      if (request.method === 'POST' && url.pathname === '/api/security/devices/revoke') {
        // Revoca firmata da Control (sblocco + firma del dispositivo): un altro dispositivo, oppure questo
        // stesso («Scollega questo dispositivo»), che poi dovrà essere associato di nuovo.
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const body = await this.body(request);
        this.assertServing();
        const targetId = String(body.deviceId || '').slice(0, 128);
        if (!this.state.devices.some((entry) => entry.id === targetId)) return this.json(response, 404, { error: 'Dispositivo non trovato.' });
        await this.verifySensitiveDevice(device, 'device-revoke', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const self = targetId === device.id;
        const payload = { ...this.securityEvents.summary({ devices: this.state.devices.filter((entry) => entry.id !== targetId) }), self };
        if (self) {
          // Prima la risposta, poi la revoca: altrimenti la connessione si chiuderebbe senza esito.
          this.json(response, 200, payload);
          setImmediate(() => this.revokeDevice(targetId));
          return undefined;
        }
        this.revokeDevice(targetId, { block: true });
        return this.json(response, 200, payload);
      }
      if (request.method === 'POST' && url.pathname === '/api/presence/plan') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.presenceStatusProvider || !this.presenceActionExecutor) {
          return this.json(response, 503, { error: 'La presenza desktop non e pronta.', code: 'PRESENCE_NOT_CONFIGURED' });
        }
        const body = await this.body(request);
        this.assertServing();
        const identity = await this.verifySensitiveDevice(device, 'presence-plan', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const presenceRequest = normalizePresenceAction(body);
        const status = await this.desktopPresenceStatus(device, request);
        if (!presenceActionChangesState(status, presenceRequest)) {
          return this.json(response, 200, {
            changed: false,
            message: 'Lo stato richiesto e gia attivo.',
            proposal: null,
            status
          });
        }
        const ticket = this.rememberPresenceTicket(presenceRequest, device, identity);
        return this.json(response, 200, {
          changed: true,
          status,
          proposal: {
            id: ticket.id,
            action: ticket.action,
            risk: ['open-full-app', 'open-application', 'close-application', 'move-application', 'pair-applications', 'minimize-application', 'minimize-all', 'restore-all', 'open-page'].includes(ticket.action) ? 'medium' : 'low',
            requiresApproval: true,
            expiresAt: ticket.expiresAt,
            preview: presenceActionPreview(presenceRequest)
          }
        });
      }
      if (request.method === 'POST' && url.pathname === '/api/presence/execute') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.presenceStatusProvider || !this.presenceActionExecutor) {
          return this.json(response, 503, { error: 'La presenza desktop non e pronta.', code: 'PRESENCE_NOT_CONFIGURED' });
        }
        const body = await this.body(request);
        this.assertServing();
        if (body.approved !== true) return this.json(response, 400, { error: 'Autorizzazione esplicita richiesta.' });
        const identity = await this.verifySensitiveDevice(device, 'presence-execute', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const { ticket, binding } = this.consumePresenceTicket(body.ticketId, device, identity);
        const presenceRequest = Object.freeze({
          version: PRESENCE_PROTOCOL_VERSION,
          action: ticket.action,
          ...(ticket.displayId ? { displayId: ticket.displayId } : {}),
          ...(ticket.applicationId ? { applicationId: ticket.applicationId } : {}),
          ...(ticket.besideId ? { besideId: ticket.besideId } : {}),
          ...(ticket.restore ? { restore: true } : {}),
          ...(ticket.site ? { site: ticket.site } : {}),
          ...(ticket.query ? { query: ticket.query } : {})
        });
        const before = await this.desktopPresenceStatus(device, request);
        this.assertRequestAuthorized(request);
        assertPresenceActionAuthorized(before, presenceRequest);
        const receiptInput = (outcome, verification, completedAt = Date.now()) => ({
          actionId: ticket.id,
          outcome,
          tool: 'desktop_presence',
          effect: outcome === 'skipped' ? 'no-change' : 'desktop-state',
          verification,
          subjectId: binding.subjectId,
          subjectKind: binding.verified ? 'verified-device' : 'opaque-session',
          keyFingerprint: binding.keyFingerprint,
          rollbackPolicy: 'new-approval-required',
          transactionId: ticket.id,
          startedAt: ticket.createdAt,
          completedAt
        });
        if (!presenceActionChangesState(before, presenceRequest)) {
          const receipt = this.recordRemoteReceipt(receiptInput('skipped', 'state-already-matched'));
          return this.json(response, 200, { changed: false, status: before, ...receipt });
        }
        const command = Object.freeze({
          version: PRESENCE_PROTOCOL_VERSION,
          requestId: ticket.id,
          action: ticket.action,
          ...(ticket.displayId ? { displayId: ticket.displayId } : {}),
          ...(ticket.applicationId ? { applicationId: ticket.applicationId } : {}),
          ...(ticket.besideId ? { besideId: ticket.besideId } : {}),
          ...(ticket.restore ? { restore: true } : {}),
          ...(ticket.site ? { site: ticket.site } : {}),
          ...(ticket.query ? { query: ticket.query } : {})
        });
        const context = Object.freeze({
          device: Object.freeze({ id: device.id, scope: device.scope }),
          approvedAt: Date.now()
        });
        try {
          await this.presenceActionExecutor(command, context);
        } catch (error) {
          this.logger.warn?.('Comando presenza desktop non applicato.', { error });
          const receipt = this.recordRemoteReceipt(receiptInput('failed', 'adapter-rejected'));
          return this.json(response, 502, {
            error: 'La presenza desktop non ha applicato il comando.',
            code: 'PRESENCE_ADAPTER_REJECTED',
            ...receipt
          });
        }
        // Once the effect started, finish its local verification and receipt even
        // if revocation closes the client. This grants no new dispatch authority.
        let after = await this.desktopPresenceStatus(device);
        // Le app Windows moderne possono creare un processo broker prima della
        // finestra finale. Verifichiamo per un intervallo bounded anziche
        // trasformare quella latenza in un falso errore sul telefono.
        const verificationDeadline = Date.now() + 4_500;
        while (!presencePostconditionSatisfied(after, presenceRequest) && Date.now() < verificationDeadline) {
          await new Promise((resolve) => setTimeout(resolve, 180));
          after = await this.desktopPresenceStatus(device);
        }
        if (!presencePostconditionSatisfied(after, presenceRequest)) {
          const receipt = this.recordRemoteReceipt(receiptInput('failed', 'postcondition-failed'));
          return this.json(response, 409, {
            error: 'Lo stato della presenza desktop non e stato verificato.',
            code: 'PRESENCE_POSTCONDITION_FAILED',
            status: after,
            ...receipt
          });
        }
        this.securityEvents.append('presence.executed', {
          deviceId: device.id,
          deviceName: device.name,
          detail: ticket.action
        });
        const receipt = this.recordRemoteReceipt(receiptInput('completed', 'postcondition-verified'));
        return this.json(response, 200, { changed: true, status: after, ...receipt });
      }
      if (request.method === 'POST' && url.pathname === '/api/system/power/plan') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const body = await this.body(request);
        const identity = await this.verifySensitiveDevice(device, 'power-plan', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const binding = deviceActionBinding(device, identity);
        const action = String(body.action || '');
        if (!['shutdown', 'restart'].includes(action)) return this.json(response, 400, { error: 'Azione di alimentazione non consentita.' });
        const afterMinutes = body.afterMinutes === undefined ? 0 : body.afterMinutes;
        if (afterMinutes !== 0 && (!Number.isInteger(afterMinutes) || afterMinutes < TIMER_POWER_MINUTES.min || afterMinutes > TIMER_POWER_MINUTES.max)) {
          return this.json(response, 400, { error: 'Durata del timer non valida.' });
        }
        for (const [id, candidate] of this.adminTickets) if (candidate.expiresAt < Date.now()) this.adminTickets.delete(id);
        if (this.adminTickets.size >= MAX_ADMIN_TICKETS) return this.json(response, 429, { error: 'Troppe conferme amministrative in attesa.' });
        const ticket = {
          id: crypto.randomUUID(), kind: 'power', action, afterMinutes, deviceId: device.id,
          subjectId: binding.subjectId, keyFingerprint: binding.keyFingerprint, identityBound: binding.verified,
          createdAt: Date.now(), expiresAt: Date.now() + ADMIN_TICKET_TTL_MS
        };
        this.adminTickets.set(ticket.id, ticket);
        return this.json(response, 200, { proposal: { id: ticket.id, action, risk: 'critical', expiresAt: ticket.expiresAt, preview: `${action === 'shutdown' ? 'Spegni' : 'Riavvia'} il computer tra ${afterMinutes ? `${afterMinutes} minuti` : `${POWER_ACTION_DELAY_SECONDS} secondi`}` } });
      }
      if (request.method === 'POST' && url.pathname === '/api/system/power/execute') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const body = await this.body(request);
        this.assertServing();
        if (body.approved !== true) return this.json(response, 400, { error: 'Conferma esplicita richiesta.' });
        const identity = await this.verifySensitiveDevice(device, 'power-execute', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const binding = deviceActionBinding(device, identity);
        const ticket = this.adminTickets.get(String(body.ticketId || ''));
        this.adminTickets.delete(String(body.ticketId || ''));
        if (!ticket || ticket.kind !== 'power' || ticket.deviceId !== device.id || ticket.subjectId !== binding.subjectId
          || ticket.keyFingerprint !== binding.keyFingerprint || ticket.identityBound !== binding.verified
          || ticket.expiresAt < Date.now()) {
          return this.json(response, 400, { error: 'Conferma scaduta o non valida.' });
        }
        // Un timer non è ancora uno spegnimento in corso: la scelta nuova prende il suo posto.
        if (this.pendingPower && this.pendingPower.until > Date.now() && this.pendingPower.mode !== 'timer') return this.json(response, 409, { error: 'C’è già uno spegnimento in corso: annullalo prima.' });
        // «Quando l'AI ha finito»: se il motore sta rispondendo si aspetta, altrimenti si parte subito.
        const waitForIdle = body.whenIdle === true && this.aiBusy();
        this.clearIdlePower();
        this.pendingPower = null;
        this.securityEvents.append(ticket.afterMinutes ? 'power.scheduled' : 'power.executed', {
          severity: ticket.afterMinutes ? 'warning' : 'critical', address: requestAddress(request), deviceId: device.id, deviceName: device.name,
          detail: ticket.afterMinutes ? `${ticket.action}:${ticket.afterMinutes}m` : waitForIdle ? `${ticket.action}:idle` : ticket.action
        });
        let result;
        if (ticket.afterMinutes) {
          const until = Date.now() + ticket.afterMinutes * 60_000;
          this.pendingPower = { action: ticket.action, deviceId: device.id, mode: 'timer', shared: true, until };
          this.watchTimerPower();
          result = {
            message: ticket.action === 'shutdown' ? 'Timer attivo: il PC si spegne da solo.' : 'Timer attivo: il PC si riavvia da solo.',
            waiting: true, delaySeconds: 0, waitUntil: until
          };
        } else if (waitForIdle) {
          const until = Date.now() + IDLE_POWER_MAX_WAIT_MS;
          this.pendingPower = { action: ticket.action, deviceId: device.id, mode: 'idle', until };
          this.watchIdlePower();
          result = {
            message: ticket.action === 'shutdown' ? 'Il PC si spegne appena l’AI ha finito.' : 'Il PC si riavvia appena l’AI ha finito.',
            waiting: true, delaySeconds: 0, waitUntil: until
          };
        } else {
          result = await this.startPowerCountdown(ticket.action, device.id);
        }
        const receipt = this.recordRemoteReceipt({
          actionId: ticket.id,
          outcome: 'completed',
          tool: 'system_power',
          effect: 'execute',
          verification: 'executor-accepted',
          subjectId: binding.subjectId,
          subjectKind: binding.verified ? 'verified-device' : 'opaque-session',
          keyFingerprint: binding.keyFingerprint,
          rollbackPolicy: 'not-guaranteed',
          transactionId: ticket.id,
          startedAt: ticket.createdAt,
          completedAt: Date.now()
        });
        return this.json(response, 200, { ...result, ...receipt });
      }
      if (request.method === 'POST' && url.pathname === '/api/system/power/abort') {
        // Ripensamento: solo chi ha confermato, firmato, e solo prima dello scadere. Un timer lo ferma ogni dispositivo Console.
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const body = await this.body(request);
        this.assertServing();
        await this.verifySensitiveDevice(device, 'power-abort', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const pending = this.pendingPower;
        if (!pending || pending.deviceId !== device.id && !pending.shared || pending.until < Date.now()) {
          return this.json(response, 409, { error: 'Nessuno spegnimento da annullare: il tempo è scaduto.' });
        }
        // In attesa dell'AI o del timer shutdown.exe non è ancora partito: basta fermare l'attesa.
        if (pending.mode !== 'countdown') this.clearIdlePower();
        else await this.powerAbortExecutor(pending.action);
        this.pendingPower = null;
        this.powerLedger?.noteAborted?.();
        this.securityEvents.append('power.aborted', { severity: 'warning', address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: pending.action });
        return this.json(response, 200, { message: pending.action === 'shutdown' ? 'Spegnimento annullato: il PC resta acceso.' : 'Riavvio annullato: il PC resta acceso.' });
      }
      if (request.method === 'GET' && url.pathname === '/api/workflows/list') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.onWorkflowList) return this.json(response, 503, { error: 'Le attività salvate non sono pronte.' });
        const limit = Number(url.searchParams.get('limit') ?? 20);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) return this.json(response, 400, { error: 'Limite attività non valido.' });
        if (!this.guestAllowed(`workflow-history:${device.id}`, 20, REQUEST_WINDOW_MS)
          || !this.guestAllowed('workflow-history:all', 60, REQUEST_WINDOW_MS)) {
          return this.json(response, 429, { error: 'Attendi prima di aggiornare le attività.' });
        }
        const result = await this.onWorkflowList({ limit, device: { id: device.id, name: device.name } });
        this.assertServing();
        this.assertRequestAuthorized(request);
        return this.json(response, 200, result);
      }
      if (request.method === 'POST' && url.pathname === '/api/workflows/create') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.onWorkflowCreate) return this.json(response, 503, { error: 'I workflow non sono pronti.' });
        const body = await this.body(request);
        this.assertServing();
        const identity = await this.verifySensitiveDevice(device, 'workflow-create', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const result = await this.onWorkflowCreate({
          summary: body.summary,
          steps: body.steps,
          device: { id: device.id, name: device.name },
          deviceIdentity: identity
        });
        this.securityEvents.append('workflow.created', { address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: result?.id });
        return this.json(response, 201, result);
      }
      const workflowRoute = url.pathname.match(/^\/api\/workflows\/([0-9a-f-]{36})\/(next|decide|cancel|status)$/i);
      if (workflowRoute) {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const workflowId = workflowRoute[1];
        const operation = workflowRoute[2].toLowerCase();
        if (operation === 'status') {
          if (request.method !== 'GET' || !this.onWorkflowStatus) return this.json(response, 404, { error: 'Risorsa non disponibile.' });
          return this.json(response, 200, await this.onWorkflowStatus({ workflowId, device: { id: device.id, name: device.name } }));
        }
        if (request.method !== 'POST') return this.json(response, 404, { error: 'Risorsa non disponibile.' });
        const callback = operation === 'next' ? this.onWorkflowNext
          : operation === 'decide' ? this.onWorkflowDecide
            : this.onWorkflowCancel;
        if (!callback) return this.json(response, 503, { error: 'I workflow non sono pronti.' });
        const body = await this.body(request);
        this.assertServing();
        const purpose = `workflow-${operation}`;
        const identity = await this.verifySensitiveDevice(device, purpose, body.deviceProof, request);
        this.assertRequestAuthorized(request);
        if (operation === 'decide' && typeof body.approved !== 'boolean') {
          return this.json(response, 400, { error: 'Decisione esplicita richiesta.' });
        }
        let result;
        try {
          result = await callback({
            workflowId,
            ticketId: body.ticketId,
            approved: body.approved,
            device: { id: device.id, name: device.name },
            deviceIdentity: identity
          });
        } catch (error) {
          if (!error?.actionReceipt) throw error;
          return this.json(response, Number(error.status) || 409, {
            error: 'Il passaggio workflow non è stato completato.',
            code: error.code || 'WORKFLOW_STEP_FAILED',
            workflow: error.workflow,
            receipt: error.actionReceipt
          });
        }
        this.securityEvents.append(`workflow.${operation}`, {
          severity: operation === 'cancel' || (operation === 'decide' && body.approved === false) ? 'warning' : 'info',
          address: requestAddress(request), deviceId: device.id, deviceName: device.name, detail: workflowId
        });
        return this.json(response, operation === 'cancel' ? 202 : 200, result);
      }
      if (request.method === 'POST' && url.pathname === '/api/actions/plan') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.onActionPlan) return this.json(response, 503, { error: 'Il controllo operativo non è pronto.' });
        const body = await this.body(request);
        this.assertServing();
        const identity = await this.verifySensitiveDevice(device, 'action-plan', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        const instruction = String(body.instruction || '').trim();
        if (!instruction || instruction.length > 4_000) return this.json(response, 400, { error: 'Operazione non valida.' });
        const result = await this.toolBus.invoke('device-action-plan', { instruction, device: { id: device.id, name: device.name }, deviceIdentity: identity });
        this.assertRequestAuthorized(request);
        if (result?.proposal) this.rememberPrivateActionTicket(result.proposal, device, identity);
        return this.json(response, 200, result);
      }
      if (request.method === 'POST' && url.pathname === '/api/actions/execute') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        if (!this.onActionExecute) return this.json(response, 503, { error: 'Il controllo operativo non è pronto.' });
        const body = await this.body(request);
        this.assertServing();
        if (body.approved !== true) return this.json(response, 400, { error: 'Autorizzazione esplicita richiesta.' });
        const identity = await this.verifySensitiveDevice(device, 'action-execute', body.deviceProof, request);
        this.assertRequestAuthorized(request);
        this.consumePrivateActionTicket(body.ticketId, device, identity);
        let operationId;
        try { operationId = operationIdentifier(body.operationId); }
        catch (error) { return this.json(response, error.status || 400, { error: error.message, code: error.code }); }
        if (this.activeConsoleOperations.has(operationId)) return this.json(response, 409, { error: 'Identificatore operazione già in uso.' });
        const controller = new AbortController();
        const operation = {
          operationId, deviceId: device.id, deviceName: device.name, controller,
          startedAt: Date.now(), cancelRequestedAt: 0, settled: false
        };
        this.activeConsoleOperations.set(operationId, operation);
        response.setHeader('X-Nexus-Operation-Id', operationId);
        const cancelOnDisconnect = () => {
          if (!response.writableEnded) this.cancelConsoleOperation(operationId, device.id, 'Il client che ha avviato l’operazione si è disconnesso.');
        };
        request.once('aborted', cancelOnDisconnect);
        response.once('close', cancelOnDisconnect);
        this.broadcast({ type: 'console-output', operationId, phase: 'running', stream: 'status', text: 'Operazione avviata.' }, 'console', device.id);
        const onOutput = ({ stream, text }) => {
          if (!controller.signal.aborted) this.broadcast({ type: 'console-output', operationId, phase: 'running', stream, text: String(text || '').slice(0, 8_192) }, 'console', device.id);
        };
        try {
          const result = await this.toolBus.invoke('device-action-execute', {
            ticketId: String(body.ticketId || ''), approved: true, operationId, signal: controller.signal,
            onOutput, device: { id: device.id, name: device.name }, deviceIdentity: identity
          }, { approved: true, signal: controller.signal });
          if (controller.signal.aborted) throw Object.assign(new Error('Operazione annullata.'), { name: 'AbortError', code: 'ACTION_CANCELLED' });
          this.broadcast({ type: 'console-output', operationId, phase: 'done', stream: 'status', text: result.message || 'Operazione completata.' }, 'console', device.id);
          return this.json(response, 200, { ...result, operationId });
        } catch (error) {
          const cancelled = controller.signal.aborted || error?.code === 'ACTION_CANCELLED' || error?.name === 'AbortError';
          this.broadcast({
            type: 'console-output', operationId, phase: cancelled ? 'cancelled' : 'error', stream: cancelled ? 'status' : 'stderr',
            text: cancelled ? 'Operazione annullata.' : error.message
          }, 'console', device.id);
          if (cancelled) {
            if (response.destroyed || response.writableEnded) return;
            return this.json(response, 409, { error: 'Operazione annullata.', code: 'ACTION_CANCELLED', operationId });
          }
          if (error?.actionReceipt) {
            return this.json(response, Number(error.status) || 400, {
              error: 'Operazione non completata.',
              code: error.code || 'ACTION_FAILED',
              operationId,
              receipt: error.actionReceipt
            });
          }
          throw error;
        } finally {
          operation.settled = true;
          request.off('aborted', cancelOnDisconnect);
          response.off('close', cancelOnDisconnect);
          if (this.activeConsoleOperations.get(operationId) === operation) this.activeConsoleOperations.delete(operationId);
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/actions/cancel') {
        if (!this.hasScope(device, 'console')) return this.json(response, 403, { error: 'Autorizzazione Console richiesta.' });
        const body = await this.body(request);
        if (!body.operationId) return this.json(response, 400, { error: 'Identificatore operazione richiesto.' });
        let operationId;
        try { operationId = operationIdentifier(body.operationId); }
        catch (error) { return this.json(response, error.status || 400, { error: error.message, code: error.code }); }
        if (!this.cancelConsoleOperation(operationId, device.id)) return this.json(response, 404, { error: 'Operazione non attiva.' });
        return this.json(response, 202, { status: 'cancellation-requested', operationId });
      }
      if (request.method === 'GET' && url.pathname === '/api/activity') {
        if (!this.hasScope(device, 'chat')) return this.json(response, 403, { error: 'Questa sessione non può accedere alle conversazioni.' });
        const conversationId = String(url.searchParams.get('conversation') || '');
        return this.json(response, 200, this.activities.get(conversationId) || { text: '', phase: 'idle', updatedAt: 0 });
      }
      if (url.pathname === '/api/preferences' && !this.hasScope(device, 'chat')) return this.json(response, 403, { error: 'Questa sessione non può sincronizzare le impostazioni AI.' });
      if (request.method === 'GET' && url.pathname === '/api/preferences') return this.json(response, 200, this.state.preferences);
      if (request.method === 'PUT' && url.pathname === '/api/preferences') {
        this.state.preferences = normalizeSyncedPreferences(await this.body(request));
        this.persist();
        this.broadcast({ type: 'preferences', preferences: this.state.preferences, updatedAt: Date.now() }, 'chat');
        return this.json(response, 200, this.state.preferences);
      }
      // Progetti: solo dispositivi con accesso alla chat; stesso archivio dell'app desktop.
      if (url.pathname === '/api/projects' || url.pathname.startsWith('/api/projects/')) {
        if (!this.hasScope(device, 'chat')) return this.json(response, 403, { error: 'Questa sessione non può accedere ai progetti.' });
        if (!this.projectStore) return this.json(response, 503, { error: 'Progetti non disponibili su questo server.' });
        if (request.method === 'GET' && url.pathname === '/api/projects') return this.json(response, 200, this.projectStore.list());
        const projectMatch = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9_-]{1,128})$/);
        if (!projectMatch) return this.json(response, 404, { error: 'Progetto non trovato.' });
        if (request.method === 'PUT') {
          const body = await this.body(request, 4 * 1024 * 1024);
          if (body?.id !== projectMatch[1]) return this.json(response, 400, { error: 'Progetto non valido.' });
          let result;
          try { result = this.projectStore.save(body); }
          catch (error) { return this.json(response, error?.code === 'PROJECT_LIMIT' ? 409 : 400, { error: error?.code === 'PROJECT_LIMIT' ? error.message : 'Progetto non valido.' }); }
          if (result.saved) this.broadcast({ type: 'projects', updatedAt: Date.now() }, 'chat');
          return this.json(response, 200, result);
        }
        if (request.method === 'DELETE') {
          const removed = this.projectStore.remove(projectMatch[1]);
          if (removed) this.broadcast({ type: 'projects', updatedAt: Date.now() }, 'chat');
          return this.json(response, 200, { removed });
        }
        return this.json(response, 405, { error: 'Metodo non consentito.' });
      }
      if (url.pathname.startsWith('/api/conversations') && !this.hasScope(device, 'chat')) return this.json(response, 403, { error: 'Questa sessione non può accedere alle conversazioni.' });
      if (request.method === 'GET' && url.pathname === '/api/conversations') return this.json(response, 200, this.conversationStore.list({ limit: 100 }).map(({ turns, ...record }) => ({ ...record, preview: turns.at(-1)?.content?.slice(0, 180) || '' })));
      if (request.method === 'POST' && url.pathname === '/api/conversations/import') {
        const body = await this.body(request);
        const sourceId = String(body.sourceId || '');
        if (!/^[a-f0-9-]{20,80}$/i.test(sourceId)) return this.json(response, 400, { error: 'Conversazione locale non valida.' });
        const turns = Array.isArray(body.turns) ? body.turns.slice(-100).map((turn) => ({ role: turn?.role === 'assistant' ? 'assistant' : 'user', content: String(turn?.content || '').slice(0, 12_000), createdAt: Number(turn?.createdAt || Date.now()) })).filter((turn) => turn.content) : [];
        const remoteSourceId = `${device.id}:${sourceId}`;
        const existing = this.conversationStore.list({ limit: 500 }).find((entry) => entry.remoteSourceId === remoteSourceId);
        const now = Date.now();
        const record = this.conversationStore.save({ id: existing?.id || crypto.randomUUID(), remoteSourceId, title: String(body.title || 'Conversazione mobile').slice(0, 120), createdAt: existing?.createdAt || now, updatedAt: now, incomplete: false, turns });
        this.broadcast({ type: 'conversation', conversationId: record.id, updatedAt: record.updatedAt }, 'chat');
        return this.json(response, existing ? 200 : 201, record);
      }
      if (request.method === 'POST' && url.pathname === '/api/conversations') {
        const now = Date.now();
        // Un ramo parte dai primi turni di un'altra conversazione dello stesso archivio; senza origine nasce vuota.
        const { from, turns } = await this.body(request).catch(() => ({}));
        const origin = typeof from === 'string' && Number.isSafeInteger(turns) && turns >= 0 ? this.conversationStore.list({ limit: 200 }).find((entry) => entry.id === from) : null;
        const record = this.conversationStore.save({ id: crypto.randomUUID(), title: origin?.title || 'Nuova conversazione', createdAt: now, updatedAt: now, incomplete: false, turns: origin ? origin.turns.slice(0, turns) : [] });
        return this.json(response, 201, record);
      }
      const turnMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)\/turns\/(\d+)$/);
      if (turnMatch && request.method === 'DELETE') {
        const id = decodeURIComponent(turnMatch[1]);
        const turnIndex = Number(turnMatch[2]);
        const record = this.conversationStore.list({ limit: 200 }).find((entry) => entry.id === id);
        if (!record || !Number.isSafeInteger(turnIndex) || turnIndex < 0 || turnIndex >= record.turns.length) {
          return this.json(response, 404, { error: 'Passaggio non trovato.' });
        }
        const updated = this.conversationStore.save({ ...record, turns: record.turns.slice(0, turnIndex), updatedAt: Date.now(), incomplete: false });
        this.broadcast({ type: 'conversation', conversationId: record.id, updatedAt: updated.updatedAt });
        return this.json(response, 200, updated);
      }
      const match = url.pathname.match(/^\/api\/conversations\/([^/]+)(?:\/messages)?$/);
      if (match) {
        const id = decodeURIComponent(match[1]);
        const record = this.conversationStore.list({ limit: 200 }).find((entry) => entry.id === id);
        if (!record) return this.json(response, 404, { error: 'Conversazione non trovata.' });
        if (request.method === 'GET' && !url.pathname.endsWith('/messages')) return this.json(response, 200, record);
        if (request.method === 'POST' && url.pathname.endsWith('/messages')) {
          if (!this.onMessage) return this.json(response, 503, { error: 'Il motore conversazionale non è pronto.' });
          // Dispositivo associato e autenticato: corpo ampio per gli allegati del proprietario.
          const body = await this.body(request, MAX_DEVICE_MESSAGE_BYTES);
          this.assertServing();
          const text = plainText(body.text).trim();
          if (!text || text.length > MAX_DEVICE_TEXT_CHARS) return this.json(response, 400, { error: 'Messaggio non valido.' });
          let attachments;
          try { attachments = await deviceAttachments(body.attachments, { signal: this.deviceRequestContexts.get(request)?.controller?.signal }); }
          catch (error) { return this.json(response, 400, { error: error.message || 'Allegato non valido.' }); }
          const clientMessageId = String(body.clientMessageId || '');
          const messageKey = clientMessageId && /^[a-f0-9-]{20,80}$/i.test(clientMessageId) ? `${device.id}:${clientMessageId}` : '';
          if (messageKey && this.completedRemoteMessages.has(messageKey)) {
            const latest = this.conversationStore.list({ limit: 200 }).find((entry) => entry.id === id) || record;
            return this.json(response, 200, latest);
          }
          const afterTurnIndex = Number(body.afterTurnIndex);
          const conversation = Number.isSafeInteger(afterTurnIndex) && afterTurnIndex >= 0 && afterTurnIndex < record.turns.length
            ? { ...record, turns: record.turns.slice(0, afterTurnIndex + 1), updatedAt: Date.now(), incomplete: false }
            : record;
          // Streaming NDJSON opzionale (Accept: application/x-ndjson): stesso formato dello
          // stream pubblico (token/phase/complete/error/heartbeat); senza l'header resta il JSON.
          const streaming = String(request.headers.accept || '').split(',').map((value) => value.trim()).includes('application/x-ndjson');
          // Le intestazioni partono solo dopo la prima autorizzazione: un token revocato resta un 401 vero.
          let streamCursor = 0, heartbeat = null, live = false;
          const frame = (event) => {
            if (!streaming || !live || response.destroyed || response.writableEnded) return;
            if (!response.headersSent) response.writeHead(200, {
              'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
              'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin',
              'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY'
            });
            response.write(`${JSON.stringify(event)}\n`);
          };
          const report = (message, phase = 'work', step = '') => {
            this.reportActivity(record.id, message, phase);
            frame({ type: 'phase', activity: { text: String(message || '').slice(0, 160), phase, ...(PHASE_STEPS.has(step) ? { step } : {}) } });
          };
          report('Comprendo la richiesta e preparo il contesto…', 'work', 'understand');
          const load = this.loadAdvisor.watch({ audience: publicIngress ? 'public' : 'private', notify: report });
          const generationStartedAt = Date.now();
          try {
            const { signal } = this.deviceRequestContexts.get(request).controller;
            const assertAuthorized = () => {
              signal.throwIfAborted();
              this.assertServing();
              this.assertRequestAuthorized(request);
            };
            assertAuthorized();
            if (streaming) {
              live = true;
              frame({ type: 'phase', activity: { text: 'Comprendo la richiesta e preparo il contesto…', phase: 'work', step: 'understand' } });
              heartbeat = setInterval(() => frame({ type: 'heartbeat' }), this.streamHeartbeatMs); heartbeat.unref?.();
            }
            const onToken = streaming ? (token) => {
              const value = String(token || '');
              if (!value || signal.aborted) return;
              if (!streamCursor) load.settle();
              streamCursor += value.length;
              frame({ type: 'token', token: value, cursor: streamCursor });
            } : undefined;
            const choice = { mode: body.mode === 'deep' ? 'deep' : 'fast', effort: effortOf(body.effort) };
            this.countChoice(choice);
            const updated = await this.onMessage({ conversation, text, ...choice, onSources: (sources) => { const list = publicSourceList(sources); if (list.length) frame({ type: 'sources', sources: list }); }, ...(streaming ? { onThought: (text) => { load.settle(); frame({ type: 'thought', text }); }, onResearch: (event) => { const view = researchFrame(event); if (view) frame(view); } } : {}), device: { id: device.id, name: device.name }, publicIngress, report, signal, assertAuthorized, attachments, ...(onToken ? { onToken } : {}) });
            assertAuthorized();
            if (messageKey) {
              this.completedRemoteMessages.set(messageKey, Date.now());
              if (this.completedRemoteMessages.size > 2_000) {
                const cutoff = Date.now() - 24 * 60 * 60 * 1_000;
                for (const [key, completedAt] of this.completedRemoteMessages) if (completedAt < cutoff) this.completedRemoteMessages.delete(key);
              }
            }
            report('Risposta pronta', 'done');
            // Solo tipo e durata: il testo resta nella conversazione autenticata.
            this.deviceNotifications.publish('response-ready', { reference: `conversation:${record.id}`, durationMs: Date.now() - generationStartedAt });
            this.broadcast({ type: 'conversation', conversationId: record.id, updatedAt: updated.updatedAt });
            if (!streaming) return this.json(response, 200, updated);
            const answer = [...(updated.turns || [])].reverse().find((turn) => turn.role === 'assistant')?.content || '';
            frame({ type: 'complete', message: answer, conversation: updated, cursor: answer.length });
            if (!response.writableEnded) response.end();
            return;
          } catch (error) {
            const aborted = error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
            const explained = aborted ? 'Richiesta annullata.' : load.failure('La risposta non è stata completata.');
            report('Non sono riuscito a completare la risposta', 'error');
            if (!streaming || !response.headersSent) throw error;
            frame({ type: 'error', error: explained, cursor: streamCursor, resumable: false });
            if (!response.writableEnded) response.end();
            return;
          } finally {
            load.settle();
            if (heartbeat) clearInterval(heartbeat);
          }
        }
      }
      return this.json(response, 404, { error: 'Risorsa non disponibile.' });
    } catch (error) {
      this.logger.warn?.('Richiesta remota non completata.', { error });
      if (response.destroyed || response.writableEnded) return;
      if (error?.code === 'GATEWAY_STOPPED') return this.json(response, 503, { error: error.message });
      if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 499 && error?.code) {
        return this.json(response, error.status, { error: error.message, code: error.code });
      }
      return this.json(response, 400, { error: 'La richiesta remota non è valida.' });
    }
  }
}

// #endregion

// PUBLIC_AI_* servono anche al sito (.SITE/scripts/sync-ai-shell.mjs): non sono export inutilizzati.
module.exports = { warmSystemReadings, PUBLIC_AI_HTML, PUBLIC_AI_BUILT, PUBLIC_AI_MANIFEST, PUBLIC_AI_SERVICE_WORKER, RemoteSessionGateway, guestSafeError, tokenHash, readState, privateAddresses, cleanPublicUrl, requestAddress, isLoopbackRequest, pseudonymousAccessId, isTrustedConsoleBootstrap, guestAttachments, deviceAttachments, authenticatedRouteLimit, slidingWindowAllowed, parseDeviceIdentityEnrollment, verifyDevicePublicKeySignature };
