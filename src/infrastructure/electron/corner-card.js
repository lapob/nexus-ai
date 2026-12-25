/**
 * @module infrastructure/electron/corner-card
 * @description Scheda in vetro in basso a destra, sopra ogni programma e senza rubare il focus: la usano l'avviso di
 * spegnimento e la richiesta di un nuovo dispositivo. La finestra nasce al primo uso e, chiusa la scheda, si libera.
 */
const { BrowserWindow, screen } = require('electron');

// #region 01 — Misure e stile

/**
 * Spazio trasparente attorno alla scheda: l'ombra deve finirci dentro per intero. Un'ombra più larga viene tagliata dal
 * bordo della finestra e lascia un alone rettangolare sopra i programmi aperti.
 */
const CARD_PAD = 20;
const CARD_SHADOW = '0 4px 14px -2px rgba(0,0,0,.5),0 0 0 1px rgba(255,255,255,.04) inset';
/** Dal bordo della finestra; la scheda resta a 28 punti dall'angolo dello schermo. */
const MARGIN = 28 - CARD_PAD;
/** Dopo questo tempo senza schede la finestra si distrugge: a riposo non occupa memoria. */
const RELEASE_MS = 30_000;

const CARD_STYLE = `
:root{color-scheme:dark;--warm:#f6c08a;--cyan:#4be6e8}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:14px/1.4 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;user-select:none}
.card{position:absolute;inset:${CARD_PAD}px;display:flex;align-items:center;gap:16px;padding:14px 14px 14px 16px;border-radius:22px;
 background:#101214;border:1px solid rgba(246,192,138,.3);box-shadow:${CARD_SHADOW};
 animation:in .32s cubic-bezier(.2,.9,.2,1) both}
@keyframes in{from{opacity:0;transform:translateY(10px) scale(.98)}}
.text{flex:1;min-width:0}
h1{margin:0 0 3px;font:600 15.5px/1.25 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;color:#fbf3ea}
p{margin:0;color:#b9ad9f;font-size:12.5px}
button{flex:none;height:40px;padding:0 16px;border-radius:13px;cursor:pointer;font:600 13px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;
 color:#1a1006;background:linear-gradient(100deg,var(--warm),#ffe0b8);border:0;transition:transform .15s,filter .15s}
button:hover{transform:translateY(-1px);filter:brightness(1.05)}button:focus-visible{outline:2px solid var(--warm);outline-offset:2px}
button[disabled]{cursor:default;opacity:.55;transform:none}
@media (prefers-reduced-motion:reduce){.card{animation:none}button{transition:none}}
`;

// #endregion

// #region 02 — Finestra

/** `width` e `height` sono quelli della scheda: lo spazio per l'ombra si aggiunge qui. */
function createCornerCard({ width: cardWidth, height: cardHeight, preload, document }) {
  const width = cardWidth + 2 * CARD_PAD, height = cardHeight + 2 * CARD_PAD;
  let window = null;
  let release = null;
  const alive = () => Boolean(window && !window.isDestroyed());

  function ensure() {
    if (alive()) return window;
    window = new BrowserWindow({
      width, height, frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false,
      alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, focusable: false, fullscreenable: false,
      minimizable: false, maximizable: false, title: 'NexusNXS',
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false, webSecurity: true, spellcheck: false }
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.on('closed', () => { window = null; });
    window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(document)}`);
    return window;
  }

  function dispose() {
    clearTimeout(release);
    if (alive()) window.destroy();
    window = null;
  }

  return {
    show(channel, payload) {
      clearTimeout(release);
      const card = ensure();
      const area = screen.getPrimaryDisplay().workArea;
      card.setBounds({ x: Math.round(area.x + area.width - width - MARGIN), y: Math.round(area.y + area.height - height - MARGIN), width, height });
      const reveal = () => { card.showInactive(); card.webContents.send(channel, payload); };
      if (card.webContents.isLoadingMainFrame()) card.webContents.once('did-finish-load', reveal); else reveal();
    },
    hide() {
      if (!alive()) return;
      window.hide();
      clearTimeout(release);
      release = setTimeout(dispose, RELEASE_MS);
      release.unref?.();
    },
    owns: (sender) => alive() && sender === window.webContents,
    dispose
  };
}

// #endregion

module.exports = { CARD_PAD, CARD_SHADOW, CARD_STYLE, createCornerCard };
