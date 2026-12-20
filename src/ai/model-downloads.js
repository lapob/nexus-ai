/**
 * @module ai/model-downloads
 * @description Download dei modelli consigliati da Control, isolato dal servizio live.
 *
 * Il download gira su un Ollama dedicato (porta privata 11435, nessun modello caricato in GPU) che scrive nella
 * libreria attiva e si spegne a fine download: la chat in corso non rallenta e il motore live, se è acceso,
 * vede il nuovo modello al prossimo elenco. Solo nomi del catalogo NexusNXS (mai nomi arbitrari), solo dopo il
 * gate di sicurezza del runtime, con spazio libero verificato. Una porta già occupata non si tocca.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { canonicalModelId } = require('./model-manifest');
const { listLibraryModels } = require('./model-library');
const { sanitizedRuntimeEnvironment, terminateOwnedProcessTree } = require('./managed-ollama-runtime');

const DOWNLOAD_PORT = 11435;
/** Margine di spazio libero oltre al modello: la libreria resta respirabile anche dopo il download. */
const DISK_MARGIN_BYTES = 10 * 1024 ** 3;

function downloadError(message, code) {
  return Object.assign(new Error(message), { code });
}

/**
 * @param {object} options
 * @param {string} options.library libreria attiva dei modelli
 * @param {string} options.executable runtime Ollama incluso (stesso binario del servizio)
 * @param {(executable:string, options:object) => Promise<object>} options.securityCheck gate del runtime
 * @param {() => Array<{id:string,name:string,bytes:number,role:string}>} options.catalog modelli offerti
 */
function createModelDownloader({
  library,
  executable,
  securityCheck,
  catalog,
  onDownloaded = () => {},
  notify = () => {},
  logger = null,
  port = DOWNLOAD_PORT,
  fetchImpl = fetch,
  spawnImpl = spawn,
  freeBytes = (directory) => { const stats = fs.statfsSync(directory); return Number(stats.bavail) * Number(stats.bsize); },
  terminate = (child) => terminateOwnedProcessTree(child),
  readyTimeoutMs = 30_000,
  now = () => Date.now()
} = {}) {
  const baseUrl = `http://127.0.0.1:${port}`;
  let state = { state: 'idle' };
  let controller = null;
  let child = null;

  // #region Catalogo e stato

  const installed = () => new Set(listLibraryModels(library).map((model) => canonicalModelId(model.name)));

  /** Modelli del catalogo non ancora presenti nella libreria attiva. */
  function available() {
    const present = installed();
    return catalog().filter((entry) => !present.has(canonicalModelId(entry.id)));
  }

  function status() { return { ...state }; }

  async function portBusy() {
    try { return (await fetchImpl(`${baseUrl}/api/version`, { signal: AbortSignal.timeout(1_000) })).ok; }
    catch { return false; }
  }

  // #endregion

  // #region Motore dedicato e download

  async function waitReady(signal) {
    const deadline = now() + readyTimeoutMs;
    while (now() < deadline) {
      if (signal.aborted) throw downloadError('Download annullato.', 'DOWNLOAD_CANCELLED');
      if (await portBusy()) return;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw downloadError('Il motore di download non è partito.', 'DOWNLOAD_RUNTIME_UNAVAILABLE');
  }

  async function pull(model, signal) {
    const response = await fetchImpl(`${baseUrl}/api/pull`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, stream: true }), signal
    });
    if (!response.ok || !response.body) throw downloadError(`Download di ${model} rifiutato (${response.status}).`, 'DOWNLOAD_REJECTED');
    // Ogni livello del modello ha il suo totale: l'avanzamento è la somma, così la barra non torna indietro.
    const layers = new Map();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.error) throw downloadError(String(event.error).slice(0, 200), 'DOWNLOAD_FAILED');
        if (event.status === 'success') finished = true;
        if (event.digest && Number(event.total) > 0) layers.set(event.digest, { total: Number(event.total), completed: Number(event.completed) || 0 });
        let total = 0, completed = 0;
        for (const layer of layers.values()) { total += layer.total; completed += Math.min(layer.completed, layer.total); }
        if (total > 0) state = { ...state, totalBytes: total, completedBytes: completed, percent: Math.floor(completed / total * 100) };
      }
    }
    if (!finished) throw downloadError('Download interrotto prima della fine.', 'DOWNLOAD_FAILED');
  }

  function stopChild() {
    const running = child;
    child = null;
    if (running) { try { terminate(running); } catch { /* già chiuso */ } }
  }

  async function run(entry, signal) {
    try {
      // Stesso gate del motore live: firma, versione, vulnerabilità ed eccezioni.
      await securityCheck(executable, { usage: 'distribution', host: '127.0.0.1', signal });
      if (await portBusy()) throw downloadError('La porta di download è occupata da un altro motore: riprova più tardi.', 'DOWNLOAD_BUSY');
      fs.mkdirSync(library, { recursive: true });
      child = spawnImpl(executable, ['serve'], {
        windowsHide: true, detached: false, stdio: 'ignore',
        env: {
          ...sanitizedRuntimeEnvironment(),
          OLLAMA_HOST: `127.0.0.1:${port}`,
          OLLAMA_MODELS: library,
          OLLAMA_NO_CLOUD: '1',
          OLLAMA_NOPRUNE: '1',
          OLLAMA_KEEP_ALIVE: '0'
        }
      });
      child.once?.('error', (error) => logger?.warn?.('Motore di download non avviato.', { code: error?.code }));
      await waitReady(signal);
      await pull(entry.id, signal);
      state = { ...state, state: 'done', percent: 100, finishedAt: now() };
      logger?.info?.('Modello scaricato da Control.', { model: entry.id });
      try { onDownloaded(entry.id); } catch { /* il registro d'uso non blocca l'esito */ }
      notify('model-downloaded', `${entry.name} scaricato: pronto da usare.`);
    } catch (error) {
      const cancelled = signal.aborted || error?.code === 'DOWNLOAD_CANCELLED' || error?.name === 'AbortError';
      state = { ...state, state: cancelled ? 'cancelled' : 'error', finishedAt: now(), error: cancelled ? '' : String(error?.message || 'Download non riuscito.').slice(0, 200), code: cancelled ? 'DOWNLOAD_CANCELLED' : (error?.code || 'DOWNLOAD_FAILED') };
      if (!cancelled) logger?.warn?.('Download del modello non riuscito.', { model: entry.id, code: error?.code });
    } finally {
      stopChild();
      if (controller?.signal === signal) controller = null;
    }
  }

  // #endregion

  // #region Comandi

  /** Avvia il download di un modello del catalogo; l'avanzamento si legge con status(). */
  function start(model) {
    if (controller) throw downloadError('C\'è già un download in corso.', 'DOWNLOAD_IN_PROGRESS');
    const id = canonicalModelId(model);
    const entry = available().find((item) => canonicalModelId(item.id) === id);
    if (!entry) throw downloadError('Modello non disponibile per il download.', 'MODEL_NOT_OFFERED');
    let free = Infinity;
    try { free = freeBytes(fs.existsSync(library) ? library : path.dirname(library)); } catch { /* spazio ignoto: decide Ollama */ }
    if (Number(entry.bytes) > 0 && free < Number(entry.bytes) + DISK_MARGIN_BYTES) {
      throw downloadError('Spazio insufficiente sul disco dei modelli.', 'DISK_LOW');
    }
    controller = new AbortController();
    state = { state: 'running', model: entry.id, name: entry.name, percent: 0, completedBytes: 0, totalBytes: Number(entry.bytes) || 0, startedAt: now() };
    void run(entry, controller.signal);
    return status();
  }

  function cancel() {
    if (!controller) return false;
    controller.abort();
    stopChild();
    return true;
  }

  // #endregion

  return { available, status, start, cancel, stop: cancel };
}

module.exports = { createModelDownloader, DOWNLOAD_PORT, DISK_MARGIN_BYTES };
