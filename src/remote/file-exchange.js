/**
 * @module remote/file-exchange
 * @description Scambio di file tra il telefono del proprietario e il PC, in una sola cartella dei Download. Il telefono
 * vede soltanto la sottocartella «Per il telefono»; ciò che invia arriva accanto, senza mai sovrascrivere, e porta il
 * contrassegno di Windows dei file scaricati. La cartella nasce con il primo file e, se resta vuota, sparisce; i
 * documenti creati dal server restano in memoria. Il server non apre e non esegue nulla.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');

const FOLDER = 'NexusNXS';
const OUTBOX = 'Per il telefono';
const CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 ** 3;
const RESERVE_BYTES = 2 * 1024 ** 3;
const MAX_UPLOADS = 3;
const UPLOAD_IDLE_MS = 15 * 60_000;
const MAX_LISTED = 60;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

// #region 01 — Nomi e percorsi

const failure = (message, code, status = 400) => Object.assign(new Error(message), { code, status });

/** Un nome di file e basta: nessun percorso, nessun carattere vietato, estensione conservata. */
function safeFileName(value) {
  const base = String(value || '').normalize('NFC').split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f<>:"|?*\u202a-\u202e\u2066-\u2069]/g, '').replace(/^\.+/, '').replace(/[. ]+$/, '').trim();
  const extension = path.extname(base).slice(0, 16);
  const stem = base.slice(0, base.length - path.extname(base).length).slice(0, 120).trim();
  const name = `${stem || 'File'}${extension}`;
  return RESERVED.test(name) ? `_${name}` : name;
}

/** «foto.jpg», poi «foto (2).jpg»: il primo nome libero, preso in modo esclusivo. */
function claimName(directory, name) {
  const extension = path.extname(name), stem = name.slice(0, name.length - extension.length);
  for (let index = 1; index < 1_000; index += 1) {
    const target = path.join(directory, index === 1 ? name : `${stem} (${index})${extension}`);
    try { fs.closeSync(fs.openSync(target, 'wx')); return target; } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  throw failure('Troppi file con lo stesso nome.', 'FILE_NAME_TAKEN', 409);
}

const fileId = (entry) => crypto.createHash('sha256').update(`${entry.name}\0${entry.size}\0${Math.round(entry.mtimeMs)}`).digest('hex').slice(0, 16);

// #endregion

// #region 02 — Servizio

function createFileExchange({ downloads = path.join(os.homedir(), 'Downloads'), maximumBytes = MAX_FILE_BYTES, freeBytes = defaultFreeBytes, now = Date.now } = {}) {
  const inbox = path.join(downloads, FOLDER), outbox = path.join(inbox, OUTBOX);
  const uploads = new Map();
  /** Ultimi invii conclusi: se si perde solo la risposta finale, il telefono la richiede e la ritrova. */
  const finished = new Map();

  /** Documenti pronti da scaricare, solo in memoria: nome → contenuto. */
  const published = new Map();

  function prepare() { fs.mkdirSync(inbox, { recursive: true }); }

  /** Una cartella vuota nei Download non serve a nessuno: rmdir toglie solo quelle senza contenuto. */
  function tidy() { for (const folder of [outbox, inbox]) try { fs.rmdirSync(folder); } catch { /* assente o con file dentro */ } }

  function discard(upload) {
    uploads.delete(upload.id);
    fs.rmSync(upload.partial, { force: true });
    tidy();
  }

  function prune() {
    for (const upload of uploads.values()) if (!upload.busy && now() - upload.touchedAt > UPLOAD_IDLE_MS) discard(upload);
  }

  async function begin({ deviceId, name, size }) {
    if (!Number.isSafeInteger(size) || size < 0) throw failure('Dimensione del file non valida.', 'FILE_SIZE_INVALID');
    if (size > maximumBytes) throw failure('File troppo grande: il limite è 8 GB.', 'FILE_TOO_LARGE', 413);
    prune();
    if (uploads.size >= MAX_UPLOADS) throw failure('Altri invii in corso: riprova tra poco.', 'FILE_UPLOADS_BUSY', 409);
    prepare();
    if (await freeBytes(inbox) < size + RESERVE_BYTES) throw failure('Sul PC non c’è abbastanza spazio.', 'FILE_NO_SPACE', 507);
    const id = crypto.randomUUID();
    const upload = { id, deviceId, name: safeFileName(name), size, received: 0, partial: path.join(inbox, `.${id}.parte`), touchedAt: now(), busy: false };
    fs.closeSync(fs.openSync(upload.partial, 'wx'));
    uploads.set(id, upload);
    return size === 0 ? finish(upload) : { id, received: 0, chunkBytes: CHUNK_BYTES };
  }

  function finish(upload) {
    const target = claimName(inbox, upload.name);
    fs.renameSync(upload.partial, target);
    uploads.delete(upload.id);
    // Stesso contrassegno dei browser: Windows avvisa prima di aprire un programma arrivato da fuori.
    if (process.platform === 'win32') try { fs.writeFileSync(`${target}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch { /* disco senza flussi alternativi */ }
    const result = { done: true, name: path.basename(target), received: upload.size };
    finished.set(upload.id, { deviceId: upload.deviceId, result });
    if (finished.size > 20) finished.delete(finished.keys().next().value);
    return result;
  }

  const owned = (id, deviceId) => {
    const upload = uploads.get(String(id || ''));
    if (!upload || upload.deviceId !== deviceId) throw failure('Invio non trovato: ricomincia.', 'FILE_UPLOAD_MISSING', 404);
    return upload;
  };

  /** Un blocco nella posizione attesa; se la rete cade a metà, il telefono riparte da `received`. */
  async function append({ deviceId, id, offset, stream }) {
    const past = finished.get(id);
    if (past?.deviceId === deviceId) return past.result;
    const upload = owned(id, deviceId);
    if (upload.busy) throw failure('Blocco già in arrivo.', 'FILE_UPLOAD_BUSY', 409);
    if (offset !== upload.received) return { id, received: upload.received, chunkBytes: CHUNK_BYTES };
    upload.busy = true;
    const handle = await fs.promises.open(upload.partial, 'r+');
    let position = offset;
    try {
      for await (const chunk of stream) {
        if (position + chunk.length > upload.size || position + chunk.length - offset > CHUNK_BYTES) throw failure('Blocco più grande del previsto.', 'FILE_CHUNK_INVALID', 413);
        await handle.write(chunk, 0, chunk.length, position);
        position += chunk.length;
      }
      upload.received = position;
    } finally {
      upload.busy = false;
      upload.touchedAt = now();
      await handle.close();
    }
    return upload.received === upload.size ? finish(upload) : { id, received: upload.received, chunkBytes: CHUNK_BYTES };
  }

  function entries() {
    let names = [];
    try { names = fs.readdirSync(outbox, { withFileTypes: true }); } catch { /* nessuna cartella: restano i documenti del server */ }
    return [...published.values(), ...names.filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name.toLowerCase() !== 'desktop.ini').map((entry) => {
      try { const { size, mtimeMs } = fs.lstatSync(path.join(outbox, entry.name)); return { name: entry.name, size, mtimeMs }; } catch { return null; }
    }).filter(Boolean)].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_LISTED).map((entry) => ({ id: fileId(entry), ...entry }));
  }

  return {
    begin,
    append,
    cancel({ deviceId, id }) { discard(owned(id, deviceId)); },
    list() {
      return { available: true, folder: `Download\\${FOLDER}`, outbox: `Download\\${FOLDER}\\${OUTBOX}`, files: entries().map(({ id, name, size, mtimeMs }) => ({ id, name, size, at: Math.round(mtimeMs) })) };
    },
    /** Un documento creato dal server, pronto da scaricare; la versione dopo prende il posto della precedente. */
    publish(name, content) {
      const data = Buffer.from(content), document = { name: safeFileName(name), size: data.length, mtimeMs: now(), data };
      published.set(document.name, document);
      return { id: fileId(document), name: document.name, size: document.size };
    },
    /** Solo un file dell'elenco: l'identificativo non contiene e non accetta percorsi. */
    open(id) {
      const entry = entries().find((file) => file.id === String(id || ''));
      if (!entry) throw failure('Il file non c’è più.', 'FILE_MISSING', 404);
      return { name: entry.name, size: entry.size, stream: entry.data ? Readable.from([entry.data]) : fs.createReadStream(path.join(outbox, entry.name)) };
    },
    /** All'avvio: i pezzi di invii interrotti non restano sul disco. */
    clean() {
      let names = [];
      try { names = fs.readdirSync(inbox); } catch { return; }
      for (const name of names) if (/^\.[0-9a-f-]{36}\.parte$/.test(name)) fs.rmSync(path.join(inbox, name), { force: true });
      tidy();
    }
  };
}

async function defaultFreeBytes(directory) {
  const { bavail, bsize } = await fs.promises.statfs(directory);
  return bavail * bsize;
}

// #endregion

module.exports = { CHUNK_BYTES, createFileExchange, safeFileName };
