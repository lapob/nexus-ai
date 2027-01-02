/**
 * @module web/src/gestures
 * @description Gesti rapidi touch (telefono Android/iOS): scorri a destra sulla conversazione per aprire
 * la cronologia (fuori dalla zona "Indietro" di sistema), verso sinistra per chiuderla, verso destra sul pannello documento per chiuderlo.
 * Ciò che scorre in orizzontale (categorie, consigli, codice, tabelle) si tiene il suo dito: lì il menu non si apre mai.
 */
export interface SwipeState { sidebarOpen: boolean; panelOpen: boolean; overlayOpen?: boolean }
export interface SwipeActions { openSidebar: () => void; closeSidebar: () => void; closePanel: () => void }

const SYSTEM_EDGE = 24; // px riservati al gesto "Indietro" di Android
const DISTANCE = 56;    // spostamento minimo
const MAX_TIME = 650;   // ms: oltre è un trascinamento, non un gesto
const OWN_FINGER = 'textarea, input, [role="tablist"], [data-no-swipe], .gen-compare';
/** Il dito misurato nel verso della lingua: aprire il menu è sempre «dal suo lato verso il centro». */
const along = (x: number) => document.documentElement.dir === 'rtl' ? window.innerWidth - x : x;
const ROWS = '.categories, .suggestions';
const ROW_MARGIN = 18;  // px: chi manca di poco una riga che scorre voleva comunque quella

/** Verso del dito, deciso una volta sola all'inizio: chi parte in verticale o in obliquo sta scorrendo la pagina. */
export function swipeAxis(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) < 9) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.6 ? 'x' : 'y';
}

/** Il dito è su qualcosa che scorre da sé in orizzontale? Si misura, così vale anche per ciò che si aggiungerà. */
function ownsFinger(target: Element | null, y: number): boolean {
  for (let node = target; node && node !== document.body; node = node.parentElement) {
    if (node.matches(OWN_FINGER)) return true;
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return [...document.querySelectorAll(ROWS)].some((row) => {
    const { top, bottom, height } = row.getBoundingClientRect();
    return height > 0 && y > top - ROW_MARGIN && y < bottom + ROW_MARGIN;
  });
}

/** C'è ancora qualcosa da scorrere in quella direzione? Se no il browser prenderebbe il gesto per «Indietro» e lascerebbe la pagina. */
function hasRoom(target: Element | null, dx: number): boolean {
  for (let node = target; node && node !== document.body; node = node.parentElement) {
    const wide = node.scrollWidth - node.clientWidth;
    // Da destra a sinistra lo scorrimento parte da zero e va in negativo.
    const passed = getComputedStyle(node).direction === 'rtl' ? wide + node.scrollLeft : node.scrollLeft;
    const room = dx > 0 ? passed : wide - passed;
    if (room > 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/** Decide il gesto dato inizio, fine e contesto. Pura: testabile senza DOM. */
export function swipeIntent(start: { x: number; y: number; t: number; inPanel: boolean; inScroller: boolean }, end: { x: number; y: number; t: number }, state: SwipeState, compact: boolean): keyof SwipeActions | null {
  const dx = end.x - start.x, dy = end.y - start.y;
  // Con un foglio in primo piano il gesto appartiene al foglio (es. scorrere le schede delle impostazioni).
  if (state.overlayOpen) return null;
  if (end.t - start.t > MAX_TIME || Math.abs(dx) < DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.6) return null;
  if (state.panelOpen) return dx > 0 && start.inPanel && !start.inScroller ? 'closePanel' : null;
  if (state.sidebarOpen) return dx < 0 ? 'closeSidebar' : null;
  // Non dal bordo estremo: su Android quella zona è il gesto "Indietro" del sistema.
  return dx > 0 && compact && start.x >= SYSTEM_EDGE && !start.inScroller ? 'openSidebar' : null;
}

/** Collega i gesti al documento; `live` legge stato e azioni correnti. Restituisce la funzione che li stacca. */
export function attachSwipeGestures(live: { current: { state: SwipeState; actions: SwipeActions } }): () => void {
  {
    let start: Parameters<typeof swipeIntent>[0] | null = null;
    let axis: ReturnType<typeof swipeAxis> = null;
    let held = false; // gesto orizzontale che non scorre nulla: tenuto fermo fino alla fine, un solo movimento libero basterebbe al browser
    const compact = window.matchMedia('(max-width: 839px)');
    const down = (event: TouchEvent) => {
      if (event.touches.length !== 1) { start = null; return; }
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      axis = null;
      held = false;
      start = { x: along(touch.clientX), y: touch.clientY, t: performance.now(), inPanel: Boolean(target?.closest('.doc-panel, .panel')), inScroller: ownsFinger(target, touch.clientY) };
    };
    const up = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.changedTouches[0];
      const intent = swipeIntent(start, { x: along(touch.clientX), y: touch.clientY, t: performance.now() }, live.current.state, compact.matches);
      start = null;
      if (!intent) return;
      live.current.actions[intent]();
      navigator.vibrate?.(8); // conferma tattile leggera dove supportata (Android)
    };
    const cancel = () => { start = null; };
    // Lo scorrimento resta sempre del browser, fluido: si ferma solo il gesto orizzontale che non scorre nulla.
    const move = (event: TouchEvent) => {
      if (held && event.cancelable) event.preventDefault();
      if (!start || axis) return;
      const touch = event.touches[0];
      axis = swipeAxis(along(touch.clientX) - start.x, touch.clientY - start.y);
      if (axis === 'y') start = null;
      else if (axis && event.cancelable && !hasRoom(event.target instanceof Element ? event.target : null, touch.clientX - along(start.x))) { held = true; event.preventDefault(); }
    };
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchstart', down, { passive: true });
    document.addEventListener('touchend', up, { passive: true });
    document.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchstart', down);
      document.removeEventListener('touchend', up);
      document.removeEventListener('touchcancel', cancel);
    };
  }
}
