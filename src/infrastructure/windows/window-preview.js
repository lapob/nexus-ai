/**
 * @module infrastructure/windows/window-preview
 * @description Anteprima e monitor di una sola finestra chiesta da Control. Arriva un identificatore del catalogo, mai un numero di
 * finestra; l'immagine resta in memoria il tempo della risposta e le finestre che vietano la cattura restano nere.
 */
const path = require('node:path').win32;
const { DESKTOP_APPLICATIONS } = require('./desktop-application-catalog');

const APPLICATION_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REASONS = new Set(['closed', 'minimized', 'hidden', 'busy']);
/** Oltre questo peso la risposta non passerebbe dal ponte locale. */
const MAX_JPEG_CHARS = 480_000;
/** Lato lungo per lo schermo dell'orologio. */
const SMALL_SIDE = 640;

// #region 01 — Quali finestre e che cosa si vede
/** Finestre dell'app nella fotografia attuale: catalogo fisso, console del server, voci speciali o programmi installati. */
function windowsOf(id, scan, { special = {}, installed = () => [] } = {}) {
  const files = (matches) => scan.windows
    .filter((window) => !window.console && matches(scan.processes.get(window.process)))
    .map(({ window }) => window);
  if (id === 'server-console') return scan.windows.filter((window) => window.console).map(({ window }) => window);
  if (special[id]) return files((running) => Boolean(running && special[id](running)));
  const application = DESKTOP_APPLICATIONS.find((entry) => entry.id === id);
  if (!application) return installed(id, scan);
  const names = new Set(application.processes.map((name) => name.toLowerCase()));
  return files((running) => Boolean(running && names.has(path.basename(running.file))));
}

function createWindowPreview({ probe, special, installed, now = Date.now } = {}) {
  return async function preview(request) {
    const id = String(request?.id || '');
    if (!APPLICATION_ID.test(id)) throw Object.assign(new Error('Applicazione non valida.'), { code: 'PREVIEW_INVALID', status: 400 });
    const windows = windowsOf(id, await probe.scan(), { special, installed });
    if (!windows.length) return { ok: false, reason: 'closed' };
    const look = await probe.look(windows, request.small === true ? SMALL_SIDE : undefined);
    if (!look.jpeg || look.jpeg.length > MAX_JPEG_CHARS) return { ok: false, reason: REASONS.has(look.reason) ? look.reason : 'hidden' };
    return { ok: true, width: look.width, height: look.height, jpeg: look.jpeg, at: now() };
  };
}

// #endregion
// #region 02 — Spostare, ridurre, affiancare
/** Porta la finestra di un'app sul monitor accanto e dice dov'è arrivata. */
async function moveApplication(id, { probe, special, installed }) {
  const windows = windowsOf(id, await probe.scan(), { special, installed });
  const { monitor, reason } = windows.length ? await probe.move(windows) : { reason: 'closed' };
  if (monitor === undefined) throw Object.assign(new Error('La finestra non si è spostata.'), { code: 'DESKTOP_APP_MOVE_FAILED', reason });
  return monitor;
}

/** Riduce a icona le finestre di un'app: riuscito solo se Windows conferma che sono nella barra. */
async function tuckApplication(id, { probe, special, installed }) {
  const windows = windowsOf(id, await probe.scan(), { special, installed });
  const { monitor, reason } = windows.length ? await probe.tuck(windows) : { reason: 'closed' };
  if (monitor === undefined) throw Object.assign(new Error('La finestra non si è ridotta a icona.'), { code: 'DESKTOP_APP_TUCK_FAILED', reason });
}

/** Libera la scrivania: tutte le finestre nella barra. Restituisce quelle scese, per poterle riportare su. */
async function clearDesk({ probe }) {
  const windows = (await probe.scan()).windows.filter((entry) => !entry.iconic && !entry.fixed).map((entry) => entry.window);
  const down = windows.length ? await probe.sweep(windows) : [];
  if (!down.length) throw Object.assign(new Error('Nessuna finestra si è ridotta a icona.'), { code: 'DESKTOP_CLEAR_FAILED' });
  return windows.filter((window) => down.includes(window));
}

/** Riporta su solo le finestre scese insieme: quelle che erano già nella barra restano lì. */
async function refillDesk(windows, { probe }) {
  const up = windows.length ? await probe.unsweep(windows) : [];
  if (!up.length) throw Object.assign(new Error('Le finestre non sono tornate.'), { code: 'DESKTOP_REFILL_FAILED' });
  return up;
}

/** Le app ridotte a icona: una finestra nella barra e nessuna rimasta sulla scrivania. */
function tuckedOf(ids, scan, { special, installed }) {
  const seen = new Map(scan.windows.map((entry) => [entry.window, entry]));
  return ids.filter((id) => {
    const windows = windowsOf(id, scan, { special, installed }).map((window) => seen.get(window)).filter((entry) => entry && !entry.fixed);
    return windows.length > 0 && windows.every((entry) => entry.iconic);
  });
}

/** Due app fianco a fianco. Una appena aperta può non avere ancora la finestra: la si aspetta per poco. */
async function pairApplications(id, besideId, { probe, special, installed, waitMs = 6_000, pauseMs = 300 }) {
  const deadline = Date.now() + waitMs;
  let first = [];
  let second = [];
  for (;;) {
    const scan = await probe.scan();
    [first, second] = [besideId, id].map((entry) => windowsOf(entry, scan, { special, installed }));
    if ((first.length && second.length) || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  const { monitor, reason } = first.length && second.length ? await probe.pair(first, second) : { reason: 'closed' };
  if (monitor === undefined) throw Object.assign(new Error('Le finestre non si sono affiancate.'), { code: 'DESKTOP_APP_PAIR_FAILED', reason });
  return monitor;
}

/** Su quale monitor sta ogni app aperta: vale la finestra più vicina a chi guarda. */
function placesOf(ids, scan, { special, installed }) {
  const monitors = new Map(scan.windows.map(({ window, monitor }) => [window, monitor]));
  const places = {};
  if (scan.monitors > 1) for (const id of ids) {
    const place = monitors.get(windowsOf(id, scan, { special, installed })[0]);
    if (place !== undefined) places[id] = place;
  }
  return places;
}

// #endregion

module.exports = { clearDesk, createWindowPreview, moveApplication, pairApplications, placesOf, refillDesk, tuckApplication, tuckedOf, windowsOf };
