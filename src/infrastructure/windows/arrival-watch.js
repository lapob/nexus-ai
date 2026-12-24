/**
 * @module infrastructure/windows/arrival-watch
 * @description Download del browser e giochi di Steam in arrivo sul PC, con un avviso quando finiscono. Windows segnala i
 * cambiamenti delle cartelle: a riposo non si legge nulla. Un download finito si riconosce perché è lo stesso file, con il
 * nome definitivo; uno annullato sparisce e basta.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PARTIAL = /\.(crdownload|part|partial|opdownload|download)$/i;
/** Nomi provvisori dei browser: non dicono nulla, quindi non si mostrano. */
const PLACEHOLDER = /^(unconfirmed|non confermato|unbestätigt|non confirmé)\b/i;
/** Firefox: otto caratteri a caso prima dell'estensione. */
const RANDOM_NAME = /^(?=[^.]*[A-Z\d_-])(?=[^.]*[a-z])[\w-]{8}\.\w{1,5}$/;
const STEAM_MANIFEST = /^appmanifest_\d+\.acf$/;
const INSTALLED = 4;
const RULES = Object.freeze({ longMs: 20_000, settleMs: 400, pollMs: 4_000, keepMs: 24 * 60 * 60_000, maxFinished: 6, maxActive: 6 });

const field = (text, name) => String(text).match(new RegExp(`"${name}"\\s+"([^"]*)"`, 'i'))?.[1] || '';
const clean = (value) => String(value || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 90);

// #region 01 — Letture

/** File della cartella con identità stabile: rinominare non la cambia. */
async function readDownloads(folder, files = fs.promises) {
  const found = [];
  for (const entry of await files.readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    try {
      const stat = await files.stat(path.join(folder, entry.name), { bigint: true });
      found.push({ key: String(stat.ino), name: entry.name, bytes: Number(stat.size), createdAt: Number(stat.birthtimeMs) });
    } catch { /* sparito nel frattempo */ }
  }
  return found;
}

/** Stato dei giochi di una libreria Steam. */
async function readSteam(folder, files = fs.promises) {
  const games = [];
  for (const name of await files.readdir(folder)) {
    if (!STEAM_MANIFEST.test(name)) continue;
    let text = '';
    try { text = await files.readFile(path.join(folder, name), 'utf8'); } catch { continue; }
    const total = Number(field(text, 'BytesToDownload')) || 0;
    games.push({
      key: `${folder}\0${name}`, name: clean(field(text, 'name')), installed: (Number(field(text, 'StateFlags')) & INSTALLED) !== 0,
      bytes: Number(field(text, 'BytesDownloaded')) || 0, percent: total > 0 ? Math.min(100, Math.floor(((Number(field(text, 'BytesDownloaded')) || 0) / total) * 100)) : -1
    });
  }
  return games;
}

/** Cartella di Steam dal registro di Windows; vuota se non c'è. */
function readSteamRoot({ execute = execFile, platform = process.platform } = {}) {
  if (platform !== 'win32') return Promise.resolve('');
  return new Promise((resolve) => {
    execute('reg.exe', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', '/v', 'InstallPath'], { windowsHide: true, timeout: 4_000, encoding: 'utf8' },
      (error, stdout) => resolve(error ? '' : String(stdout).match(/InstallPath\s+REG_SZ\s+(.+)/)?.[1]?.trim() || ''));
  });
}

/** Cartelle «steamapps» di tutte le librerie, dalla lista che Steam stesso tiene aggiornata. */
function steamLibraries(root, files = fs) {
  if (!root) return [];
  let list = '';
  try { list = files.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'); } catch { return []; }
  const roots = [root, ...[...list.matchAll(/"path"\s+"([^"]+)"/g)].map(([, folder]) => folder.replace(/\\\\/g, '\\'))];
  // Windows non distingue le maiuscole: la stessa cartella può essere scritta in due modi.
  const folders = new Map();
  for (const folder of roots.map((entry) => path.normalize(path.join(entry, 'steamapps')))) if (!folders.has(folder.toLowerCase())) folders.set(folder.toLowerCase(), folder);
  return [...folders.values()].filter((folder) => files.existsSync(folder));
}

// #endregion

// #region 02 — Controllo

function createArrivalWatch({
  downloads = path.join(os.homedir(), 'Downloads'), steam = async () => steamLibraries(await readSteamRoot()), notify = () => {}, logger = null, now = Date.now, rules = RULES,
  list = readDownloads, games = readSteam, watch = fs.watch
} = {}) {
  const active = new Map();
  const finished = [];
  const known = new Map();
  const watchers = [];
  const waiting = new Map();
  let poll = null;
  let running = false;

  function done(name, kind, since) {
    finished.unshift({ name: clean(name) || 'File', kind, at: now() });
    finished.length = Math.min(finished.length, rules.maxFinished);
    // Un file piccolo arriva prima di posare il telefono: l'avviso serve solo per le attese vere.
    if (now() - since >= rules.longMs) notify();
  }

  async function checkDownloads() {
    const entries = await list(downloads);
    const partial = new Set();
    for (const entry of entries) {
      if (!PARTIAL.test(entry.name)) continue;
      partial.add(entry.key);
      const name = entry.name.replace(PARTIAL, '');
      const since = active.get(entry.key)?.since ?? Math.min(now(), entry.createdAt || now());
      active.set(entry.key, { kind: 'file', name: PLACEHOLDER.test(name) || RANDOM_NAME.test(name) ? '' : clean(name), bytes: entry.bytes, percent: -1, since });
    }
    for (const [key, item] of active) {
      if (item.kind !== 'file' || partial.has(key)) continue;
      active.delete(key);
      const complete = entries.find((entry) => entry.key === key);
      if (complete) done(complete.name, 'file', item.since);
    }
  }

  async function checkSteam(folder) {
    const seen = new Set();
    for (const game of await games(folder)) {
      seen.add(game.key);
      const before = known.get(game.key);
      known.set(game.key, game.installed);
      if (!game.installed) {
        active.set(game.key, { kind: 'game', folder, name: game.name, bytes: game.bytes, percent: game.percent, since: active.get(game.key)?.since ?? now() });
      } else if (active.has(game.key)) {
        const { since } = active.get(game.key);
        active.delete(game.key);
        // Un gioco richiede sempre un'attesa vera, anche se il server è partito a installazione quasi finita.
        if (before === false) done(game.name, 'game', Math.min(since, now() - rules.longMs));
      }
    }
    for (const [key, item] of active) if (item.folder === folder && !seen.has(key)) active.delete(key);
  }

  const check = (folder) => (folder === downloads ? checkDownloads() : checkSteam(folder))
    .catch((error) => logger?.debug?.('Cartella in arrivo non letta.', { code: error?.code }));

  /** Una lettura alla volta per cartella: gli avvisi di Windows arrivano a raffica. */
  function soon(folder) {
    if (!running || waiting.has(folder)) return;
    const timer = setTimeout(async () => { await check(folder); waiting.delete(folder); follow(); }, rules.settleMs);
    timer.unref?.();
    waiting.set(folder, timer);
  }

  /** Mentre qualcosa scende si aggiornano i numeri; poi si torna ad aspettare gli avvisi di Windows. */
  function follow() {
    clearTimeout(poll);
    poll = null;
    if (!running || !active.size) return;
    poll = setTimeout(() => {
      const folders = new Set([...active.values()].map((item) => item.folder || downloads));
      for (const folder of folders) soon(folder);
      if (!folders.size) follow();
    }, rules.pollMs);
    poll.unref?.();
  }

  async function start() {
    if (running) return stop;
    running = true;
    for (const folder of [downloads, ...await steam()]) {
      if (!running) break;
      try {
        const watcher = watch(folder, { persistent: false }, (_event, name) => {
          if (folder === downloads || !name || STEAM_MANIFEST.test(String(name))) soon(folder);
        });
        watcher.on?.('error', () => watcher.close());
        watchers.push(watcher);
      } catch (error) { logger?.debug?.('Cartella in arrivo non seguita.', { code: error?.code }); }
      await check(folder);
    }
    follow();
    return stop;
  }

  function stop() {
    running = false;
    clearTimeout(poll);
    for (const timer of waiting.values()) clearTimeout(timer);
    waiting.clear();
    for (const watcher of watchers.splice(0)) watcher.close();
  }

  /** Per Control: ciò che sta arrivando e ciò che è arrivato nelle ultime 24 ore. Nessun percorso. */
  function current() {
    return {
      active: [...active.values()].slice(0, rules.maxActive).map(({ kind, name, bytes, percent }) => ({ kind, name, bytes, percent })),
      finished: finished.filter((entry) => now() - entry.at < rules.keepMs).map((entry) => ({ ...entry }))
    };
  }

  return { start, stop, check, current };
}

// #endregion

module.exports = { createArrivalWatch, readSteam, steamLibraries };
