/**
 * @module voice/qwen-speech
 * @description Voce Qwen3-TTS: la stessa persona in dieci lingue, con un tono che segue le parole. Occupa la scheda
 * video solo mentre si parla; se la scheda serve ad altro la stessa voce passa al processore. Il motore ascolta
 * solo su 127.0.0.1, su una porta scelta al momento, e si chiude con questo processo.
 */
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { waveFromPcm } = require('./speech-pcm');
const { cancelledSpeech, receiveSpeech } = require('./speech-receiver');
const { spokenItalian } = require('./spoken-italian');
const { spokenText } = require('./zonos-speech');

// #region 01 — Voci e toni

const NATIVE_RATE = 24_000;
const FRAMES_PER_SECOND = 12.5;
const LANGUAGES = Object.freeze({ it: 'Italian', en: 'English', de: 'German', es: 'Spanish', fr: 'French', pt: 'Portuguese', ru: 'Russian', zh: 'Chinese', ja: 'Japanese', ko: 'Korean' });
const VOICES = Object.freeze({ male: 'aiden', female: 'serena' });
/** Dove c’è una voce madrelingua si usa quella. */
const NATIVE_VOICES = Object.freeze({
  zh: Object.freeze({ male: 'uncle_fu', female: 'vivian' }), ja: Object.freeze({ male: 'aiden', female: 'ono_anna' }), ko: Object.freeze({ male: 'aiden', female: 'sohee' })
});
/** Una chiacchierata, non una lettura: parole legate, melodia viva, nessun silenzio dentro la frase. */
const EVERYDAY = 'having a relaxed chat with a friend: flowing, warm, lively melody, natural speed, no pauses inside the sentence.';
const MOODS = Object.freeze({
  joyful: 'Genuinely happy, smiling, bright.', curious: 'Curious and interested, voice rising slightly.', surprised: 'Pleasantly surprised.',
  sad: 'Sorry and close, softer and gentler.', soothing: 'Calm and reassuring, soft.', playful: 'Playful, light irony, smiling.', relieved: 'Relieved, letting go of tension.',
  fond: 'Affectionate and tender.', whisper: 'Whispering very softly, close to the ear.', serious: 'Serious and composed.', energetic: 'Full of energy.'
});
const instruction = (language, delivery) => `Speak like a native ${LANGUAGES[language]} ${EVERYDAY}${Object.hasOwn(MOODS, delivery) ? ` ${MOODS[delivery]}` : ''}`;

// #endregion

// #region 02 — Motore

/** Sulla scheda la voce nasce cinque volte più in fretta di come si ascolta; sul processore serve un piccolo anticipo. */
const PLACES = Object.freeze({
  gpu: Object.freeze({ args: ['--backend', 'vulkan', '--device', '0', '--threads', '4'], chunking: { firstSeconds: .2 } }),
  cpu: Object.freeze({ args: ['--backend', 'cpu', '--threads', '8'], chunking: { firstSeconds: .8, growth: 1.1 } })
});

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

class QwenSpeechService {
  /** `place`: dice se adesso la scheda video è libera per la voce («gpu») o no («cpu»). */
  constructor({ runtimeDirectory, enabled = true, sampleRate = NATIVE_RATE, place = () => 'cpu', spawnProcess = spawn, request = http.request,
    readyTimeoutMs = 45_000, idleMs = 60_000 } = {}) {
    this.runtimeDirectory = runtimeDirectory || '';
    this.enabled = enabled === true;
    this.sampleRate = sampleRate;
    this.place = place;
    this.spawnProcess = spawnProcess;
    this.request = request;
    this.readyTimeoutMs = readyTimeoutMs;
    this.idleMs = idleMs;
    this.server = null;
    this.starting = null;
    this.active = null;
    this.idleTimer = null;
    this.disposed = false;
  }

  paths() {
    return { server: path.join(this.runtimeDirectory, 'bin', 'audiocpp_server.exe'), model: path.join(this.runtimeDirectory, 'gguf', 'qwen3-tts-customvoice-q8_0.gguf') };
  }

  capabilities() {
    const available = this.enabled && !this.disposed && Object.values(this.paths()).every((file) => fs.existsSync(file));
    return { available, backend: available ? 'qwen3-tts' : null, local: true, streaming: true, genders: ['male', 'female'], languages: Object.keys(LANGUAGES).sort() };
  }

  /** Un solo avvio alla volta: chi arriva nel frattempo aspetta lo stesso. */
  ensureServer() {
    this.starting ??= this.start().finally(() => { this.starting = null; });
    return this.starting;
  }

  async start() {
    if (this.disposed) throw new Error('Voce Qwen3-TTS terminata.');
    if (!this.capabilities().available) throw new Error('Voce Qwen3-TTS non disponibile.');
    const place = await Promise.resolve(this.place()).then((value) => (value === 'gpu' ? 'gpu' : 'cpu'), () => 'cpu');
    // Dalla scheda si esce subito se serve ad altro; ci si torna alla prossima conversazione.
    if (this.server?.place === 'gpu' && place === 'cpu') this.closeServer();
    if (this.server) return this.server.ready;
    const files = this.paths(), port = await freePort();
    if (this.disposed) throw new Error('Voce Qwen3-TTS terminata.');
    const child = this.spawnProcess(files.server, ['--host', '127.0.0.1', '--port', String(port), ...PLACES[place].args, '--no-ui',
      '--family', 'qwen3_tts', '--model', files.model, '--model-id', 'voice', '--task', 'tts', '--mode', 'streaming',
      '--session-option', 'qwen3_tts.stream_decoder=stateful', '--session-option', 'qwen3_tts.perf_mode=flash_attention'], {
      cwd: path.dirname(files.server), windowsHide: true, stdio: 'ignore',
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: process.env.TEMP, TMP: process.env.TMP, LOCALAPPDATA: process.env.LOCALAPPDATA,
        PATH: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32') }
    });
    const server = { child, port, place, gone: false, ready: null };
    const gone = () => { server.gone = true; if (this.server === server) this.server = null; };
    child.once('error', gone);
    child.once('exit', gone);
    this.server = server;
    server.ready = this.untilReady(server);
    this.armIdle();
    return server.ready;
  }

  async untilReady(server) {
    const deadline = Date.now() + this.readyTimeoutMs;
    while (!server.gone && Date.now() < deadline) {
      if (await this.healthy(server)) return server;
      await wait(80);
    }
    this.closeServer(server);
    throw new Error('Avvio della voce Qwen3-TTS non riuscito.');
  }

  healthy(server) {
    return new Promise((resolve) => {
      const request = this.request({ host: '127.0.0.1', port: server.port, path: '/health', method: 'GET', timeout: 2_000 });
      request.once('timeout', () => request.destroy());
      request.once('error', () => resolve(false));
      request.once('response', (response) => { response.resume(); resolve(response.statusCode === 200); });
      request.end();
    });
  }

  closeServer(server = this.server) {
    if (!server) return false;
    if (this.server === server) this.server = null;
    try { server.child.kill(); } catch { /* Già chiuso. */ }
    return true;
  }

  /** Finita la conversazione la memoria video torna tutta all’AI. */
  armIdle() {
    clearTimeout(this.idleTimer);
    if (!this.server || this.disposed) return;
    this.idleTimer = setTimeout(() => { if (this.active) this.armIdle(); else this.closeServer(); }, this.idleMs);
    this.idleTimer.unref?.();
  }

  /** Si prepara solo quando qualcuno sta per parlare e la scheda è libera: altrimenti toglierebbe posto all’AI che si carica. */
  warmUp() {
    if (!this.capabilities().available) return false;
    void Promise.resolve(this.place()).then((place) => {
      if (place !== 'gpu' || this.disposed) return null;
      if (this.server) { this.armIdle(); return null; }
      return this.ensureServer().then(() => (this.active || this.disposed ? null : this.synthesize({ text: 'Sì.' })));
    }).catch(() => {});
    return true;
  }

  // #endregion

  // #region 03 — Sintesi e interruzione

  async synthesize({ text, gender = 'male', language = 'it', delivery = '', onChunk } = {}) {
    const clean = spokenText(text, language);
    if (!clean) throw new Error('Testo vocale mancante.');
    if (clean.length > 640) throw new Error('Segmento vocale troppo lungo.');
    if (!Object.hasOwn(LANGUAGES, language)) throw new Error('Lingua non supportata da Qwen3-TTS.');
    const words = language === 'it' ? spokenItalian(clean) : clean;
    this.stop();
    const job = { cancelled: false, request: null };
    this.active = job;
    const startedAt = performance.now();
    try {
      const server = await this.ensureServer();
      if (job.cancelled) throw cancelledSpeech('Qwen3-TTS');
      const payload = JSON.stringify({ model: 'voice', input: words, language: LANGUAGES[language], voice: (NATIVE_VOICES[language] || VOICES)[gender === 'female' ? 'female' : 'male'],
        response_format: 'pcm', stream: true, stream_format: 'audio',
        options: { seed: 7, temperature: .8, max_tokens: Math.round(FRAMES_PER_SECOND * (6 + words.length / 6)), stream_chunk_policy: 'grow', stream_frames_per_event: 12, instruct: instruction(language, delivery) } });
      const pcm = await receiveSpeech({ name: 'Qwen3-TTS', backend: 'qwen3-tts', job, payload, onChunk, format: 's16', inputRate: NATIVE_RATE, sampleRate: this.sampleRate,
        breathSeconds: .1, chunking: PLACES[server.place].chunking, timeoutMs: Math.min(90_000, 20_000 + words.length * 160),
        open: () => this.request({ host: '127.0.0.1', port: server.port, path: '/v1/audio/speech', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }) });
      return { backend: 'qwen3-tts', mimeType: 'audio/wav', audio: waveFromPcm(pcm, this.sampleRate),
        metrics: { place: server.place, firstChunkMs: job.firstChunkMs, totalMs: Math.round(performance.now() - startedAt), audioMs: Math.round(pcm.length / 2 / this.sampleRate * 1000) } };
    } finally {
      if (this.active === job) this.active = null;
      if (this.server?.leaving && !this.active) this.closeServer();
      this.armIdle();
    }
  }

  /** Interruzione immediata: chiudere la richiesta ferma la sintesi, il motore resta pronto. */
  stop() {
    const job = this.active;
    if (!job || job.cancelled) return false;
    job.cancelled = true;
    job.fail?.();
    this.active = null;
    return true;
  }

  /** La scheda serve ad altro: la frase in corso finisce, poi la voce la lascia. */
  leaveGpu() {
    if (this.server?.place !== 'gpu') return false;
    if (this.active) { this.server.leaving = true; return true; }
    return this.closeServer();
  }

  /** AI spenta: la memoria torna subito libera. */
  release() { this.stop(); clearTimeout(this.idleTimer); return this.closeServer(); }

  shutdown() {
    if (this.disposed) return false;
    this.release();
    this.disposed = true;
    return true;
  }
}

// #endregion

module.exports = { QwenSpeechService };