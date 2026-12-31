/**
 * @module ai/providers/nexus-service-provider
 * @description Client HTTPS dell'edizione pubblica: l'inferenza resta sulla workstation NexusNXS.
 */
const crypto = require('node:crypto');
const { AIError, AI_ERROR_CODES, normalizeAIError } = require('../ai-errors');
const { validateChatRequest } = require('../ai-provider');
const { CircuitBreaker } = require('../circuit-breaker');
const { boundedResponseBytes } = require('../../security/bounded-response');
const { normalizeConversationPreferences } = require('../../shared/conversation-preferences');
const { HEADER: PRIVATE_HEADER } = require('../../remote/private-door');

// #region Configurazione e trasporto HTTPS pubblico

function publicServiceUrl(value) {
  const text = String(value || '').trim().replace(/\/+$/, '');
  if (!text) return '';
  let url;
  try { url = new URL(text); } catch { throw new AIError(AI_ERROR_CODES.CONFIGURATION_INVALID, 'Indirizzo del servizio NexusNXS non valido.', { provider: 'nexus-service' }); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.pathname !== '/') {
    throw new AIError(AI_ERROR_CODES.CONFIGURATION_INVALID, 'Il servizio NexusNXS deve usare un’origine HTTPS sicura.', { provider: 'nexus-service' });
  }
  return url.origin;
}

function publicActivityText(event) {
  return String(event?.activity?.text || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

const MAX_TEXT_CHARS = 12_000;
/** Un blocco di voce arriva al massimo a 3 MB, scritti in base64. */
const MAX_VOICE_FRAME = 4_400_000;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
/** Una locandina o un 4K possono richiedere più di una risposta scritta. */
const IMAGE_PATIENCE_MS = 200_000;
/**
 * Il servizio accetta domande fino a 12.000 caratteri: i materiali più lunghi (documenti allegati) e le immagini viaggiano
 * come allegati, invece di far rifiutare la richiesta o di sparire.
 */
function splitMaterials(content, images = []) {
  const attachments = (Array.isArray(images) ? images : []).slice(0, 2).map((data, index) => ({ name: `immagine-${index + 1}`, mime: imageMime(data), data }));
  if (content.length <= MAX_TEXT_CHARS) return { text: content, attachments };
  const cut = content.indexOf('\n\n');
  const question = cut > 0 && cut <= MAX_TEXT_CHARS - 200 ? content.slice(0, cut) : content.slice(0, 4_000);
  attachments.splice(1);
  attachments.push({ name: 'materiali.txt', mime: 'text/plain', data: Buffer.from(content.slice(question.length).slice(0, 118_000), 'utf8').toString('base64') });
  return { text: `${question}\n\n(I materiali sono nell’allegato.)`, attachments };
}
const imageMime = (data) => (String(data).startsWith('iVBOR') ? 'image/png' : String(data).startsWith('UklGR') ? 'image/webp' : 'image/jpeg');

class NexusServiceProvider {
  constructor(config = {}) {
    this.name = 'nexus-service';
    this.conversationPreferences = normalizeConversationPreferences(config.personalization);
    this.baseUrl = publicServiceUrl(config.service?.baseUrl);
    this.fallbackUrls = (config.service?.fallbackUrls || []).map(publicServiceUrl).filter(Boolean).filter((url) => url !== this.baseUrl);
    this.activeBaseUrl = this.baseUrl;
    this.timeoutMs = Number(config.service?.timeoutMs || 120_000);
    this.currentModel = config.chatModel || 'automatic';
    this.installationId = config.service?.installationId || crypto.randomUUID();
    /** Sul PC del proprietario: indirizzo interno e chiave del suo server, riletti a ogni ingresso. Altrove null. */
    this.privateDoor = typeof config.service?.privateDoor === 'function' ? config.service.privateDoor : () => null;
    this.token = '';
    this.tokenExpiresAt = 0;
    this.tokenBootstrap = null;
    this.breakers = new Map();
    this.lifecycleController = new AbortController();
  }

  async initialize(config = {}) {
    this.conversationPreferences = normalizeConversationPreferences(config.personalization, this.conversationPreferences);
    if (this.lifecycleController.signal.aborted) this.lifecycleController = new AbortController();
    this.baseUrl = publicServiceUrl(config.service?.baseUrl ?? this.baseUrl);
    this.fallbackUrls = (config.service?.fallbackUrls || this.fallbackUrls || []).map(publicServiceUrl).filter(Boolean).filter((url) => url !== this.baseUrl);
    if (![this.privateDoor()?.url, this.baseUrl, ...this.fallbackUrls].includes(this.activeBaseUrl)) this.activeBaseUrl = this.baseUrl;
    this.timeoutMs = Number(config.service?.timeoutMs || this.timeoutMs);
    this.currentModel = config.chatModel || this.currentModel || 'automatic';
    return this.getCapabilities();
  }

  getCapabilities() { return { chat: true, streaming: true, tools: true, vision: true, voiceTranscription: true, voiceSynthesis: true, embeddings: false, modelManagement: false, remoteInference: true }; }
  getCurrentModel() { return this.currentModel; }
  breaker(endpoint) {
    if (!this.breakers.has(endpoint)) this.breakers.set(endpoint, new CircuitBreaker());
    return this.breakers.get(endpoint);
  }
  endpointCandidates(excluded = new Set()) {
    // Da dentro, se il server è su questo PC: non serve che l'ingresso pubblico sia aperto.
    return [this.privateDoor()?.url, this.activeBaseUrl, this.baseUrl, ...this.fallbackUrls]
      .filter((value, index, list) => value && list.indexOf(value) === index && !excluded.has(value));
  }

  async request(path, options = {}) {
    if (!this.baseUrl) throw new AIError(AI_ERROR_CODES.PROVIDER_UNAVAILABLE, 'Il servizio NexusNXS non è ancora configurato.', { provider: this.name, retryable: true });
    const mayFailOver = options.health === true || options.failover === true || path === '/api/guest/bootstrap';
    const excluded = options.excludeEndpoints instanceof Set ? options.excludeEndpoints : new Set(options.excludeEndpoints || []);
    const endpoints = mayFailOver ? this.endpointCandidates(excluded) : [this.activeBaseUrl || this.baseUrl].filter((endpoint) => !excluded.has(endpoint));
    let lastError;
    let declared = null;
    const door = path === '/api/guest/bootstrap' ? this.privateDoor() : null;
    for (const endpoint of endpoints) {
      const breaker = this.breaker(endpoint);
      if (!breaker.permit()) { lastError = Object.assign(new Error('Endpoint temporaneamente sospeso.'), { code: 'CIRCUIT_OPEN' }); continue; }
      try {
        const { health: _health, failover: _failover, excludeEndpoints: _excludeEndpoints, patience: _patience, ...fetchOptions } = options;
        const response = await fetch(`${endpoint}${path}`, {
          ...fetchOptions,
          headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}), ...(door && endpoint === door.url ? { [PRIVATE_HEADER]: door.key } : {}) },
          signal: AbortSignal.any([
            this.lifecycleController.signal,
            ...(options.signal ? [options.signal] : []),
            AbortSignal.timeout(options.health ? Math.min(this.timeoutMs, 5_000) : options.patience || this.timeoutMs)
          ])
        });
        // Un server che risponde «AI spenta» o «in accensione» è sano: non è un guasto e non va sospeso.
        if (options.health === true && response.status === 503) {
          const status = await response.clone().json().then((body) => body?.status, () => '');
          if (['paused', 'warming'].includes(status)) {
            breaker.success();
            declared ??= Object.assign(new Error('HTTP 503'), { declaredStatus: status });
            lastError = declared;
            continue;
          }
        }
        if (response.status >= 500) {
          breaker.failure();
          if (mayFailOver) { lastError = new Error(`HTTP ${response.status}`); continue; }
        } else breaker.success();
        this.activeBaseUrl = endpoint;
        Object.defineProperty(response, 'nexusEndpoint', { value: endpoint, configurable: true });
        return response;
      } catch (error) { breaker.failure(); lastError = error; if (!mayFailOver) throw error; }
    }
    throw declared || lastError || new Error('Servizio NexusNXS non raggiungibile.');
  }

  // #endregion

  // #region Contratto provider e sessione guest

  async health() {
    const started = performance.now();
    try {
      let response = await this.request('/readyz', { health: true });
      // Compatibilita con gateway installati prima dell'introduzione della
      // readiness separata: alcune versioni non esponevano /readyz (404),
      // altre lo proteggevano per errore (401). Ogni altro stato resta un
      // errore reale e non viene mascherato dal controllo di liveness.
      if (response.status === 401 || response.status === 404) {
        response = await this.request('/healthz', { health: true });
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { ok: true, status: 'ready', provider: this.name, latencyMs: Math.round(performance.now() - started) };
    } catch (error) {
      return { ok: false, status: error?.declaredStatus || 'offline', provider: this.name, latencyMs: Math.round(performance.now() - started), error: normalizeAIError(error, this.name).toPublic() };
    }
  }

  async listModels() {
    // Con la propria chiave il server può aggiungere ciò che riserva a questa installazione.
    const token = this.tokenExpiresAt > Date.now() ? this.token : '';
    const response = await this.request('/api/models', { health: true, ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) });
    if (!response.ok) throw new AIError(AI_ERROR_CODES.PROVIDER_UNAVAILABLE, 'Modelli NexusNXS non disponibili.', { provider: this.name, retryable: true });
    const body = await response.json();
    return (Array.isArray(body.models) ? body.models : []).slice(0, 32).map((model) => ({
      id: String(model.id || model.name), name: String(model.name || model.id), provider: this.name, ...(model.mode === 'peak' ? { peak: true } : {}),
      capabilities: { chat: true, streaming: true, embeddings: false }, remote: true, available: model.available !== false
    }));
  }

  async setModel(value) { this.currentModel = String(value || 'automatic').slice(0, 128); return { id: this.currentModel, name: this.currentModel, provider: this.name }; }
  async createModel() { throw new AIError(AI_ERROR_CODES.CONFIGURATION_INVALID, 'La creazione dei modelli è riservata all’ambiente sviluppatore.', { provider: this.name }); }
  async pullModel() { throw new AIError(AI_ERROR_CODES.CONFIGURATION_INVALID, 'I modelli vengono gestiti dal servizio NexusNXS.', { provider: this.name }); }
  async preloadModel() {
    await this.ensureToken();
    return { status: 'ready', remote: true, warmed: true, endpoint: this.activeBaseUrl || this.baseUrl };
  }
  async embed() { throw new AIError(AI_ERROR_CODES.EMBEDDING_UNSUPPORTED, 'La ricerca locale usa l’indice lessicale protetto.', { provider: this.name }); }

  async transcribeAudio(audio, { language = 'auto', signal } = {}, retried = false) {
    const bytes = Buffer.isBuffer(audio) ? audio : Buffer.from(audio || []);
    if (bytes.byteLength < 44 || bytes.byteLength > 2_000_000 || bytes.subarray(0, 4).toString('ascii') !== 'RIFF') {
      throw new AIError(AI_ERROR_CODES.CONFIGURATION_INVALID, 'Registrazione vocale non valida.', { provider: this.name });
    }
    const token = await this.ensureToken(retried);
    const response = await this.request('/api/guest/voice/transcribe', {
      method: 'POST', body: bytes, signal, failover: true,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav', 'X-Nexus-Language': String(language || 'auto').slice(0, 16) }
    });
    if (response.status === 401 && !retried) {
      this.token = ''; this.tokenExpiresAt = 0;
      return this.transcribeAudio(bytes, { language, signal }, true);
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.PROVIDER_UNAVAILABLE;
      throw new AIError(code, result.error || 'Trascrizione NexusNXS non disponibile.', { provider: this.name, retryable: response.status >= 429 });
    }
    return { ...result, text: String(result.text || '').trim(), language: String(result.language || language || 'auto'), backend: 'nexus-service', available: true, local: false };
  }

  /** La voce del servizio, mentre nasce: ogni blocco è una WAV intera, in ordine. */
  async synthesizeSpeech({ text, language = 'it', gender = 'male', delivery = 'warm', signal, onChunk } = {}, retried = false) {
    const token = await this.ensureToken(retried);
    const response = await this.request('/api/guest/voice/synthesize', { method: 'POST', signal, body: JSON.stringify({ text, language, gender, delivery }),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/x-ndjson' } });
    if (response.status === 401 && !retried) { this.token = ''; this.tokenExpiresAt = 0; return this.synthesizeSpeech({ text, language, gender, delivery, signal, onChunk }, true); }
    const unavailable = () => new AIError(response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.PROVIDER_UNAVAILABLE, 'Voce NexusNXS non disponibile.', { provider: this.name, retryable: true });
    if (!response.ok || !response.body) { await response.body?.cancel?.().catch(() => {}); throw unavailable(); }
    const decoder = new TextDecoder();
    let held = '', segments = 0, done = false;
    for await (const part of response.body) {
      held += decoder.decode(part, { stream: true });
      if (held.length > MAX_VOICE_FRAME) throw unavailable();
      const lines = held.split('\n');
      held = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const frame = JSON.parse(line);
        if (frame.type === 'done') { done = true; continue; }
        if (frame.type !== 'audio' || frame.index !== segments) throw unavailable();
        segments += 1;
        await onChunk?.({ backend: this.name, mimeType: 'audio/wav', audio: Buffer.from(String(frame.audio || ''), 'base64') });
      }
    }
    if (!done || !segments) throw unavailable();
    return { backend: this.name, streamed: true, segments };
  }

  /** Brani di un documento: tornano tradotti uno per uno. */
  async translateTexts(request, { signal } = {}, retried = false) {
    const token = await this.ensureToken(retried);
    const response = await this.request('/api/guest/translate', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal, body: JSON.stringify(request) });
    if (response.status === 401 && !retried) { this.token = ''; this.tokenExpiresAt = 0; return this.translateTexts(request, { signal }, true); }
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(body.texts)) throw new AIError(response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.PROVIDER_UNAVAILABLE, String(body.error || 'Traduzione non disponibile.').slice(0, 240), { provider: this.name, retryable: response.status >= 422 });
    return body.texts.map(String);
  }

  /** Il servizio crea immagini in questo momento? */
  async imageCapability() {
    const response = await this.request('/api/capabilities', { health: true });
    const found = (await response.json().catch(() => ({}))).capabilities?.find?.((item) => item.id === 'image-generation');
    const available = ['available', 'degraded'].includes(found?.state);
    return { available, edit: available && found.mode === 'edit' };
  }

  async warmImages() {
    const token = await this.ensureToken();
    await (await this.request('/api/guest/images/warm', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' })).body?.cancel?.();
  }

  /** Immagine creata dal servizio: file e descrizione effettiva. */
  async createImage({ image, ...request }, { signal } = {}, retried = false) {
    const token = await this.ensureToken(retried);
    const response = await this.request('/api/guest/images/generate', { method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'image/*' }, signal, patience: IMAGE_PATIENCE_MS,
      body: JSON.stringify({ ...request, ...(image ? { image: Buffer.from(image).toString('base64') } : {}) }) });
    if (response.status === 401 && !retried) { this.token = ''; this.tokenExpiresAt = 0; return this.createImage({ image, ...request }, { signal }, true); }
    if (!response.ok) throw new AIError(response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.PROVIDER_UNAVAILABLE, String((await response.json().catch(() => ({}))).error || 'Generazione immagine non riuscita.').slice(0, 240), { provider: this.name, retryable: false });
    const mime = String(response.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(?:png|jpeg|webp)$/.test(mime)) throw new AIError(AI_ERROR_CODES.PROVIDER_UNAVAILABLE, 'Il servizio non ha restituito un’immagine valida.', { provider: this.name });
    let prompt = request.prompt;
    try { prompt = decodeURIComponent(response.headers.get('x-nexus-image-prompt') || '') || prompt; } catch { /* resta la descrizione di partenza */ }
    return { bytes: await boundedResponseBytes(response, MAX_IMAGE_BYTES), mime, prompt };
  }

  async ensureToken(force = false) {
    if (this.token && !force && this.tokenExpiresAt > Date.now() + 5 * 60_000) return this.token;
    if (this.tokenBootstrap) return this.tokenBootstrap;
    this.tokenBootstrap = (async () => {
      const response = await this.request('/api/guest/bootstrap', { method: 'POST', body: JSON.stringify({ installationId: this.installationId }) });
      const body = await response.json().catch(() => ({}));
      if (body.code === 'OWNER_ONLY') throw Object.assign(new AIError(AI_ERROR_CODES.PROVIDER_UNAVAILABLE, 'Questa AI è privata.', { provider: this.name, retryable: false }), { ownerOnly: true });
      if (!response.ok || !body.token) throw new AIError(response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.PROVIDER_UNAVAILABLE, body.error || 'Sessione NexusNXS non disponibile.', { provider: this.name, retryable: true });
      this.token = String(body.token);
      this.tokenExpiresAt = Number(body.expiresAt || 0);
      return this.token;
    })();
    try { return await this.tokenBootstrap; }
    finally { this.tokenBootstrap = null; }
  }

  /** Il servizio riconosce questa installazione? null se ora non risponde. */
  async admitted() {
    try {
      const token = await this.ensureToken();
      // Una chiave già in tasca non dice se l'ingresso è ancora aperto: lo dice il server.
      const response = await this.request('/api/status', { health: true, headers: { Authorization: `Bearer ${token}` } });
      if (response.status === 403 && (await response.json().catch(() => ({}))).code === 'OWNER_ONLY') { this.token = ''; this.tokenExpiresAt = 0; return false; }
      return response.ok ? true : null;
    } catch (error) { return error?.ownerOnly === true ? false : null; }
  }

  payload(request) {
    const messages = request.messages.filter((message) => message.role === 'user' || message.role === 'assistant');
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    const { text, attachments } = splitMaterials(lastUser?.content || request.messages.at(-1)?.content || '', lastUser?.images);
    return {
      text,
      ...(attachments.length ? { attachments } : {}),
      ...(request.effort && request.effort !== 'medium' ? { effort: request.effort } : {}),
      ...(request.canDraw === true ? { canDraw: true } : {}),
      ...(request.canSave === true ? { canSave: true } : {}),
      history: messages.slice(0, -1).slice(-24),
      mode: request.peak === true ? 'peak' : request.mode === 'deep' ? 'deep' : 'fast',
      model: String(request.model || this.currentModel || 'automatic').slice(0, 128),
      conversationPreferences: this.conversationPreferences,
      clientMessageId: crypto.createHash('sha256').update(request.requestId).digest('hex').slice(0, 40)
    };
  }

  async authorized(path, request, retried = false, transport = {}) {
    const token = await this.ensureToken(retried);
    const response = await this.request(path, {
      method: 'POST', body: JSON.stringify({ ...this.payload(request), ...(transport.cursor ? { cursor: transport.cursor } : {}) }),
      headers: { Authorization: `Bearer ${token}` }, signal: request.signal,
      failover: transport.failover === true, excludeEndpoints: transport.excludeEndpoints
    });
    if (response.status === 401 && !retried) {
      this.token = ''; this.tokenExpiresAt = 0;
      return this.authorized(path, request, true, transport);
    }
    return response;
  }

  /**
   * Un passo dell'agente: il servizio sceglie lo strumento successivo o risponde. Viaggiano i nomi degli strumenti e la
   * trascrizione del turno; le istruzioni di sistema e gli schemi restano sul server.
   */
  async agentStep(request, retried = false) {
    const valid = validateChatRequest(request);
    const names = (valid.tools || []).map((tool) => tool.function.name);
    const applications = valid.tools?.find((tool) => tool.function.name === 'pc-open-application')?.function.parameters.properties?.application?.enum || [];
    const token = await this.ensureToken(retried);
    const response = await this.request('/api/guest/agent/step', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: valid.signal,
      body: JSON.stringify({ messages: valid.messages.filter((message) => message.role !== 'system'), tools: names, applications, mode: valid.mode === 'deep' ? 'deep' : 'fast', conversationPreferences: this.conversationPreferences })
    });
    if (response.status === 401 && !retried) { this.token = ''; this.tokenExpiresAt = 0; return this.agentStep(request, true); }
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.message) throw new AIError(response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.PROVIDER_UNAVAILABLE, String(body.error || 'Il servizio NexusNXS non ha completato il passo.').slice(0, 240), { provider: this.name, retryable: response.status >= 429 });
    const allowed = new Set(names);
    const toolCalls = (Array.isArray(body.message.toolCalls) ? body.message.toolCalls : []).filter((call) => allowed.has(call?.name)).slice(0, 4)
      .map((call, index) => ({ id: String(call.id || `call_${index}`).slice(0, 64), name: call.name, arguments: call.arguments && typeof call.arguments === 'object' && !Array.isArray(call.arguments) ? call.arguments : {} }));
    return { message: { role: 'assistant', content: String(body.message.content || ''), ...(toolCalls.length ? { toolCalls } : {}) }, model: this.currentModel, provider: this.name, requestId: valid.requestId, usage: body.usage || {} };
  }

  async chat(request) {
    // Anche la risposta finale di un turno con strumenti passa di qui: il percorso ordinario perderebbe i risultati.
    if (request.tools?.length || request.messages?.some((message) => message.role === 'tool')) return this.agentStep(request);
    // Il contratto resta non-stream per il chiamante, ma il trasporto usa lo
    // stesso NDJSON resiliente del rendering progressivo. I heartbeat evitano
    // che proxy e client chiudano una risposta lunga mentre il modello sta
    // ancora ragionando; streamChat ricompone poi il messaggio finale senza
    // esporre frame intermedi al chiamante.
    return this.streamChat(request);
  }

  async streamChat(request, handlers = {}) {
    const valid = validateChatRequest(request);
    handlers.onStart?.({ requestId: valid.requestId, provider: this.name, model: this.currentModel });
    let content = '';
    let delivered = false;
    let lastActivity = '';
    const excludedEndpoints = new Set();
    while (excludedEndpoints.size < Math.max(1, this.endpointCandidates().length)) {
      let response;
      try {
        response = await this.authorized('/api/guest/messages/stream', valid, false, { failover: true, excludeEndpoints: excludedEndpoints, cursor: 0 });
        if (!response.ok || !response.body) throw new AIError(response.status === 429 ? AI_ERROR_CODES.RATE_LIMITED : AI_ERROR_CODES.STREAM_INTERRUPTED, 'Connessione al servizio NexusNXS interrotta.', { provider: this.name, retryable: true });
        const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
          const lines = buffer.split('\n');
          if (!done) buffer = lines.pop();
          else buffer = '';
          for (const raw of lines) {
            if (!raw.trim()) continue;
            const event = JSON.parse(raw);
            if (event.type === 'phase') {
              const activity = publicActivityText(event);
              if (activity && activity !== lastActivity) {
                lastActivity = activity;
                handlers.onActivity?.({ text: activity, step: String(event.activity?.step || '') });
              }
            }
            if (event.type === 'thought' && event.text) handlers.onThinking?.(String(event.text).slice(0, 4_000));
            if (event.type === 'research') handlers.onResearch?.(event);
            if (event.type === 'sources' && Array.isArray(event.sources)) handlers.onSources?.(event.sources.slice(0, 12));
            if (event.type === 'token') {
              const token = String(event.token || '');
              if (token) { delivered = true; content += token; handlers.onToken?.(token); }
            }
            if (event.type === 'error') throw new AIError(AI_ERROR_CODES.STREAM_INTERRUPTED, String(event.error || 'Risposta non completata.'), { provider: this.name, retryable: !delivered });
            if (event.type === 'complete' && event.message) content = String(event.message);
          }
          if (done) break;
        }
        const result = { message: { role: 'assistant', content }, model: this.currentModel, provider: this.name, requestId: valid.requestId };
        handlers.onComplete?.(result); return result;
      } catch (error) {
        const endpoint = response?.nexusEndpoint;
        if (endpoint) { excludedEndpoints.add(endpoint); this.breaker(endpoint).failure(); }
        // request() ha già attraversato tutti gli endpoint quando non esiste
        // una Response associata all'errore: un altro giro sarebbe identico.
        if (!endpoint) throw normalizeAIError(error, this.name);
        const alternativesRemain = this.endpointCandidates(excludedEndpoints).length > 0;
        // Una volta emesso il primo token il cambio endpoint sarebbe visibile e
        // potrebbe duplicare testo. L'errore resta riprendibile usando lo stesso
        // clientMessageId, ma non viene mai ritentato automaticamente qui.
        if (delivered || !alternativesRemain || error?.code === AI_ERROR_CODES.RATE_LIMITED || error?.code === AI_ERROR_CODES.REQUEST_CANCELLED) throw normalizeAIError(error, this.name);
      }
    }
    throw new AIError(AI_ERROR_CODES.STREAM_INTERRUPTED, 'Connessione al servizio NexusNXS interrotta.', { provider: this.name, retryable: true });
  }

  async submitFeedback(example, retried = false) {
    if (example?.consent !== true) throw new AIError(AI_ERROR_CODES.CONFIGURATION_INVALID, 'Consenso esplicito richiesto per il contributo.', { provider: this.name });
    const token = await this.ensureToken(retried);
    const body = {
      requestId: String(example.requestId || '').slice(0, 128), prompt: String(example.prompt || '').slice(0, 12_000),
      response: String(example.response || '').slice(0, 20_000), originalResponse: String(example.originalResponse || '').slice(0, 20_000),
      model: String(example.model || 'automatic').slice(0, 128), mode: example.mode === 'deep' ? 'deep' : 'fast', consent: true
    };
    const response = await this.request('/api/guest/feedback', { method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401 && !retried) { this.token = ''; this.tokenExpiresAt = 0; return this.submitFeedback(example, true); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.status !== 'received') throw new AIError(AI_ERROR_CODES.PROVIDER_INVALID_RESPONSE, result.error || 'Contributo non ricevuto.', { provider: this.name, retryable: response.status >= 500 });
    return result;
  }

  cancel() { return true; }
  async shutdown() { this.token = ''; this.tokenExpiresAt = 0; this.tokenBootstrap = null; this.lifecycleController.abort(); }

  // #endregion
}

module.exports = { NexusServiceProvider, splitMaterials, publicActivityText, publicServiceUrl };
