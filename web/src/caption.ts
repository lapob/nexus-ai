/**
 * @module web/caption
 * @description Sottotitoli della voce: dal testo letto e dal tempo di audio già riprodotto ricava la frase in corso
 * e quante parole sono state pronunciate. La sintesi non dice quale testo contiene ogni segmento, quindi la
 * posizione si stima con la velocità di lettura: quella tipica finché la sintesi è in corso, quella misurata
 * (caratteri / secondi di audio) appena tutti i segmenti sono arrivati.
 */

/** Velocità tipica della voce NexusNXS in italiano (caratteri al secondo, spazi compresi). */
export const DEFAULT_CHARS_PER_SECOND = 14.5;

export interface Sentence { text: string; start: number; end: number }

/** Frasi del testo in ordine, con la posizione in caratteri; le frasi molto lunghe si spezzano sulle virgole. */
export function splitSentences(text: string, max = 140): Sentence[] {
  const sentences: Sentence[] = [];
  const pattern = /[^.!?…]+[.!?…]*["»”)]?\s*/g;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    let piece = match[0];
    let offset = start;
    while (piece.trim().length > max) {
      const cut = Math.max(piece.lastIndexOf(', ', max), piece.lastIndexOf('; ', max), piece.lastIndexOf(' ', max));
      const at = cut > max / 3 ? cut + 1 : max;
      push(sentences, piece.slice(0, at), offset);
      piece = piece.slice(at);
      offset += at;
    }
    push(sentences, piece, offset);
  }
  return sentences;
}

function push(sentences: Sentence[], raw: string, offset: number) {
  const lead = raw.length - raw.trimStart().length;
  const text = raw.trim();
  if (text) sentences.push({ text, start: offset + lead, end: offset + lead + text.length });
}

export interface CaptionFrame { index: number; text: string; spoken: number }

/**
 * Frase da mostrare dopo `elapsed` secondi di audio. `audioSeconds` è la durata totale quando la sintesi è
 * completa (altrimenti null). `spoken` è il numero di caratteri della frase già pronunciati.
 */
export function captionAt(sentences: Sentence[], elapsed: number, audioSeconds: number | null): CaptionFrame | null {
  if (!sentences.length) return null;
  const total = sentences.at(-1)!.end;
  const rate = audioSeconds && audioSeconds > 0.2 ? total / audioSeconds : DEFAULT_CHARS_PER_SECOND;
  const position = Math.min(total, Math.max(0, elapsed) * rate);
  let index = sentences.findIndex((sentence) => position < sentence.end);
  if (index < 0) index = sentences.length - 1;
  const sentence = sentences[index];
  return { index, text: sentence.text, spoken: Math.max(0, Math.min(sentence.text.length, Math.round(position - sentence.start))) };
}
