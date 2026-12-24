/**
 * @module infrastructure/electron/agent-browser
 * @description Browser visibile e isolato guidato dall'agente. Sessione propria in memoria (nessun accesso o cookie dell'utente),
 * solo siti https pubblici: la rete di casa, il PC stesso e gli altri protocolli sono bloccati anche nelle richieste interne
 * delle pagine. Niente permessi, download o nuove finestre. L'utente vede tutto e può chiuderlo in ogni momento.
 */
const net = require('node:net');

const LOAD_TIMEOUT_MS = 20_000;
const WORLD = 1207;

// #region 01 — Confine di rete

function privateAddress(value) {
  const address = String(value || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  if (!net.isIPv6(address)) return true;
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateAddress(mapped[1]);
  return !/^[23]/.test(address); // solo indirizzi unicast globali
}

function publicUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { return null; }
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
  const host = url.hostname.toLowerCase();
  if (net.isIP(host.replace(/^\[|\]$/g, '')) ? privateAddress(host) : (!host.includes('.') || /(?:^|\.)(?:localhost|local|lan|home|internal|intranet|arpa|ts\.net)$/.test(host))) return null;
  return url;
}

/** Risolve il nome e controlla che ogni indirizzo sia pubblico; esito ricordato per pochi minuti. */
function createHostGuard(resolveHost, { now = () => Date.now(), ttlMs = 120_000 } = {}) {
  const known = new Map();
  return async (hostname) => {
    const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (net.isIP(host)) return !privateAddress(host);
    const cached = known.get(host);
    if (cached && cached.until > now()) return cached.ok;
    let ok = false;
    try { const { endpoints = [] } = await resolveHost(host); ok = endpoints.length > 0 && endpoints.every((endpoint) => !privateAddress(endpoint.address)); } catch { ok = false; }
    if (known.size > 500) known.clear();
    known.set(host, { ok, until: now() + ttlMs });
    return ok;
  };
}

// #endregion

// #region 02 — Lettura della pagina (mondo isolato: la pagina non vede né altera questo codice)

const SNAPSHOT = `(() => {
  const visible = (el) => { const r = el.getBoundingClientRect(); if (r.width < 3 || r.height < 3) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > .05; };
  const near = (el) => { const r = el.getBoundingClientRect(); return r.bottom > -200 && r.top < innerHeight * 2; };
  const label = (el) => (el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || (el.innerText || '').trim() || el.placeholder || el.title || el.alt || (el.querySelector && el.querySelector('img[alt]') || {}).alt || el.name || '').replace(/\\s+/g, ' ').trim().slice(0, 160);
  const SECRET = /pass|pwd|otp|cvv|cvc|card|iban|pin\\b|codice.?(?:fiscale|sicurezza)|ssn|security/i;
  const list = [...document.querySelectorAll('a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=option],[contenteditable=true]')].filter((el) => !el.disabled && el.type !== 'hidden' && visible(el) && near(el) && (el.tagName !== 'A' || label(el))).slice(0, 160);
  globalThis.__nxsElements = list;
  const elements = list.map((el, i) => {
    const tag = el.tagName; const type = (el.type || '').toLowerCase(); const form = el.form || el.closest('form');
    const search = type === 'search' || el.getAttribute('role') === 'searchbox' || el.getAttribute('role') === 'combobox' && /search|cerca|^q$/i.test([el.name, el.placeholder, el.ariaLabel].join(' ')) || (form && (form.getAttribute('role') === 'search' || form.closest('[role=search]')) || form && (form.method || 'get') === 'get' && !form.querySelector('input[type=password]') && /^(q|s|query|search|k|text|cerca)$/i.test(((form.querySelector('input[type=text],input:not([type]),input[type=search]') || {}).name) || ''));
    const role = tag === 'A' || el.getAttribute('role') === 'link' ? 'link' : tag === 'TEXTAREA' || el.isContentEditable || (tag === 'INPUT' && !['submit', 'button', 'image', 'reset', 'checkbox', 'radio', 'file'].includes(type)) ? 'field' : tag === 'SELECT' ? 'select' : ['checkbox', 'radio'].includes(type) ? type : type === 'file' ? 'file' : form && (type === 'submit' || type === 'image') ? 'submit' : 'button';
    const sensitive = type === 'password' || role === 'file' || (role === 'field' && (SECRET.test([el.name, el.id, el.autocomplete, el.placeholder].join(' ')) || /^cc-|one-time-code|password/.test(el.autocomplete || '')));
    let host = ''; if (role === 'link') { try { const u = new URL(el.href); host = u.host === location.host ? '' : u.host; } catch {} }
    const name = label(el);
    return { ref: 'e' + (i + 1), role, name, value: sensitive ? '' : String((role === 'field' || role === 'select') && el.value || '').slice(0, 120), host, search: Boolean(search), sensitive, download: Boolean(el.hasAttribute('download')), fingerprint: [tag, type, name, el.href || ''].join('|').slice(0, 400) };
  });
  const main = document.querySelector('main,article,[role=main]'); const body = document.body;
  const raw = (main && main.innerText && main.innerText.length > 400 ? main : body) || {};
  let all = String(raw.innerText || '');
  for (const el of raw.querySelectorAll ? raw.querySelectorAll('select,nav,[role=navigation],footer') : []) { const part = String(el.innerText || ''); if (part.length > 20) all = all.replace(part, () => ''); }
  const share = scrollY / Math.max(1, document.documentElement.scrollHeight); const from = scrollY > innerHeight / 2 ? Math.max(0, Math.floor(all.length * share) - 300) : 0;
  return { url: location.href, title: document.title, elements, text: all.slice(from, from + 9000).replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n'), more: scrollY + innerHeight < document.documentElement.scrollHeight - 40 };
})()`;

const indexOf = (ref) => { const index = Number(String(ref).slice(1)) - 1; if (!Number.isInteger(index) || index < 0) throw new Error('Riferimento non valido.'); return index; };
const clickScript = (ref, fingerprint) => `(() => { const el = (globalThis.__nxsElements || [])[${indexOf(ref)}]; if (!el || !el.isConnected) return 'gone';
  const label = (el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || (el.innerText || '').trim() || el.placeholder || el.title || el.alt || (el.querySelector && el.querySelector('img[alt]') || {}).alt || el.name || '').replace(/\\s+/g, ' ').trim().slice(0, 160);
  if ([el.tagName, (el.type || '').toLowerCase(), label, el.href || ''].join('|').slice(0, 400) !== ${JSON.stringify(fingerprint)}) return 'changed';
  el.scrollIntoView({ block: 'center' }); el.focus?.(); el.click(); return 'ok'; })()`;
const typeScript = (ref, text, submit) => `(() => { const el = (globalThis.__nxsElements || [])[${indexOf(ref)}]; if (!el || !el.isConnected) return 'gone'; const text = ${JSON.stringify(String(text))};
  if ((el.type || '').toLowerCase() === 'password') return 'sensitive';
  el.scrollIntoView({ block: 'center' }); el.focus?.();
  if (el.tagName === 'SELECT') { const wanted = text.trim().toLowerCase(); const option = [...el.options].find((o) => o.text.trim().toLowerCase() === wanted || o.value.toLowerCase() === wanted) || [...el.options].find((o) => o.text.toLowerCase().includes(wanted)); if (!option) return 'missing'; el.value = option.value; }
  else if (el.isContentEditable) el.textContent = text;
  else { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set; if (!set || !('value' in el)) return 'unsupported'; set.call(el, text); }
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  if (${submit ? 'true' : 'false'}) { const form = el.form || el.closest('form'); if (form) form.requestSubmit(); else for (const type of ['keydown', 'keypress', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); }
  return 'ok'; })()`;

// #endregion

// #region 03 — Pilota

function createAgentBrowser({ BrowserWindow, session, logger = null } = {}) {
  let window = null;
  let guard = null;
  let last = new Map();

  const ready = () => {
    if (window && !window.isDestroyed()) return window;
    const partition = session.fromPartition('nexus-agent-browser', { cache: false });
    guard ||= createHostGuard((host) => partition.resolveHost(host));
    partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    partition.setPermissionCheckHandler(() => false);
    partition.removeAllListeners('will-download');
    partition.on('will-download', (event) => event.preventDefault());
    partition.webRequest.onBeforeRequest((details, callback) => {
      let url;
      try { url = new URL(details.url); } catch { return callback({ cancel: true }); }
      if (['data:', 'blob:', 'about:'].includes(url.protocol)) return callback({ cancel: details.resourceType === 'mainFrame' && url.protocol !== 'about:' });
      if (!['https:', 'wss:', 'http:'].includes(url.protocol)) return callback({ cancel: true });
      if (url.protocol === 'http:') return publicUrl(url.href) ? callback({ redirectURL: url.href.replace(/^http:/, 'https:') }) : callback({ cancel: true });
      if (url.protocol === 'https:' && !publicUrl(url.href)) return callback({ cancel: true });
      guard(url.hostname).then((ok) => callback({ cancel: !ok }), () => callback({ cancel: true }));
      return undefined;
    });
    window = new BrowserWindow({
      width: 1180, height: 800, minWidth: 520, minHeight: 420, show: false, title: 'Browser di NexusNXS', backgroundColor: '#020605', autoHideMenuBar: true,
      webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, devTools: false, spellcheck: false }
    });
    window.removeMenu?.();
    window.webContents.setAudioMuted(true);
    window.webContents.setWindowOpenHandler(({ url }) => { const target = publicUrl(url); if (target) void window?.loadURL(target.href).catch(() => {}); return { action: 'deny' }; });
    window.webContents.on('will-navigate', (event, url) => { if (!publicUrl(url)) event.preventDefault(); });
    window.on('page-title-updated', (event, title) => { event.preventDefault(); window?.setTitle(`${String(title).slice(0, 80)} · Browser di NexusNXS`); });
    window.on('closed', () => { window = null; last = new Map(); });
    window.showInactive();
    return window;
  };
  const current = () => { if (!window || window.isDestroyed()) throw Object.assign(new Error('Nessuna pagina aperta: usa browser-open o browser-search. Se il browser era aperto, l’utente lo ha chiuso.'), { code: 'BROWSER_CLOSED' }); return window; };
  const pause = (ms, signal) => new Promise((resolve, reject) => { const timer = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(timer); reject(Object.assign(new Error('Operazione annullata.'), { code: 'ABORT_ERR' })); }, { once: true }); });
  const run = (script) => current().webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: script }]);
  const settled = async (signal) => {
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    await pause(350, signal);
    while (Date.now() < deadline && current().webContents.isLoadingMainFrame()) await pause(120, signal);
    await pause(450, signal); // contenuti disegnati dagli script dopo il caricamento
  };
  const read = async ({ signal } = {}) => {
    if (signal?.aborted) throw Object.assign(new Error('Operazione annullata.'), { code: 'ABORT_ERR' });
    const page = await run(SNAPSHOT);
    last = new Map((page.elements || []).map((element) => [element.ref, element]));
    return page;
  };
  const outcome = (value) => {
    if (value === 'ok') return;
    const reasons = { gone: 'L’elemento non c’è più: rileggi la pagina.', changed: 'L’elemento è cambiato dopo la lettura: rileggi la pagina.', sensitive: 'Le password le scrive solo l’utente.', missing: 'Voce non presente nell’elenco.', unsupported: 'In questo elemento non si può scrivere.' };
    throw Object.assign(new Error(reasons[value] || 'Gesto non riuscito.'), { code: 'BROWSER_ELEMENT' });
  };

  return {
    async open(value, { signal } = {}) {
      const url = publicUrl(value);
      if (!url) throw Object.assign(new Error('Indirizzo non consentito: solo siti https pubblici.'), { code: 'URL_BLOCKED' });
      const target = ready();
      if (!await guard(url.hostname)) throw Object.assign(new Error('Il sito non esiste o non è pubblico.'), { code: 'URL_BLOCKED' });
      let failure = null;
      const loading = target.loadURL(url.href).catch((error) => { if (error?.code !== 'ERR_ABORTED') failure = error; });
      await Promise.race([loading, pause(LOAD_TIMEOUT_MS, signal)]);
      if (failure) { logger?.warn?.('Pagina non aperta dal browser dell’agente.', { code: failure.code }); throw Object.assign(new Error(`La pagina non si apre (${String(failure.code || 'errore').slice(0, 40)}).`), { code: 'PAGE_FAILED' }); }
      await settled(signal);
      return read({ signal });
    },
    read,
    async scroll(direction, { signal } = {}) {
      const moves = { down: 'scrollBy(0, innerHeight * .85)', up: 'scrollBy(0, -innerHeight * .85)', top: 'scrollTo(0, 0)', bottom: 'scrollTo(0, document.documentElement.scrollHeight)' };
      await run(moves[direction] || moves.down);
      await pause(500, signal);
      return read({ signal });
    },
    async back({ signal } = {}) {
      const history = current().webContents.navigationHistory;
      if (history.getActiveIndex() < 1) throw Object.assign(new Error('Nessuna pagina precedente.'), { code: 'NO_HISTORY' });
      // goBack() salta le pagine aperte senza un clic umano: qui si torna sempre di un solo passo.
      history.goToIndex(history.getActiveIndex() - 1);
      await settled(signal);
      return read({ signal });
    },
    async element(ref) {
      current();
      const element = last.get(String(ref));
      if (!element) throw Object.assign(new Error('Elemento sconosciuto: rileggi la pagina con browser-read.'), { code: 'BROWSER_ELEMENT' });
      return { ...element, page: new URL(current().webContents.getURL()).host };
    },
    async click(ref, { signal, fingerprint = '' } = {}) {
      outcome(await run(clickScript(ref, fingerprint)));
      await settled(signal);
      return read({ signal });
    },
    async type(ref, text, { submit = false, signal } = {}) {
      outcome(await run(typeScript(ref, text, submit)));
      if (submit) await settled(signal); else await pause(300, signal);
      return read({ signal });
    },
    close() { if (window && !window.isDestroyed()) window.destroy(); window = null; }
  };
}

// #endregion

module.exports = { createAgentBrowser, createHostGuard, privateAddress, publicUrl };
