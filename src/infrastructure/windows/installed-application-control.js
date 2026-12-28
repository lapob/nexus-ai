/**
 * @module infrastructure/windows/installed-application-control
 * @description Stato, avvio e chiusura dei programmi e giochi installati. Riceve soltanto identificatori opachi del
 * catalogo letto sul PC: nessun percorso, comando o argomento può arrivare da remoto.
 */
const path = require('node:path').win32;
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { programsField } = require('./program-key');

const REFRESH_MS = 10 * 60_000;
const STARTING_MS = 60_000;
const CONFIRM_MS = 3_000;
const CLOSE_MS = 5_000;

function controlError(message, code) {
  return Object.assign(new Error(message), { code });
}

// #region 01 — A chi appartiene una finestra

/**
 * Voci a cui può appartenere un processo: stesso pacchetto dello Store, stesso eseguibile, altrimenti la cartella più
 * specifica. Un launcher apre spesso un altro eseguibile, quasi sempre dentro la propria cartella.
 */
function ownersOf(running, catalog) {
  const file = running.file;
  const family = running.family ? catalog.filter((entry) => entry.family === running.family) : [];
  const exact = catalog.filter((entry) => entry.executable && entry.executable.toLowerCase() === file);
  if (family.length || exact.length) return [...family, ...exact];
  let depth = 0;
  let owners = [];
  for (const entry of catalog) {
    const folder = entry.folder ? `${entry.folder.toLowerCase()}\\` : '';
    if (!folder || !file.startsWith(folder) || folder.length < depth) continue;
    if (folder.length > depth) { depth = folder.length; owners = []; }
    owners.push(entry);
  }
  return owners;
}

/** Schermata di avvio e accesso dei giochi Xbox: la mostra Gaming Services al posto del gioco. */
const XBOX_LAUNCH_SCREEN = /\\gamingservices(?:ui|tcui)\.exe$/;

/** Più voci per lo stesso programma: vince quella aperta da qui, poi quella senza opzioni e dal nome più breve. */
function ownerOf(running, catalog, launched) {
  const owners = ownersOf(running, catalog);
  if (owners.length < 2) return owners[0] || null;
  return [...owners].sort((a, b) => (launched.get(b.id) || 0) - (launched.get(a.id) || 0)
    || Number(b.standalone) - Number(a.standalone) || a.label.length - b.label.length)[0];
}

// #endregion

// #region 02 — Stato e comandi

function createInstalledApplications({
  discover, probe, onCatalog = () => {}, logger = console, now = Date.now,
  spawnProcess = spawn, execute = promisify(execFile), env = process.env,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  let catalog = [];
  let refreshedAt = -Infinity;
  let refreshing = null;
  const launched = new Map();
  const starting = new Map();
  /** Chiuse mentre partivano: la finestra che arriva dopo si chiude subito, senza mai fermare il programma a forza. */
  const cancelled = new Map();

  /** L'inventario si rilegge soltanto mentre qualcuno guarda lo stato: a Control chiuso il PC resta tranquillo. */
  function refresh() {
    if (refreshing || now() - refreshedAt < REFRESH_MS) return refreshing;
    refreshedAt = now();
    refreshing = Promise.resolve().then(discover).then(async (next) => {
      catalog = next;
      await onCatalog(next);
    }).catch((error) => logger.warn?.('Programmi installati non letti.', { code: error?.code, message: error?.message }))
      .finally(() => { refreshing = null; });
    return refreshing;
  }

  async function observe(known) {
    const scan = known || await probe.scan();
    const owners = new Map();
    const memory = new Map();
    const processes = new Map();
    for (const running of scan.processes.values()) {
      const owner = ownerOf(running, catalog, launched);
      if (!owner) continue;
      owners.set(running.id, owner.id);
      memory.set(owner.id, (memory.get(owner.id) || 0) + running.memoryMb);
      processes.set(owner.id, [...(processes.get(owner.id) || []), running.id]);
    }
    // Vale solo se il gioco Xbox in avvio è uno: con due non si può sapere di chi sia la schermata.
    const launching = catalog.filter((entry) => entry.kind === 'game' && entry.family && processes.has(entry.id)
      && processes.get(entry.id).some((id) => /\\gamelaunchhelper\.exe$/.test(scan.processes.get(id).file)));
    if (launching.length === 1) for (const running of scan.processes.values()) if (XBOX_LAUNCH_SCREEN.test(running.file)) owners.set(running.id, launching[0].id);
    const windows = new Map();
    for (const { window, process: owner } of scan.windows) {
      const id = owners.get(owner);
      if (id) windows.set(id, [...(windows.get(id) || []), window]);
    }
    for (const id of windows.keys()) starting.delete(id);
    for (const [id, since] of cancelled) {
      if (windows.has(id)) await probe.close(windows.get(id));
      if (windows.has(id) || now() - since > STARTING_MS) cancelled.delete(id);
    }
    for (const [id, since] of starting) if (now() - since > STARTING_MS) starting.delete(id);
    const files = new Map([...processes].map(([id, list]) => [id, list.map((process) => scan.processes.get(process).file)]));
    return { windows, memory, processes, files, foreground: owners.get(scan.foreground) || '' };
  }

  function find(id) {
    const entry = catalog.find((candidate) => candidate.id === id);
    if (!entry) throw controlError('Applicazione non installata.', 'DESKTOP_APP_UNAVAILABLE');
    return entry;
  }

  /** Solo le voci in esecuzione: l'elenco completo viaggia a parte, una volta sola. */
  async function status(scan, { quiet = false } = {}) {
    // Uno sguardo di passaggio non rilegge l'inventario, se c'è già.
    if (!quiet || !catalog.length) refresh();
    if (!catalog.length) return { applications: [], foregroundApplicationId: '', windows: new Map() };
    const seen = await observe(scan);
    const applications = catalog.filter(({ id }) => seen.processes.has(id) || starting.has(id)).map(({ id, label, kind }) => {
      const visible = seen.windows.has(id);
      return {
        id, label, icon: kind, available: true, canClose: true,
        open: visible || starting.has(id),
        ...(visible ? { memoryMb: Math.round(seen.memory.get(id) || 0), ...programsField(seen.files.get(id) || []) } : starting.has(id) ? { starting: true } : { background: true })
      };
    });
    return { applications, foregroundApplicationId: seen.windows.has(seen.foreground) ? seen.foreground : '', windows: seen.windows };
  }

  /** Finestre di una voce del catalogo, per la sua anteprima. */
  function windowsOf(id, scan) {
    if (!catalog.some((entry) => entry.id === id)) return [];
    return scan.windows.filter(({ process: owner }) => {
      const running = scan.processes.get(owner);
      return running && ownerOf(running, catalog, launched)?.id === id;
    }).map(({ window }) => window);
  }

  async function open(id) {
    const entry = find(id);
    cancelled.delete(id);
    const [window] = (await observe()).windows.get(id) || [];
    if (window) { await probe.front(window); return { id, launched: false, focused: true }; }
    launched.set(id, now());
    // Esplora risorse avvia come farebbe un doppio clic: niente shell, un solo argomento preso dal catalogo.
    await new Promise((resolve, reject) => {
      const child = spawnProcess(path.join(String(env.WINDIR || 'C:\\Windows'), 'explorer.exe'), [entry.launch], { detached: true, stdio: 'ignore' });
      child.once('spawn', resolve);
      child.once('error', reject);
      child.unref?.();
    });
    // Un gioco può metterci un minuto: intanto risulta «in avvio», e se la finestra non arriva torna chiuso.
    starting.set(id, now());
    for (const deadline = now() + CONFIRM_MS; now() < deadline && starting.has(id);) { await wait(250); await observe(); }
    return { id, launched: true };
  }

  async function stop(processes) {
    await execute('taskkill.exe', [...processes.flatMap((process) => ['/PID', String(process)]), '/F'], { windowsHide: true, timeout: 4_000, encoding: 'utf8' }).catch(() => {});
    await wait(400);
  }

  async function close(id) {
    const entry = find(id);
    const wasStarting = starting.delete(id);
    let seen = await observe();
    if (!seen.windows.has(id)) {
      // Avvio annullato prima della finestra: si ferma solo un gioco appena lanciato da qui, mai un programma in background.
      if (wasStarting && !(entry.kind === 'game' && seen.processes.has(id))) cancelled.set(id, now());
      if (!wasStarting || entry.kind !== 'game' || !seen.processes.has(id)) return { id, closed: false, alreadyClosed: true };
      await stop(seen.processes.get(id));
      return { id, closed: true, forced: true };
    }
    await probe.close(seen.windows.get(id));
    for (const deadline = now() + CLOSE_MS; now() < deadline;) {
      await wait(200);
      seen = await observe();
      if (!seen.windows.has(id)) return { id, closed: true };
    }
    // Un programma può chiedere di salvare: non si forza mai. Un gioco che ignora la richiesta invece si ferma.
    if (entry.kind !== 'game') throw controlError('Il programma chiede una conferma sul PC.', 'DESKTOP_APP_STOP_TIMEOUT');
    await stop(seen.processes.get(id));
    if ((await observe()).windows.has(id)) throw controlError('Il gioco non si è chiuso.', 'DESKTOP_APP_STOP_TIMEOUT');
    return { id, closed: true, forced: true };
  }

  return Object.freeze({ status, open, close, refresh, windowsOf, dispose: () => probe.dispose() });
}

// #endregion

module.exports = { createInstalledApplications };
