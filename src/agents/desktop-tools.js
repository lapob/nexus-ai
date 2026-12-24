/**
 * @module agents/desktop-tools
 * @description Strumenti con cui l'agente guarda lo schermo e usa le finestre aperte sul PC. Ogni sguardo allo schermo e ogni
 * gesto chiedono il consenso, con scritto che cosa succede e dove. Esclusi sempre: NexusNXS stesso (non può approvarsi da solo),
 * terminali (per i comandi c'è pc-run-shell, mostrato per intero) e campi password.
 */

// #region 01 — Che cosa si può usare
const WINDOW = { type: 'string', pattern: '^w[0-9]{1,3}$', description: 'Riferimento della finestra preso da window-list, per esempio "w2".' };
const CONTROL = { type: 'string', pattern: '^c[0-9]{1,3}$', description: 'Riferimento del comando preso da window-read, per esempio "c7".' };
/** Programmi che eseguono comandi o custodiscono segreti: mai letti né guidati. */
const EXCLUDED_PROCESS = /^(?:nexusnxs|cmd|powershell|pwsh|powershell_ise|windowsterminal|openconsole|conhost|wt|mintty|bash|wsl|putty|regedit|mmc|taskmgr|consent|credentialuibroker|logonui|lockapp|securityhealth\w*|keepass\w*|1password|bitwarden|lastpass|protonpass|dashlane|enpass)$/i;

function windowAllowed(window, ownProcessIds = []) {
  // Il desktop di Windows si presenta come una finestra, ma non è un programma da usare.
  if (window?.process === 'explorer' && window.title === 'Program Manager') return false;
  return Boolean(window) && !ownProcessIds.includes(Number(window.pid)) && !EXCLUDED_PROCESS.test(String(window.process || ''));
}

const ACTIONS = Object.freeze({ press: 'premere', type: 'scrivere in', select: 'selezionare' });
// #endregion

// #region 02 — Registrazione
/**
 * @param {import('./typed-tools').TypedToolRegistry} registry
 * @param {{ desktop?: object, look?: Function, confirm?: Function }} options `desktop` è il pilota delle finestre,
 *   `look({ question, signal })` cattura lo schermo e lo fa descrivere dal modello visivo.
 */
function registerDesktopTools(registry, { desktop = null, look = null, confirm = null } = {}) {
  const windows = new Map();
  const controls = new Map();
  const allowed = async (title, detail, signal) => typeof confirm === 'function' && await confirm({ title, detail, signal }) === true;
  const denied = () => ({ status: 'denied', message: 'L’utente ha rifiutato: non è stato eseguito. Non riproporlo.' });
  const drive = () => { if (!desktop) throw Object.assign(new Error('Controllo delle finestre non disponibile su questo computer.'), { code: 'TOOL_UNAVAILABLE' }); return desktop; };
  const windowOf = (ref) => { const found = windows.get(ref); if (!found) throw Object.assign(new Error('Finestra sconosciuta: chiama prima window-list.'), { code: 'WINDOW_UNKNOWN' }); return found; };
  const tool = (name, description, parameters, invoke, risk) => registry.register({ name, description, audience: 'private', risk, requiresConsent: false, timeoutMs: 280_000, parameters, invoke });

  tool('screen-look', 'Guarda lo schermo dell’utente e risponde a una domanda su ciò che si vede. L’utente conferma ogni volta.',
    { type: 'object', required: ['question'], properties: { question: { type: 'string', minLength: 3, maxLength: 400, description: 'Che cosa cercare o leggere sullo schermo.' } } },
    async ({ question }, { signal } = {}) => {
      if (typeof look !== 'function') throw Object.assign(new Error('Cattura dello schermo non disponibile.'), { code: 'TOOL_UNAVAILABLE' });
      if (!await allowed('Guardare lo schermo', `Vuole una sola immagine dello schermo per rispondere a: «${question.slice(0, 200)}». L’immagine non viene conservata.`, signal)) return denied();
      return { seen: String(await look({ question, signal }) || '').slice(0, 4_000) };
    }, 'high');

  tool('window-list', 'Elenca le finestre aperte sul PC che si possono usare.', { type: 'object', properties: {} },
    async (_args, { signal } = {}) => {
      windows.clear(); controls.clear();
      const list = (await drive().windows({ signal })).filter((window) => windowAllowed(window, desktop.ownProcessIds?.() || [])).slice(0, 40);
      return list.map((window, index) => { const ref = `w${index + 1}`; windows.set(ref, window); return { ref, app: window.process, title: String(window.title || '').slice(0, 120), ...(window.active ? { active: true } : {}) }; });
    }, 'low');

  tool('window-read', 'Legge i comandi di una finestra (pulsanti, campi, voci) con i loro riferimenti c1, c2… Con "find" mostra solo quelli che contengono quelle parole.',
    { type: 'object', required: ['window'], properties: { window: WINDOW, find: { type: 'string', maxLength: 80 } } },
    async ({ window, find = '' }, { signal } = {}) => {
      const target = windowOf(window);
      const needle = find.trim().toLocaleLowerCase('it');
      const list = await drive().controls(target, { signal });
      controls.clear();
      const lines = [];
      list.forEach((control, index) => {
        const ref = `c${index + 1}`; controls.set(ref, { ...control, window });
        const line = `${ref} ${control.type}${control.password ? ' (riservato)' : ''} "${String(control.name || '').slice(0, 90)}"${control.value && !control.password ? ` = "${String(control.value).slice(0, 160)}"` : ''}${control.enabled === false ? ' disattivato' : ''}`;
        if (lines.length < 90 && (!needle || line.toLocaleLowerCase('it').includes(needle))) lines.push(line);
      });
      if (!list.length) return { title: target.title, controls: [], note: 'Questo programma non espone i propri comandi: non si può usare con window-act. Non rileggerlo; se basta vedere, usa screen-look, altrimenti dillo all’utente.' };
      return { title: target.title, controls: lines, ...(needle && !lines.length ? { note: 'Nessun comando con queste parole: rileggi senza find.' } : {}) };
    }, 'medium');

  tool('window-act', 'Usa un comando di una finestra letta con window-read: press (premi), type (scrivi il testo) o select (seleziona). L’utente conferma ogni gesto.',
    { type: 'object', required: ['window', 'control', 'action'], properties: { window: WINDOW, control: CONTROL, action: { type: 'string', enum: Object.keys(ACTIONS) }, text: { type: 'string', maxLength: 4_000 } } },
    async ({ window, control, action, text = '' }, { signal } = {}) => {
      const target = windowOf(window);
      const item = controls.get(control);
      if (!item || item.window !== window) throw Object.assign(new Error('Comando sconosciuto: chiama prima window-read su questa finestra.'), { code: 'CONTROL_UNKNOWN' });
      if (item.password) throw Object.assign(new Error('Le password le scrive solo l’utente, di persona.'), { code: 'SENSITIVE_FIELD' });
      if (!windowAllowed(target, desktop?.ownProcessIds?.() || [])) throw Object.assign(new Error('Questa finestra non si può usare.'), { code: 'WINDOW_BLOCKED' });
      const detail = `Vuole ${ACTIONS[action]} «${String(item.name || item.type).slice(0, 100)}» in ${target.process} (${String(target.title || '').slice(0, 80)})${action === 'type' ? `: «${text.slice(0, 200)}»` : ''}.`;
      if (!await allowed('Usare una finestra', detail, signal)) return denied();
      return drive().act(target, item, { action, text, signal });
    }, 'critical');
}
// #endregion

module.exports = { EXCLUDED_PROCESS, registerDesktopTools, windowAllowed };
