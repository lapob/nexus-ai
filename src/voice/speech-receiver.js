/**
 * @module voice/speech-receiver
 * @description Riceve la voce da un motore locale mentre nasce: attacco e chiusura puliti, blocchi crescenti, interruzione immediata.
 */
const { LeadTrimmer, PcmResampler, SpeechChunker, TailSoftener, pcmFromFloat, waveFromPcm } = require('./speech-pcm');

const cancelledSpeech = (name) => Object.assign(new Error(`Sintesi ${name} interrotta.`), { code: 'VOICE_CANCELLED' });

const DECODERS = Object.freeze({
  f32: Object.freeze({ bytes: 4, read: (buffer, offset) => buffer.readFloatLE(offset) }),
  s16: Object.freeze({ bytes: 2, read: (buffer, offset) => buffer.readInt16LE(offset) / 32_768 })
});

/** Una frase sola: `open` apre la richiesta, `job` la rende interrompibile. Restituisce il PCM intero a 16 bit. */
function receiveSpeech({ name, backend, open, payload, job, format, inputRate, sampleRate, breathSeconds, chunking = {}, timeoutMs, onChunk }) {
  const startedAt = performance.now();
  const decoder = DECODERS[format];
  const resampler = sampleRate === inputRate ? null : new PcmResampler(inputRate, sampleRate);
  const chunker = typeof onChunk === 'function' ? new SpeechChunker({ growth: 1.2, ...chunking, emit: (chunk) => {
    if (job.cancelled) return undefined;
    job.firstChunkMs ??= Math.round(performance.now() - startedAt);
    return onChunk(chunk);
  } }) : null;
  const lead = new LeadTrimmer(sampleRate, { keepSeconds: breathSeconds }), tail = new TailSoftener(sampleRate);
  const parts = [];
  const accept = (heard, last = false) => {
    const samples = tail.push(lead.push(resampler ? resampler.push(heard, last) : heard, last), last);
    if (!samples.length) return;
    const pcm = pcmFromFloat(samples);
    parts.push(pcm);
    chunker?.push({ backend, mimeType: 'audio/wav', audio: waveFromPcm(pcm, sampleRate) });
  };
  return new Promise((resolve, reject) => {
    const request = open();
    job.request = request;
    const fail = () => { clearTimeout(timer); request.destroy(); reject(job.cancelled ? cancelledSpeech(name) : new Error(`Sintesi ${name} non riuscita.`)); };
    job.fail = fail;
    const timer = setTimeout(fail, timeoutMs);
    timer.unref?.();
    request.once('error', fail);
    request.once('response', (response) => {
      if (response.statusCode !== 200) { response.resume(); fail(); return; }
      let rest = Buffer.alloc(0);
      response.on('data', (part) => {
        if (job.cancelled) return;
        const bytes = rest.length ? Buffer.concat([rest, part]) : part;
        const count = Math.floor(bytes.length / decoder.bytes);
        const samples = new Float32Array(count);
        for (let index = 0; index < count; index += 1) samples[index] = decoder.read(bytes, index * decoder.bytes);
        rest = bytes.subarray(count * decoder.bytes);
        accept(samples);
      });
      response.once('aborted', fail);
      response.once('error', fail);
      response.once('end', () => {
        if (job.cancelled || !response.complete) { fail(); return; }
        accept(new Float32Array(0), true);
        clearTimeout(timer);
        if (!parts.length) { reject(new Error(`Audio ${name} non valido.`)); return; }
        Promise.resolve(chunker?.flush()).then(() => (job.cancelled ? reject(cancelledSpeech(name)) : resolve(Buffer.concat(parts))), reject);
      });
    });
    request.end(payload);
  });
}

module.exports = { cancelledSpeech, receiveSpeech };