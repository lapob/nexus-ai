/**
 * @module infrastructure/electron/admission-notice
 * @description Scheda sul PC quando un dispositivo nuovo chiede di entrare in Control: nome, numero da confrontare,
 * «Rifiuta» e «Consenti». La mostra il Desktop Bridge leggendo la richiesta lasciata dal server; non ruba il focus e
 * «Consenti» si accende dopo un attimo, così un clic già in corso non può approvare per sbaglio.
 */
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');
const { readAdmissionRequest, writeAdmissionDecision } = require('../../remote/device-admission');
const { CARD_STYLE, createCornerCard } = require('./corner-card');

const DOCUMENT = `<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>NexusNXS</title><style>${CARD_STYLE}
.card{border-color:rgba(75,230,232,.26);box-shadow:0 22px 56px -14px rgba(0,0,0,.8),0 0 0 1px rgba(255,255,255,.04) inset,0 0 40px rgba(75,230,232,.1)}
.code{flex:none;display:grid;place-items:center;width:66px;height:66px;border-radius:50%;border:2px solid rgba(75,230,232,.5);color:#eafcfc;font:600 27px/1 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}
h1{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
button{padding:0 14px;background:linear-gradient(100deg,#4be6e8,#b5f6f4);color:#04191a}button.no{background:rgba(255,255,255,.08);color:#e6ebeb}
button:focus-visible{outline-color:#4be6e8}
</style></head><body><div class="card" role="alertdialog" aria-labelledby="t" aria-describedby="d">
<span class="code" id="code"></span><div class="text"><h1 id="t"></h1><p id="d">Potrà controllare questo PC. Consenti solo se mostra lo stesso numero.</p></div>
<button type="button" class="no" id="no">Rifiuta</button><button type="button" id="yes">Consenti</button>
</div><script>
const $=(id)=>document.getElementById(id);let shown='',timer=0;
window.nexusAdmission.onRequest((next)=>{if(next.id===shown)return;shown=next.id;$('code').textContent=next.code;$('t').textContent='Far entrare '+next.name+'?';
 $('no').disabled=false;$('yes').disabled=true;clearTimeout(timer);timer=setTimeout(()=>{$('yes').disabled=false},1200);});
const answer=(allow)=>{if(!shown)return;$('no').disabled=$('yes').disabled=true;window.nexusAdmission.decide(shown,allow);};
$('no').addEventListener('click',()=>answer(false));$('yes').addEventListener('click',()=>answer(true));
</script></body></html>`;

function createAdmissionNotice({ sharedDataRoot, logger, platform = process.platform } = {}) {
  if (platform !== 'win32' || !sharedDataRoot) return { dispose() {} };
  const directory = path.join(sharedDataRoot, 'runtime');
  const file = path.join(directory, 'device-admission.json');
  const card = createCornerCard({ width: 590, height: 116, preload: path.join(__dirname, 'admission-notice-preload.js'), document: DOCUMENT });
  let timer = null;

  const check = () => {
    clearTimeout(timer);
    const request = readAdmissionRequest(directory);
    if (!request) { card.hide(); return; }
    card.show('nexus:admission-request', { id: request.id, name: request.name, code: request.code });
    timer = setTimeout(check, Math.max(500, request.expiresAt - Date.now() + 100));
  };
  const decide = (event, value) => {
    if (!card.owns(event.sender)) return;
    const request = readAdmissionRequest(directory);
    card.hide();
    // Si decide soltanto sulla richiesta mostrata: se nel frattempo è cambiata, non vale.
    if (!request || request.id !== value?.id) return;
    try { writeAdmissionDecision(directory, request.id, value.allow === true); }
    catch (error) { logger?.warn?.('Decisione sul dispositivo non salvata.', { error: error?.message }); }
    logger?.info?.('Richiesta di un nuovo dispositivo decisa sul PC.', { allowed: value.allow === true });
  };

  ipcMain.on('nexus:admission-decide', decide);
  fs.watchFile(file, { interval: 1_000, persistent: false }, check);
  check();
  return {
    dispose() {
      clearTimeout(timer);
      fs.unwatchFile(file, check);
      ipcMain.removeListener('nexus:admission-decide', decide);
      card.dispose();
    }
  };
}

module.exports = { createAdmissionNotice };
