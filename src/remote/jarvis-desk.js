/**
 * @module remote/jarvis-desk
 * @description La AI del proprietario dentro Control, tutta a voce: ascolta, risponde, si ricorda di ciò che ci si è detti e
 * capisce gli ordini per il PC. Si apre con la firma della chiave protetta del telefono, che dà un permesso a tempo tenuto solo in
 * memoria: il token da solo non chiede nulla. Dall'ingresso pubblico questi indirizzi non esistono.
 */
const crypto = require('node:crypto');
const { MAX_SPEECH_AUDIO } = require('../voice/speech-segments');
const { readWindowsDrives } = require('../infrastructure/windows/disk-space-watch');
const { createJarvisDays } = require('./jarvis-days');
const { LONGEST_S } = require('./jarvis-clock');
const { cleanQuery, searches, siteLabel } = require('./desktop-pages');
const { describe, findApplication, interpretOrder, questionAbout, resumeOrder, sentence } = require('./jarvis-orders');

const PREFIX = '/api/console/jarvis/';
const PASS_MS = 12 * 60 * 60 * 1_000;
const ASKED_MS = 60_000;
const MAX_TEXT = 12_000;
const MAX_SPOKEN = 1_200;
const MAX_VOICE_BYTES = 1_024 * 1_024;
const MAX_VOICE_SECONDS = 30;
/** Richieste al minuto: larghe per una persona che parla, strette per un programma. */
const LIMITS = Object.freeze({ open: 12, hear: 24, understand: 40, ask: 24, say: 90, afresh: 12 });

const FILE_WORK = /^(?:mi )?(?:crea|sposta|rinomina|copia|elimina|cancella|leggi|elenca|mostra|scrivi)(?:mi)?\b.*\b(?:file|cartell[ae]|document[oi])\b/i;
const NAMED = /^(?:(?:ehi|hey|ok|okay|senti|ascolta)[\s,]+)?jarvis[\s,.!:]+(?=\S)/i;
/** «Chiudilo», «riaprila»: il programma di cui si parlava. */
const THAT_ONE = /^(?:(?:ora|adesso|e|poi)\s+)?(chiudi|(?:ri)?apri)l[oa]\b/i;
/** Domande, racconti e saluti vanno dritti alla risposta; il resto, se è breve, potrebbe essere un ordine detto a modo suo. */
const JUST_TALK = /^(?:che|chi|cosa|come|quando|quant[oaie]|quale|quali|dove|perch[eé]|raccont|spieg|dimmi|parlami|scriv|traduci|ricordati|dimentica|ciao|buon|grazie|no\b|s[iì]\b|ok\b|certo|va bene|secondo te|sai\b)/i;
const AGREES = /^(?:s[iì]|ok|certo|va bene|vai|volentieri|dai)(?=$|[\s,.!])/i;
const MAY_BE_ORDER = (text) => !JUST_TALK.test(text) && (!/\?\s*$/.test(text) || /^(?:mi )?(?:puoi|potresti|riesci)/i.test(text)) && text.split(/\s+/).length <= 18;

/** Testo da dire: senza segni di formattazione, codice, tabelle e indirizzi. */
function speakable(value) {
  return String(value || '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/^\s*\|.*\|\s*$/gm, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ').replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/gm, '').replace(/[*_`~#|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_SPOKEN);
}

/** Gli ordini proposti dal modello: valgono solo quelli dell'elenco, su programmi che esistono davvero. */
const noted = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 80);

function checkedOrders(value, applications, sound = null) {
  const orders = Array.isArray(value?.orders) ? value.orders.slice(0, 6) : [], commands = [];
  for (const entry of orders) {
    if (entry?.do === 'open' || entry?.do === 'close') {
      const found = findApplication(entry.app, applications);
      if (!found) return [];
      commands.push({ do: entry.do, id: found.id, label: found.label });
    } else if (entry?.do === 'volume' && Number.isInteger(entry.value) && entry.value >= 0 && entry.value <= 100) commands.push({ do: 'media', op: 'volume', value: entry.value });
    else if (entry?.do === 'search' && cleanQuery(entry.query)) {
      const site = searches(entry.site) ? entry.site : 'google';
      commands.push({ do: 'page', site, query: cleanQuery(entry.query), label: siteLabel(site) });
    } else if (entry?.do === 'page' && siteLabel(entry.site)) commands.push({ do: 'page', site: entry.site, query: '', label: siteLabel(entry.site) });
    else if (entry?.do === 'program' && Number.isInteger(entry.value) && entry.value >= 0 && entry.value <= 100) {
      const found = (sound?.programs || []).find((program) => program.name === entry.program);
      if (!found) return [];
      commands.push({ do: 'media', op: 'program', value: { id: found.id, volume: entry.value }, label: found.name });
    } else if (entry?.do === 'torch_on' || entry?.do === 'torch_off') commands.push({ do: 'torch', on: entry.do === 'torch_on' });
    else if (entry?.do === 'route' && noted(entry.place)) commands.push({ do: 'route', place: noted(entry.place) });
    else if (entry?.do === 'mute' || entry?.do === 'unmute') commands.push({ do: 'media', op: 'mute', value: entry.do === 'mute' });
    else if (['toggle', 'next', 'previous'].includes(entry?.do)) commands.push({ do: 'media', op: entry.do });
    else if (entry?.do === 'timer' && Number.isInteger(entry.minutes) && entry.minutes > 0 && entry.minutes * 60 <= LONGEST_S) commands.push({ do: 'timer', seconds: entry.minutes * 60, label: noted(entry.note) });
    else if (entry?.do === 'alarm' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.time || '')) commands.push({ do: 'alarm', hour: Number(entry.time.slice(0, 2)), minute: Number(entry.time.slice(3)), label: noted(entry.note) });
    else return [];
  }
  return commands;
}

/**
 * @param {object} desk ciò che serve del server
 * @param {(audio: Buffer, options: object) => void} desk.checkVoice solleva se la registrazione non è valida
 */
function createJarvisDesk({ gateway, checkVoice, plainText, now = Date.now }) {
  const passes = new Map(), days = createJarvisDays({ store: gateway.conversationStore, now });
  /** Ultimo programma nominato. */
  let mentioned = null;
  /** Nomi dei programmi del PC: aiutano a trascriverli giusti. */
  let programs = [];
  /** Domanda appena fatta: vale per il sì che la segue, e poco. */
  let asked = null;

  // #region Accesso

  function pass(device) {
    const key = crypto.randomBytes(32).toString('base64url');
    // Un permesso per dispositivo: aprendone uno nuovo il precedente non vale più.
    passes.set(device.id, { hash: crypto.createHash('sha256').update(key).digest(), until: now() + PASS_MS });
    if (passes.size > 40) passes.delete(passes.keys().next().value);
    return key;
  }

  function admitted(device, request) {
    const known = passes.get(device.id), given = String(request.headers['x-nexus-jarvis'] || '');
    if (!known || !given) return false;
    if (known.until < now()) { passes.delete(device.id); return false; }
    return crypto.timingSafeEqual(known.hash, crypto.createHash('sha256').update(given).digest());
  }

  // #endregion
  // #region Ordini

  async function sound() {
    try { return gateway.mediaExecutor ? await gateway.mediaExecutor({ op: 'status' }) : null; }
    catch { return null; }
  }

  function applicationsOf(presence) {
    if (!presence?.available) return [];
    programs = presence.applications.filter((entry) => entry.available).map((entry) => entry.label).slice(0, 24);
    return [{ id: 'nexusnxs', label: 'NexusNXS', open: presence.fullApp === 'open', canClose: true }, { id: 'claude', label: 'Claude', open: presence.claude === 'open', canClose: true },
      ...presence.applications.filter((entry) => entry.available).map(({ id, label, state, background, canClose, icon }) => ({ id, label, open: state === 'open' && !background,
        // Con «chiudi tutto» restano la console, l'accesso remoto e i giochi: chiuderli si chiede per nome.
        canClose: canClose && icon !== 'game' && id !== 'server-console' && id !== 'supremo' }))];
  }

  async function spoken(request) {
    const text = plainText((await gateway.body(request, 16 * 1024)).text).replace(/\0/g, '').trim().replace(NAMED, '');
    return text.length > MAX_TEXT ? '' : text;
  }

  /** Anche gli ordini fanno parte del discorso: «chiudilo» e «che cosa ti avevo chiesto?» hanno un senso. */
  function done(response, text, { commands, say }) {
    const named = commands.filter((entry) => entry.do === 'open' || entry.do === 'close').at(-1);
    if (named) mentioned = named.label;
    // Spegnere il PC lo chiede Control: finché non si conferma non è successo nulla.
    if (say && !commands.some((entry) => entry.do === 'power' || /stop|restart/.test(entry.action || ''))) days.said(text, say);
    return gateway.json(response, 200, { commands, say });
  }

  async function understand(request, response, device) {
    const heard = await spoken(request);
    if (!heard) return gateway.json(response, 400, { error: 'Richiesta non valida.' });
    const answered = asked;
    asked = null;
    if (answered && answered.device === device.id && answered.until > now() && AGREES.test(heard) && heard.length < 40) return done(response, heard, { commands: answered.commands, say: sentence(answered.commands) });
    const text = mentioned ? heard.replace(THAT_ONE, (_, verb) => `${verb} ${mentioned}`) : heard;
    const about = questionAbout(text);
    if (about) {
      const [telemetry, presence, playing, drives] = await Promise.all([
        ['open', 'song', 'time', 'date', 'space', 'heavy'].includes(about) ? {} : gateway.settledTelemetry(),
        about === 'open' || about === 'heavy' ? gateway.desktopPresenceStatus(device, request) : null, about === 'song' ? sound() : null, about === 'space' ? readWindowsDrives() : []]);
      gateway.assertRequestAuthorized(request);
      const say = describe(about, { telemetry, presence, sound: playing, drives, now: now() });
      if (say) return done(response, heard, { commands: [], say });
    }
    if (text.length > 160) return gateway.json(response, 200, { commands: [], say: '' });
    const [presence, playing] = await Promise.all([gateway.desktopPresenceStatus(device, request), /volum|audio|music|bran|canzon|paus|play|alza|abbass|aument|diminu|riduc|ferma|riprend|riproduc|mut[oa]|silenz|metti|cuffi|cass[ea]|altoparl|televis|forte|sent|piano/i.test(text) ? sound() : null]);
    gateway.assertRequestAuthorized(request);
    const applications = applicationsOf(presence), orders = interpretOrder(text, { applications, before: presence?.before, sound: playing, now: now() });
    if (orders?.asks) asked = { device: device.id, commands: orders.asks, until: now() + ASKED_MS };
    if (orders) return done(response, heard, orders);
    if (FILE_WORK.test(text) && gateway.onActionPlan && await gateway.isReady()) return gateway.json(response, 200, { commands: [{ do: 'task', instruction: text }], say: '' });
    const yes = AGREES.test(text) && /\?\s*$/.test(days.recent(1)[0]?.content || '');
    if ((yes || MAY_BE_ORDER(text)) && typeof gateway.onOrder === 'function' && await gateway.isReady()) {
      const signal = gateway.deviceRequestContexts.get(request)?.controller?.signal;
      let commands = [];
      try {
        const chosen = await gateway.onOrder({ text, applications, sound: playing, recent: days.recent(6), signal });
        gateway.assertRequestAuthorized(request);
        if (chosen?.orders?.[0]?.do === 'resume' && !/\b(?:discorso|conversazione|argomento)\b/i.test(text)) return done(response, heard, resumeOrder(presence?.before, applications));
        commands = checkedOrders(chosen, applications, playing);
      } catch (error) { gateway.logger.warn?.('Ordine non interpretato dal modello.', { code: error?.code }); }
      gateway.assertRequestAuthorized(request);
      if (commands.length) return done(response, heard, { commands, say: sentence(commands) });
    }
    return gateway.json(response, 200, { commands: [], say: '' });
  }

  // #endregion
  // #region Voce

  const vocabulary = () => `Jarvis, apri ${[...programs, 'NexusNXS'].join(', ')}. Come sta il PC? Spegni il PC, accendi l'AI, volume al 30, cerca su YouTube.`;

  async function hear(request, response, device) {
    if (!gateway.voiceInputAvailable()) return gateway.json(response, 503, { error: 'Il riconoscimento vocale non è pronto.', code: 'VOICE_BACKEND_UNAVAILABLE' });
    if (String(request.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase() !== 'audio/wav') return gateway.json(response, 415, { error: 'Formato audio non supportato.', code: 'VOICE_FORMAT_UNSUPPORTED' });
    const audio = await gateway.rawBody(request, MAX_VOICE_BYTES);
    checkVoice(audio, { maximumBytes: MAX_VOICE_BYTES, maximumSeconds: MAX_VOICE_SECONDS });
    if (!programs.length) try { applicationsOf(await gateway.desktopPresenceStatus(device, request)); } catch { /* si trascrive anche senza */ }
    return whileOpen(response, async (signal) => {
      try {
        const result = await gateway.voiceTranscriber({ audio, language: 'it', timeoutSeconds: 55, signal, hint: vocabulary() });
        gateway.assertRequestAuthorized(request);
        const text = String(result?.text || '').trim().slice(0, 4_000);
        return text ? gateway.json(response, 200, { text }) : gateway.json(response, 422, { error: 'Nessuna frase riconosciuta.', code: 'VOICE_NO_SPEECH' });
      } catch (error) {
        if (signal.aborted) return undefined;
        const status = { VOICE_NO_SPEECH: 422, VOICE_BUSY: 409, VOICE_BACKEND_UNAVAILABLE: 503 }[error?.code];
        if (status) return gateway.json(response, status, { error: status === 422 ? 'Nessuna frase riconosciuta.' : 'Il riconoscimento vocale è occupato.', code: error.code });
        throw error;
      }
    });
  }

  /** Lavoro vocale che si ferma se il telefono chiude il collegamento o il server si spegne. */
  async function whileOpen(response, work) {
    const controller = new AbortController(), close = () => { if (!response.writableEnded) controller.abort(); };
    response.once('close', close);
    gateway.activeVoiceRequests.add(controller);
    try { return await work(controller.signal); }
    finally { response.off('close', close); gateway.activeVoiceRequests.delete(controller); }
  }

  async function say(request, response, device) {
    const text = speakable(plainText((await gateway.body(request, 16 * 1024)).text));
    if (!text) return gateway.json(response, 400, { error: 'Niente da dire.' });
    // Ad AI spenta il PC non carica la voce: parla il telefono con la sua.
    if (gateway.aiPaused() || !gateway.voiceOutputAvailable()) return gateway.json(response, 503, { error: 'Voce del PC spenta.', code: 'VOICE_OFF' });
    return whileOpen(response, async (signal) => {
      let audio;
      try { audio = Buffer.from((await gateway.voiceSynthesizer({ text, language: 'it', delivery: 'calm', gender: 'male', owner: device.id, signal }))?.audio || []); }
      catch { audio = Buffer.alloc(0); }
      if (signal.aborted || response.destroyed) return undefined;
      gateway.assertRequestAuthorized(request);
      if (!audio.length || audio.length > MAX_SPEECH_AUDIO) return gateway.json(response, 503, { error: 'La voce non è pronta.', code: 'VOICE_BUSY' });
      response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin' });
      return response.end(audio);
    });
  }

  // #endregion
  // #region Risposte

  async function ask(request, response, device) {
    if (!gateway.onMessage) return gateway.json(response, 503, { error: 'Il motore conversazionale non è pronto.' });
    if (!await gateway.isReady()) return gateway.json(response, 503, { error: gateway.notReadyMessage('L’AI si sta preparando.'), status: gateway.runtimePhase(false) });
    const text = await spoken(request);
    if (!text) return gateway.json(response, 400, { error: 'Messaggio non valido.' });
    const signal = gateway.deviceRequestContexts.get(request)?.controller?.signal;
    const assertAuthorized = () => { signal?.throwIfAborted(); gateway.assertServing(); gateway.assertRequestAuthorized(request); };
    assertAuthorized();
    const lastAt = days.lastAt(), day = days.today();
    const frame = (event) => {
      if (response.destroyed || response.writableEnded) return;
      if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin' });
      response.write(`${JSON.stringify(event)}\n`);
    };
    frame({ type: 'start' });
    const heartbeat = setInterval(() => frame({ type: 'heartbeat' }), gateway.streamHeartbeatMs);
    heartbeat.unref?.();
    try {
      const updated = await gateway.onMessage({
        conversation: { ...day, turns: days.recent() }, text, mode: 'fast', companion: { lastAt }, signal, assertAuthorized,
        device: { id: device.id, name: device.name }, report: (message) => frame({ type: 'phase', text: String(message || '').slice(0, 160) }),
        // Chi ascolta non rilegge: a voce le risposte sono brevi.
        conversationPreferences: { responseStyle: 'concise', responseLanguage: 'it' },
        onToken: (token) => { if (token && !signal?.aborted) frame({ type: 'token', token: String(token) }); }
      });
      assertAuthorized();
      const answer = [...(updated?.turns || [])].reverse().find((turn) => turn.role === 'assistant')?.content || '';
      if (answer) days.said(text, String(answer));
      gateway.securityEvents.append('console.ask', { severity: 'info', deviceId: device.id, deviceName: device.name, detail: `${text.length} caratteri` });
      gateway.broadcast({ type: 'conversation', conversationId: day.id, updatedAt: now() }, 'chat');
      frame({ type: 'complete', message: String(answer) });
    } catch (error) {
      if (!signal?.aborted) gateway.logger.warn?.('Risposta a Jarvis non completata.', { code: error?.code });
      frame({ type: 'error', error: 'La risposta non è stata completata.' });
    } finally {
      clearInterval(heartbeat);
      if (!response.writableEnded && !response.destroyed) response.end();
    }
    return undefined;
  }

  // #endregion

  /** true se l'indirizzo era di Jarvis. Chiamato solo con un dispositivo già riconosciuto. */
  async function handle(request, response, { device, url, address }) {
    if (!url.pathname.startsWith(PREFIX)) return false;
    const route = url.pathname.slice(PREFIX.length);
    if (!Object.hasOwn(LIMITS, route) || request.method !== 'POST') { gateway.json(response, 404, { error: 'Risorsa non disponibile.' }); return true; }
    if (!gateway.hasScope(device, 'console') || !device.identity) { gateway.json(response, 403, { error: 'Autorizzazione Console richiesta.' }); return true; }
    if (!gateway.requestAllowed(`jarvis:${device.id}:${route}`, LIMITS[route])) { gateway.json(response, 429, { error: 'Troppe richieste ravvicinate.' }); return true; }
    if (route === 'open') {
      const body = await gateway.body(request);
      await gateway.verifySensitiveDevice(device, 'jarvis', body.deviceProof, request);
      gateway.assertRequestAuthorized(request);
      gateway.securityEvents.append('jarvis.opened', { severity: 'info', address, deviceId: device.id, deviceName: device.name });
      gateway.json(response, 201, { pass: pass(device), hears: gateway.voiceInputAvailable(), speaks: gateway.voiceOutputAvailable() && !gateway.aiPaused(), ready: await gateway.isReady(), paused: gateway.aiPaused() });
      return true;
    }
    if (!admitted(device, request)) { gateway.json(response, 403, { error: 'Apri di nuovo Jarvis.', code: 'JARVIS_CLOSED' }); return true; }
    if (route === 'hear') await hear(request, response, device);
    else if (route === 'understand') await understand(request, response, device);
    else if (route === 'say') await say(request, response, device);
    else if (route === 'afresh') { days.afresh(); gateway.json(response, 200, { afresh: true }); }
    else await ask(request, response, device);
    return true;
  }

  return Object.freeze({ handle, forget: (deviceId) => passes.delete(String(deviceId)) });
}

module.exports = { checkedOrders, createJarvisDesk, speakable };