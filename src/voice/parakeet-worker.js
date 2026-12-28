/**
 * @module voice/parakeet-worker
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

let engine = null, addon = null;

async function load({ root, files, threads }) {
  // Il codice nativo si carica solo se ogni file è quello previsto e nella cartella non ce ne sono altri.
  for (const name of fs.readdirSync(path.join(root, 'bin'))) if (!Object.hasOwn(files, `bin/${name}`)) throw new Error('file inatteso');
  const hashes = await Promise.all(Object.entries(files).map(async ([name, expected]) => await hashOf(path.join(root, name)) === expected));
  if (hashes.includes(false)) throw new Error('integrità');
  addon = require(path.join(root, 'bin', 'sherpa-onnx.node'));
  const model = (name) => path.join(root, 'model', name);
  engine = addon.createOfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: model('encoder.int8.onnx'), decoder: model('decoder.int8.onnx'), joiner: model('joiner.int8.onnx') },
      tokens: model('tokens.txt'), numThreads: threads, provider: 'cpu', modelType: 'nemo_transducer'
    },
    decodingMethod: 'greedy_search'
  });
  hear(new Uint8Array(RATE * 2));
}

/** @param {Uint8Array} pcm 16 bit, 16 kHz, mono */
function hear(pcm) {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), count = pcm.byteLength >> 1;
  const samples = new Float32Array(count + 2 * PAD);
  for (let index = 0; index < count; index += 1) samples[PAD + index] = view.getInt16(index * 2, true) / 32_768;
  const stream = addon.createOfflineStream(engine);
  addon.acceptWaveformOffline(stream, { samples, sampleRate: RATE });
  addon.decodeOfflineStream(engine, stream);
  const result = JSON.parse(addon.getOfflineStreamResultAsJson(stream));
  const odds = Array.isArray(result.ys_log_probs) ? result.ys_log_probs : [];
  return { text: String(result.text || '').trim(), confidence: odds.length ? Math.exp(odds.reduce((sum, value) => sum + value, 0) / odds.length) : null };
}

async function receive(message) {
  if (message?.type === 'load') {
    try { await load(message); send({ type: 'ready' }); }
    catch (error) { send({ type: 'failed', reason: String(error?.message || '').slice(0, 120) }); }
  } else if (message?.type === 'hear' && engine) {
    try { send({ type: 'heard', id: message.id, ...hear(message.pcm) }); }
    catch { send({ type: 'heard', id: message.id, failed: true }); }
  }
}

if (port) port.on('message', (event) => { void receive(event.data); });
else { process.on('message', (message) => { void receive(message); }); process.once('disconnect', () => process.exit(0)); }