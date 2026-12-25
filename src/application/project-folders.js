/**
 * @module application/project-folders
 * @description Cartelle vive dei progetti (app desktop): una cartella scelta dall'utente resta collegata a un progetto e
 * i suoi file di testo e PDF si aggiornano da soli quando cambiano sul disco. Il percorso resta qui: l'interfaccia
 * riceve soltanto il nome della cartella e i testi. Nessun processo né controllo periodico: avvisa Windows.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { SENSITIVE_NAME, isTextCandidate } = require('./attachments');
const { PROJECT_LIMITS } = require('../infrastructure/storage/project-store');

/** Prefisso dei file che arrivano da una cartella: li distingue da quelli aggiunti a mano. */
const FOLDER_FILE = 'd-';
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SKIPPED = /^(?:[.$~].*|node_modules|bower_components|vendor|dist|build|out|target|coverage|bin|obj|__pycache__|venv)$/i;
/** File generati: occupano lo spazio del progetto senza dire niente. */
const NOISE = /(?:^(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|desktop\.ini)|\.min\.(?:js|css)|\.map)$/i;
const MAX_ENTRIES = 4_000;
const MAX_DEPTH = 6;
const MAX_BYTES = 20 * 1024 * 1024;
const SETTLE_MS = 900;

const short = (value, length = 12) => createHash('sha256').update(value).digest('hex').slice(0, length);

// #region Lettura

/** I file leggibili della cartella: prima quelli più in alto, poi i più recenti. Collegamenti e file riservati restano fuori. */
async function candidates(root) {
  const found = [];
  let queue = [''];
  let seen = 0;
  for (let depth = 0; queue.length && depth < MAX_DEPTH; depth += 1) {
    const next = [];
    for (const folder of queue) {
      let entries;
      try { entries = await fs.promises.readdir(path.join(root, folder), { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if ((seen += 1) > MAX_ENTRIES) return found;
        if (SKIPPED.test(entry.name)) continue;
        const name = path.join(folder, entry.name);
        if (entry.isDirectory()) { next.push(name); continue; }
        if (!entry.isFile() || SENSITIVE_NAME.test(entry.name) || NOISE.test(entry.name)) continue;
        if (!isTextCandidate(entry.name) && path.extname(entry.name).toLowerCase() !== '.pdf') continue;
        try {
          const { size, mtimeMs } = await fs.promises.stat(path.join(root, name));
          if (size && size <= MAX_BYTES) found.push({ name, depth, size, mtimeMs });
        } catch { /* sparito nel frattempo */ }
      }
    }
    queue = next;
  }
  return found;
}

async function readFolder(root, { extractPdf, cache = new Map() } = {}) {
  const files = [];
  let total = 0;
  const list = (await candidates(root)).sort((a, b) => a.depth - b.depth || b.mtimeMs - a.mtimeMs);
  const kept = new Map();
  for (const item of list) {
    if (files.length >= PROJECT_LIMITS.files) break;
    const stamp = `${item.size}:${item.mtimeMs}`;
    let text = cache.get(item.name)?.stamp === stamp ? cache.get(item.name).text : null;
    if (text === null) {
      try {
        const buffer = await fs.promises.readFile(path.join(root, item.name));
        if (path.extname(item.name).toLowerCase() === '.pdf') text = String((await extractPdf(buffer, { profile: 'owner' })).text || '');
        else text = buffer.includes(0) ? '' : buffer.toString('utf8');
        text = text.trim().slice(0, PROJECT_LIMITS.fileChars);
      } catch { text = ''; }
    }
    kept.set(item.name, { stamp, text });
    if (!text || total + text.length > PROJECT_LIMITS.totalChars) continue;
    total += text.length;
    const name = item.name.split(path.sep).join('/');
    // L'impronta del contenuto è nell'identificativo: una modifica si vede anche se la lunghezza resta uguale.
    files.push({ id: `${FOLDER_FILE}${short(name)}-${short(text, 8)}`, name: name.slice(-120), size: item.size, text });
  }
  cache.clear();
  for (const [name, value] of kept) cache.set(name, value);
  return files;
}

// #endregion
// #region Collegamenti

class ProjectFolders {
  /** @param {{filePath:string, onFiles:(change:{id:string,name:string,files:Array<object>,missing:boolean}) => void, logger?:object, extractPdf?:Function}} options */
  constructor({ filePath, onFiles, logger = null, extractPdf = (...args) => require('../remote/pdf-extraction').extractPdfText(...args) }) {
    Object.assign(this, { filePath, onFiles, logger, extractPdf });
    this.live = new Map();
    this.links = {};
    try {
      for (const [id, root] of Object.entries(JSON.parse(fs.readFileSync(filePath, 'utf8')))) if (ID.test(id) && typeof root === 'string' && path.isAbsolute(root)) this.links[id] = root;
    } catch { /* nessuna cartella collegata */ }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(`${this.filePath}.tmp`, JSON.stringify(this.links));
    fs.renameSync(`${this.filePath}.tmp`, this.filePath);
  }

  /** Nomi delle cartelle collegate; dalla prima richiesta comincia anche a seguirle. */
  list() {
    for (const id of Object.keys(this.links)) this.follow(id);
    return Object.fromEntries(Object.entries(this.links).map(([id, root]) => [id, path.basename(root) || root]));
  }

  async link(id, root) {
    if (!ID.test(String(id))) throw new TypeError('Progetto non valido.');
    const real = await fs.promises.realpath(root);
    if (!(await fs.promises.stat(real)).isDirectory()) throw new TypeError('Scegli una cartella.');
    this.release(id);
    this.links[id] = real;
    this.save();
    this.follow(id);
    return path.basename(real) || real;
  }

  unlink(id) {
    this.release(id);
    if (!Object.hasOwn(this.links, id)) return false;
    delete this.links[id];
    this.save();
    return true;
  }

  follow(id) {
    if (this.live.has(id)) return;
    const entry = { watcher: null, timer: null, cache: new Map(), digest: null, running: false, again: false };
    this.live.set(id, entry);
    this.watch(id, entry);
    void this.read(id, entry);
  }

  watch(id, entry) {
    try {
      entry.watcher = fs.watch(this.links[id], { recursive: true, persistent: false }, (_event, name) => {
        if (name && String(name).split(/[\\/]/).some((part) => SKIPPED.test(part))) return;
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => void this.read(id, entry), SETTLE_MS);
        entry.timer.unref?.();
      });
      // Disco staccato o cartella eliminata: si smette di seguirla, i testi già letti restano nel progetto.
      entry.watcher.on('error', () => { entry.watcher?.close(); entry.watcher = null; });
    } catch { entry.watcher = null; }
  }

  async read(id, entry) {
    if (entry.running) { entry.again = true; return; }
    entry.running = true;
    try {
      const root = this.links[id];
      const missing = !fs.existsSync(root);
      if (!missing && !entry.watcher) this.watch(id, entry);
      const files = missing ? [] : await readFolder(root, { extractPdf: this.extractPdf, cache: entry.cache });
      if (this.live.get(id) !== entry) return;
      const digest = missing ? 'missing' : files.map((file) => file.id).join();
      if (digest !== entry.digest) { entry.digest = digest; this.onFiles({ id, name: path.basename(root) || root, files, missing }); }
    } catch (error) { this.logger?.warn('Cartella di un progetto non letta.', { error }); }
    finally { entry.running = false; if (entry.again) { entry.again = false; void this.read(id, entry); } }
  }

  release(id) {
    const entry = this.live.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.watcher?.close();
    this.live.delete(id);
  }

  /** L'interfaccia si è ricaricata: alla prossima `list` riceve di nuovo tutto. */
  close() { for (const id of [...this.live.keys()]) this.release(id); }
}

// #endregion

module.exports = { FOLDER_FILE, ProjectFolders, readFolder };
