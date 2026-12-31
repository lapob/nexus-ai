/**
 * @module remote/assistant-desk
 * @description La AI del proprietario dentro Control, tutta a voce: ascolta, risponde, si ricorda di ciò che ci si è detti e
 * capisce gli ordini per il PC. Si apre con la firma della chiave protetta del telefono, che dà un permesso a tempo tenuto solo in
 * memoria: il token da solo non chiede nulla. Dall'ingresso pubblico questi indirizzi non esistono.
 */
const crypto = require('node:crypto');
const { MAX_SPEECH_AUDIO, pcmWave } = require('../voice/speech-segments');
const { readWindowsDrives } = require('../infrastructure/windows/disk-space-watch');
const { mendNames } = require('../voice/heard-names');
const { createToneTrack, withoutTones } = require('../voice/speech-tones');
const { whispered } = require('../voice/whispered');
const { explicitMemoryInstruction } = require('../infrastructure/storage/personal-memory-store');
const { createAssistantDays } = require('./assistant-days');
const { SAME_MOMENT_MS, createAssistantFloor } = require('./assistant-floor');
const { LONGEST_S, TOO_FAR, ringsWrongDay } = require('./assistant-clock');
const { cleanQuery, searches, siteLabel, siteNamed } = require('./desktop-pages');
const { describe, findApplication, interpretOrder, questionAbout, resumeOrder, sentence } = require('./assistant-orders');

const PREFIX = '/api/console/assistant/';
const PASS_MS = 12 * 60 * 60 * 1_000;
const ASKED_MS = 60_000;
const LEARN_MS = 8_000;
/** Dopo tanto silenzio il modello potrebbe aver dimenticato il filo. */
const READ_MS = 4 * 60_000;
const HUSHED_MS = 8 * 60 * 60_000;
/** Chi ascolta non rilegge: a voce le risposte sono brevi. */
const SPOKEN = Object.freeze({ responseStyle: 'concise', responseLanguage: 'it' });
/** Sotto questa sicurezza erano rumori o parole d'altri: meglio chiedere di ripetere che capire a caso. */
const HEARD_WELL = 0.62;
/** Un rumore non diventa mai una frase lunga, né chiama per nome: lì basta meno. */
const HEARD_LONG = 0.5;
const heardWell = (result) => !(result?.confidence < (/\bnexus\b/i.test(result?.text) || String(result?.text || '').trim().split(/\s+/).length > 5 ? HEARD_LONG : HEARD_WELL));
const MAX_TEXT = 12_000;
const MAX_SPOKEN = 1_200;
const MAX_VOICE_BYTES = 1_024 * 1_024;
const MAX_VOICE_SECONDS = 30;
const MAX_LAST = 400;
/** Richieste al minuto: larghe per una persona che parla, strette per un programma. */
const LIMITS = Object.freeze({ open: 12, hear: 90, understand: 40, ask: 24, say: 90, afresh: 12, floor: 30, follow: 12 });

const FILE_WORK = /^(?:mi )?(?:crea|sposta|rinomina|copia|elimina|cancella|leggi|elenca|mostra|scrivi)(?:mi)?\b.*\b(?:file|cartell[ae]|document[oi])\b/i;
const NAMED = /^(?:(?:ehi|hey|ok|okay|senti|ascolta)[\s,]+)?nexus(?: ?nxs)?[\s,.!:]+(?=\S)/i;
/** «Chiudilo», «riaprila»: il programma di cui si parlava. */
const THAT_ONE = /^(?:(?:ora|adesso|e|poi)\s+)?(chiudi|(?:ri)?apri)l[oa]\b/i;
/** Domande, racconti e saluti vanno dritti alla risposta; il resto, se è breve, potrebbe essere un ordine detto a modo suo. */
const JUST_TALK = /^(?:che|chi|cosa|come|quando|quant[oaie]|quale|quali|dove|perch[eé]|raccont|spieg|dimmi|parlami|scriv|traduci|ricordati|dimentica|ciao|buon|grazie|no\b|s[iì]\b|ok\b|certo|va bene|secondo te|sai\b)/i;
/** «No, un po' più basso», «va bene, ricordamelo alle nove»: dopo l'attacco può esserci un ordine. */
const LEAD = /^(?:(?:va bene|d['’]accordo|ok(?:ay)?|certo|s[iì]|no|perfetto|grazie|bene|dai|aspetta|scusa|anzi)[\s,.!;:]+)+(?=\S)/i;
const AGREES = /^(?:s[iì]|ok|certo|va bene|vai|volentieri|dai)(?=$|[\s,.!])/i;
/** Quanto forte deve parlare lui, non il PC: «parla più piano, che dormono tutti». */
const SOFTER = /^(?:(?:ok|senti|dai|ora|adesso|per favore)[\s,.!]+){0,3}(?:mi )?(?:puoi |potresti |riesci a )?(?:(?:parl(?:a|ami|are|i)|rispond(?:i|imi|ere))(?: (?:un po['’]?|un poco))?(?: più)? (?:piano|sottovoce|a bassa voce)|abbassa(?:re)? la voce|sussurr(?:a|ami|are))(?![\p{L}])/iu;
const ALOUD = /^(?:(?:ok|va bene|bene|dai|ora|adesso)[\s,.!]+){0,3}(?:puoi |potresti )?(?:(?:parl(?:a|ami|are)|torna a parlare)(?: (?:pure|di nuovo|tranquillamente))*(?: più)? (?:normal\p{L}*|forte|ad alta voce)|(?:alza(?:re)?|tira su) la voce)(?![\p{L}])/iu;
const MAY_BE_ORDER = (said, text = said.replace(LEAD, '')) => !JUST_TALK.test(text) && (!/\?\s*$/.test(text) || /^(?:mi )?(?:puoi|potresti|riesci)/i.test(text)) && text.split(/\s+/).length <= 18;

/** «Apri Spotify» quando Spotify non c'è: si dice, e non se ne apre un altro al suo posto. */
const BY_NAME = /(?:^|[\s,])(?:(?:ri)?apri(?:mi)?|avvia(?:mi)?|lancia(?:mi)?|chiudi(?:mi)?)\s+(\p{Lu}[\p{L}\d'’.+-]*(?:\s+\p{Lu}[\p{L}\d'’.+-]*)*)/u;
function notHere(text, applications) {
  const match = applications.length ? text.replace(/^./, (first) => first.toLowerCase()).match(BY_NAME) : null, name = match?.[1].replace(/[.'’]+$/, '');
  return !name || findApplication(name, applications) || siteNamed(name.toLowerCase()) ? null : { name, rest: text.slice(match.index + match[0].length).replace(/^[\s,.;]*(?:e |poi )*\s*/i, '') };
}

/** Testo da dire: senza segni di formattazione, codice, tabelle e indirizzi. */
function speakable(value) {
  return String(value || '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/^\s*\|.*\|\s*$/gm, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, '').replace(/https?:\/\/\S+/g, ' ').replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/gm, '').replace(/[*_`~#|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_SPOKEN);
}

const COUNTS = ['', 'una pagina', 'due pagine', 'tre pagine', 'quattro pagine', 'cinque pagine', 'sei pagine', 'sette pagine', 'otto pagine'];
/** Ciò che l'AI sta facendo, come lo direbbe una persona; vuoto per i passaggi che non interessano a chi ascolta. */
function aloud(phase) {
  const text = String(phase || ''), pages = Number(/^Leggo (\d+) pagin/.exec(text)?.[1]);
  if (/^Cerco sul web/.test(text)) return 'Lo cerco sul web.';
  if (pages) return `Ho trovato ${COUNTS[pages] || 'diverse pagine'}, ${pages === 1 ? 'la' : 'le'} leggo.`;
  if (/^Confronto \d+ fonti/.test(text)) return 'Confronto quello che ho trovato.';
  if (/^(?:Ragiono|Ci penso)/.test(text)) return 'Ci sto ragionando.';
  return '';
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
function createAssistantDesk({ gateway, checkVoice, plainText, now = Date.now }) {
  const passes = new Map(), days = createAssistantDays({ store: gateway.conversationStore, archive: gateway.talkArchive, now,
    embed: { model: () => gateway.textEmbeddingModel?.() || '', texts: (texts) => gateway.textEmbedder(texts) } });
  let indexing = null;
  /** Ultimo programma nominato. */
  let mentioned = null;
  /** Nomi dei programmi del PC: aiutano a trascriverli giusti. */
  let programs = [];
  /** Domanda appena fatta: vale per il sì che la segue, e poco. */
  let asked = null;
  /** Che cosa si sta dicendo e con quale tono. */
  let tones = null;
  /** Gli si è chiesto di parlare piano: vale finché non gli si dice altro, al massimo per una notte. */
  let hushedUntil = 0;
  /** L'ultima frase era sussurrata: si risponde allo stesso modo, a meno che non si sia chiesto di parlare normale. */
  let whispers = false, aloudUntil = 0;
  /** Il discorso è uno, i dispositivi più d'uno. */
  const floor = createAssistantFloor({ now });
  /** Ordine già chiesto al modello mentre la frase viaggiava: vale solo per quella frase. */
  let foreseen = null;
  /** Fin dove il modello ha già riletto il discorso, e quando. */
  let read = { from: null, at: 0 }, reading = null;

  // #region Accesso

  function pass(device) {
    const key = crypto.randomBytes(32).toString('base64url');
    // Un permesso per dispositivo: aprendone uno nuovo il precedente non vale più.
    passes.set(device.id, { hash: crypto.createHash('sha256').update(key).digest(), until: now() + PASS_MS });
    if (passes.size > 40) passes.delete(passes.keys().next().value);
    return key;
  }

  function admitted(device, request) {
    const known = passes.get(device.id), given = String(request.headers['x-nexus-assistant'] || '');
    if (!known || !given) return false;
    if (known.until < now()) { passes.delete(device.id); return false; }
    return crypto.timingSafeEqual(known.hash, crypto.createHash('sha256').update(given).digest());
  }

  /** Quando il discorso si ferma, le parole nuove prendono un significato: solo ad AI già accesa. */
  function learn() {
    clearTimeout(indexing);
    indexing = setTimeout(async () => { try { if (gateway.textEmbedder && !gateway.aiPaused() && await gateway.isReady()) await days.index(); } catch { /* al prossimo discorso */ } }, LEARN_MS);
    indexing.unref?.();
  }

  /** Il modello rilegge il discorso prima che serva: la prima risposta arriva subito come tutte le altre. */
  function catchUp() {
    if (reading || typeof gateway.onTalkAhead !== 'function' || gateway.aiPaused()) return reading;
    const turns = days.told(), from = turns[0]?.createdAt || 0;
    if (read.from === from && now() - read.at < READ_MS) return null;
    reading = (async () => { if (await gateway.isReady()) { await gateway.onTalkAhead({ turns, conversationPreferences: SPOKEN }); read = { from, at: now() }; } })()
      .catch((error) => gateway.logger.warn?.('Discorso non riletto in anticipo.', { code: error?.code })).finally(() => { reading = null; });
    return reading;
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
    if (say && !commands.some((entry) => entry.do === 'power' || /stop|restart|public-open/.test(entry.action || ''))) days.said(text, say);
    return gateway.json(response, 200, { commands, say });
  }

  const named = (heard) => (mentioned ? heard.replace(THAT_ONE, (_, verb) => `${verb} ${mentioned}`) : heard);

  function readOrder(text, { applications, playing, signal }) {
    return gateway.onOrder({ text, applications, sound: playing, recent: days.recent(6), signal });
  }

  /** Appena si sono capite le parole si chiede già se erano un ordine: quando il telefono lo domanda, la risposta c’è. Non esegue nulla. */
  async function foresee(heard, { request, device }) {
    foreseen?.controller.abort();
    foreseen = null;
    const text = named(heard.replace(NAMED, ''));
    if (text.length > 160 || !MAY_BE_ORDER(text) || questionAbout(text) || typeof gateway.onOrder !== 'function' || gateway.aiPaused()) return;
    const mine = foreseen = { text, device: device.id, controller: new AbortController(), chosen: null };
    try {
      const [presence, playing, ready] = await Promise.all([gateway.desktopPresenceStatus(device, request), sound(), gateway.isReady()]);
      if (mine !== foreseen || !ready) return;
      const applications = applicationsOf(presence);
      if (interpretOrder(text, { applications, before: presence?.before, swept: presence?.swept === true, sound: playing, now: now() })) return;
      mine.chosen = readOrder(text, { applications, playing, signal: mine.controller.signal });
      mine.chosen.catch(() => {});
    } catch { /* lo si chiede al momento giusto */ }
  }

  async function understand(request, response, device) {
    const heard = await spoken(request);
    if (!heard) return gateway.json(response, 400, { error: 'Richiesta non valida.' });
    floor.past();
    const answered = asked, ahead = foreseen;
    asked = foreseen = null;
    if (answered && answered.device === device.id && answered.until > now() && AGREES.test(heard) && heard.length < 40) return done(response, heard, { commands: answered.commands, say: sentence(answered.commands) });
    if (heard.length < 90 && (SOFTER.test(heard) || ALOUD.test(heard))) {
      const softer = SOFTER.test(heard);
      hushedUntil = softer ? now() + HUSHED_MS : 0;
      aloudUntil = softer ? 0 : now() + HUSHED_MS;
      return done(response, heard, { commands: [], say: hushedUntil ? 'Va bene, parlo piano.' : 'Va bene, eccomi.' });
    }
    const text = named(heard);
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
    const [presence, playing] = await Promise.all([gateway.desktopPresenceStatus(device, request), /volum|audio|music|bran|canzon|paus|play|alza|abbass|aument|diminu|riduc|ferma|riprend|riproduc|mut[oa]|silenz|metti|cuffi|cass[ea]|altoparl|televis|forte|sent|piano|bass|alt[oa]\b/i.test(text) ? sound() : null]);
    gateway.assertRequestAuthorized(request);
    const applications = applicationsOf(presence), world = { applications, before: presence?.before, swept: presence?.swept === true, sound: playing, now: now() }, orders = interpretOrder(text, world) || interpretOrder(text.replace(LEAD, ''), world);
    if (orders?.asks) asked = { device: device.id, commands: orders.asks, until: now() + ASKED_MS };
    if (orders) return done(response, heard, orders);
    const absent = notHere(text.replace(LEAD, ''), applications);
    if (absent) {
      const others = absent.rest ? interpretOrder(absent.rest, world) : null, also = others && !others.asks ? others : { commands: [], say: '' };
      return done(response, heard, { commands: also.commands, say: `Non trovo ${absent.name} tra i programmi del PC. ${also.say}`.trim() });
    }
    if (FILE_WORK.test(text) && gateway.onActionPlan && await gateway.isReady()) return gateway.json(response, 200, { commands: [{ do: 'task', instruction: text }], say: '' });
    const yes = AGREES.test(text) && /\?\s*$/.test(days.recent(1)[0]?.content || '');
    if ((yes || MAY_BE_ORDER(text)) && typeof gateway.onOrder === 'function' && await gateway.isReady()) {
      const signal = gateway.deviceRequestContexts.get(request)?.controller?.signal;
      let commands = [];
      try {
        const early = ahead?.text === text && ahead.device === device.id ? ahead.chosen : null;
        const chosen = await (early ? early.catch(() => readOrder(text, { applications, playing, signal })) : readOrder(text, { applications, playing, signal }));
        gateway.assertRequestAuthorized(request);
        if (chosen?.orders?.[0]?.do === 'resume' && !/\b(?:discorso|conversazione|argomento)\b/i.test(text)) return done(response, heard, resumeOrder(presence?.before, applications));
        commands = checkedOrders(chosen, applications, playing);
      } catch (error) { gateway.logger.warn?.('Ordine non interpretato dal modello.', { code: error?.code }); }
      gateway.assertRequestAuthorized(request);
      if (commands.some((entry) => entry.do === 'alarm' && ringsWrongDay(text, entry, now()))) return done(response, heard, { commands: [], say: TOO_FAR });
      if (commands.length) return done(response, heard, { commands, say: sentence(commands) });
    }
    return gateway.json(response, 200, { commands: [], say: '' });
  }

  // #endregion
  // #region Voce

  const quietly = () => hushedUntil > now() || (whispers && aloudUntil <= now());

  const vocabulary = () => `Nexus, apri ${[...programs, 'NexusNXS'].join(', ')}. Come sta il PC? Spegni il PC, accendi l'AI, volume al 30, cerca su YouTube.`;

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
        const text = !heardWell(result) ? '' : mendNames(String(result?.text || '').trim().slice(0, 4_000), [...programs, 'NexusNXS']);
        if (text) { whispers = whispered(audio) ?? whispers; void foresee(text, { request, device }); }
        return text ? gateway.json(response, 200, { text, ...(quietly() ? { soft: true } : {}) }) : gateway.json(response, 422, { error: 'Nessuna frase riconosciuta.', code: 'VOICE_NO_SPEECH' });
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

  /** La voce mentre nasce: i campioni partono appena pronti e chi ascolta non aspetta la fine della frase. */
  async function flow(request, response, { text, delivery, owner, headers, signal }) {
    let sent = 0, format = null, voiced = null;
    const pass = (audio) => {
      if (signal.aborted || response.destroyed) return;
      const wave = pcmWave(audio);
      if (!format) {
        gateway.assertRequestAuthorized(request);
        format = wave.format;
        voiced = floor.voice(text);
        response.writeHead(200, { 'Content-Type': `audio/pcm;rate=${format.readUInt32LE(4)};channels=${format.readUInt16LE(2)}`, ...headers });
      } else if (!wave.format.equals(format)) throw new Error('Formati vocali incompatibili.');
      sent += wave.data.length;
      if (sent > MAX_SPEECH_AUDIO) throw new Error('Risposta vocale troppo grande.');
      response.write(wave.data);
    };
    try {
      const speak = () => gateway.voiceSynthesizer({ text, language: 'it', delivery, gender: 'male', owner, signal, onChunk: (chunk) => pass(chunk.audio) });
      let whole;
      // Appena interrotto, la frase di prima può occupare la voce ancora per un attimo.
      for (let tries = 0; ; tries += 1) {
        try { whole = await speak(); break; }
        catch (error) { if (error?.code !== 'VOICE_BUSY' || format || signal.aborted || tries === 6) throw error; }
        await new Promise((resolve) => { setTimeout(resolve, 200); });
      }
      if (!format && whole?.audio) pass(whole.audio);
    } catch (error) {
      voiced?.(sent / format.readUInt32LE(8) * 1_000);
      if (error?.statusCode || error?.status) throw error;
      if (!format && !signal.aborted && !response.destroyed) return gateway.json(response, 503, { error: 'La voce non è pronta.', code: 'VOICE_BUSY' });
      // Frase interrotta a metà: chi ascolta se ne accorge dal collegamento chiuso.
      return response.destroy();
    }
    if (!format) return gateway.json(response, 503, { error: 'La voce non è pronta.', code: 'VOICE_BUSY' });
    voiced?.(sent / format.readUInt32LE(8) * 1_000);
    return response.end();
  }

  async function say(request, response, device) {
    const body = await gateway.body(request, 16 * 1024), text = speakable(plainText(body.text));
    if (!text) return gateway.json(response, 400, { error: 'Niente da dire.' });
    const delivery = quietly() ? 'whisper' : tones?.toneOf(text) || 'calm';
    // Ad AI spenta il PC non carica la voce: parla il telefono con la sua.
    if (gateway.aiPaused() || !gateway.voiceOutputAvailable()) return gateway.json(response, 503, { error: 'Voce del PC spenta.', code: 'VOICE_OFF' });
    const headers = { 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin' };
    if (body.flow === true) return whileOpen(response, (signal) => flow(request, response, { text, delivery, owner: device.id, headers, signal }));
    return whileOpen(response, async (signal) => {
      let audio;
      try { audio = Buffer.from((await gateway.voiceSynthesizer({ text, language: 'it', delivery, gender: 'male', owner: device.id, signal }))?.audio || []); }
      catch { audio = Buffer.alloc(0); }
      if (signal.aborted || response.destroyed) return undefined;
      gateway.assertRequestAuthorized(request);
      if (!audio.length || audio.length > MAX_SPEECH_AUDIO) return gateway.json(response, 503, { error: 'La voce non è pronta.', code: 'VOICE_BUSY' });
      response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length, ...headers });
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
    const line = gateway.deviceRequestContexts.get(request)?.controller?.signal, talk = floor.begin(device.id), { signal } = talk;
    // Se il discorso è passato a un altro dispositivo, chi lo ha lasciato non ferma la risposta.
    line?.addEventListener('abort', () => talk.left(device.id), { once: true });
    if (line?.aborted) talk.left(device.id);
    gateway.activeVoiceRequests.add(talk);
    const assertAuthorized = () => { signal?.throwIfAborted(); gateway.assertServing(); gateway.assertRequestAuthorized(request); };
    assertAuthorized();
    const lastAt = days.lastAt(), day = days.today(), told = days.told(), track = tones = createToneTrack();
    if (read.from === null) read.from = told[0]?.createdAt || 0;
    const { frame, close } = frames(response);
    const token = (plain) => { talk.token(plain); frame({ type: 'token', token: plain }); };
    try {
      const updated = await gateway.onMessage({
        conversation: { ...day, turns: told }, text, mode: 'fast', companion: { lastAt, recall: days.recall, forget: days.forget }, signal, assertAuthorized,
        device: { id: device.id, name: device.name }, report: (message) => { const phase = { type: 'phase', text: String(message || '').slice(0, 160), say: aloud(message) }; talk.phase(phase); frame(phase); },
        conversationPreferences: SPOKEN,
        onToken: (part) => { const plain = track.feed(part); if (plain && !signal.aborted) token(plain); }
      });
      assertAuthorized();
      const rest = track.feed('', true);
      if (rest) token(rest);
      const answer = withoutTones([...(updated?.turns || [])].reverse().find((turn) => turn.role === 'assistant')?.content || '');
      // Ciò che va dimenticato non torna nell'archivio con la richiesta stessa.
      if (answer) { if (explicitMemoryInstruction(text)?.action === 'forget') days.said('Dimentica una cosa.', 'Va bene.'); else days.said(text, String(answer)); }
      talk.end(String(answer));
      read.at = now();
      if (days.told()[0]?.createdAt !== read.from) void catchUp();
      learn();
      gateway.securityEvents.append('console.ask', { severity: 'info', deviceId: device.id, deviceName: device.name, detail: `${text.length} caratteri` });
      gateway.broadcast({ type: 'conversation', conversationId: day.id, updatedAt: now() }, 'chat');
      frame({ type: 'complete', message: String(answer) });
    } catch (error) {
      if (!signal.aborted) gateway.logger.warn?.('Risposta a voce non completata.', { code: error?.code });
      talk.end('', true);
      frame({ type: 'error', error: 'La risposta non è stata completata.' });
    } finally {
      gateway.activeVoiceRequests.delete(talk);
      close();
    }
    return undefined;
  }

  /** Una risposta un pezzo alla volta, con un segno di vita nelle attese. */
  function frames(response) {
    const frame = (event) => {
      if (response.destroyed || response.writableEnded) return;
      if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin' });
      response.write(`${JSON.stringify(event)}\n`);
    };
    frame({ type: 'start' });
    const heartbeat = setInterval(() => frame({ type: 'heartbeat' }), gateway.streamHeartbeatMs);
    heartbeat.unref?.();
    return { frame, close: () => { clearInterval(heartbeat); if (!response.writableEnded && !response.destroyed) response.end(); } };
  }

  /** La risposta cominciata altrove continua qui. */
  function follow(response, device) {
    const { frame, close } = frames(response);
    let leave = null;
    const finish = () => { leave?.(); close(); };
    leave = floor.follow(device.id, (event) => {
      if (event.type === 'error') frame({ type: 'error', error: 'La risposta non è stata completata.' });
      else frame(event.type === 'complete' ? { type: 'complete', message: '' } : event);
      if (event.type === 'complete' || event.type === 'error') close();
    });
    if (!leave) { frame({ type: 'complete', message: '' }); close(); return; }
    response.once('close', finish);
  }

  /** Aprendo da un altro dispositivo: che cosa si porta con sé. */
  function carried(device) {
    const moved = floor.open(device.id);
    if (!moved.same) return {};
    // La domanda rimasta aperta aspetta il sì di chi ha la parola adesso.
    if (asked) asked = { ...asked, device: device.id };
    if (moved.answer) return { carries: true };
    const last = days.recent(1)[0];
    return last?.role === 'assistant' && now() - last.createdAt < SAME_MOMENT_MS ? { last: speakable(last.content).slice(0, MAX_LAST) } : {};
  }

  // #endregion

  /** true se l'indirizzo era dell’assistente. Chiamato solo con un dispositivo già riconosciuto. */
  async function handle(request, response, { device, url, address }) {
    if (!url.pathname.startsWith(PREFIX)) return false;
    const route = url.pathname.slice(PREFIX.length);
    if (!Object.hasOwn(LIMITS, route) || request.method !== 'POST') { gateway.json(response, 404, { error: 'Risorsa non disponibile.' }); return true; }
    if (!gateway.hasScope(device, 'console') || !device.identity) { gateway.json(response, 403, { error: 'Autorizzazione Console richiesta.' }); return true; }
    if (!gateway.requestAllowed(`assistant:${device.id}:${route}`, LIMITS[route])) { gateway.json(response, 429, { error: 'Troppe richieste ravvicinate.' }); return true; }
    if (route === 'open') {
      const body = await gateway.body(request);
      await gateway.verifySensitiveDevice(device, 'assistant', body.deviceProof, request);
      gateway.assertRequestAuthorized(request);
      // Orecchio e voce si preparano adesso, non alla prima frase.
      gateway.voiceWarmUp?.();
      gateway.securityEvents.append('assistant.opened', { severity: 'info', address, deviceId: device.id, deviceName: device.name });
      gateway.json(response, 201, { pass: pass(device), hears: gateway.voiceInputAvailable(), speaks: gateway.voiceOutputAvailable() && !gateway.aiPaused(), ready: await gateway.isReady(), paused: gateway.aiPaused(), ...carried(device) });
      void catchUp();
      return true;
    }
    if (!admitted(device, request)) { gateway.json(response, 403, { error: 'Riapri la voce.', code: 'ASSISTANT_CLOSED' }); return true; }
    if (route === 'floor') {
      const moved = await whileOpen(response, (signal) => floor.wait(device.id, signal));
      if (!response.destroyed) gateway.json(response, 200, { moved });
      return true;
    }
    if (route === 'follow') { follow(response, device); return true; }
    if (route === 'hear' || route === 'understand' || route === 'ask') floor.use(device.id);
    if (route === 'hear') await hear(request, response, device);
    else if (route === 'understand') await understand(request, response, device);
    else if (route === 'say') await say(request, response, device);
    else if (route === 'afresh') { days.afresh(); gateway.json(response, 200, { afresh: true }); }
    else await ask(request, response, device);
    return true;
  }

  return Object.freeze({ handle, learn, removed: days.removed, forget: (deviceId) => { floor.forget(String(deviceId)); return passes.delete(String(deviceId)); } });
}

module.exports = { aloud, checkedOrders, createAssistantDesk, speakable };