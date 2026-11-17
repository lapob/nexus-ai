/**
 * @module web/focus
 * @description Modalità focus: restano solo il nucleo, la conversazione e la casella del messaggio. La scelta è
 * una comodità del dispositivo (localStorage); se l'archiviazione non è disponibile vale per la sola sessione.
 */
import { useCallback, useEffect, useState } from 'react';

const FOCUS_KEY = 'nxs.focus';

export function readFocus(storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): boolean {
  try { return storage?.getItem(FOCUS_KEY) === '1'; } catch { return false; }
}

export function writeFocus(on: boolean, storage: Pick<Storage, 'setItem' | 'removeItem'> | null = globalThis.localStorage ?? null) {
  try { if (on) storage?.setItem(FOCUS_KEY, '1'); else storage?.removeItem(FOCUS_KEY); } catch { /* archiviazione non disponibile */ }
}

export function useFocusMode(): [boolean, (next: boolean | ((on: boolean) => boolean)) => void] {
  const [on, setOn] = useState(() => readFocus());
  useEffect(() => { writeFocus(on); }, [on]);
  const set = useCallback((next: boolean | ((value: boolean) => boolean)) => setOn(next), []);
  return [on, set];
}
