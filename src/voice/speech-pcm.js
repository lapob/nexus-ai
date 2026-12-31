/**
 * @module voice/speech-pcm
 * @description Audio PCM in streaming: conversione, ricampionamento e raccolta in
 * blocchi crescenti, così la voce parte subito e non resta mai senza audio.
 */
const { pcmWave } = require('./speech-segments');

// #region 01 — WAV

function waveFromPcm(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Campioni float [-1, 1] → PCM a 16 bit. */
function pcmFromFloat(samples) {
  const pcm = Buffer.allocUnsafe(samples.length * 2);
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0)) * 32_767), index * 2);
  }
  return pcm;
}

// #endregion

// #region 02 — Ricampionamento

const greatestDivisor = (a, b) => (b ? greatestDivisor(b, a % b) : a);

/** Ricampionatore polifase in streaming: filtro passa-basso a sinc finestrato, stato conservato tra i blocchi. */
class PcmResampler {
  constructor(inputRate, outputRate, zeroCrossings = 16) {
    const divisor = greatestDivisor(inputRate, outputRate);
    this.up = outputRate / divisor;
    this.down = inputRate / divisor;
    const cutoff = Math.min(1, outputRate / inputRate) * .94;
    this.half = Math.ceil(zeroCrossings / cutoff);
    this.phases = Array.from({ length: this.up }, (_, phase) => {
      const taps = new Float32Array(this.half * 2);
      let sum = 0;
      for (let tap = 0; tap < taps.length; tap += 1) {
        const distance = tap - this.half + 1 - phase / this.up;
        const angle = Math.PI * distance * cutoff;
        const window = Math.abs(distance) >= this.half ? 0 : .5 + .5 * Math.cos((Math.PI * distance) / this.half);
        taps[tap] = (angle === 0 ? 1 : Math.sin(angle) / angle) * window;
        sum += taps[tap];
      }
      return taps.map((value) => value / sum);
    });
    this.history = new Float32Array(this.half - 1);
    this.position = 0;
  }

  /** `last` aggiunge il silenzio che serve a svuotare il filtro. */
  push(samples, last = false) {
    const input = new Float32Array(this.history.length + samples.length + (last ? this.half : 0));
    input.set(this.history); input.set(samples, this.history.length);
    const output = [];
    let start = Math.floor(this.position / this.up);
    while (start + this.half * 2 <= input.length) {
      const taps = this.phases[this.position % this.up];
      let value = 0;
      for (let tap = 0; tap < taps.length; tap += 1) value += taps[tap] * input[start + tap];
      output.push(value);
      this.position += this.down;
      start = Math.floor(this.position / this.up);
    }
    const consumed = Math.min(start, input.length);
    this.history = input.slice(consumed);
    this.position -= consumed * this.up;
    return Float32Array.from(output);
  }
}

// #endregion

// #region 03 — Attacco e chiusura puliti

/** La sintesi comincia con un paio di decimi di silenzio: ne resta solo un respiro, sempre uguale. */
class LeadTrimmer {
  constructor(sampleRate, { keepSeconds = .1, threshold = .012 } = {}) {
    this.keep = Math.round(sampleRate * keepSeconds);
    this.threshold = threshold;
    this.held = new Float32Array(0);
    this.started = false;
  }

  /** `last`: non arriverà altro, ciò che resta esce com'è. */
  push(samples, last = false) {
    if (this.started) return samples;
    const heard = new Float32Array(this.held.length + samples.length);
    heard.set(this.held); heard.set(samples, this.held.length);
    const voice = heard.findIndex((value) => Math.abs(value) >= this.threshold);
    if (voice < 0 && !last) { this.held = heard; return new Float32Array(0); }
    this.started = true;
    this.held = new Float32Array(0);
    if (voice < 0) return heard;
    if (voice >= this.keep) return heard.slice(voice - this.keep);
    const padded = new Float32Array(heard.length + this.keep - voice);
    padded.set(heard, this.keep - voice);
    return padded;
  }
}

/** Il motore a volte finisce a bocca ancora aperta: la frase si spegne e lascia un filo d’aria prima della prossima. */
class TailSoftener {
  constructor(sampleRate, { fadeSeconds = .035, airSeconds = .16 } = {}) {
    this.fade = Math.round(sampleRate * fadeSeconds);
    this.air = Math.round(sampleRate * airSeconds);
    this.held = new Float32Array(0);
  }

  /** Trattiene solo gli ultimi istanti; con `last` li sfuma e aggiunge l’aria. */
  push(samples, last = false) {
    const heard = new Float32Array(this.held.length + samples.length);
    heard.set(this.held); heard.set(samples, this.held.length);
    if (!last) {
      const ready = Math.max(0, heard.length - this.fade);
      this.held = heard.slice(ready);
      return heard.slice(0, ready);
    }
    this.held = new Float32Array(0);
    if (!heard.length) return heard;
    const start = Math.max(0, heard.length - this.fade), closed = new Float32Array(heard.length + this.air);
    closed.set(heard);
    for (let index = start; index < heard.length; index += 1) closed[index] *= .5 + .5 * Math.cos((Math.PI * (index - start + 1)) / (heard.length - start));
    return closed;
  }
}

// #endregion

// #region 04 — Blocchi crescenti

/**
 * Unisce blocchi piccoli in blocchi sempre più lunghi: il primo parte dopo pochi
 * decimi, i successivi crescono meno di quanto la sintesi guadagni sul parlato.
 * Le consegne sono in ordine e si aspettano (contropressione del client lento).
 */
class SpeechChunker {
  constructor({ emit, firstSeconds = .2, growth = 1.5, maxSeconds = 2 } = {}) {
    this.emit = emit;
    this.target = firstSeconds;
    this.growth = growth;
    this.maxSeconds = maxSeconds;
    this.parts = [];
    this.bytes = 0;
    this.rate = 0;
    this.count = 0;
    this.last = null;
    this.chain = Promise.resolve();
    this.error = null;
  }

  push(chunk) {
    const { format, data } = pcmWave(chunk.audio);
    const rate = format.readUInt32LE(4), align = format.readUInt16LE(12);
    if (this.bytes && rate !== this.rate) this.release();
    this.rate = rate; this.last = chunk;
    this.parts.push(data); this.bytes += data.length;
    if (this.bytes / (rate * align) >= this.target) this.release();
  }

  release() {
    if (!this.bytes) return;
    const { audio: _audio, seq: _seq, ...details } = this.last;
    const audio = waveFromPcm(Buffer.concat(this.parts, this.bytes), this.rate);
    const index = this.count++;
    this.parts = []; this.bytes = 0;
    this.target = Math.min(this.maxSeconds, this.target * this.growth);
    this.chain = this.chain.then(() => (this.error ? undefined : this.emit({ ...details, audio, seq: index }, index)))
      .catch((error) => { this.error ||= error; });
  }

  /** Consegna il resto e aspetta il client; un errore di consegna arriva qui. */
  async flush() {
    this.release();
    await this.drain();
  }

  async drain() {
    await this.chain;
    if (this.error) throw this.error;
  }
}

// #endregion

module.exports = { LeadTrimmer, PcmResampler, SpeechChunker, TailSoftener, pcmFromFloat, waveFromPcm };
