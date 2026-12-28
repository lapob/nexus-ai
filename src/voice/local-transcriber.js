/**
 * @module voice/local-transcriber
 * @description L'orecchio del server, su CPU e tenuto pronto finché serve: Cohere Transcribe 2 Nano, poi Parakeet, poi
 * Whisper. Ognuno passa la frase al seguente se la lingua non è sua, se manca o se si guasta.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const { pcmWave } = require('./speech-segments');
const { normalizeTranscript } = require('./native-speech');
const { NexusError } = require('../core/errors');
const cohere = require('../../config/cohere-runtime.json');
const parakeet = require('../../config/parakeet-runtime.json');

// #region 01 — Lingue, guasti e processo a parte

const WORKER = path.join(__dirname, 'listening-worker.js');
const MAX_WAITING = 4;

function failure(code, message = 'Il riconoscimento vocale locale non è disponibile.') { return new NexusError(message, { code, publicMessage: message }); }
const cancelled = () => failure('VOICE_CANCELLED', 'Trascrizione annullata.');

/** Metà dei processori logici, al massimo sei: oltre non si guadagna e si toglie fiato ai giochi. */
const threadCount = () => Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2) || 2));

/** Un processo Node a parte: quello di Chromium dentro Electron, un figlio normale altrove. */
function startWorker() {
  const env = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
  if (process.versions.electron && process.type === 'browser') {
    const child = require('electron').utilityProcess.fork(WORKER, [], { env, stdio: 'ignore', serviceName: 'Nexus ascolto' });
    return { send: (message) => child.postMessage(message), kill: () => child.kill(), onMessage: (listener) => child.on('message', listener), onExit: (listener) => child.once('exit', listener) };
  }
  const child = fork(WORKER, [], { env, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
  child.on('error', () => {});
  return { send: (message) => child.send(message, () => {}), kill: () => child.kill(), onMessage: (listener) => child.on('message', listener), onExit: (listener) => child.once('exit', listener) };
}

// #endregion

// #region 02 — Trascrizione

class LocalTranscriber {
  #worker = null; #ready = null; #jobs = new Map(); #nextId = 0; #idle = null; #disposed = false; #broken = false;

  /** @param {{ runtimeDirectory: string, engine?: object, fallback?: object|null, logger?: object, start?: Function, files?: object, idleMs?: number, loadMs?: number }} options */
  constructor({ runtimeDirectory, engine = parakeet, fallback = null, logger = null, start = startWorker, files = engine.files, idleMs = 20 * 60_000, loadMs = 60_000 } = {}) {
    this.runtimeDirectory = runtimeDirectory || '';
    this.engine = engine;
    this.languages = new Set(engine.languages);
    this.fallback = fallback;
    this.logger = logger;
    this.start = start;
    this.files = files;
    this.idleMs = idleMs;
    this.loadMs = loadMs;
  }

  #present() { return !this.#disposed && !this.#broken && Object.keys(this.files).every((name) => fs.existsSync(path.join(this.runtimeDirectory, name))); }

  audioAvailable() { return !this.#disposed && (this.#present() || this.fallback?.audioAvailable() === true); }

  /** Una sola partenza; chi arriva intanto aspetta la stessa. */
  #open() {
    if (this.#ready) return this.#ready;
    const worker = this.start();
    this.#worker = worker;
    this.#ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.#broken = true; reject(failure('VOICE_BACKEND_UNAVAILABLE')); worker.kill(); }, this.loadMs);
      timer.unref?.();
      worker.onMessage((message) => {
        if (message?.type === 'ready') { clearTimeout(timer); resolve(); }
        else if (message?.type === 'failed') {
          clearTimeout(timer);
          // File mancanti o cambiati: riprovare a ogni frase non serve, da qui ascolta la riserva.
          this.#broken = true;
          this.logger?.warn?.('Riconoscitore vocale non caricato: si usa la riserva.', { reason: message.reason });
          reject(failure('VOICE_BACKEND_UNAVAILABLE'));
          worker.kill();
        } else if (message?.type === 'heard') this.#jobs.get(message.id)?.(message);
      });
      worker.onExit(() => {
        clearTimeout(timer);
        reject(failure('VOICE_BACKEND_UNAVAILABLE'));
        if (this.#worker !== worker) return;
        this.#worker = this.#ready = null;
        for (const settle of [...this.#jobs.values()]) settle({ failed: true });
      });
    });
    this.#ready.catch(() => {});
    worker.send({ type: 'load', id: this.engine.id, root: this.runtimeDirectory, files: this.files, threads: threadCount() });
    this.#arm();
    return this.#ready;
  }

  /** Dopo venti minuti di silenzio il gigabyte che occupa torna libero. */
  #arm() {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => (this.#jobs.size ? this.#arm() : this.release()), this.idleMs);
    this.#idle.unref?.();
  }

  async warmUp() {
    if (!this.#present()) return this.fallback?.warmUp?.() ?? false;
    try { await this.#open(); this.#arm(); return true; } catch { return false; }
  }

  async transcribeAudio(request = {}) {
    const { audio, language = 'auto', timeoutSeconds = 30, signal } = request;
    if (this.#disposed || signal?.aborted) throw cancelled();
    const spoken = String(language).split('-')[0].toLowerCase();
    if (!this.#present() || !this.languages.has(spoken)) return this.#reserve(request);
    const pcm = this.#samples(audio);
    if (!pcm) return this.#reserve(request);
    if (this.#jobs.size >= MAX_WAITING) throw failure('VOICE_BUSY', 'Il riconoscimento vocale è occupato.');
    const heard = await this.#hear(pcm, spoken, Math.max(1, Math.min(60, Number(timeoutSeconds) || 30)) * 1_000, signal);
    if (heard.failed) return this.#reserve(request);
    const text = normalizeTranscript(heard.text);
    if (!text) throw failure('VOICE_NO_SPEECH', 'Nessuna voce rilevata.');
    return { ok: true, available: true, local: true, backend: this.engine.id, text, language: spoken === 'auto' ? 'und' : spoken, confidence: heard.confidence };
  }

  #reserve(request) {
    if (this.fallback?.audioAvailable() !== true) return Promise.reject(failure('VOICE_BACKEND_UNAVAILABLE'));
    return this.fallback.transcribeAudio(request);
  }

  /** Solo mono a 16 kHz, 16 bit: il resto lo converte la riserva. */
  #samples(audio) {
    const buffer = Buffer.from(audio || []);
    if (buffer.length > 2_000_000) throw failure('VOICE_INVALID_AUDIO', 'La registrazione vocale non è valida.');
    try {
      const { format, data } = pcmWave(buffer);
      return format.readUInt16LE(2) === 1 && format.readUInt32LE(4) === 16_000 && format.readUInt16LE(14) === 16 ? new Uint8Array(data) : null;
    } catch { throw failure('VOICE_INVALID_AUDIO', 'La registrazione vocale non è valida.'); }
  }

  #hear(pcm, language, timeoutMs, signal) {
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      const settle = (result, error = null) => {
        if (!this.#jobs.delete(id)) return;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        this.#arm();
        if (error) reject(error); else resolve(result);
      };
      const abort = () => settle(null, cancelled());
      const timer = setTimeout(() => settle(null, failure('VOICE_TIMEOUT', 'La trascrizione vocale ha impiegato troppo tempo.')), timeoutMs);
      this.#jobs.set(id, (message) => settle(message));
      signal?.addEventListener('abort', abort, { once: true });
      this.#open().then(() => { if (this.#jobs.has(id)) this.#worker?.send({ type: 'hear', id, pcm, language }); }, () => settle({ failed: true }));
    });
  }

  release() {
    clearTimeout(this.#idle);
    const worker = this.#worker;
    if (!worker) return false;
    this.#worker = this.#ready = null;
    for (const settle of [...this.#jobs.values()]) settle({ failed: true });
    worker.kill();
    return true;
  }

  shutdown() {
    if (this.#disposed) return false;
    this.#disposed = true;
    const stopped = this.release();
    return this.fallback?.shutdown?.() || stopped;
  }
}

// #endregion

/** Il migliore presente per primo. @param {{ directoryOf: (name: string) => string, fallback?: object|null, logger?: object }} options */
function createListening({ directoryOf, fallback = null, logger = null }) {
  const reserve = new LocalTranscriber({ engine: parakeet, runtimeDirectory: directoryOf(parakeet.id), fallback, logger });
  return new LocalTranscriber({ engine: cohere, runtimeDirectory: directoryOf(cohere.id), fallback: reserve, logger });
}

module.exports = { LocalTranscriber, createListening };