/**
 * @module web/stream-pace
 * @description La risposta scorre invece di arrivare a blocchi: il testo ricevuto si scopre a passo costante, qualche
 * lettera per fotogramma. Quanto resta indietro si recupera in circa un decimo di secondo, quindi non rallenta nulla.
 */

/** Tempo in cui si recupera circa due terzi di ciò che manca. */
const CATCH_UP_MS = 110;
/** Una quarantina di ridisegni al secondo: il testo si impagina ogni volta, mentre la pagina scorre a ogni fotogramma. */
const BEAT_MS = 22;

/** Quante lettere mostrare adesso. Non taglia mai a metà un carattere doppio (emoji). */
export function nextReveal(text: string, shown: number, elapsedMs: number): number {
  const left = text.length - shown;
  if (left <= 0) return text.length;
  const next = Math.min(text.length, shown + Math.max(1, Math.round(left * (1 - Math.exp(-elapsedMs / CATCH_UP_MS)))));
  const code = text.charCodeAt(next - 1);
  return code >= 0xd800 && code <= 0xdbff ? Math.min(text.length, next + 1) : next;
}

export interface Pace { show(text: string): void; stop(): void }

/** `paint` riceve il testo scoperto fin qui; con `calm` lo riceve intero a ogni arrivo. */
export function createPace(paint: (text: string) => void, calm: () => boolean): Pace {
  let full = ''; let shown = 0; let frame = 0; let last = 0;
  const tick = (now: number) => {
    frame = 0;
    if (now - last >= BEAT_MS) {
      shown = calm() ? full.length : nextReveal(full, shown, Math.min(50, now - last));
      last = now;
      paint(full.slice(0, shown));
    }
    if (shown < full.length) frame = requestAnimationFrame(tick);
  };
  return {
    show(text) {
      // Una riscrittura riparte dal punto in cui le due versioni sono ancora uguali.
      if (!text.startsWith(full.slice(0, shown))) shown = Math.min(shown, text.length);
      full = text;
      if (!frame) { last = performance.now() - BEAT_MS; frame = requestAnimationFrame(tick); }
    },
    stop() { cancelAnimationFrame(frame); frame = 0; }
  };
}