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
const { ipcMain } = require('electron');
const { CARD_STYLE, createCornerCard } = require('./corner-card');
const { localAbortPath, readPendingRequest } = require('../windows/power-ledger');

// #region 01 — Documento (CSP chiusa, nessuna risorsa esterna)

const DOCUMENT = `<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>NexusNXS</title><style>
${CARD_STYLE}
.ring{flex:none;position:relative;width:62px;height:62px}
.ring svg{position:absolute;inset:0;overflow:visible;transform:rotate(-90deg)}
.ring circle{fill:none;stroke-width:4}
.track{stroke:rgba(246,192,138,.14)}.arc{stroke:var(--warm);stroke-linecap:round;filter:drop-shadow(0 0 6px rgba(246,170,100,.55));transition:stroke-dashoffset .25s linear}
.num{position:absolute;inset:0;display:grid;place-items:center;color:#fff4e8;font:600 21px/1 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}
.done .arc{stroke:var(--cyan);filter:drop-shadow(0 0 6px rgba(75,230,232,.5))}.done .card{border-color:rgba(75,230,232,.3)}
@media (prefers-reduced-motion:reduce){.arc{transition:none}}
</style></head><body><div class="card" role="alertdialog" aria-labelledby="t" aria-describedby="d">
<div class="ring" aria-hidden="true"><svg viewBox="0 0 62 62"><circle class="track" cx="31" cy="31" r="27"/><circle class="arc" cx="31" cy="31" r="27"/></svg><span class="num">15</span></div>
<div class="text"><h1 id="t">Il PC si spegne tra 5 s</h1><p id="d">Richiesto da NexusNXS Control. Salva il lavoro aperto.</p></div>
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

function createPowerNotice({ sharedDataRoot, logger, platform = process.platform } = {}) {
  if (platform !== 'win32' || !sharedDataRoot) return { dispose() {} };
  const ledgerPath = path.join(sharedDataRoot, 'power-ledger.json');
  const card = createCornerCard({ width: 420, height: 92, preload: path.join(__dirname, 'power-notice-preload.js'), document: DOCUMENT });
  let shownUntil = 0;
  let hideTimer = null;

  const hide = () => {
    clearTimeout(hideTimer);
    hideTimer = null;
    shownUntil = 0;
    card.hide();
  };

  const show = (pending) => {
    if (pending.until === shownUntil) return;
    shownUntil = pending.until;
    card.show('nexus:power-notice-state', pending);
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
    if (!card.owns(event.sender)) return;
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
  fs.watchFile(ledgerPath, { interval: 200, persistent: false }, check);
  check();
  return {
    check,
    dispose() {
      fs.unwatchFile(ledgerPath, check);
      ipcMain.removeListener('nexus:power-notice-cancel', cancel);
      clearTimeout(hideTimer);
      card.dispose();
    }
  };
}

module.exports = { createPowerNotice };

// #endregion
