/**
 * @module voice/whispered
 * @description Capisce se una frase è stata sussurrata: chi sussurra non fa vibrare le corde vocali, e nel suono manca il passo
 * regolare di ogni voce. Non conta quanto è forte: chi parla piano da vicino e chi parla da lontano restano voci.
 */
const { pcmWave } = require('./speech-segments');

const RATE = 16_000;
/** Un pezzo di 40 millesimi ogni 20, letto un campione su due: basta per la voce più grave e costa un niente. */
const FRAME = 640, STEP = 320, LOWEST = Math.round(RATE / 2 / 75), HIGHEST = Math.round(RATE / 2 / 380);
/** Da qui in su il passo c’è. */
const REGULAR = 0.55;
/** Quanta parte della frase ha un passo: sotto è un sussurro, sopra una voce; in mezzo non si sa. */
const HARDLY = 0.12, CLEARLY = 0.25;
const SHORTEST_FRAMES = 12;

/** Quanto è regolare un pezzo, da 0 a 1. */
function regularity(samples, from) {
  const size = FRAME / 2, piece = new Float32Array(size);
  let mean = 0;
  // Due campioni in uno: via le consonanti soffiate, che un passo non ce l'hanno mai.
  for (let index = 0; index < size; index += 1) { piece[index] = samples[from + index * 2] + samples[from + index * 2 + 1]; mean += piece[index]; }
  mean /= size;
  for (let index = 0; index < size; index += 1) piece[index] -= mean;
  let best = 0;
  for (let lag = HIGHEST; lag <= LOWEST; lag += 1) {
    let cross = 0, left = 0, right = 0;
    for (let index = 0; index + lag < size; index += 1) { const a = piece[index], b = piece[index + lag]; cross += a * b; left += a * a; right += b * b; }
    const value = left && right ? cross / Math.sqrt(left * right) : 0;
    if (value > best) best = value;
  }
  return best;
}

/** Parte della frase che ha un passo, da 0 a 1; null se è troppo corta per dirlo. */
function voicedShare(audio) {
  const { format, data } = pcmWave(audio);
  if (format.readUInt16LE(2) !== 1 || format.readUInt32LE(4) !== RATE) return null;
  const samples = new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + (data.length & ~1))), powers = [];
  for (let from = 0; from + FRAME <= samples.length; from += STEP) {
    let sum = 0;
    for (let index = from; index < from + FRAME; index += 1) sum += samples[index] ** 2;
    powers.push({ from, power: Math.sqrt(sum / FRAME) });
  }
  const sorted = powers.map((entry) => entry.power).sort((a, b) => a - b), room = sorted[Math.floor(sorted.length * 0.1)] || 0, loud = sorted[Math.floor(sorted.length * 0.95)] || 0;
  // Contano solo i pezzi in cui si parla davvero.
  const spoken = powers.filter((entry) => entry.power > Math.max(room * 2, loud * 0.18));
  if (spoken.length < SHORTEST_FRAMES) return null;
  return spoken.filter((entry) => regularity(samples, entry.from) >= REGULAR).length / spoken.length;
}

/** true sussurrata, false detta con la voce, null se non si può dire. */
function whispered(audio) {
  const share = voicedShare(audio);
  return share === null || (share >= HARDLY && share < CLEARLY) ? null : share < HARDLY;
}

module.exports = { voicedShare, whispered };