/**
 * @module voice/zonos-speech
 * @description Voce ZONOS3-Mini: una voce madrelingua per ogni lingua, a 44,1 kHz sulla sola CPU,
 * in streaming e interrompibile. Il server nativo ascolta solo su 127.0.0.1, con
 * porta e chiave casuali, e si chiude con questo processo.
 */
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { waveFromPcm } = require('./speech-pcm');
const { cancelledSpeech, receiveSpeech } = require('./speech-receiver');
const { PLAIN, TONES } = require('./speech-tones');

const NATIVE_RATE = 44_100;
const FRAMES_PER_SECOND = 15;
// Misurato il 31/12/2026: pezzi da sei e un respiro di 180 ms. Si sente dopo 580 ms invece di 930 e non resta mai senza suono;
// pezzi più piccoli o meno respiro lasciano buchi nella prima parola.
const STREAM_FRAMES = '6';
const BREATH_SECONDS = .18;
// Un processore resta libero per chi consegna la voce.
const speechThreads = () => Math.max(2, Math.floor(os.cpus().length / 2) - 1);
const ZONOS_LANGUAGES = Object.freeze(['ar', 'bg', 'bn', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'he', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sv', 'zh']);
const SERVER_LANGUAGES = Object.freeze({ en: 'en_us', fr: 'fr_fr', pt: 'pt_br', zh: 'cmn' });
// Ognuno parla la sua lingua: un italiano che legge l’inglese si sente subito.
const VOICES = Object.freeze({
  it: Object.freeze({ male: 'Lorenzo', female: 'Ginevra' }), en: Object.freeze({ male: 'Wyatt', female: 'Savannah' }),
  de: Object.freeze({ male: 'Wolfgang', female: 'Liesel' }), es: Object.freeze({ male: 'Rodrigo', female: 'Ximena' }),
  fr: Object.freeze({ male: 'Gaspard', female: 'Ginevra' }), pt: Object.freeze({ male: 'Thiago', female: 'Leonor' }),
  zh: Object.freeze({ male: 'Haoran', female: 'Meilin' }), ko: Object.freeze({ male: 'Minjun', female: 'Seoyeon' }), hi: Object.freeze({ male: 'Arjun', female: 'Ananya' })
});
// Una sintesi che non finisce mai non deve parlare a vuoto: tetto largo rispetto al testo.
const maxFrames = (text) => Math.round(FRAMES_PER_SECOND * (6 + text.length / 6));

// #region 01 — Testo parlato

/** Il nome e i file si leggono come li direbbe una persona. */
function spokenText(text, language = 'it') {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().replace(/NexusNXS/gi, 'Nexus');
  if (language !== 'it') return clean;
  return clean.replace(/([\p{L}\d_-]+)\.(json|js|ts|tsx|py|md|txt|pdf|css|html|zip|exe|csv|docx|xlsx)\b/giu,
    (_match, name, extension) => `${name.replace(/[_-]+/g, ' ')} punto ${extension.toLowerCase()}`);
}

// #endregion

// #region 02 — Server nativo

class ZonosSpeechService {
  constructor({ runtimeDirectory, enabled = true, sampleRate = NATIVE_RATE, spawnProcess = spawn, request = http.request,
    readyTimeoutMs = 45_000, idleMs = 15 * 60_000, threads = 0 } = {}) {
    this.runtimeDirectory = runtimeDirectory || '';
    this.enabled = enabled === true;
    this.sampleRate = sampleRate;
    this.spawnProcess = spawnProcess;
    this.request = request;
    this.readyTimeoutMs = readyTimeoutMs;
    this.idleMs = idleMs;
    this.threads = threads;
    this.server = null;
    this.active = null;
    this.idleTimer = null;
    this.disposed = false;
  }

  paths() {
    const models = path.join(this.runtimeDirectory, 'gguf');
    return {
      server: path.join(this.runtimeDirectory, 'bin', 'zonos3-server.exe'),
      backbone: path.join(models, 'backbone-ptq.gguf'),
      decoder: path.join(models, 'zac-keep2.gguf'),
      voices: path.join(models, 'voices')
    };
  }

  capabilities() {
    const available = this.enabled && !this.disposed && Object.values(this.paths()).every((file) => fs.existsSync(file));
    return { available, backend: available ? 'zonos3' : null, local: true, streaming: true, genders: ['male', 'female'], languages: [...ZONOS_LANGUAGES] };
  }

  /** Avvia il server una sola volta; chi arriva durante l'avvio aspetta lo stesso. */
  ensureServer() {
    if (this.disposed) return Promise.reject(new Error('Voce ZONOS3 terminata.'));
    if (this.server) return this.server.ready;
    if (!this.capabilities().available) return Promise.reject(new Error('Voce ZONOS3 non disponibile.'));
    const files = this.paths();
    const key = randomBytes(24).toString('hex');
    const child = this.spawnProcess(files.server, [files.backbone, '--host', '127.0.0.1', '--port', '0', '--cpu', '--batch', '2', '--zac-threads', '4',
      '--tts-default-voices-dir', files.voices], {
      cwd: path.dirname(files.server), windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'],
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: process.env.TEMP, TMP: process.env.TMP,
        PATH: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'), ZONOS3_ACCESS_TOKEN: key, ZONOS3_EXIT_WITH_STDIN: '1',
        ZONOS3_PREFIX_STREAM_FIRST_CHUNK_FRAMES: STREAM_FRAMES, ZONOS3_PREFIX_STREAM_CHUNK_FRAMES: STREAM_FRAMES,
        OMP_NUM_THREADS: String(this.threads || speechThreads()) }
    });
    const server = { child, key, port: 0, voices: {}, ready: null };
    this.server = server;
    server.ready = new Promise((resolve, reject) => {
      const fail = (message) => { clearTimeout(timer); if (this.server === server) this.server = null; reject(new Error(message)); };
      const timer = setTimeout(() => { this.closeServer(server); fail('Avvio della voce ZONOS3 troppo lento.'); }, this.readyTimeoutMs);
      timer.unref?.();
      let log = '';
      child.stderr.on('data', (chunk) => {
        if (server.port) return;
        log = `${log}${chunk}`.slice(-8_192);
        const port = Number(/listening on http:\/\/127\.0\.0\.1:(\d+)\s/.exec(log)?.[1]);
        if (!port) return;
        server.port = port;
        this.loadVoices(server).then(() => { clearTimeout(timer); resolve(server); }, () => { this.closeServer(server); fail('Voci ZONOS3 non trovate.'); });
      });
      child.stdin.on?.('error', () => {});
      child.once('error', () => fail('Voce ZONOS3 non disponibile.'));
      child.once('exit', () => fail('Voce ZONOS3 terminata.'));
    });
    server.ready.catch(() => {});
    this.armIdle();
    return server.ready;
  }

  call(server, method, url, body) {
    return this.request({ host: '127.0.0.1', port: server.port, path: url, method,
      headers: { Authorization: `Bearer ${server.key}`, ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}) } });
  }

  loadVoices(server) {
    return new Promise((resolve, reject) => {
      const request = this.call(server, 'GET', '/v2/speakers');
      request.once('error', reject);
      request.once('response', (response) => {
        const parts = [];
        response.on('data', (part) => parts.push(part));
        response.once('error', reject);
        response.once('end', () => {
          try {
            const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
            const speakers = Array.isArray(body) ? body : body.speakers;
            const idOf = (name) => speakers.find((speaker) => String(speaker.label).startsWith(name))?.id;
            // Una voce che manca lascia il posto a quella italiana, che c’è sempre.
            for (const [language, pair] of Object.entries(VOICES)) server.voices[language] = { male: idOf(pair.male) || idOf(VOICES.it.male), female: idOf(pair.female) || idOf(VOICES.it.female) };
            if (!server.voices.it.male || !server.voices.it.female) throw new Error('Voci italiane assenti.');
            resolve();
          } catch (error) { reject(error); }
        });
      });
      request.end();
    });
  }

  closeServer(server = this.server) {
    if (!server) return false;
    if (this.server === server) this.server = null;
    try { server.child.stdin.end(); } catch {}
    try { server.child.kill(); } catch {}
    return true;
  }

  /** Dopo un quarto d'ora di silenzio la memoria torna libera. */
  armIdle() {
    clearTimeout(this.idleTimer);
    if (!this.server || this.disposed) return;
    this.idleTimer = setTimeout(() => { if (!this.active) this.closeServer(); }, this.idleMs);
    this.idleTimer.unref?.();
  }

  warmUp() {
    if (!this.capabilities().available) return false;
    // La prima frase dopo l'avvio è più lenta: una sillaba muta la rende subito rapida.
    if (!this.server) this.ensureServer().then(() => (this.active || this.disposed ? null : this.synthesize({ text: 'Sì.' }))).catch(() => {});
    this.armIdle();
    return true;
  }

  // #endregion

  // #region 03 — Sintesi in streaming e interruzione

  async synthesize({ text, gender = 'male', language = 'it', delivery = '', onChunk } = {}) {
    const clean = spokenText(text, language);
    if (!clean) throw new Error('Testo vocale mancante.');
    if (clean.length > 640) throw new Error('Segmento vocale troppo lungo.');
    if (!ZONOS_LANGUAGES.includes(language)) throw new Error('Lingua non supportata da ZONOS3.');
    this.stop();
    const job = { cancelled: false, request: null };
    this.active = job;
    const startedAt = performance.now();
    try {
      const server = await this.ensureServer();
      if (job.cancelled) throw cancelledSpeech('ZONOS3');
      const pcm = await this.stream(server, job, { text: clean, language: SERVER_LANGUAGES[language] || language, stream: true,
        seed: 7, max_tokens: maxFrames(clean), speaker_embedding_id: (server.voices[language] || server.voices.it)[gender === 'female' ? 'female' : 'male'],
        controls: Object.hasOwn(TONES, delivery) ? TONES[delivery] : PLAIN }, onChunk);
      return { backend: 'zonos3', mimeType: 'audio/wav', audio: waveFromPcm(pcm, this.sampleRate),
        metrics: { firstChunkMs: job.firstChunkMs, totalMs: Math.round(performance.now() - startedAt), audioMs: Math.round(pcm.length / 2 / this.sampleRate * 1000) } };
    } finally {
      if (this.active === job) this.active = null;
      this.armIdle();
    }
  }

  stream(server, job, body, onChunk) {
    const payload = JSON.stringify(body);
    return receiveSpeech({ name: 'ZONOS3', backend: 'zonos3', job, payload, onChunk, open: () => this.call(server, 'POST', '/v2/generate', payload),
      format: 'f32', inputRate: NATIVE_RATE, sampleRate: this.sampleRate, breathSeconds: BREATH_SECONDS, timeoutMs: Math.min(90_000, 20_000 + body.text.length * 120) });
  }

  /** Interruzione immediata: chiudere la richiesta ferma la sintesi, il server resta pronto. */
  stop() {
    const job = this.active;
    if (!job || job.cancelled) return false;
    job.cancelled = true;
    job.fail?.();
    this.active = null;
    return true;
  }

  /** AI spenta: la memoria torna subito libera; la prossima frase riapre il motore. */
  release() {
    this.stop();
    clearTimeout(this.idleTimer);
    return this.closeServer();
  }

  shutdown() {
    if (this.disposed) return false;
    this.stop();
    clearTimeout(this.idleTimer);
    this.disposed = true;
    return this.closeServer();
  }
}

// #endregion

module.exports = { ZonosSpeechService, spokenText };
