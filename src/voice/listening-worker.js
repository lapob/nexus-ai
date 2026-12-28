/**
 * @module voice/listening-worker
 * @description Processo a parte che tiene pronto il riconoscitore: un suo guasto non tocca il server. Non apre porte e non
 * scrive nulla su disco: l'audio arriva dal genitore, torna il testo.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const RATE = 16_000;
/** Mezzo secondo di silenzio ai due lati: senza, le frasi di una o due parole perdono l'inizio. */
const PAD = RATE / 2;

const port = process.parentPort || null;
const send = (message) => (port ? port.postMessage(message) : process.send?.(message));

function hashOf(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024 }).on('data', (part) => hash.update(part)).once('error', reject).once('end', () => resolve(hash.digest('hex')));
  });
}

/** Oltre dodici secondi una frase non è un ordine: il secondo ascolto farebbe solo aspettare. */
const TWICE = 12 * RATE;

// #region 01 — Caricamento verificato

let engine = null, addon = null, kind = 'parakeet';

const MODELS = {
  parakeet: (model) => ({ transducer: { encoder: model('encoder.int8.onnx'), decoder: model('decoder.int8.onnx'), joiner: model('joiner.int8.onnx') }, modelType: 'nemo_transducer' }),
  cohere: (model) => ({ cohereTranscribe: { encoder: model('cohere-encoder.int8.onnx'), decoder: model('cohere-decoder.int8.onnx') } })
};

async function load({ root, files, threads, id = 'parakeet' }) {
  // Il codice nativo si carica solo se ogni file è quello previsto e nella cartella non ce ne sono altri.
  for (const name of fs.readdirSync(path.join(root, 'bin'))) if (!Object.hasOwn(files, `bin/${name}`)) throw new Error('file inatteso');
  const hashes = await Promise.all(Object.entries(files).map(async ([name, expected]) => await hashOf(path.join(root, name)) === expected));
  if (hashes.includes(false)) throw new Error('integrità');
  addon = require(path.join(root, 'bin', 'sherpa-onnx.node'));
  const model = (name) => path.join(root, 'model', name);
  engine = addon.createOfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { ...MODELS[id](model), tokens: model('tokens.txt'), numThreads: threads, provider: 'cpu' },
    decodingMethod: 'greedy_search'
  });
  kind = id;
  hear(new Uint8Array(RATE * 2));
}

// #endregion

// #region 02 — Ascolto

function decode(pcm, language, { pad = PAD, gain = 1 } = {}) {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), count = pcm.byteLength >> 1;
  const samples = new Float32Array(count + 2 * pad);
  for (let index = 0; index < count; index += 1) samples[pad + index] = view.getInt16(index * 2, true) / 32_768 * gain;
  const stream = addon.createOfflineStream(engine);
  if (kind === 'cohere') addon.offlineStreamSetOption(stream, 'language', language);
  addon.acceptWaveformOffline(stream, { samples, sampleRate: RATE });
  addon.decodeOfflineStream(engine, stream);
  return JSON.parse(addon.getOfflineStreamResultAsJson(stream));
}

const wordsOf = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/** Quanto due ascolti dicono la stessa cosa, da 0 a 1. */
function agreement(first, second) {
  const a = wordsOf(first), b = wordsOf(second), row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let corner = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) { const above = row[j]; row[j] = a[i - 1] === b[j - 1] ? corner : 1 + Math.min(corner, above, row[j - 1]); corner = above; }
  }
  return a.length || b.length ? 1 - row[b.length] / Math.max(a.length, b.length) : 0;
}

/** @param {Uint8Array} pcm 16 bit, 16 kHz, mono */
function hear(pcm, language = 'auto') {
  const result = decode(pcm, language);
  if (kind === 'cohere') {
    // Questo modello non dice quanto è sicuro: riascolta la frase più piano e appena spostata. Se era solo rumore, cambia
    // idea. L'esponente porta sullo 0,62 dell'assistente un accordo di tre parole su quattro (misurato fino a 0 dB).
    const text = String(result.text || '').trim();
    if (!text || pcm.byteLength / 2 > TWICE) return { text };
    return { text, confidence: agreement(text, String(decode(pcm, language, { pad: 5_600, gain: .8 }).text || '')) ** 1.6 };
  }
  const odds = Array.isArray(result.ys_log_probs) ? result.ys_log_probs : [];
  return { text: String(result.text || '').trim(), confidence: odds.length ? Math.exp(odds.reduce((sum, value) => sum + value, 0) / odds.length) : null };
}

// #endregion

// #region 03 — Messaggi del genitore

async function receive(message) {
  if (message?.type === 'load') {
    try { await load(message); send({ type: 'ready' }); }
    catch (error) { send({ type: 'failed', reason: String(error?.message || '').slice(0, 120) }); }
  } else if (message?.type === 'hear' && engine) {
    try { send({ type: 'heard', id: message.id, ...hear(message.pcm, message.language) }); }
    catch { send({ type: 'heard', id: message.id, failed: true }); }
  }
}

module.exports = { agreement };

if (port) port.on('message', (event) => { void receive(event.data); });
else if (process.send) { process.on('message', (message) => { void receive(message); }); process.once('disconnect', () => process.exit(0)); }

// #endregion
