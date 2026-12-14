/**
 * @module remote/resource-monitor
 * @description Risorse del PC per il pannello di Control: RAM, VRAM dedicata e condivisa, modello linguistico
 * caricato e stato del generatore di immagini, con due sole azioni sicure (liberare la memoria delle immagini o
 * spegnere il generatore). La lettura dei contatori GPU costa un processo PowerShell: un risultato resta valido
 * qualche secondo e le letture contemporanee ne condividono una sola.
 */
const os = require('node:os');
const { readWindowsSnapshot } = require('../voice/gpu-memory');

// #region Lettura

const MB = 1024 * 1024;
const ACTIONS = new Set(['images-free', 'images-stop']);

class ResourceMonitor {
  /**
   * @param {{ readGpu?: () => Promise<object|null>, modelReport?: () => Promise<object|null>, imageService?: object|null,
   *   totalmem?: () => number, freemem?: () => number, now?: () => number, cacheMs?: number, platform?: string }} options
   */
  constructor({ readGpu = () => readWindowsSnapshot({ ownPid: null }), modelReport = async () => null, imageService = null,
    totalmem = () => os.totalmem(), freemem = () => os.freemem(), now = () => Date.now(), cacheMs = 8_000, platform = process.platform } = {}) {
    this.readGpu = readGpu;
    this.modelReport = modelReport;
    this.imageService = imageService;
    this.totalmem = totalmem;
    this.freemem = freemem;
    this.now = now;
    this.cacheMs = cacheMs;
    this.platform = platform;
    this.cached = null;
    this.inflight = null;
  }

  async gpu() {
    if (this.platform !== 'win32') return null;
    if (this.cached && this.now() - this.cached.at < this.cacheMs) return this.cached.value;
    if (!this.inflight) {
      this.inflight = Promise.resolve().then(() => this.readGpu()).catch(() => null)
        .then((value) => { this.cached = { at: this.now(), value }; return value; })
        .finally(() => { this.inflight = null; });
    }
    return this.inflight;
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
      images: typeof this.imageService?.resourceState === 'function' ? this.imageService.resourceState() : { configured: false, state: 'off' }
    };
  }

  // #endregion

  // #region Azioni

  /** Azioni dal telefono: solo liberare o spegnere le immagini, mai durante un disegno. */
  async act(action) {
    if (!ACTIONS.has(action)) throw Object.assign(new Error('Azione non valida.'), { code: 'INVALID_ACTION' });
    const images = this.imageService;
    if (!images || images.resourceState?.().configured !== true) return { status: 'unavailable' };
    const done = action === 'images-free' ? await images.releaseRam() : await images.stopService();
    this.cached = null;
    return { status: done ? 'done' : 'busy' };
  }

  // #endregion
}

module.exports = { ResourceMonitor };
