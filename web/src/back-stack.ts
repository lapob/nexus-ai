/**
 * @module web/back-stack
 * @description Tasto e gesto Indietro del telefono: chiudono l'ultima cosa aperta (barra laterale, foglio, menu, immagine
 * ingrandita…) invece di uscire dal sito. Tutti i livelli condividono una sola voce di cronologia, tolta appena non serve più.
 */
import { useEffect, useRef } from 'react';

interface Browser {
  state: () => unknown;
  push: () => void;
  back: () => void;
  onBack: (run: () => void) => void;
  later: (run: () => void) => void;
}

/** Pila dei livelli aperti. Restituisce come aprirne uno; la funzione ottenuta lo toglie. */
export function createBackStack(browser: Browser): (close: () => void) => () => void {
  const layers: { close: () => void }[] = [];
  let armed = false, leaving = false;
  const sync = () => {
    // Un ritorno è già in corso: si riallinea quando arriva.
    if (leaving) return;
    if (layers.length && !armed) { armed = true; browser.push(); }
    else if (!layers.length && armed) { armed = false; leaving = true; browser.back(); }
  };
  browser.onBack(() => {
    if (leaving) { leaving = false; sync(); return; }
    if (!armed) return;
    armed = false;
    layers.at(-1)?.close();
    // Sotto c'è ancora qualcosa: il prossimo Indietro deve chiudere anche quello.
    browser.later(sync);
  });
  // Pagina ricaricata con qualcosa di aperto: la voce rimasta varrebbe un Indietro a vuoto.
  if (browser.state()) { armed = true; browser.later(sync); }
  return (close) => {
    const layer = { close };
    layers.push(layer);
    sync();
    // Rimandato: passando da un pannello all'altro la voce resta la stessa.
    return () => { const at = layers.indexOf(layer); if (at >= 0) layers.splice(at, 1); browser.later(sync); };
  };
}

let open: ReturnType<typeof createBackStack> | null = null;
const stack = () => open ??= createBackStack({
  state: () => Boolean((window.history.state as { nxsLayer?: boolean } | null)?.nxsLayer),
  push: () => window.history.pushState({ nxsLayer: true }, ''),
  back: () => window.history.back(),
  onBack: (run) => window.addEventListener('popstate', run),
  later: (run) => window.setTimeout(run, 60)
});

/** Finché `active`, Indietro chiama `close`. Solo su telefoni e tablet: col mouse resta la cronologia del browser. */
export function useBackLayer(active: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active || !window.matchMedia('(any-pointer: coarse), (max-width: 839px)').matches) return;
    return stack()(() => latest.current());
  }, [active]);
}