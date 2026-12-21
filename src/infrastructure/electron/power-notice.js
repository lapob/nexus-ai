/**
 * @module infrastructure/electron/power-notice
 * @description Avviso sul PC prima che Control lo spenga o lo riavvii: una scheda in vetro in basso a destra, sopra
 * ogni programma, con il conto alla rovescia e «Annulla». Il Desktop Bridge la mostra leggendo il registro di
 * alimentazione condiviso con il server (nessuna nuova porta di rete); «Annulla» ferma Windows (shutdown /a) e lascia
 * al server il segnale per chiudere il conto alla rovescia anche in Control. La finestra non ruba il focus.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { BrowserWindow, ipcMain, screen } = require('electron');
const { localAbortPath, readPendingRequest } = require('../windows/power-ledger');

// #region 01 — Documento (CSP chiusa, nessuna risorsa esterna)

const DOCUMENT = `<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>NexusNXS</title><style>
:root{color-scheme:dark;--warm:#f6c08a;--cyan:#4be6e8}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:14px/1.4 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;user-select:none}
.card{position:absolute;inset:10px;display:flex;align-items:center;gap:16px;padding:14px 14px 14px 16px;border-radius:22px;
 background:rgba(14,15,17,.9);border:1px solid rgba(246,192,138,.26);backdrop-filter:blur(24px) saturate(1.3);
 box-shadow:0 22px 56px -14px rgba(0,0,0,.8),0 0 0 1px rgba(255,255,255,.04) inset,0 0 40px rgba(246,170,100,.12);
 animation:in .32s cubic-bezier(.2,.9,.2,1) both}
@keyframes in{from{opacity:0;transform:translateY(10px) scale(.98)}}
.ring{flex:none;position:relative;width:62px;height:62px}
.ring svg{position:absolute;inset:0;transform:rotate(-90deg)}
.ring circle{fill:none;stroke-width:4}
.track{stroke:rgba(246,192,138,.14)}.arc{stroke:var(--warm);stroke-linecap:round;filter:drop-shadow(0 0 6px rgba(246,170,100,.55));transition:stroke-dashoffset .25s linear}
.num{position:absolute;inset:0;display:grid;place-items:center;color:#fff4e8;font:600 21px/1 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}
.text{flex:1;min-width:0}
h1{margin:0 0 3px;font:600 15.5px/1.25 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;color:#fbf3ea}
p{margin:0;color:#b9ad9f;font-size:12.5px}
button{flex:none;height:40px;padding:0 16px;border-radius:13px;cursor:pointer;font:600 13px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;
 color:#1a1006;background:linear-gradient(100deg,var(--warm),#ffe0b8);border:0;transition:transform .15s,filter .15s}
button:hover{transform:translateY(-1px);filter:brightness(1.05)}button:focus-visible{outline:2px solid var(--warm);outline-offset:2px}
button[disabled]{cursor:default;opacity:.55;transform:none}
.done .arc{stroke:var(--cyan);filter:drop-shadow(0 0 6px rgba(75,230,232,.5))}.done .card{border-color:rgba(75,230,232,.3)}
@media (prefers-reduced-motion:reduce){.card{animation:none}.arc,button{transition:none}}
</style></head><body><div class="card" role="alertdialog" aria-labelledby="t" aria-describedby="d">
<div class="ring" aria-hidden="true"><svg viewBox="0 0 62 62"><circle class="track" cx="31" cy="31" r="27"/><circle class="arc" cx="31" cy="31" r="27"/></svg><span class="num">15</span></div>
<div class="text"><h1 id="t">Il PC si spegne tra 15 s</h1><p id="d">Richiesto da NexusNXS Control. Salva il lavoro aperto.</p></div>
<button type="button" id="cancel">Annulla</button>
</div><script>
const arc=document.querySelector('.arc'),num=document.querySelector('.num'),title=document.getElementById('t'),detail=document.getElementById('d'),cancel=document.getElementById('cancel');
const length=2*Math.PI*27;arc.style.strokeDasharray=String(length);
let state={action:'shutdown',until:0},total=15000,timer=0,cancelled=false;
const verb=()=>state.action==='restart'?'si riavvia':'si spegne';
const paint=()=>{if(cancelled)return;const left=Math.max(0,state.until-Date.now()),seconds=Math.ceil(left/1000);
 num.textContent=String(seconds);arc.style.strokeDashoffset=String(length*(1-left/total));
 title.textContent=seconds>0?'Il PC '+verb()+' tra '+seconds+' s':'Il PC '+verb()+' ora';};
window.nexusPowerNotice.onState((next)=>{state=next;cancelled=false;document.body.classList.remove('done');cancel.disabled=false;cancel.textContent='Annulla';
 detail.textContent='Richiesto da NexusNXS Control. Salva il lavoro aperto.';total=Math.max(1000,next.until-Date.now());clearInterval(timer);paint();timer=setInterval(paint,250);});
cancel.addEventListener('click',()=>{if(cancelled)return;cancelled=true;clearInterval(timer);cancel.disabled=true;cancel.textContent='Annullato';
 document.body.classList.add('done');arc.style.strokeDashoffset='0';num.textContent='✓';title.textContent='Il PC resta acceso';detail.textContent='Annullato da qui: anche Control lo vede.';
 window.nexusPowerNotice.cancel();});
</script></body></html>`;

// #endregion

// #region 02 — Finestra e sorveglianza del registro

const WIDTH = 440;
const HEIGHT = 112;
const MARGIN = 18;

function createPowerNotice({ sharedDataRoot, logger, platform = process.platform } = {}) {
  if (platform !== 'win32' || !sharedDataRoot) return { dispose() {} };
  const ledgerPath = path.join(sharedDataRoot, 'power-ledger.json');
  let window = null;
  let shownUntil = 0;
  let hideTimer = null;

  const bounds = () => {
    const area = screen.getPrimaryDisplay().workArea;
    return { x: Math.round(area.x + area.width - WIDTH - MARGIN), y: Math.round(area.y + area.height - HEIGHT - MARGIN), width: WIDTH, height: HEIGHT };
  };
  const hide = () => {
    clearTimeout(hideTimer);
    hideTimer = null;
    shownUntil = 0;
    if (window && !window.isDestroyed()) window.hide();
  };
  const ensure = () => {
    if (window && !window.isDestroyed()) return window;
    window = new BrowserWindow({
      ...bounds(), frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false,
      alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, focusable: false, fullscreenable: false,
      minimizable: false, maximizable: false, title: 'NexusNXS',
      webPreferences: {
        preload: path.join(__dirname, 'power-notice-preload.js'), contextIsolation: true, nodeIntegration: false,
        sandbox: true, devTools: false, webSecurity: true, spellcheck: false
      }
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.on('closed', () => { window = null; });
    window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(DOCUMENT)}`);
    return window;
  };

  const show = (pending) => {
    if (pending.until === shownUntil) return;
    shownUntil = pending.until;
    const notice = ensure();
    notice.setBounds(bounds());
    const reveal = () => { notice.showInactive(); notice.webContents.send('nexus:power-notice-state', pending); };
    if (notice.webContents.isLoadingMainFrame()) notice.webContents.once('did-finish-load', reveal); else reveal();
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, Math.max(0, pending.until - Date.now()) + 4_000);
    logger?.info?.('Avviso sul PC: spegnimento chiesto da Control.', { action: pending.action });
  };

  const check = () => {
    const pending = readPendingRequest(ledgerPath);
    // Senza richiesta (annullata da Control o scaduta) l'avviso sparisce; dopo «Annulla» da qui resta il «✓» per 2,5 s.
    if (pending) show(pending);
    else if (shownUntil) hide();
  };

  const cancel = (event) => {
    if (!window || window.isDestroyed() || event.sender !== window.webContents) return;
    execFile('shutdown.exe', ['/a'], { windowsHide: true, timeout: 5_000 }, () => {
      // Anche se Windows non aveva più nulla da annullare, il server deve chiudere il conto alla rovescia.
      try { fs.writeFileSync(localAbortPath(ledgerPath), String(Date.now())); }
      catch (error) { logger?.warn?.('Avviso sul PC: segnale di annullamento non scritto.', { error: error?.message }); }
      logger?.info?.('Avviso sul PC: spegnimento annullato da chi è al PC.');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, 2_500);
      shownUntil = 0;
    });
  };

  ipcMain.on('nexus:power-notice-cancel', cancel);
  fs.watchFile(ledgerPath, { interval: 500, persistent: false }, check);
  check();
  return {
    check,
    dispose() {
      fs.unwatchFile(ledgerPath, check);
      ipcMain.removeListener('nexus:power-notice-cancel', cancel);
      clearTimeout(hideTimer);
      if (window && !window.isDestroyed()) window.destroy();
      window = null;
    }
  };
}

module.exports = { createPowerNotice, POWER_NOTICE_DOCUMENT: DOCUMENT };

// #endregion
