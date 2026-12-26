/**
 * @module remote/resource-monitor
 * @description Risorse del PC per il pannello di Control: RAM, VRAM dedicata e condivisa, modello linguistico
 * caricato e stato del generatore di immagini, con due sole azioni sicure (liberare la memoria delle immagini o
 * spegnere il generatore). La lettura dei contatori GPU costa un processo PowerShell: un risultato resta valido
 * qualche secondo e le letture contemporanee ne condividono una sola.
 */
const fs = require('node:fs');
const os = require('node:os');
const { readWindowsSnapshot } = require('./gpu-memory');

// #region Lettura

const MB = 1024 * 1024;
// Risparmio automatico: minuti senza richieste dopo cui il server smette di tenere il modello in VRAM (0 = sempre pronto).
const IDLE_RELEASE_MINUTES = Object.freeze([0, 30, 60, 180]);
const RESOURCE_ACTIONS = Object.freeze(['images-free', 'images-stop', 'images-start', 'gpu-free', 'gpu-resume', ...IDLE_RELEASE_MINUTES.map((minutes) => `idle-${minutes}`)]);
const ACTIONS = new Set(RESOURCE_ACTIONS);
const HISTORY_POINTS = 288;
const DAY_MS = 24 * 3_600_000;
// «Ieri a quest'ora» è la media di quaranta minuti attorno all'istante: un picco isolato non fa testo.
const YESTERDAY_SPAN_MS = 20 * 60_000;
// Un giorno più la finestra intera, a un campione ogni cinque minuti.
const KEPT_POINTS = HISTORY_POINTS + 8;
const GAME_MODE_MS = 2 * 3_600_000;

/** Tempi di tutti i core sommati: due letture danno il carico medio nel mezzo. */
function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

class ResourceMonitor {
  /**
   * @param {{ readGpu?: () => Promise<object|null>, modelReport?: () => Promise<object|null>, imageService?: object|null,
   *   totalmem?: () => number, freemem?: () => number, now?: () => number, cacheMs?: number, platform?: string }} options
   */
  constructor({ readGpu = () => readWindowsSnapshot({ ownPid: null }), modelReport = async () => null, imageService = null,
    totalmem = () => os.totalmem(), freemem = () => os.freemem(), now = () => Date.now(), cacheMs = 8_000, staleMs = 60_000,
    platform = process.platform, releaseChat = null, warmChat = null, settingsPath = '', historyPath = '', readCpu = cpuTimes, readTemperatures = async () => null,
    aiOff = () => false } = {}) {
    this.staleMs = Math.max(cacheMs, staleMs);
    this.readTemperatures = readTemperatures;
    this.releaseChat = releaseChat;
    this.warmChat = warmChat;
    // Motore AI spento da Control o all'accensione del PC: la GPU è già libera e la modalità gioco non serve.
    this.aiOff = aiOff;
    // Modalità gioco: fino a questo istante il server non ricarica da solo il modello (il mantenimento salta).
    this.pausedUntil = 0;
    // Nome del programma che l'ha attivata da sola (vuoto se scelta da Control).
    this.autoReason = '';
    this.settingsPath = settingsPath;
    this.idleMinutes = this.loadIdleMinutes();
    this.lastAiUseAt = now();
    this.idleReleasedAt = 0;
    this.historyPath = historyPath;
    this.readCpu = readCpu;
    this.previousCpu = null;
    this.saving = null;
    this.historyTimer = null;
    this.readGpu = readGpu;
    this.modelReport = modelReport;
    this.imageService = imageService;
    this.totalmem = totalmem;
    this.freemem = freemem;
    this.now = now;
    this.history = this.loadHistory();
    this.cacheMs = cacheMs;
    this.platform = platform;
    this.cached = null;
    this.inflight = null;
  }

  /**
   * Contatori GPU: freschi entro `cacheMs`; fino a `staleMs` si risponde subito con l'ultimo valore e lo si
   * rinnova in background (Control non aspetta il PowerShell); oltre, o senza valore, si attende la lettura.
   */
  async gpu() {
    if (this.platform !== 'win32') return null;
    const age = this.cached ? this.now() - this.cached.at : Infinity;
    if (age < this.cacheMs) return this.cached.value;
    if (!this.inflight) {
      this.inflight = Promise.resolve().then(() => this.readGpu()).catch(() => null)
        .then((value) => { this.cached = { at: this.now(), value }; return value; })
        .finally(() => { this.inflight = null; });
    }
    return age < this.staleMs ? this.cached.value : this.inflight;
  }

  async snapshot() {
    const totalBytes = Number(this.totalmem()) || 0;
    const freeBytes = Number(this.freemem()) || 0;
    const [gpu, report] = await Promise.all([this.gpu(), Promise.resolve().then(() => this.modelReport()).catch(() => null)]);
    const model = Array.isArray(report?.models) && report.models[0]
      ? { name: String(report.models[0].name || '').slice(0, 80), sizeBytes: Number(report.models[0].sizeBytes) || 0, vramBytes: Number(report.models[0].vramBytes) || 0 }
      : null;
    return {
      updatedAt: this.now(),
      memory: { totalBytes, freeBytes, percent: totalBytes ? Math.round((1 - freeBytes / totalBytes) * 100) : 0 },
      gpu: gpu && gpu.totalMb > 0 ? { totalBytes: gpu.totalMb * MB, usedBytes: gpu.usedMb * MB, sharedBytes: gpu.sharedMb * MB } : null,
      model,
      images: typeof this.imageService?.resourceState === 'function' ? this.imageService.resourceState() : { configured: false, state: 'off' },
      gameMode: {
        active: this.paused(), until: this.paused() ? this.pausedUntil : 0, available: typeof this.releaseChat === 'function',
        auto: this.paused() && Boolean(this.autoReason), reason: this.paused() ? this.autoReason : '', aiOff: this.engineOff()
      },
      idleRelease: {
        minutes: this.idleMinutes, options: IDLE_RELEASE_MINUTES, lastUseAt: this.lastAiUseAt,
        released: this.idleReleasedAt > this.lastAiUseAt, available: typeof this.releaseChat === 'function'
      },
      history: this.history.filter(({ at }) => at > this.now() - DAY_MS).slice(-HISTORY_POINTS)
    };
  }

  /** Vero durante la modalità gioco: il mantenimento del modello deve saltare il giro. */
  paused() {
    // Con il motore spento la modalità gioco decade: alla riaccensione l'AI torna normale, senza un secondo «riattiva».
    if (this.pausedUntil && this.engineOff()) { this.pausedUntil = 0; this.autoReason = ''; }
    return this.pausedUntil > this.now();
  }

  engineOff() { try { return this.aiOff() === true; } catch { return false; } }

  /** Ogni richiesta all'AI (inizio e fine risposta) azzera l'inattività. */
  noteAiUse() { this.lastAiUseAt = this.now(); }

  /**
   * Giro del mantenimento: true se il modello va tenuto caldo. Oltre la soglia di inattività scelta in Control
   * la VRAM si libera una volta sola; il prossimo messaggio ricarica il modello come sempre.
   */
  async keepWarmTick() {
    if (this.paused()) return false;
    if (!this.idleMinutes || this.now() - this.lastAiUseAt < this.idleMinutes * 60_000) return true;
    if (this.idleReleasedAt <= this.lastAiUseAt && typeof this.releaseChat === 'function') {
      const released = await Promise.resolve().then(() => this.releaseChat()).catch(() => false);
      if (released) { this.idleReleasedAt = this.now(); this.cached = null; }
    }
    return false;
  }

  loadIdleMinutes() {
    if (!this.settingsPath) return 0;
    try {
      const minutes = Number(JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'))?.idleReleaseMinutes);
      return IDLE_RELEASE_MINUTES.includes(minutes) ? minutes : 0;
    } catch { return 0; }
  }

  saveIdleMinutes() {
    if (!this.settingsPath) return;
    const temporary = `${this.settingsPath}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ idleReleaseMinutes: this.idleMinutes }), { mode: 0o600 });
    fs.renameSync(temporary, this.settingsPath);
  }

  /** Lo storico sopravvive ai riavvii: senza, «ieri» ripartirebbe da capo a ogni aggiornamento. */
  loadHistory() {
    if (!this.historyPath) return [];
    try {
      const points = JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
      const oldest = this.now() - DAY_MS - YESTERDAY_SPAN_MS;
      return Array.isArray(points) ? points.filter((point) => Number(point?.at) > oldest && point.at <= this.now()).slice(-KEPT_POINTS) : [];
    } catch { return []; }
  }

  async saveHistory() {
    if (!this.historyPath) return;
    const temporary = `${this.historyPath}.tmp`;
    await fs.promises.writeFile(temporary, JSON.stringify(this.history), { mode: 0o600 });
    await fs.promises.rename(temporary, this.historyPath);
  }

  /** Carico medio della CPU dall'ultimo campione: tutti i cinque minuti, non l'attimo della lettura. */
  cpuLoad() {
    const times = this.readCpu();
    const span = this.previousCpu ? times.total - this.previousCpu.total : 0;
    const load = span > 0 ? Math.round((1 - (times.idle - this.previousCpu.idle) / span) * 100) : null;
    this.previousCpu = times;
    return load;
  }

  /** Media di ieri a quest'ora per CPU, GPU, RAM e VRAM; null se il PC era spento, e manca la voce non misurata. */
  yesterday() {
    const center = this.now() - DAY_MS;
    const near = this.history.filter(({ at }) => Math.abs(at - center) <= YESTERDAY_SPAN_MS);
    const result = {};
    for (const key of ['cpu', 'gpu', 'ram', 'vram']) {
      const values = near.map((point) => point[key]).filter(Number.isFinite);
      if (values.length >= 2) result[key] = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
    }
    return Object.keys(result).length ? result : null;
  }

  /** Un campione ogni `intervalMs` (default 5 min): carico, memoria, VRAM e temperature, senza nomi di processo. */
  async sample() {
    const totalBytes = Number(this.totalmem()) || 0;
    const ram = totalBytes ? Math.round((1 - (Number(this.freemem()) || 0) / totalBytes) * 100) : 0;
    const gpu = await this.gpu();
    const vram = gpu && gpu.totalMb > 0 ? Math.round((gpu.usedMb / gpu.totalMb) * 100) : null;
    // Temperature dai sensori (CPU solo con HWiNFO): null se non lette, mai uno zero finto.
    const heat = await Promise.resolve().then(() => this.readTemperatures()).catch(() => null);
    const celsius = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) < 150 ? Math.round(Number(value)) : null);
    const share = (value) => (Number.isFinite(value) && value >= 0 ? Math.min(100, Math.round(value)) : null);
    this.history.push({ at: this.now(), cpu: this.cpuLoad(), gpu: share(heat?.gpuPercent), ram, vram, cpuC: celsius(heat?.cpuTemperatureC), gpuC: celsius(heat?.gpuTemperatureC) });
    if (this.history.length > KEPT_POINTS) this.history.splice(0, this.history.length - KEPT_POINTS);
    // Una scrittura alla volta: se il disco è lento il campione dopo porta con sé anche questo.
    this.saving ||= this.saveHistory().catch(() => {}).finally(() => { this.saving = null; });
    await this.saving;
  }

  startHistory({ intervalMs = 5 * 60_000 } = {}) {
    if (this.historyTimer) return;
    void this.sample().catch(() => {});
    this.historyTimer = setInterval(() => { void this.sample().catch(() => {}); }, Math.max(1_000, intervalMs));
    this.historyTimer.unref?.();
  }

  stopHistory() { if (this.historyTimer) clearInterval(this.historyTimer); this.historyTimer = null; }

  // #endregion

  // #region Azioni

  /**
   * Azioni dal telefono: liberare o spegnere le immagini (mai durante un disegno) e la modalità gioco, che libera la
   * GPU e sospende per 2 ore il mantenimento del modello. Un messaggio in arrivo ricarica comunque il modello.
   */
  async act(action) {
    if (!ACTIONS.has(action)) throw Object.assign(new Error('Azione non valida.'), { code: 'INVALID_ACTION' });
    if (action.startsWith('idle-')) {
      if (typeof this.releaseChat !== 'function') return { status: 'unavailable' };
      this.idleMinutes = Number(action.slice(5));
      // Si conta da adesso: cambiare la soglia non libera la VRAM di colpo.
      this.lastAiUseAt = this.now();
      this.saveIdleMinutes();
      return { status: 'done', minutes: this.idleMinutes };
    }
    if (action === 'gpu-free' || action === 'gpu-resume') {
      if (typeof this.releaseChat !== 'function') return { status: 'unavailable' };
      this.cached = null;
      // Motore spento: nessun modello da liberare o ricaricare; si riaccende solo dai controlli del motore AI.
      if (this.engineOff()) {
        if (action === 'gpu-free' && this.imageService?.resourceState?.().configured) await this.imageService.stopService?.().catch?.(() => false);
        return { status: action === 'gpu-free' ? 'done' : 'unavailable', aiOff: true };
      }
      if (action === 'gpu-resume') {
        this.pausedUntil = 0;
        this.autoReason = '';
        await Promise.resolve().then(() => this.warmChat?.()).catch(() => null);
        return { status: 'done' };
      }
      this.pausedUntil = this.now() + GAME_MODE_MS;
      this.autoReason = '';
      if (this.imageService?.resourceState?.().configured) await this.imageService.stopService?.().catch?.(() => false);
      const released = await Promise.resolve().then(() => this.releaseChat()).catch(() => null);
      return { status: released ? 'done' : 'busy', until: this.pausedUntil };
    }
    const images = this.imageService;
    if (!images || images.resourceState?.().configured !== true) return { status: 'unavailable' };
    if (action === 'images-start') {
      if (images.resourceState().onDemand !== true) return { status: 'unavailable' };
      // Accese = pronte: ComfyUI parte con la prima richiesta, senza tenere gigabyte occupati nell'attesa.
      await images.setSwitch(true);
      this.cached = null;
      return { status: 'done' };
    }
    // Spegnere riesce sempre: se sta finendo un'immagine, ComfyUI si ferma subito dopo.
    if (action === 'images-stop') { await images.setSwitch(false); this.cached = null; return { status: 'done' }; }
    const done = await images.releaseRam();
    this.cached = null;
    return { status: done ? 'done' : 'busy' };
  }

  /**
   * Modalità gioco automatica: un programma non di NexusNXS tiene la GPU oltre la soglia da cinque minuti.
   * Libera la GPU come la modalità gioco manuale; mai sopra una scelta del proprietario. True se attivata.
   */
  async autoGameMode(processName) {
    if (this.paused() || this.engineOff() || typeof this.releaseChat !== 'function') return false;
    await this.act('gpu-free');
    this.autoReason = String(processName || '').slice(0, 60) || 'un programma';
    return true;
  }

  // #endregion
}

module.exports = { ResourceMonitor, RESOURCE_ACTIONS };
