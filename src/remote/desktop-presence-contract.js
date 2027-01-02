/**
 * @module remote/desktop-presence-contract
 * @description Contratto minimo e privo di dettagli hardware per la presenza desktop remota.
 *
 * Il Core non deve importare Electron, controllare BrowserWindow o avviare il
 * processo Presence. Un adapter iniettato puo tradurre questi messaggi verso
 * un bridge locale autenticato. Gli identificatori dei display sono logici e
 * opachi: handle, nomi, geometrie e risoluzioni non attraversano il gateway.
 */

const { SITE_IDS, cleanQuery, pageUrl } = require('./desktop-pages');

const PRESENCE_PROTOCOL_VERSION = 1;
const PRESENCE_ACTIONS = Object.freeze([
  'show-nucleus',
  'hide-nucleus',
  'open-full-app',
  'close-full-app',
  'open-claude',
  'close-claude',
  'open-application',
  'close-application',
  'move-application',
  'pair-applications',
  'minimize-application',
  'minimize-all',
  'restore-all',
  'open-page',
  'select-display'
]);
const PRESENCE_ACTION_SET = new Set(PRESENCE_ACTIONS);
const LOGICAL_DISPLAY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Applicazioni con comandi propri, sempre nello stato. */
const APPLICATION_IDS = Object.freeze(['brave', 'chrome', 'terminal', 'supremo', 'notepad', 'vscode', 'vlc', 'obs', 'amd-software', 'server-console']);
/** Programmi e giochi installati: identificatore opaco calcolato sul PC, mai un nome di file o un comando. */
const INSTALLED_APPLICATION_ID = /^pc-[0-9a-f]{12}$/;
const APPLICATION_ID = { test: (id) => APPLICATION_IDS.includes(id) || INSTALLED_APPLICATION_ID.test(id) };
/** Si spostano anche NexusNXS e Claude, che per aprirsi e chiudersi hanno comandi propri. */
const MOVABLE_ID = { test: (id) => id === 'nexusnxs' || id === 'claude' || APPLICATION_ID.test(id) };
const APPLICATION_ACTIONS = Object.freeze(['open-application', 'close-application', 'move-application', 'pair-applications', 'minimize-application']);
/** Supremo gira come amministratore: la sua finestra non accetta di essere ridotta da qui. */
const TUCKABLE_ID = { test: (id) => id !== 'supremo' && MOVABLE_ID.test(id) };
/** Si possono riprendere com'erano: le pagine del browser e il monitor dove stavano. */
const RESTORABLE = Object.freeze(['open-application', 'open-claude', 'open-full-app']);
const MAX_MONITORS = 8;
const MAX_APPLICATIONS = 320;
const MAX_MEMORY_MB = 1024 * 1024;
/** Segni opachi dei programmi di un'app aperta: gli stessi delle classifiche di chi pesa sul PC. */
const PROGRAM_KEY = /^[0-9a-f]{10}$/;

// #region 01 — Normalizzazione metadata-only

function presenceFailure(message, code, status = 400) {
  return Object.assign(new Error(message), { code, status });
}

function logicalDisplayId(value) {
  const id = String(value || '').trim();
  return LOGICAL_DISPLAY_ID.test(id) ? id : '';
}

function normalizeAllowedActions(value) {
  const actions = Array.isArray(value) ? value : [];
  return PRESENCE_ACTIONS.filter((action) => actions.includes(action));
}

function normalizeLogicalDisplays(value, selectedDisplayId = '') {
  const displays = [];
  const seen = new Set();
  for (const entry of Array.isArray(value) ? value.slice(0, 16) : []) {
    const id = logicalDisplayId(typeof entry === 'string' ? entry : entry?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    displays.push(Object.freeze({ id, selected: id === selectedDisplayId }));
  }
  return Object.freeze(displays);
}

/** RAM occupata in megabyte interi: un numero solo, nessun processo. Assente se l'app è chiusa. */
function memoryField(name, open, value) {
  return open === true && Number(value) > 0 ? { [name]: Math.min(MAX_MEMORY_MB, Math.round(Number(value))) } : {};
}

function programsField(entry) {
  const programs = entry?.open === true && Array.isArray(entry.programs) ? entry.programs.filter((key) => PROGRAM_KEY.test(key)).slice(0, 8) : [];
  return programs.length ? { programs: Object.freeze(programs) } : {};
}

function normalizeApplications(value) {
  const applications = [];
  const seen = new Set();
  for (const entry of Array.isArray(value) ? value.slice(0, MAX_APPLICATIONS) : []) {
    const id = String(entry?.id || '').trim();
    if (!APPLICATION_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    applications.push(Object.freeze({
      id,
      label: String(entry?.label || id).trim().slice(0, 48),
      icon: String(entry?.icon || 'application').trim().slice(0, 24),
      available: entry?.available === true,
      state: entry?.open === true ? 'open' : 'closed',
      canClose: entry?.canClose === true,
      ...memoryField('memoryMb', entry?.open, entry?.memoryMb),
      ...programsField(entry),
      ...(entry?.open === true && entry?.starting === true ? { starting: true } : {}),
      ...(entry?.open !== true && entry?.background === true ? { background: true } : {}),
      ...(id === 'supremo' ? { adminReady: entry?.adminReady === true } : {})
    }));
  }
  return Object.freeze(applications);
}

/** Quanti monitor sono accesi, su quale si sta lavorando e su quale, contando da sinistra, sta ogni app aperta: mai misure, nomi o posizioni. */
function monitorFields(source) {
  const monitors = Math.min(MAX_MONITORS, Math.trunc(Number(source.monitors) || 0));
  if (monitors < 1) return {};
  const places = {};
  if (monitors > 1 && source.places && typeof source.places === 'object') for (const [id, place] of Object.entries(source.places).slice(0, MAX_APPLICATIONS)) {
    if (MOVABLE_ID.test(id) && Number.isInteger(place) && place >= 0 && place < monitors) places[id] = place;
  }
  const active = Number.isInteger(source.activeMonitor) && monitors > 1 && source.activeMonitor >= 0 && source.activeMonitor < monitors ? { activeMonitor: source.activeMonitor } : {};
  return { monitors, places: Object.freeze(places), ...active };
}

/** Le app aperte ma ridotte a icona: solo identificatori. */
function minimizedField(source, applications) {
  if (!Array.isArray(source.minimized)) return {};
  const open = (id) => (id === 'claude' ? source.claudeOpen === true : id === 'nexusnxs' ? source.fullAppOpen === true : applications.some((entry) => entry.id === id && entry.state === 'open'));
  return { minimized: Object.freeze([...new Set(source.minimized)].filter((id) => MOVABLE_ID.test(id) && open(id)).slice(0, MAX_APPLICATIONS)) };
}

function normalizeDesktopPresenceStatus(value, { mutationsAvailable = true, now = Date.now() } = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const selectedCandidate = logicalDisplayId(source.selectedDisplayId);
  const logicalDisplays = normalizeLogicalDisplays(source.logicalDisplays, selectedCandidate);
  const selectedDisplayId = logicalDisplays.some((entry) => entry.id === selectedCandidate)
    ? selectedCandidate
    : '';
  const allowedActions = mutationsAvailable ? normalizeAllowedActions(source.allowedActions) : [];
  const available = source.available === true;
  const applications = normalizeApplications(source.applications);
  const foregroundCandidate = String(source.foregroundApplicationId || '').trim();
  const foregroundApplicationId = (foregroundCandidate === 'claude' && source.claudeOpen === true) || (foregroundCandidate === 'nexusnxs' && source.fullAppOpen === true)
    || applications.some((entry) => entry.id === foregroundCandidate && entry.available && entry.canClose && entry.state === 'open')
    ? foregroundCandidate
    : '';
  return Object.freeze({
    version: PRESENCE_PROTOCOL_VERSION,
    available,
    // Perché il desktop non risponde: nessuno è entrato in Windows, oppure no.
    ...(!available && typeof source.signedIn === 'boolean' ? { signedIn: source.signedIn } : {}),
    nucleus: source.nucleusVisible === true ? 'visible' : source.nucleusVisible === false ? 'hidden' : 'unknown',
    fullApp: source.fullAppOpen === true ? 'open' : source.fullAppOpen === false ? 'closed' : 'unknown',
    claude: source.claudeOpen === true ? 'open' : source.claudeOpen === false ? 'closed' : 'unknown',
    ...memoryField('claudeMemoryMb', source.claudeOpen, source.claudeMemoryMb),
    applications,
    foregroundApplicationId,
    ...minimizedField(source, applications),
    ...monitorFields(source),
    // Le finestre sono scese tutte insieme e possono tornare su.
    ...(source.swept === true ? { swept: true } : {}),
    // Che cosa era aperto nella seduta precedente: solo identificatori.
    ...(Array.isArray(source.before) && source.before.length ? { before: Object.freeze(source.before.filter((id) => MOVABLE_ID.test(id)).slice(0, 10)) } : {}),
    ...(/^[0-9a-f]{12}$/.test(source.libraryRevision) ? { libraryRevision: source.libraryRevision } : {}),
    selectedDisplayId,
    logicalDisplays,
    allowedActions: Object.freeze(available ? allowedActions : []),
    updatedAt: Number.isFinite(Number(now)) ? Number(now) : Date.now()
  });
}

/** Stato per il telefono: dei programmi installati bastano quelli in esecuzione, l'elenco completo ha la sua rotta. */
function compactPresenceStatus(status) {
  return { ...status, applications: status.applications.filter((entry) => entry.state === 'open' || entry.background || !INSTALLED_APPLICATION_ID.test(entry.id)) };
}

function normalizePresenceAction(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const action = String(source.action || '').trim();
  if (!PRESENCE_ACTION_SET.has(action)) {
    throw presenceFailure('Azione di presenza non consentita.', 'PRESENCE_ACTION_NOT_ALLOWED');
  }
  const displayId = logicalDisplayId(source.displayId);
  const applicationId = String(source.applicationId || '').trim();
  if (action === 'select-display' && !displayId) {
    throw presenceFailure('Seleziona un display logico valido.', 'PRESENCE_DISPLAY_INVALID');
  }
  if (action !== 'select-display' && source.displayId != null) {
    throw presenceFailure('Questa azione non accetta un display.', 'PRESENCE_DISPLAY_UNEXPECTED');
  }
  const besideId = String(source.besideId || '').trim();
  const pairs = action === 'pair-applications';
  if (APPLICATION_ACTIONS.includes(action) && !(action === 'minimize-application' ? TUCKABLE_ID : pairs || action === 'move-application' ? MOVABLE_ID : APPLICATION_ID).test(applicationId)) {
    throw presenceFailure('Applicazione non consentita.', 'PRESENCE_APPLICATION_INVALID');
  }
  if (pairs ? !MOVABLE_ID.test(besideId) || besideId === applicationId : source.besideId != null) {
    throw presenceFailure('Coppia di applicazioni non valida.', 'PRESENCE_APPLICATION_INVALID');
  }
  if (!APPLICATION_ACTIONS.includes(action) && source.applicationId != null) {
    throw presenceFailure('Questa azione non accetta una applicazione.', 'PRESENCE_APPLICATION_UNEXPECTED');
  }
  const site = String(source.site || ''), query = cleanQuery(source.query);
  if (action === 'open-page' ? !SITE_IDS.includes(site) || !pageUrl(site, query) : source.site != null || source.query != null) {
    throw presenceFailure('Pagina non consentita.', 'PRESENCE_PAGE_INVALID');
  }
  if (source.restore != null && (source.restore !== true || !RESTORABLE.includes(action))) {
    throw presenceFailure('Ripresa non consentita.', 'PRESENCE_RESTORE_INVALID');
  }
  return Object.freeze({
    version: PRESENCE_PROTOCOL_VERSION,
    action,
    ...(source.restore === true ? { restore: true } : {}),
    ...(action === 'open-page' ? { site, ...(query ? { query } : {}) } : {}),
    ...(displayId ? { displayId } : {}),
    ...(applicationId ? { applicationId } : {}),
    ...(pairs ? { besideId } : {})
  });
}

// #endregion
// #region 02 — Autorizzazione e postcondizioni

function assertPresenceActionAuthorized(status, request) {
  if (!status?.available) {
    throw presenceFailure('La presenza desktop non e raggiungibile.', 'PRESENCE_UNAVAILABLE', 503);
  }
  if (!status.allowedActions.includes(request.action)) {
    throw presenceFailure('Azione non autorizzata dalla presenza desktop.', 'PRESENCE_ACTION_UNAUTHORIZED', 403);
  }
  if (request.action === 'select-display'
    && !status.logicalDisplays.some((entry) => entry.id === request.displayId)) {
    throw presenceFailure('Il display logico non e disponibile.', 'PRESENCE_DISPLAY_UNAVAILABLE', 409);
  }
  if (['open-application', 'close-application'].includes(request.action)
    && !status.applications.some((entry) => entry.id === request.applicationId && entry.available)) {
    throw presenceFailure('Applicazione non disponibile.', 'PRESENCE_APPLICATION_UNAVAILABLE', 409);
  }
  if (request.action === 'close-application'
    && !status.applications.some((entry) => entry.id === request.applicationId && entry.canClose)) {
    throw presenceFailure('Questa applicazione non può essere chiusa da remoto.', 'PRESENCE_APPLICATION_CLOSE_UNAVAILABLE', 409);
  }
  if (request.action === 'pair-applications' && !(isOpen(status, request.applicationId) && isOpen(status, request.besideId))) {
    throw presenceFailure('Per affiancarle servono due applicazioni aperte.', 'PRESENCE_APPLICATION_UNAVAILABLE', 409);
  }
  if (request.action === 'minimize-application' && !isOpen(status, request.applicationId)) {
    throw presenceFailure('Applicazione senza finestre aperte.', 'PRESENCE_APPLICATION_UNAVAILABLE', 409);
  }
  assertMovable(status, request);
}

function isOpen(status, id) {
  if (id === 'claude') return status.claude === 'open';
  if (id === 'nexusnxs') return status.fullApp === 'open';
  return status.applications.some((entry) => entry.id === id && entry.state === 'open');
}

function assertMovable(status, request) {
  if (request.action !== 'move-application') return;
  if (!(status.monitors > 1)) throw presenceFailure('Sul PC c\'è un solo monitor acceso.', 'PRESENCE_SINGLE_MONITOR', 409);
  if (status.places[request.applicationId] === undefined) throw presenceFailure('Applicazione senza finestre aperte.', 'PRESENCE_APPLICATION_UNAVAILABLE', 409);
}

function presenceActionChangesState(status, request) {
  assertPresenceActionAuthorized(status, request);
  if (request.action === 'show-nucleus') return status.nucleus !== 'visible';
  if (request.action === 'hide-nucleus') return status.nucleus !== 'hidden';
  // «Apri» su un'app già aperta la porta davanti: cambia qualcosa, a meno che sia già in primo piano.
  if (request.action === 'open-full-app' || request.action === 'open-claude') return true;
  if (request.action === 'close-full-app') return status.fullApp !== 'closed';
  if (request.action === 'close-claude') return status.claude !== 'closed';
  if (request.action === 'open-application') return status.foregroundApplicationId !== request.applicationId || status.minimized?.includes(request.applicationId) === true;
  if (request.action === 'close-application') {
    return status.applications.find((entry) => entry.id === request.applicationId)?.state !== 'closed';
  }
  if (request.action === 'minimize-application') return !status.minimized?.includes(request.applicationId);
  if (request.action === 'restore-all') return status.swept === true;
  if (request.action === 'open-page' || request.action === 'minimize-all') return true;
  // Lo spostamento è sempre un cambiamento; che la finestra sia arrivata lo controlla chi la sposta.
  if (request.action === 'move-application' || request.action === 'pair-applications') return true;
  return status.selectedDisplayId !== request.displayId;
}

function presencePostconditionSatisfied(status, request) {
  if (!status?.available) return false;
  if (request.action === 'show-nucleus') return status.nucleus === 'visible';
  if (request.action === 'hide-nucleus') return status.nucleus === 'hidden';
  if (request.action === 'open-full-app') return status.fullApp === 'open';
  if (request.action === 'close-full-app') return status.fullApp === 'closed';
  if (request.action === 'open-claude') return status.claude === 'open';
  if (request.action === 'close-claude') return status.claude === 'closed';
  if (request.action === 'open-application') {
    return status.applications.some((entry) => entry.id === request.applicationId && entry.state === 'open');
  }
  if (request.action === 'close-application') {
    return status.applications.some((entry) => entry.id === request.applicationId && entry.state === 'closed');
  }
  // Che la pagina sia arrivata lo sa il browser: qui basta che Windows l'abbia presa in carico.
  if (request.action === 'open-page') return true;
  if (request.action === 'move-application') return status.places?.[request.applicationId] !== undefined;
  if (request.action === 'minimize-application') return status.minimized?.includes(request.applicationId) === true;
  if (request.action === 'minimize-all' || request.action === 'restore-all') return (status.swept === true) === (request.action === 'minimize-all');
  if (request.action === 'pair-applications') return isOpen(status, request.applicationId) && isOpen(status, request.besideId);
  return status.selectedDisplayId === request.displayId;
}

function presenceActionPreview(request) {
  if (request.action === 'show-nucleus') return 'Mostra il nucleo sul desktop.';
  if (request.action === 'hide-nucleus') return 'Nascondi il nucleo dal desktop.';
  if (request.action === 'open-full-app') return 'Apri l applicazione completa.';
  if (request.action === 'close-full-app') return 'Chiudi in modo ordinato l applicazione completa.';
  if (request.action === 'open-claude') return 'Apri Claude sul computer.';
  if (request.action === 'close-claude') return 'Chiudi Claude sul computer.';
  if (request.action === 'open-application') return 'Apri una applicazione autorizzata sul computer, o portala in primo piano.';
  if (request.action === 'close-application') return 'Chiudi una applicazione autorizzata sul computer.';
  if (request.action === 'move-application') return 'Sposta la finestra di una applicazione sull\'altro monitor.';
  if (request.action === 'minimize-application') return 'Riduci a icona la finestra di una applicazione.';
  if (request.action === 'minimize-all') return 'Riduci a icona tutte le finestre del computer.';
  if (request.action === 'restore-all') return 'Riporta sul desktop le finestre ridotte insieme.';
  if (request.action === 'open-page') return 'Apri una pagina nel browser del computer.';
  if (request.action === 'pair-applications') return 'Affianca due applicazioni aperte sullo stesso monitor.';
  return 'Sposta il nucleo su un display autorizzato.';
}

// #endregion

module.exports = {
  APPLICATION_IDS,
  INSTALLED_APPLICATION_ID,
  compactPresenceStatus,
  PRESENCE_PROTOCOL_VERSION,
  PRESENCE_ACTIONS,
  normalizeDesktopPresenceStatus,
  normalizePresenceAction,
  assertPresenceActionAuthorized,
  presenceActionChangesState,
  presencePostconditionSatisfied,
  presenceActionPreview
};
