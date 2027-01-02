/**
 * @module application/update-check
 * @description Controllo dopo un aggiornamento: al primo avvio con codice nuovo il server prova da solo le parti che si
 * usano ogni giorno. Se tutto risponde tace; avvisa solo se qualcosa manca anche dopo due nuove prove. Non accende l'AI.
 */
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Prove sul codice in uso

const SCHEMA = 1;
const FIRST_MS = 45_000;
const RETRY_MS = 60_000;
const ATTEMPTS = 3;
const CHECK_MS = 20_000;

/** Impronta del codice in uso: nomi, misure e date dei file. Cambia a ogni aggiornamento, non a ogni avvio. */
function codeFingerprint(root, folders = ['src', 'web-dist', 'package.json']) {
  const hash = crypto.createHash('sha256');
  const visit = (relative) => {
    const file = path.join(root, relative), stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const name of fs.readdirSync(file).sort()) visit(path.join(relative, name));
    else hash.update(`${relative}|${stat.size}|${Math.trunc(stat.mtimeMs)}\n`);
  };
  for (const folder of folders) visit(folder);
  return hash.digest('hex').slice(0, 24);
}

/** La pagina dell'app risponde e carica davvero il suo programma: un indice senza file mostrerebbe una pagina vuota. */
async function pageWorks(origin, fetchImpl = fetch) {
  const ask = (url) => fetchImpl(url, { signal: AbortSignal.timeout(CHECK_MS), redirect: 'follow' });
  const page = await ask(new URL('/', origin));
  const script = page.ok && /<script[^>]+src="([^"]+)"/.exec(await page.text());
  if (!script) return false;
  const program = await ask(new URL(script[1], origin));
  await program.body?.cancel?.();
  return program.ok && /javascript/.test(program.headers.get('content-type') || '');
}

/** Qualcuno ha fatto l'accesso a Windows: prima di allora app e audio non possono rispondere, e non è un guasto. */
function windowsSessionOpen(run = execFile) {
  return new Promise((resolve) => run('tasklist.exe', ['/FI', 'IMAGENAME eq explorer.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10_000 }, (error, output) => resolve(error ? null : /explorer\.exe/i.test(output))));
}

// #endregion

// #region 02 — Controllo, nuove prove e avviso

/**
 * @param {object} options
 * @param {string} options.statePath
 * @param {() => string} options.fingerprint
 * @param {Record<string, () => Promise<boolean>|boolean>} options.checks Nome leggibile e prova.
 * @param {() => void} options.notify Chiamata solo se qualcosa non va.
 */
function createUpdateCheck({ statePath, fingerprint, checks, notify = () => {}, logger = console, now = Date.now, setTimer = setTimeout }) {
  let state = load(), timer = null, stopped = false;

  function load() {
    try {
      const value = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (value?.schema === SCHEMA) return { schema: SCHEMA, code: String(value.code || ''), at: Number(value.at) || 0, failed: (Array.isArray(value.failed) ? value.failed : []).filter((name) => Object.hasOwn(checks, name)) };
    } catch { /* prima volta o file illeggibile */ }
    return { schema: SCHEMA, code: '', at: 0, failed: [] };
  }

  function save() {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(`${statePath}.tmp`, `${JSON.stringify(state)}\n`);
    fs.renameSync(`${statePath}.tmp`, statePath);
  }

  /** Una prova che non finisce vale come non riuscita. */
  async function passes(name) {
    let limit;
    try {
      return await Promise.race([Promise.resolve().then(checks[name]), new Promise((resolve) => { limit = setTimeout(() => resolve(false), CHECK_MS); })]) === true;
    } catch { return false; }
    finally { clearTimeout(limit); }
  }

  async function run(code, names, attempt) {
    if (stopped) return null;
    const results = await Promise.all(names.map(passes)), failed = names.filter((_, index) => !results[index]);
    if (stopped) return null;
    if (failed.length && attempt < ATTEMPTS) {
      timer = setTimer(() => void run(code, failed, attempt + 1), RETRY_MS);
      timer?.unref?.();
      return null;
    }
    state = { schema: SCHEMA, code, at: now(), failed };
    save();
    if (failed.length) { logger.warn?.('Dopo l’aggiornamento qualcosa non risponde.', { failed }); notify(); }
    else logger.info?.('Aggiornamento controllato: tutto risponde.');
    return failed;
  }

  return {
    start() {
      let code;
      try { code = fingerprint(); } catch { return false; }
      // Un guasto trovato resta segnato finché una prova non lo smentisce: si riprova anche a un semplice riavvio.
      if (code === state.code && !state.failed.length) return false;
      timer = setTimer(() => void run(code, Object.keys(checks), 1), FIRST_MS);
      timer?.unref?.();
      return true;
    },
    stop() { stopped = true; clearTimeout(timer); },
    /** Ciò che non va adesso; null quando non c'è nulla da dire. */
    trouble() { return state.failed.length ? { at: state.at, failed: [...state.failed] } : null; }
  };
}

// #endregion

module.exports = { createUpdateCheck, codeFingerprint, pageWorks, windowsSessionOpen };
