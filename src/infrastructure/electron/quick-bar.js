/**
 * @module infrastructure/electron/quick-bar
 * @description Barra rapida sopra qualsiasi programma (Ctrl+Maiusc+Spazio): un campo in vetro al centro dello
 * schermo attivo. Invio passa la domanda alla UI principale e la apre; Esc o un clic altrove la chiude.
 * Con Alt+Maiusc+Spazio la stessa barra si apre sul testo selezionato in quel programma, con le azioni pronte.
 */
const path = require('node:path');
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { captureDisplay } = require('./screen-capture');
const { CARD_PAD, CARD_SHADOW } = require('./corner-card');

// #region 01 — Documento (CSP chiusa, nessuna risorsa esterna)

const DOCUMENT = `<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>NexusNXS</title><style>
:root{color-scheme:dark;--cyan:#4be6e8}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:15px/1.4 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
.bar{position:absolute;inset:${CARD_PAD}px;display:flex;flex-direction:column;border-radius:20px;
 background:#0e1314;border:1px solid rgba(75,230,232,.3);box-shadow:${CARD_SHADOW};
 animation:in .26s cubic-bezier(.2,.9,.2,1) both}
.ask{flex:none;height:62px;display:flex;align-items:center;gap:12px;padding:0 10px 0 16px}
.pick{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:space-between;gap:10px;margin:0 12px 12px;padding-top:11px;border-top:1px solid rgba(171,186,187,.14)}
.pick[hidden]{display:none}
.quote{display:flex;align-items:center;gap:10px;color:#a9bcbd;font-size:13px}.quote q{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;quotes:"«" "»"}
.quote span{flex:none;color:#8fa3a4;font-variant-numeric:tabular-nums}
.acts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.acts[hidden]{display:none}
.acts button{height:36px;border-radius:11px;cursor:pointer;color:#d7e9e9;background:rgba(255,255,255,.045);border:1px solid rgba(171,186,187,.2);font:600 13px/1 inherit;font-family:inherit;transition:color .18s,background .18s,border-color .18s}
.acts button:hover{color:#f7ffff;background:rgba(75,230,232,.13);border-color:rgba(75,230,232,.5)}
@keyframes in{from{opacity:0;transform:translateY(-8px) scale(.98)}}
.orb{flex:none;width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#e9ffff,var(--cyan) 45%,#0b5d63 100%);box-shadow:0 0 16px rgba(75,230,232,.6);animation:pulse 2.4s ease-in-out infinite}
@keyframes pulse{50%{box-shadow:0 0 26px rgba(75,230,232,.85);transform:scale(1.06)}}
input{flex:1;min-width:0;height:100%;border:0;outline:0;background:transparent;color:#f7fbfb;font:inherit;font-size:17px}
input::placeholder{color:#8fa3a4}
kbd{flex:none;font:600 11px ui-monospace,monospace;color:#9fb3b4;padding:3px 7px;border-radius:7px;border:1px solid rgba(171,186,187,.25)}
.send{flex:none;width:38px;height:38px;border:0;border-radius:12px;display:grid;place-items:center;color:#020405;background:linear-gradient(100deg,var(--cyan),#8ff0c8);cursor:pointer;opacity:.35;transition:opacity .15s,transform .15s}
.send.ready{opacity:1}.send.ready:hover{transform:translateY(-1px)}
.screen{flex:none;height:34px;display:flex;align-items:center;gap:7px;padding:0 11px 0 9px;border-radius:11px;cursor:pointer;
 color:#a9bcbd;background:rgba(255,255,255,.035);border:1px solid rgba(171,186,187,.2);font-family:inherit;font-size:12.5px;font-weight:600;
 transition:color .18s,background .18s,border-color .18s,box-shadow .25s}
.screen[hidden]{display:none}.screen:hover{color:#e8f6f6;border-color:rgba(171,186,187,.38)}
.screen[aria-pressed=true]{color:#dffcfc;background:rgba(75,230,232,.13);border-color:rgba(75,230,232,.55);box-shadow:0 0 18px rgba(75,230,232,.22)}
.screen svg{transition:transform .25s cubic-bezier(.2,.9,.2,1)}.screen[aria-pressed=true] svg{transform:scale(1.08)}
.screen:focus-visible,.send:focus-visible,.acts button:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.bar,.orb{animation:none}.screen,.screen svg{transition:none}}
</style></head><body><form class="bar" autocomplete="off"><div class="ask">
<span class="orb" aria-hidden="true"></span>
<input id="q" aria-label="Chiedi a NexusNXS" placeholder="Chiedi a NexusNXS…" maxlength="4000" spellcheck="true">
<button type="button" class="screen" aria-pressed="false" title="Allega una cattura dello schermo (Alt+S)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 20h8M12 16v4"/></svg><span>Schermo</span></button>
<kbd>Esc</kbd>
<button type="submit" class="send" aria-label="Invia"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M5 12l7-7 7 7M12 19V5"/></svg></button></div>
<div class="pick" hidden><div class="quote"><q></q><span></span></div><div class="acts" role="group" aria-label="Azioni sul testo selezionato"><button type="button" data-ask="Riassumi questo testo in pochi punti chiari.">Riassumi</button><button type="button" data-ask="Traduci questo testo in italiano; se è già in italiano, traducilo in inglese.">Traduci</button><button type="button" data-ask="Correggi e migliora questo testo mantenendo lingua, tono e significato. Dammi prima il testo pronto da incollare.">Correggi</button><button type="button" data-ask="Spiega questo testo in modo semplice.">Spiega</button></div></div>
</form><script>
const form=document.querySelector('form'),input=document.getElementById('q'),send=document.querySelector('.send'),screenToggle=document.querySelector('.screen'),pick=document.querySelector('.pick'),acts=document.querySelector('.acts');
let selected=false;
const sync=()=>send.classList.toggle('ready',input.value.trim().length>0||selected);
// Solo textContent: il testo selezionato arriva da altri programmi e non diventa mai HTML.
const setPick=(state)=>{selected=Boolean(state&&state.length);const missing=Boolean(state&&state.missing);pick.hidden=!selected&&!missing;acts.hidden=!selected;
 pick.querySelector('q').textContent=selected?state.preview:'';pick.querySelector('q').hidden=!selected;pick.querySelector('span').textContent=selected?state.length.toLocaleString('it-IT')+' caratteri':'Nessun testo selezionato, o questo programma non lo rende leggibile.';
 screenToggle.hidden=selected;if(selected)input.placeholder='Cosa faccio con questo testo?';sync();};
acts.addEventListener('click',(event)=>{const ask=event.target.closest('button')?.dataset.ask;if(ask)window.nexusQuickBar.submit(ask,{selection:true});});
const setScreen=(on)=>{screenToggle.setAttribute('aria-pressed',String(on));screenToggle.lastElementChild.textContent=on?'Schermo allegato':'Schermo';input.placeholder=on?'Chiedi qualcosa su ciò che vedi…':'Chiedi a NexusNXS…';};
screenToggle.addEventListener('click',()=>{setScreen(screenToggle.getAttribute('aria-pressed')!=='true');input.focus();});
input.addEventListener('input',sync);
form.addEventListener('submit',(event)=>{event.preventDefault();const text=input.value.trim();if(!text&&!selected)return;window.nexusQuickBar.submit(text,{screen:!selected&&screenToggle.getAttribute('aria-pressed')==='true',selection:selected});input.value='';sync();setScreen(false);});
document.addEventListener('keydown',(event)=>{if(event.key==='Escape'){event.preventDefault();input.value='';sync();setScreen(false);window.nexusQuickBar.close();}
 else if(event.altKey&&(event.key==='s'||event.key==='S')){event.preventDefault();screenToggle.click();}});
// Ogni apertura riparte con lo schermo NON allegato: il consenso vale per una sola domanda.
window.nexusQuickBar.onShow((state)=>{const bar=form;setScreen(false);setPick(state);bar.style.animation='none';void bar.offsetWidth;bar.style.animation='';input.focus();input.select();});
input.focus();
</script></body></html>`;

/** Fuori dall'italiano la barra parla inglese e traduce verso la lingua del PC. */
const ENGLISH = [
  ['lang="it"', 'lang="en"'], ['Cosa faccio con questo testo?', 'What should I do with this text?'], ['Chiedi qualcosa su ciò che vedi…', 'Ask about what you see…'],
  ['Chiedi a NexusNXS', 'Ask NexusNXS'], ['Allega una cattura dello schermo', 'Attach a picture of the screen'], ['Schermo allegato', 'Screen attached'], ['Schermo', 'Screen'], ['Invia', 'Send'],
  ['Azioni sul testo selezionato', 'Actions on the selected text'], ["toLocaleString('it-IT')+' caratteri'", "toLocaleString()+' characters'"],
  ['Nessun testo selezionato, o questo programma non lo rende leggibile.', 'No text selected, or this program does not make it readable.'],
  ['Riassumi questo testo in pochi punti chiari.', 'Summarize this text in a few clear points.'], ['Riassumi', 'Summarize'],
  ['Correggi e migliora questo testo mantenendo lingua, tono e significato. Dammi prima il testo pronto da incollare.', 'Correct and improve this text, keeping its language, tone and meaning. Give me the text ready to paste first.'], ['Correggi', 'Correct'],
  ['Spiega questo testo in modo semplice.', 'Explain this text in simple words.'], ['Spiega', 'Explain']
];
function localizeBar(document, locale) {
  if (/^it\b/i.test(locale)) return document;
  const own = new Intl.DisplayNames(['en'], { type: 'language' }).of(locale.split('-')[0]) || 'English';
  const ask = /^en\b/i.test(locale) ? 'Translate this text into English.' : `Translate this text into ${own}; if it is already in ${own}, translate it into English.`;
  const translated = document.replace('Traduci questo testo in italiano; se è già in italiano, traducilo in inglese.', () => ask).replace('>Traduci<', '>Translate<');
  return ENGLISH.reduce((text, [italian, english]) => text.replaceAll(italian, () => english), translated);
}

// #endregion

// #region 02 — Finestra

/** Misure della finestra: la barra più lo spazio per la sua ombra. */
const WIDTH = 760 + 2 * CARD_PAD;
const HEIGHT = 64 + 2 * CARD_PAD;
/** Con il testo selezionato: citazione e azioni; senza, una sola riga che lo dice. */
const HEIGHT_SELECTION = 156 + 2 * CARD_PAD;
const HEIGHT_MISSING = 102 + 2 * CARD_PAD;

function createQuickBar({ onSubmit, logger, readSelection = null }) {
  let window = null;
  /** Testo selezionato per questa sola apertura; vive in memoria e si azzera alla chiusura. */
  let selection = null;
  let reading = false;
  let shownOn = null;
  const position = (height = HEIGHT) => {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    shownOn = display.id;
    const area = display.workArea;
    return { x: Math.round(area.x + (area.width - Math.min(WIDTH, area.width - 32)) / 2), y: Math.round(area.y + area.height * 0.24 + 10 - CARD_PAD), width: Math.min(WIDTH, area.width - 32), height };
  };
  const hide = () => { selection = null; if (window && !window.isDestroyed() && window.isVisible()) window.hide(); };
  const ensure = () => {
    if (window && !window.isDestroyed()) return window;
    window = new BrowserWindow({
      ...position(), frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false,
      alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, fullscreenable: false, minimizable: false, maximizable: false,
      title: 'NexusNXS',
      webPreferences: {
        preload: path.join(__dirname, 'quick-bar-preload.js'), contextIsolation: true, nodeIntegration: false,
        sandbox: true, devTools: false, webSecurity: true, spellcheck: true
      }
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.on('blur', hide);
    window.on('closed', () => { window = null; });
    window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(localizeBar(DOCUMENT, app.getLocale?.() || 'en'))}`);
    return window;
  };
  const fromBar = (event) => window && !window.isDestroyed() && event.sender === window.webContents;
  const submit = (event, text, options) => {
    if (!fromBar(event)) return;
    const displayId = shownOn;
    const picked = options?.selection === true ? selection : null;
    hide();
    const run = async () => {
      // La barra deve sparire dalla cattura: si attende un fotogramma del compositore.
      const image = options?.screen === true ? await new Promise((resolve) => setTimeout(resolve, 180)).then(() => captureDisplay(displayId)) : null;
      if (options?.screen === true && !image) logger?.warn?.('Barra rapida: cattura dello schermo non riuscita, invio solo il testo.');
      return onSubmit(String(text || ''), { image, selection: picked });
    };
    run().catch((error) => logger?.warn?.('Barra rapida: invio non riuscito.', { error }));
  };
  const close = (event) => { if (fromBar(event)) hide(); };
  ipcMain.on('nexus:quick-bar-submit', submit);
  ipcMain.on('nexus:quick-bar-close', close);
  const open = (state = {}) => {
    const bar = ensure();
    bar.setBounds(position(state.length ? HEIGHT_SELECTION : state.missing ? HEIGHT_MISSING : HEIGHT));
    const reveal = () => { bar.show(); bar.focus(); bar.webContents.send('nexus:quick-bar-show', state); };
    if (bar.webContents.isLoadingMainFrame()) bar.webContents.once('did-finish-load', reveal); else reveal();
  };
  const visible = () => Boolean(window && !window.isDestroyed() && window.isVisible() && window.isFocused());
  return {
    toggle() {
      if (visible()) { hide(); return; }
      selection = null;
      open();
    },
    /** Prima legge la selezione (il fuoco è ancora nell'altro programma), poi mostra la barra. */
    async toggleSelection() {
      if (visible()) { hide(); return; }
      if (reading || !readSelection) return;
      reading = true;
      let found = null;
      try { found = await readSelection(); } catch (error) { logger?.warn?.('Barra rapida: selezione non leggibile.', { code: error?.code }); }
      finally { reading = false; }
      selection = found;
      open(found ? { preview: found.text.replace(/\s+/g, ' ').slice(0, 400), length: found.text.length } : { missing: true });
    },
    hide,
    dispose() {
      ipcMain.removeListener('nexus:quick-bar-submit', submit);
      ipcMain.removeListener('nexus:quick-bar-close', close);
      if (window && !window.isDestroyed()) window.destroy();
      window = null;
    }
  };
}

module.exports = { createQuickBar, localizeBar, DOCUMENT };

// #endregion
