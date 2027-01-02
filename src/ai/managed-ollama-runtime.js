/**
 * @module ai/managed-ollama-runtime
 * @description Avvia il runtime Ollama privato incluso in NEXUSNXS senza interferire con installazioni globali.
 */
// #region 01 — Processo gestito

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { auditOllamaRuntimeAsync, createScanMemo } = require('./ollama-runtime-security');
const { AIError, AI_ERROR_CODES } = require('./ai-errors');

/**
 * Con almeno 16 GB di RAM i pesi passano dal disco alla scheda video senza attraversare la cache di Windows: su
 * RX 9070 XT con Gemma 4 26B il modello è pronto in 8,9 s invece di 13,5, a parità di memoria e velocità di risposta.
 * Con meno RAM resta la mappatura del file, che il sistema può liberare quando serve.
 */
const DIRECT_LOAD = os.totalmem() >= 15 * 1024 ** 3;

/**
 * MiB lasciati liberi nella scheda video per il lettore di immagini (circa 1.315) e un piccolo margine. Il valore di
 * serie ne chiedeva 2.171: Gemma 4 26B mancava il traguardo di poco e a ogni avvio si cercavano incastri per 2,5 s.
 * Misurato su RX 9070 XT: modello pronto in 6,5 s invece di 8,9, stessa velocità di risposta. Se la memoria è
 * occupata da altro, la ricerca dell'incastro resta attiva come protezione.
 */
const GPU_RESERVE_MIB = 1536;

/** Libreria della scheda video scritta da Ollama nel registro: 'rocm_v7_1', oppure '' se usa altro (CPU, Vulkan…). */
function detectedGpuLibrary(log) {
  const line = String(log || '').split('\n').filter((entry) => entry.includes('msg="inference compute"')).at(-1) || '';
  return /library=ROCm\b/.test(line) ? /libdirs=\S*?\b(rocm_v\d+(?:_\d+)*)\b/.exec(line)?.[1] || '' : '';
}

/**
 * Pausa del motore AI salvata dal proprietario: valida se decisa dopo l'ultimo avvio del PC e, se a tempo, non
 * ancora scaduta. Letta anche dal punto di ripristino (Desktop Bridge) quando il server è spento.
 */
function readSavedAiPause(filePath, { bootTimeMs = Date.now() - os.uptime() * 1000, now = Date.now() } = {}) {
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const pausedAt = Date.parse(saved?.pausedAt);
    const until = Number(saved?.until) || 0;
    if (!Number.isFinite(pausedAt) || pausedAt < bootTimeMs || (until && until <= now)) return null;
    return { pausedAt, until, reason: saved?.reason === 'boot' ? 'boot' : 'owner' };
  } catch { return null; }
}

/**
 * Segna l'avvio del PC come già gestito; true solo la prima volta per ogni accensione. `os.uptime` è arrotondato,
 * quindi l'istante ha 2 minuti di tolleranza; ma un segno lasciato prima di questo avvio è di un'altra accensione,
 * anche se il PC si è spento di colpo e riacceso subito.
 */
function claimBootStart(markerPath, bootTimeMs = Date.now() - os.uptime() * 1000) {
  if (!markerPath) return false;
  try {
    const saved = JSON.parse(fs.readFileSync(markerPath, 'utf8')), previous = Number(saved?.bootTimeMs);
    const earlier = Number(saved?.claimedAt) < bootTimeMs;
    if (Number.isFinite(previous) && !earlier && Math.abs(previous - bootTimeMs) < 120_000) return false;
  } catch { /* Nessun avvio registrato. */ }
  try {
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(markerPath, JSON.stringify({ bootTimeMs: Math.round(bootTimeMs), claimedAt: Date.now() }));
  } catch { return false; }
  return true;
}

function managedRuntimeSecurityUsage({ serverMode = false, isPackaged = true } = {}) {
  return !serverMode && isPackaged === false ? 'development' : 'distribution';
}

async function assertRuntimeAdmission(runtime, { provider, requireDistribution = false } = {}) {
  const localProvider = provider === 'ollama';
  if (!runtime?.enabled && !(requireDistribution && localProvider)) return;
  const state = runtime && await runtime.ensureHealthy({ requireDistribution });
  if (state?.reason === 'runtime-paused') {
    throw new AIError(AI_ERROR_CODES.PROVIDER_UNAVAILABLE,
      'L’AI è spenta. Riaccendila da Control per continuare.',
      { provider: provider || 'ollama', retryable: false });
  }
  if (state?.available !== true) {
    throw new AIError(AI_ERROR_CODES.PROVIDER_UNAVAILABLE,
      'Il runtime AI non ha superato i controlli necessari per questa sessione.',
      { provider: provider || 'ollama', retryable: false });
  }
}

const RUNTIME_ENV_KEYS = Object.freeze([
  'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP',
  'USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'LANG', 'LC_ALL'
]);

function parseExcludedTcpPortRanges(output) {
  return String(output || '').split(/\r?\n/).map((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s*\*?\s*$/.exec(line);
    return match ? [Number(match[1]), Number(match[2])] : null;
  }).filter(Boolean);
}

/** Evita le porte riservate dinamicamente da Hyper-V, WSL o servizi Windows. */
function selectManagedRuntimePort(pid = process.pid, {
  platform = process.platform,
  runProcess = spawnSync
} = {}) {
  const rangeStart = 12_000;
  const rangeSize = 8_000;
  const preferred = rangeStart + (Math.abs(Number(pid) || 0) % rangeSize);
  if (platform !== 'win32') return preferred;
  let excluded = [];
  try {
    const result = runProcess('netsh.exe', ['interface', 'ipv4', 'show', 'excludedportrange', 'protocol=tcp'], {
      encoding: 'utf8', windowsHide: true, timeout: 5_000, maxBuffer: 512 * 1024
    });
    if (result?.status === 0) excluded = parseExcludedTcpPortRanges(result.stdout);
  } catch { /* Un sistema senza netsh usa comunque il fallback deterministico. */ }
  for (let offset = 0; offset < rangeSize; offset += 1) {
    const candidate = rangeStart + ((preferred - rangeStart + offset) % rangeSize);
    if (!excluded.some(([start, end]) => candidate >= start && candidate <= end)) return candidate;
  }
  return 11_435;
}

/**
 * La UI desktop separata non avvia un secondo runtime: riusa quello del Core vivo indicato dal lock
 * locale, sulla porta che il Core deriva dal proprio PID. Solo loopback; '' se il Core non c'è.
 */
function coreRuntimeBaseUrl(descriptor, {
  isAlive = () => false,
  selectPort = selectManagedRuntimePort,
  selfPid = process.pid
} = {}) {
  const pid = Number(descriptor?.pid);
  if (!Number.isInteger(pid) || pid <= 0 || pid === selfPid || !isAlive(pid, descriptor)) return '';
  return `http://127.0.0.1:${selectPort(pid)}`;
}

function sanitizedRuntimeEnvironment(source = process.env) {
  const safe = {};
  for (const key of RUNTIME_ENV_KEYS) {
    if (typeof source[key] === 'string' && source[key]) safe[key] = source[key];
  }
  return safe;
}

function terminateOwnedProcessTree(child, platform = process.platform, runTaskkill = spawnSync) {
  if (!child) return false;
  if ((child.exitCode !== undefined && child.exitCode !== null)
    || (child.signalCode !== undefined && child.signalCode !== null)) return false;
  if (platform === 'win32' && Number.isInteger(child.pid) && child.pid > 0) {
    try {
      const result = runTaskkill('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 5_000
      });
      if (result?.status === 0) return true;
    } catch { /* Il fallback nativo gestisce anche taskkill non disponibile. */ }
  }
  try {
    if (typeof child.kill !== 'function') return false;
    return child.kill('SIGKILL') !== false;
  } catch {
    return false;
  }
}

class ManagedOllamaRuntime {
  constructor(options = {}) {
    this.enabled = options.enabled === true;
    this.gpuReserveMib = GPU_RESERVE_MIB + Math.max(0, Number(options.voiceReserveMib) || 0);
    this.resourcesPath = options.resourcesPath;
    this.executableOverride = options.executablePath ? path.resolve(options.executablePath) : '';
    this.userDataPath = options.userDataPath;
    this.logger = options.logger;
    this.host = options.host || '127.0.0.1';
    this.port = Number(options.port) || 11435;
    this._modelsPath = options.modelsPath || null;
    this.runtimeTuning = options.runtimeTuning || null;
    this.process = null;
    this.ownedProcess = false;
    this.restartAttempts = 0;
    this.lastRestartAt = 0;
    this.platform = options.platform || process.platform;
    this.spawnProcess = options.spawnProcess || spawn;
    this.runtimeSecurityCheck = options.runtimeSecurityCheck || auditOllamaRuntimeAsync;
    this.admissionController = null;
    // Accensione rapida: scansioni recenti dello stesso binario (solo in RAM) e pre-verifica a motore spento.
    this.scanMemo = options.scanMemo === undefined ? createScanMemo() : options.scanMemo;
    this.preparing = null;
    this.prepareController = null;
    this.lastPrepareAt = 0;
    this.lastScanReused = false;
    const securityUsage = options.securityUsage ?? 'distribution';
    if (!['development', 'distribution'].includes(securityUsage)) throw new TypeError('Profilo sicurezza runtime non valido.');
    Object.defineProperty(this, 'securityUsage', { value: securityUsage, enumerable: true });
    this.runtimeAdmitted = false;
    // Limita taskkill al PID creato da questa istanza: un servizio Ollama
    // installato o avviato dall'utente non viene mai terminato da NexusNXS.
    this.terminateProcess = options.terminateProcess
      || ((child) => terminateOwnedProcessTree(child, this.platform, options.runTaskkill || spawnSync));
    this.lifecycleGeneration = 0;
    this.disposed = false;
    // Spento di proposito dal proprietario (Control): niente avvii né autoriparazioni finché non lo riaccende.
    // La scelta sopravvive ai riavvii del server (watchdog, aggiornamenti). Dopo un avvio di Windows conta
    // `pauseAfterBoot`: in modalità server il motore resta spento finché il proprietario non lo accende.
    this.pauseStatePath = options.pauseStatePath === undefined
      ? (this.userDataPath ? path.join(this.userDataPath, 'runtime', 'ai-paused.json') : null)
      : options.pauseStatePath;
    this.bootTimeMs = Number.isFinite(options.bootTimeMs) ? options.bootTimeMs : Date.now() - os.uptime() * 1000;
    // Pausa a tempo (Control: 1, 2 o 4 ore): a scadenza il motore si riaccende da solo tramite onPauseEnd.
    this.pausedUntil = 0;
    this.pauseTimer = null;
    this.onPauseEnd = null;
    this.pauseAfterBoot = options.pauseAfterBoot === true;
    this.bootMarkerPath = this.pauseStatePath ? path.join(path.dirname(this.pauseStatePath), 'ai-boot-start.json') : null;
    // Perché il motore è spento: 'boot' (accensione del PC) o 'owner' (scelta da Control); vuoto se acceso.
    this.pauseReason = '';
    this.paused = this.enabled && this.readSavedPause();
    this.startPromise = null;
    // Un processo vivo ma lento non si uccide al primo controllo mancato: si conferma con attese più lunghe.
    this.confirmAttempts = Number.isInteger(options.confirmAttempts) ? options.confirmAttempts : 3;
    this.confirmDelayMs = Number.isFinite(options.confirmDelayMs) ? options.confirmDelayMs : 2_000;
    this.confirmTimeoutMs = Number.isFinite(options.confirmTimeoutMs) ? options.confirmTimeoutMs : 5_000;
    this.confirmPromise = null;
    // Cronologia breve dei controlli mancati, per il pannello salute: solo tipo e ora, nessun contenuto.
    this.healthEvents = [];
    this.logPath = options.logPath === undefined
      ? (this.userDataPath ? path.join(this.userDataPath, 'logs', 'ollama-runtime.log') : null)
      : options.logPath;
    // Libreria della scheda video trovata all'ultimo avvio: cercarle tutte ogni volta costa circa 3 secondi.
    this.gpuLibraryPath = this.userDataPath ? path.join(this.userDataPath, 'runtime', 'gpu-library.json') : null;
  }

  readGpuLibrary(version) {
    try {
      const saved = JSON.parse(fs.readFileSync(this.gpuLibraryPath, 'utf8'));
      return version && saved?.version === version && /^rocm_v\d+(_\d+)*$/.test(saved.library) ? saved.library : '';
    } catch { return ''; }
  }

  saveGpuLibrary(library, version) {
    if (!this.gpuLibraryPath) return;
    try {
      if (!library || !version) { fs.rmSync(this.gpuLibraryPath, { force: true }); return; }
      fs.mkdirSync(path.dirname(this.gpuLibraryPath), { recursive: true });
      fs.writeFileSync(this.gpuLibraryPath, JSON.stringify({ library, version }));
    } catch { /* La ricerca completa resta sempre possibile. */ }
  }

  /** Righe scritte da Ollama dopo la posizione indicata: il registro resta aperto in scrittura dal processo figlio. */
  readRuntimeLogFrom(position) {
    let fd;
    try {
      fd = fs.openSync(this.logPath, 'r');
      const buffer = Buffer.alloc(Math.min(256 * 1024, Math.max(0, fs.fstatSync(fd).size - position)));
      return buffer.toString('utf8', 0, fs.readSync(fd, buffer, 0, buffer.length, position));
    } catch { return ''; } finally { if (fd !== undefined) fs.closeSync(fd); }
  }

  openRuntimeLog() {
    // Il registro di Ollama (stderr) resta sul disco locale per capire cadute e lentezze; ruota a 10 MB.
    if (!this.logPath) return 'ignore';
    try {
      fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
      try { if (fs.statSync(this.logPath).size > 10 * 1024 * 1024) fs.renameSync(this.logPath, `${this.logPath}.1`); } catch { /* primo avvio */ }
      const fd = fs.openSync(this.logPath, 'a');
      fs.writeSync(fd, `\n--- ${new Date().toISOString()} avvio runtime NexusNXS ---\n`);
      return fd;
    } catch { return 'ignore'; }
  }

  get baseUrl() { return `http://${this.host}:${this.port}`; }
  get modelsPath() { return this._modelsPath || path.join(this.userDataPath, 'ai', 'models'); }
  setModelsPath(modelsPath) {
    if (this.process) throw new Error('La libreria modelli non può cambiare mentre Ollama è attivo.');
    this._modelsPath = path.resolve(modelsPath);
    return this._modelsPath;
  }
  configureHardware(tuning) {
    if (this.process) throw new Error('Il profilo hardware non può cambiare mentre Ollama è attivo.');
    this.runtimeTuning = tuning || null;
  }
  get executablePath() {
    if (this.executableOverride) return this.executableOverride;
    const name = process.platform === 'win32' ? 'ollama.exe' : 'ollama';
    return path.join(this.resourcesPath, 'ollama', process.platform === 'win32' ? 'windows-x64' : `${process.platform}-${process.arch}`, name);
  }
  get securityExecutablePath() {
    try { return fs.realpathSync(this.executablePath); }
    catch { return this.executablePath; }
  }

  // #region 02 — Salute e lifecycle

  hasAdmittedProcess() {
    return Boolean(this.ownedProcess && this.runtimeAdmitted && this.process
      && this.process.exitCode == null && this.process.signalCode == null);
  }

  async health(timeoutMs = 1500) {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(timeoutMs) });
      return response.ok;
    } catch {
      return false;
    }
  }

  async waitUntilReady(timeoutMs = 20000, generation = this.lifecycleGeneration) {
    const deadline = Date.now() + timeoutMs;
    while (!this.disposed && generation === this.lifecycleGeneration && Date.now() < deadline) {
      if (await this.health()) return !this.disposed && generation === this.lifecycleGeneration && this.hasAdmittedProcess();
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    return false;
  }

  async start() {
    if (this.disposed) return { managed: this.enabled, available: false, baseUrl: this.baseUrl, reason: 'runtime-stopped' };
    if (this.paused) return { managed: this.enabled, available: false, baseUrl: this.baseUrl, reason: 'runtime-paused' };
    if (this.startPromise) return this.startPromise;
    const generation = this.lifecycleGeneration;
    const startPromise = this.startOwned(generation);
    this.startPromise = startPromise;
    try { return await startPromise; }
    finally { if (this.startPromise === startPromise) this.startPromise = null; }
  }

  async startOwned(generation) {
    if (!this.enabled) return { managed: false, available: await this.health(), baseUrl: this.baseUrl };
    // Il setup non riutilizza processi sconosciuti sulla porta privata: non è
    // possibile garantire che puntino alla libreria selezionata da NEXUSNXS.
    if (await this.health()) {
      if (this.disposed || generation !== this.lifecycleGeneration) {
        return { managed: true, available: false, baseUrl: this.baseUrl, reason: 'runtime-stopped' };
      }
      this.logger?.warn('Porta AI privata già occupata; runtime non riutilizzato.', { baseUrl: this.baseUrl });
      return { managed: true, available: false, baseUrl: this.baseUrl, reason: 'port-in-use' };
    }
    if (!fs.existsSync(this.executablePath)) {
      this.logger?.warn('Runtime AI NEXUSNXS non incluso nel pacchetto.', { executablePath: this.executablePath });
      return { managed: true, available: false, baseUrl: this.baseUrl, reason: 'runtime-missing' };
    }
    const admission = new AbortController();
    this.admissionController = admission;
    try {
      // Grype deve ricevere il percorso reale: su Windows non segue sempre i
      // junction usati per aggirare i limiti del loader ROCm.
      // Una pre-verifica in corso finisce prima: l'avvio riusa la sua scansione invece di ripeterla.
      if (this.preparing) await this.preparing.catch(() => null);
      const audit = await this.runtimeSecurityCheck(this.securityExecutablePath, {
        usage: this.securityUsage, host: this.host, signal: admission.signal, scanMemo: this.scanMemo,
        onStage: ({ stage, durationMs }) => this.logger?.info('Verifica runtime completata.', { stage, durationMs })
      });
      this.lastScanReused = Boolean(audit?.scanReused);
      if (audit?.scanReused) this.logger?.info('Accensione rapida: riusata la scansione recente dello stesso runtime.');
      // Esito per la scheda sicurezza di Control: versione e conteggi, mai advisory, hash o percorsi.
      this.securityAdmission = Object.freeze({
        state: 'admitted', version: String(audit?.version || ''), waived: Number(audit?.waivedFindings) || 0,
        blocking: Number(audit?.blockingFindings) || 0, loopbackOnly: /^(127\.|::1$|localhost$)/i.test(String(this.host || '')), checkedAt: Date.now()
      });
      // Un esonero revisionato deve restare visibile a ogni ammissione.
      for (const warning of audit?.warnings || []) {
        this.logger?.warn('Runtime AI ammesso con avviso di sicurezza.', {
          code: warning.code, findings: (warning.findings || []).map((finding) => ({ id: finding.id, expiresAt: finding.expiresAt }))
        });
      }
    } catch (error) {
      if (admission.signal.aborted || this.disposed || generation !== this.lifecycleGeneration) {
        return { managed: true, available: false, baseUrl: this.baseUrl, reason: 'runtime-stopped' };
      }
      this.securityAdmission = Object.freeze({ state: 'blocked', version: '', waived: 0, blocking: 0, loopbackOnly: /^(127\.|::1$|localhost$)/i.test(String(this.host || '')), checkedAt: Date.now() });
      this.logger?.error('Runtime AI NEXUSNXS bloccato dal gate di sicurezza.', {
        code: error?.code || 'OLLAMA_SECURITY_BLOCKED', executablePath: this.executablePath
      });
      return { managed: true, available: false, baseUrl: this.baseUrl, reason: 'runtime-security-blocked' };
    } finally { if (this.admissionController === admission) this.admissionController = null; }
    fs.mkdirSync(this.modelsPath, { recursive: true });
    if (this.disposed || generation !== this.lifecycleGeneration) {
      return { managed: true, available: false, baseUrl: this.baseUrl, reason: 'runtime-stopped' };
    }
    const version = String(this.securityAdmission?.version || '');
    const knownLibrary = this.readGpuLibrary(version);
    const first = await this.launch(generation, knownLibrary);
    if (!first.available || !this.logPath) return first;
    const found = detectedGpuLibrary(this.readRuntimeLogFrom(first.logStart));
    if (found !== knownLibrary) this.saveGpuLibrary(found, version);
    if (!knownLibrary || found) return first;
    // La libreria ricordata non vede più la scheda video (driver o scheda cambiati): si riparte cercandole tutte.
    this.logger?.warn('Scheda video non trovata con la libreria ricordata: nuova ricerca completa.');
    this.stop();
    return this.launch(this.lifecycleGeneration, '');
  }

  /** Avvia il processo e aspetta che risponda; `gpuLibrary` salta la ricerca delle altre librerie. */
  async launch(generation, gpuLibrary) {
    const runtimeLog = this.openRuntimeLog();
    const logStart = typeof runtimeLog === 'number' ? fs.fstatSync(runtimeLog).size : 0;
    const child = this.spawnProcess(this.executablePath, ['serve'], {
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'ignore', runtimeLog],
      env: {
        ...sanitizedRuntimeEnvironment(),
        OLLAMA_HOST: `${this.host}:${this.port}`,
        OLLAMA_MODELS: this.modelsPath,
        // Il backend deve rispettare il percorso locale anche se un alias
        // remoto viene richiesto per errore: nessun fallback cloud implicito.
        OLLAMA_NO_CLOUD: '1',
        // Il renderer non contatta Ollama direttamente: tutto passa dal main
        // process. Non impostiamo origin custom, che Ollama rifiuta perché il
        // protocollo app:// non è ammesso dalla propria validazione CORS.
        OLLAMA_NOPRUNE: '1',
        OLLAMA_KEEP_ALIVE: this.runtimeTuning?.keepAlive || '10m',
        OLLAMA_FLASH_ATTENTION: '1',
        // Cache KV a 8 bit (richiede flash attention): metà memoria per il contesto con perdita trascurabile.
        // Misurato 14/12/2026: qwen3:14b con 32k di contesto sconfinava di 1,7-2,9 GiB nella RAM condivisa.
        OLLAMA_KV_CACHE_TYPE: ['f16', 'q8_0', 'q4_0'].includes(this.runtimeTuning?.kvCacheType) ? this.runtimeTuning.kvCacheType : 'q8_0',
        // Un posto in più: il modello del significato sta sul processore, accanto a quello che risponde.
        OLLAMA_MAX_LOADED_MODELS: String((this.runtimeTuning?.maxLoadedModels || 1) + 1),
        OLLAMA_NUM_PARALLEL: String(this.runtimeTuning?.parallelRequests || 1),
        OLLAMA_CONTEXT_LENGTH: String(this.runtimeTuning?.contextTokens || 4096),
        ...(DIRECT_LOAD ? { LLAMA_ARG_LOAD_MODE: 'dio' } : {}),
        LLAMA_ARG_FIT_TARGET: String(this.gpuReserveMib),
        // I discorsi lasciati da parte restano pronti in RAM, ma entro 4 GB: accanto a un modello grande servono al PC.
        LLAMA_ARG_CACHE_RAM: '4096',
        // Il testo che si ripete (tabelle, correzioni, codice riscritto) si indovina da solo: +23% sui documenti, nulla cambia nel
        // parlato, stesse parole. Il modello acceleratore di Gemma (MTP) rallenta le chat e blocca la memoria: misurato 31/12/2026.
        LLAMA_ARG_SPEC_TYPE: 'ngram-simple',
        ...(gpuLibrary ? { OLLAMA_LLM_LIBRARY: gpuLibrary } : {})
      }
    });
    // Il figlio ha la sua copia del descrittore: quella del server si chiude subito.
    if (typeof runtimeLog === 'number') { try { fs.closeSync(runtimeLog); } catch { /* già chiuso */ } }
    this.process = child;
    this.ownedProcess = true;
    this.runtimeAdmitted = true;
    child.once('exit', (code, signal) => {
      this.logger?.info('Runtime AI NEXUSNXS terminato.', { code, signal });
      if (this.process === child) {
        this.process = null;
        this.ownedProcess = false;
        this.runtimeAdmitted = false;
      }
    });
    child.once('error', (error) => this.logger?.error('Avvio runtime AI NEXUSNXS fallito.', { error }));
    const available = await this.waitUntilReady(20000, generation);
    if (!available) this.stop();
    else this.restartAttempts = 0;
    return { managed: true, available, baseUrl: this.baseUrl, modelsPath: this.modelsPath, logStart };
  }

  async ensureHealthy({ requireDistribution = false } = {}) {
    if (this.disposed) return { available: false, recovered: false, reason: 'runtime-stopped' };
    if (this.paused) return { available: false, recovered: false, reason: 'runtime-paused' };
    if (requireDistribution && (!this.enabled || this.securityUsage !== 'distribution')) {
      return { available: false, recovered: false, reason: 'runtime-security-profile' };
    }
    if (this.startPromise) {
      const result = await this.startPromise;
      return { available: result.available === true, recovered: false, ...(result.reason ? { reason: result.reason } : {}) };
    }
    const generation = this.lifecycleGeneration;
    const child = this.process;
    if ((!this.enabled || this.hasAdmittedProcess()) && await this.health()) {
      if (this.disposed || generation !== this.lifecycleGeneration
        || (this.enabled && (child !== this.process || !this.hasAdmittedProcess()))) {
        return { available: false, recovered: false, reason: 'runtime-stopped' };
      }
      return { available: true, recovered: false };
    }
    if (this.disposed) return { available: false, recovered: false, reason: 'runtime-stopped' };
    // Spento dal proprietario durante il controllo: è una scelta, non un guasto da recuperare.
    if (this.paused) return { available: false, recovered: false, reason: 'runtime-paused' };
    if (!this.enabled) return { available: false, recovered: false, reason: 'external-runtime-offline' };
    // Processo ancora vivo che non ha risposto in 1,5 s: spesso è solo sotto carico (caricamento modello,
    // GPU o CPU occupate). Ucciderlo costerebbe minuti di ricarica: prima si conferma che sia davvero bloccato.
    if (child && child === this.process && this.hasAdmittedProcess()) {
      if (await this.confirmResponsive(child, generation)) return { available: true, recovered: false };
      if (this.disposed || generation !== this.lifecycleGeneration) return { available: false, recovered: false, reason: 'runtime-stopped' };
    }
    const now = Date.now();
    const cooldown = Math.min(30_000, 1_500 * (2 ** this.restartAttempts));
    if (now - this.lastRestartAt < cooldown) return { available: false, recovered: false, reason: 'restart-cooldown' };
    this.lastRestartAt = now;
    this.restartAttempts = Math.min(5, this.restartAttempts + 1);
    this.stop();
    this.logger?.warn('Runtime AI non raggiungibile; avvio recupero controllato.', { attempt: this.restartAttempts });
    const result = await this.start();
    this.recordHealthEvent(result.available ? 'recovered' : 'recovery-failed');
    if (result.available) this.logger?.info('Runtime AI ripristinato automaticamente.');
    return { available: result.available, recovered: result.available, ...(result.reason ? { reason: result.reason } : {}) };
  }

  confirmResponsive(child, generation) {
    // Una sola conferma condivisa: più richieste in arrivo non moltiplicano i controlli.
    if (this.confirmPromise) return this.confirmPromise;
    const started = Date.now();
    const confirm = (async () => {
      for (let attempt = 1; attempt <= this.confirmAttempts; attempt += 1) {
        if (this.confirmDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.confirmDelayMs));
        if (this.disposed || generation !== this.lifecycleGeneration || child !== this.process || !this.hasAdmittedProcess()) return false;
        if (await this.health(this.confirmTimeoutMs)) {
          this.logger?.warn('Runtime AI lento ma attivo: nessun riavvio.', { attempt, waitedMs: Date.now() - started });
          this.recordHealthEvent('slow');
          return true;
        }
      }
      this.recordHealthEvent('blocked');
      this.logger?.warn('Runtime AI bloccato dopo conferme ripetute.', { attempts: this.confirmAttempts, waitedMs: Date.now() - started });
      return false;
    })();
    this.confirmPromise = confirm;
    confirm.finally(() => { if (this.confirmPromise === confirm) this.confirmPromise = null; });
    return confirm;
  }

  recordHealthEvent(kind, at = Date.now()) {
    this.healthEvents.push({ kind, at });
    if (this.healthEvents.length > 200) this.healthEvents.splice(0, this.healthEvents.length - 200);
  }

  // Salute del runtime nelle ultime 24 ore e modelli residenti in VRAM (da /api/ps, senza prompt né contenuti).
  async healthReport({ now = Date.now(), timeoutMs = 1500 } = {}) {
    const since = now - 86_400_000;
    const recent = this.healthEvents.filter((event) => event.at >= since);
    const count = (kind) => recent.filter((event) => event.kind === kind).length;
    const lastRecovery = [...this.healthEvents].reverse().find((event) => event.kind === 'recovered');
    let models = null;
    try {
      const response = await fetch(`${this.baseUrl}/api/ps`, { signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) {
        const body = await response.json();
        models = (Array.isArray(body?.models) ? body.models : []).slice(0, 8).map((entry) => ({
          name: String(entry?.name || entry?.model || '').slice(0, 80),
          sizeBytes: Number(entry?.size) || 0,
          vramBytes: Number(entry?.size_vram) || 0
        }));
      }
    } catch { models = null; }
    return {
      managed: this.enabled,
      reachable: models !== null,
      last24h: { slow: count('slow'), blocked: count('blocked'), recovered: count('recovered'), recoveryFailed: count('recovery-failed') },
      lastRecoveryAt: lastRecovery?.at ?? null,
      models: models || [],
      vramBytes: (models || []).reduce((total, entry) => total + entry.vramBytes, 0)
    };
  }

  // #endregion

  // #region 03 — Arresto controllato

  stop() {
    const admission = this.admissionController;
    this.admissionController = null;
    admission?.abort();
    if (!this.ownedProcess || !this.process) {
      if (admission) this.lifecycleGeneration += 1;
      return Boolean(admission);
    }
    const child = this.process;
    this.lifecycleGeneration += 1;
    try {
      this.terminateProcess(child);
    } catch {
      try { child.kill?.('SIGKILL'); } catch { /* Il processo può essere già uscito. */ }
    }
    if (this.process === child) {
      this.process = null;
      this.ownedProcess = false;
      this.runtimeAdmitted = false;
    }
    return true;
  }

  /** Pausa salvata da un avvio precedente del server, valida solo se decisa dopo l'ultimo avvio del PC. */
  readSavedPause() {
    if (!this.pauseStatePath) return false;
    const saved = readSavedAiPause(this.pauseStatePath, { bootTimeMs: this.bootTimeMs });
    if (saved) {
      this.pausedUntil = saved.until;
      this.pauseReason = saved.reason;
      this.schedulePauseEnd();
      this.logger?.info('Motore AI ancora spento: resta spento dopo il riavvio del server.', { reason: saved.reason });
      return true;
    }
    this.savePause(false);
    // Primo avvio del server dopo l'accensione del PC: il motore resta spento finché il proprietario non lo
    // accende da Control, così RAM e GPU restano libere. I riavvii successivi seguono l'ultima scelta.
    if (this.pauseAfterBoot && claimBootStart(this.bootMarkerPath, this.bootTimeMs)) {
      this.pausedUntil = 0;
      this.pauseReason = 'boot';
      this.savePause(true);
      this.logger?.info('Avvio del PC: motore AI spento finché non lo accendi da Control.');
      return true;
    }
    return false;
  }

  savePause(paused) {
    if (!this.pauseStatePath) return;
    try {
      if (!paused) { fs.rmSync(this.pauseStatePath, { force: true }); return; }
      fs.mkdirSync(path.dirname(this.pauseStatePath), { recursive: true });
      fs.writeFileSync(this.pauseStatePath, JSON.stringify({ pausedAt: new Date().toISOString(), until: this.pausedUntil || 0, reason: this.pauseReason || 'owner' }));
    } catch (error) {
      this.logger?.warn('Stato di pausa del motore AI non salvato.', { error });
    }
  }

  schedulePauseEnd() {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    if (!this.pausedUntil) return;
    // setTimeout regge al massimo ~24 giorni: le pause durano ore.
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      if (!this.paused || this.disposed) return;
      this.logger?.info('Pausa a tempo del motore AI finita: riaccensione.');
      if (typeof this.onPauseEnd === 'function') void Promise.resolve().then(() => this.onPauseEnd()).catch(() => null);
      else void this.resume().catch(() => null);
    }, Math.max(0, this.pausedUntil - Date.now()));
    this.pauseTimer.unref?.();
  }

  /**
   * Spegne il motore su richiesta del proprietario e libera la VRAM; il server che lo ospita resta acceso.
   * `minutes` > 0: pausa a tempo, poi il motore si riaccende da solo.
   */
  pause({ minutes = 0 } = {}) {
    if (this.disposed || !this.enabled) return false;
    this.paused = true;
    this.pauseReason = 'owner';
    const span = Number(minutes);
    this.pausedUntil = Number.isFinite(span) && span > 0 ? Date.now() + Math.min(span, 24 * 60) * 60_000 : 0;
    this.savePause(true);
    this.schedulePauseEnd();
    this.stop();
    this.logger?.info('Motore AI spento dal proprietario: il server resta attivo.', this.pausedUntil ? { until: new Date(this.pausedUntil).toISOString() } : undefined);
    return true;
  }

  /** Riaccende il motore dopo una pausa (o lo riavvia): passa dallo stesso gate di sicurezza del primo avvio. */
  async resume() {
    if (this.disposed || !this.enabled) return { available: false, reason: 'runtime-stopped' };
    this.paused = false;
    this.pausedUntil = 0;
    this.pauseReason = '';
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    this.savePause(false);
    this.restartAttempts = 0;
    this.lastRestartAt = 0;
    this.logger?.info('Motore AI riacceso dal proprietario.');
    return this.start();
  }

  /**
   * Pre-verifica a motore spento, chiesta quando Control è aperto: la scansione lunga del runtime gira adesso,
   * così «Accendi» richiede pochi secondi. Non avvia e non ammette nulla: riempie solo la memoria delle scansioni,
   * che l'avvio vero riusa dopo aver ricontrollato impronta, firma, versione ed eccezioni.
   */
  prepareAdmission({ minIntervalMs = 10 * 60_000, now = Date.now() } = {}) {
    if (!this.enabled || this.disposed || !this.paused || !this.scanMemo) return null;
    if (this.preparing) return this.preparing;
    // Ancora valida per più di un'ora: niente da fare.
    if (this.scanMemo.freshUntil() - now > 60 * 60_000) return null;
    if (now - this.lastPrepareAt < minIntervalMs) return null;
    this.lastPrepareAt = now;
    const controller = new AbortController();
    this.prepareController = controller;
    this.preparing = Promise.resolve()
      .then(() => this.runtimeSecurityCheck(this.securityExecutablePath, {
        usage: this.securityUsage, host: this.host, signal: controller.signal, scanMemo: this.scanMemo
      }))
      .then(() => { this.logger?.info('Accensione rapida pronta: runtime AI verificato in anticipo.'); return true; })
      .catch((error) => {
        if (!controller.signal.aborted) this.logger?.warn('Pre-verifica del runtime AI non riuscita: si ripete all\'accensione.', { code: error?.code });
        return false;
      })
      .finally(() => { this.preparing = null; this.prepareController = null; });
    return this.preparing;
  }

  /** Vero se l'accensione può riusare una scansione recente: Control lo dice accanto ad «Accendi». */
  get quickStartReady() {
    return Boolean(this.scanMemo?.freshUntil());
  }

  shutdown() {
    if (this.disposed) return false;
    this.disposed = true;
    this.prepareController?.abort();
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    const stopped = this.stop();
    // Invalida anche un eventuale start che si trova ancora nella fase health.
    if (!stopped) this.lifecycleGeneration += 1;
    return stopped;
  }

  // #endregion
}

/**
 * Tiene pronta la verifica lunga a motore spento: la prima poco dopo l'avvio del server, poi un controllo ogni
 * mezz'ora (prepareAdmission la ripete solo quando sta per scadere). Restituisce la funzione che ferma tutto.
 */
function keepAdmissionFresh({ prepare, busy = () => false, firstMs = 4_000, everyMs = 30 * 60_000 }) {
  const attempt = () => { if (!busy()) prepare(); };
  const first = setTimeout(attempt, firstMs);
  const timer = setInterval(attempt, everyMs);
  first.unref?.();
  timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}

module.exports = {
  ManagedOllamaRuntime,
  detectedGpuLibrary,
  keepAdmissionFresh,
  assertRuntimeAdmission,
  claimBootStart,
  coreRuntimeBaseUrl,
  managedRuntimeSecurityUsage,
  parseExcludedTcpPortRanges,
  readSavedAiPause,
  sanitizedRuntimeEnvironment,
  selectManagedRuntimePort,
  terminateOwnedProcessTree
};

// #endregion
