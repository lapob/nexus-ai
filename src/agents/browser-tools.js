/**
 * @module agents/browser-tools
 * @description Strumenti con cui l'agente usa un browser vero e isolato: cerca, apre, legge, clicca e scrive nelle pagine.
 * Il browser non ha gli accessi dell'utente (sessione propria in memoria). Leggere e seguire link è libero; inviare moduli,
 * comprare, pubblicare o eliminare chiede ogni volta il consenso; password e dati di pagamento non si compilano mai.
 */

// #region 01 — Regole sui gesti

const REF = { type: 'string', pattern: '^e[0-9]{1,3}$', description: 'Riferimento dell’elemento preso dall’ultima lettura, per esempio "e12".' };
/** Etichette di pulsanti con effetti veri fuori dal browser. */
const CONSEQUENTIAL = /\b(?:acquist\w*|compra\w*|ordina(?!\s+per)|ordine|paga\w*|checkout|dona\w*|invia\w*|spedisci|pubblica\w*|posta|commenta|conferma\w*|elimina\w*|cancella\w*|rimuovi|iscriv\w*|registra\w*|crea (?:un )?account|accedi|entra|abbonat\w*|prenota\w*|accett\w*|autorizz\w*|firma|scarica\w*|installa\w*|buy|purchase|order now|place order|pay|donate|send|submit|publish|post|comment|confirm|delete|remove|sign ?(?:up|in)|log ?in|register|subscribe|book now|accept|agree|authori[sz]e|download|install)\b/iu;

/** Perché un clic richiede il consenso; stringa vuota se è semplice navigazione. */
function clickReason(element = {}) {
  const label = String(element.name || '').replace(/\s+/g, ' ').trim();
  if (element.download) return 'scaricare un file';
  if (element.role === 'submit' && !element.search) return 'inviare un modulo';
  if (element.role !== 'link' && CONSEQUENTIAL.test(label)) return 'premere un comando con effetti';
  if (element.role === 'link' && /\b(?:logout|esci|unsubscribe|disiscri\w*|elimina\w*|delete)\b/iu.test(label)) return 'seguire un link con effetti';
  return '';
}

/** Testo della pagina per il modello: elementi utilizzabili e contenuto, entro il limite di un'osservazione. */
function describePage(page, { find = '', limit = 6_500 } = {}) {
  const needle = String(find || '').trim().toLocaleLowerCase('it');
  const matches = (value) => !needle || String(value || '').toLocaleLowerCase('it').includes(needle);
  const elements = (page.elements || []).filter((element) => matches(`${element.name} ${element.value || ''} ${element.host || ''}`));
  const lines = [];
  let used = 0;
  for (const element of elements) {
    const line = `${element.ref} ${element.role}${element.sensitive ? ' (riservato)' : ''} "${String(element.name || '').slice(0, 110)}"${element.value ? ` = "${String(element.value).slice(0, 60)}"` : ''}${element.host ? ` → ${element.host}` : ''}`;
    if (used + line.length > limit * 0.5) { lines.push(`… altri ${elements.length - lines.length} elementi: usa "find" per cercarli`); break; }
    lines.push(line); used += line.length + 1;
  }
  let text = String(page.text || '');
  if (needle) text = text.split('\n').filter(matches).join('\n') || text;
  return { url: page.url, title: String(page.title || '').slice(0, 160), elements: lines, text: text.slice(0, Math.max(1_200, limit - used)), ...(page.more ? { more: 'La pagina continua: usa browser-scroll.' } : {}) };
}

// #endregion

// #region 02 — Registrazione

/**
 * @param {import('./typed-tools').TypedToolRegistry} registry
 * @param {{ browser?: object, confirm?: (request: { title: string, detail: string, signal?: AbortSignal }) => Promise<boolean>, onPage?: Function }} options
 *   `browser` è il pilota (infrastructure/electron/agent-browser); assente sul server, che dichiara soltanto gli schemi.
 */
function registerBrowserTools(registry, { browser = null, confirm = null, onPage = null } = {}) {
  const drive = () => { if (!browser) throw Object.assign(new Error('Browser non disponibile.'), { code: 'TOOL_UNAVAILABLE' }); return browser; };
  const seen = (page, options) => { try { onPage?.({ url: page.url, title: page.title }); } catch { /* l'interfaccia non blocca l'agente */ } return describePage(page, options); };
  const allowed = async (title, detail, signal) => typeof confirm === 'function' && await confirm({ title, detail, signal }) === true;
  const denied = () => ({ status: 'denied', message: 'L’utente ha rifiutato questo passaggio: non è stato eseguito. Non riproporlo.' });
  const tool = (name, description, parameters, invoke, risk = 'low') => registry.register({ name, description, audience: 'private', risk, requiresConsent: false, timeoutMs: 280_000, parameters, invoke });

  tool('browser-search', 'Cerca sul web con un browser vero e restituisce i risultati. Usalo per notizie, prezzi, orari, versioni e tutto ciò che può essere cambiato; poi apri le pagine più affidabili con browser-open.',
    { type: 'object', required: ['query'], properties: { query: { type: 'string', minLength: 2, maxLength: 300 } } },
    async ({ query }, { signal } = {}) => ({
      next: 'Sono solo anteprime: apri con browser-click o browser-open la pagina più affidabile prima di dare numeri, date o nomi.',
      ...seen(await drive().open(`https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`, { signal }))
    }));
  tool('browser-open', 'Apre un indirizzo web pubblico (https) nel browser dell’agente e ne legge il contenuto.',
    { type: 'object', required: ['url'], properties: { url: { type: 'string', minLength: 4, maxLength: 2_048 } } },
    async ({ url }, { signal } = {}) => seen(await drive().open(/^[a-z]+:/i.test(url) ? url : `https://${url}`, { signal })));
  tool('browser-read', 'Rilegge la pagina aperta: elementi con riferimento (e1, e2…) e testo. Con "find" mostra solo ciò che contiene quelle parole.',
    { type: 'object', properties: { find: { type: 'string', maxLength: 80 } } },
    async ({ find = '' }, { signal } = {}) => seen(await drive().read({ signal }), { find }));
  tool('browser-scroll', 'Scorre la pagina e la rilegge.',
    { type: 'object', required: ['direction'], properties: { direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] } } },
    async ({ direction }, { signal } = {}) => seen(await drive().scroll(direction, { signal })));
  tool('browser-back', 'Torna alla pagina precedente.', { type: 'object', properties: {} },
    async (_args, { signal } = {}) => seen(await drive().back({ signal })));
  tool('browser-click', 'Clicca un elemento della pagina aperta. Se il clic ha effetti (invio, acquisto, pubblicazione, eliminazione) il sistema chiede il consenso all’utente.',
    { type: 'object', required: ['ref'], properties: { ref: REF } },
    async ({ ref }, { signal } = {}) => {
      const element = await drive().element(ref);
      const reason = clickReason(element);
      if (reason && !await allowed('Clic nel browser', `Vuole ${reason}: «${String(element.name || 'senza nome').slice(0, 120)}» su ${element.page}.`, signal)) return denied();
      return seen(await drive().click(ref, { signal, fingerprint: element.fingerprint }));
    }, 'medium');
  tool('browser-type', 'Scrive un testo in un campo della pagina aperta. Con submit true invia una ricerca; per ogni altro modulo il sistema chiede il consenso. Mai password, codici o dati di pagamento.',
    { type: 'object', required: ['ref', 'text'], properties: { ref: REF, text: { type: 'string', maxLength: 2_000 }, submit: { type: 'boolean' } } },
    async ({ ref, text, submit = false }, { signal } = {}) => {
      const element = await drive().element(ref);
      if (element.sensitive) throw Object.assign(new Error('Password, codici e dati di pagamento li scrive solo l’utente, di persona.'), { code: 'SENSITIVE_FIELD' });
      if (submit && !element.search && !await allowed('Invio di un modulo', `Vuole inviare «${String(text).slice(0, 160)}» a ${element.page}.`, signal)) return denied();
      return seen(await drive().type(ref, text, { submit, signal, fingerprint: element.fingerprint }));
    }, 'medium');
}

// #endregion

module.exports = { clickReason, describePage, registerBrowserTools };
