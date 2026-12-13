/**
 * @module agents/syntax-check
 * @description Verifica automatica dopo le scritture dell'agente (come il controllo degli errori negli editor con agente):
 * analizza la sintassi di JSON, JavaScript e TypeScript senza eseguire nulla. JSON nel processo; JS/TS in un worker
 * isolato con memoria e tempo limitati, che compila il sorgente (script o modulo ES) ma non lo collega né lo valuta.
 * Indica anche lo script npm di test più vicino, che l'agente può proporre con il consenso dell'utente.
 */
const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Limiti e linguaggi

const MAX_FILES = 20;
const MAX_BYTES = 500_000;
const WORKER_TIMEOUT_MS = 4_000;
const MAX_ERRORS = 6;
const KINDS = Object.freeze({
  '.json': 'json',
  '.js': 'auto', '.cjs': 'script', '.mjs': 'module',
  '.ts': 'ts-auto', '.cts': 'ts-script', '.mts': 'ts-module'
});
// Script di test preferiti, nell'ordine: lo stesso formato accettato da run_command (npm run <nome>).
const TEST_SCRIPTS = Object.freeze(['test', 'check', 'typecheck', 'lint', 'build']);

// #endregion

// #region 02 — Worker di analisi (nessuna esecuzione: solo compilazione)

/**
 * Corpo del worker (serializzato con toString, quindi senza riferimenti esterni): compileFunction e SourceTextModule
 * analizzano il sorgente senza collegarlo né eseguirlo. `.js`/`.ts` valgono se sono validi come CommonJS o come modulo.
 */
function workerMain() {
  const vm = require('node:vm');
  const { parentPort, workerData } = require('node:worker_threads');
  let strip = null;
  try { strip = require('node:module').stripTypeScriptTypes || null; } catch { strip = null; }
  const PARAMS = ['exports', 'require', 'module', '__filename', '__dirname'];
  // V8 mette «nome:riga» in testa allo stack (anche «:riga» senza nome per TypeScript).
  const lineOf = (error) => {
    const first = String((error && error.stack) || '').split('\n')[0];
    const match = first.match(/:(\d+)\s*$/);
    return match ? Number(match[1]) : 0;
  };
  const messageOf = (error) => String((error && error.message) || error).split('\n')[0].slice(0, 240);
  const fail = (error) => ({ ok: false, line: lineOf(error), message: messageOf(error) });
  const asScript = (source, name) => {
    try { vm.compileFunction(source, PARAMS, { filename: name }); return { ok: true }; } catch (error) { return fail(error); }
  };
  // SourceTextModule non indica la riga: la si ritrova compilando (mai eseguendo) una copia con import/export
  // neutralizzati dentro una funzione async; vale solo se l'errore trovato è lo stesso.
  const locate = (source, name, message) => {
    const body = source.split('\n').map((line) => line
      .replace(/^(\s*)import\s+(?!\()[^;]*?from\s*(['"]).*?\2\s*;?/, '$1')
      .replace(/^(\s*)import\s*(['"]).*?\2\s*;?/, '$1')
      .replace(/^(\s*)export\s+default\s+/, '$1void ')
      .replace(/^(\s*)export\s*\{[^}]*\}(?:\s*from\s*(['"]).*?\2)?\s*;?/, '$1')
      .replace(/^(\s*)export\s+\*.*$/, '$1')
      .replace(/^(\s*)export\s+/, '$1')
      .replace(/\bimport\.meta\b/g, '({})')).join('\n');
    try { new vm.Script(`(async function () {\n${body}\n})`, { filename: name, lineOffset: -1 }); return 0; } catch (error) {
      return messageOf(error) === message ? lineOf(error) : 0;
    }
  };
  const asModule = (source, name) => {
    if (typeof vm.SourceTextModule !== 'function') return { ok: true, skipped: true };
    try { new vm.SourceTextModule(source, { identifier: name }); return { ok: true }; } catch (error) {
      const result = fail(error);
      return { ...result, line: result.line || locate(source, name, result.message) };
    }
  };
  const looksModule = (source) => /^\s*(?:import\s*[\w{*'"]|export\s)/m.test(source);
  const check = ({ name, kind, source }) => {
    let code = source.replace(/^#!.*/, '');
    let base = kind;
    if (kind.startsWith('ts-')) {
      if (!strip) return { name, ok: true, skipped: true };
      try { code = strip(code, { mode: 'transform' }); } catch (error) { return { name, ...fail(error) }; }
      base = kind.slice(3);
    }
    if (base === 'script') return { name, ...asScript(code, name) };
    if (base === 'module') return { name, ...asModule(code, name) };
    const script = asScript(code, name);
    if (script.ok) return { name, ...script };
    const module = asModule(code, name);
    if (module.ok && !module.skipped) return { name, ok: true };
    return { name, ...(looksModule(code) && !module.skipped ? module : script) };
  };
  parentPort.postMessage(workerData.map(check));
}
const WORKER_SOURCE = `(${workerMain.toString()})();`;

function runWorker(items, { timeoutMs = WORKER_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let worker;
    try {
      const { Worker } = require('node:worker_threads');
      worker = new Worker(WORKER_SOURCE, {
        eval: true, workerData: items, env: {}, stdout: true, stderr: true,
        execArgv: ['--experimental-vm-modules', '--no-warnings'],
        resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, codeRangeSizeMb: 16 }
      });
    } catch { resolve(null); return; }
    let settled = false;
    const finish = (value) => { if (settled) return; settled = true; clearTimeout(timer); void worker.terminate().catch(() => {}); resolve(value); };
    const timer = setTimeout(() => finish(null), timeoutMs);
    worker.once('message', (value) => finish(Array.isArray(value) ? value : null));
    worker.once('error', () => finish(null));
    worker.once('exit', () => finish(null));
  });
}

// #endregion

// #region 03 — Verifica dei file scritti

function jsonCheck(source) {
  try { JSON.parse(source.replace(/^﻿/, '')); return { ok: true }; } catch (error) {
    const message = String(error?.message || error);
    const line = Number(message.match(/line (\d+)/)?.[1]) || 0;
    return { ok: false, line, message: message.split('\n')[0].slice(0, 240) };
  }
}

/**
 * Verifica la sintassi dei file appena scritti.
 * @param {Array<{ path: string, content: string }>} files percorso relativo (mostrato) e contenuto scritto
 * @returns {Promise<{ status: 'passed'|'failed'|'skipped', checked: number, errors: Array<{ file: string, line: number, message: string }> }>}
 */
async function checkSyntax(files, options = {}) {
  const errors = [];
  let checked = 0;
  const queue = [];
  for (const file of (Array.isArray(files) ? files : []).slice(0, MAX_FILES)) {
    const name = String(file?.path || '').replaceAll('\\', '/');
    const kind = KINDS[path.extname(name).toLowerCase()];
    const source = typeof file?.content === 'string' ? file.content : '';
    if (!kind || !name || Buffer.byteLength(source) > MAX_BYTES) continue;
    if (kind === 'json') {
      checked += 1;
      const result = jsonCheck(source);
      if (!result.ok) errors.push({ file: name, line: result.line, message: result.message });
    } else queue.push({ name, kind, source });
  }
  if (queue.length) {
    const results = await runWorker(queue, options);
    for (const result of results || []) {
      if (result?.skipped) continue;
      checked += 1;
      if (result && result.ok === false) errors.push({ file: String(result.name), line: Number(result.line) || 0, message: String(result.message || 'Errore di sintassi.') });
    }
  }
  const status = errors.length ? 'failed' : checked ? 'passed' : 'skipped';
  return { status, checked, errors: errors.slice(0, MAX_ERRORS) };
}

/**
 * Script npm di verifica più vicino ai file scritti, cercato risalendo fino alla radice dello spazio di lavoro.
 * @returns {{ script: string, cwd: string } | null} `cwd` relativo alla radice ('.' per la radice)
 */
function findTestScript(paths, root) {
  if (!root) return null;
  const workspace = path.resolve(root);
  for (const target of Array.isArray(paths) ? paths : []) {
    let directory = path.dirname(path.resolve(target));
    for (let depth = 0; depth < 32; depth += 1) {
      const relative = path.relative(workspace, directory);
      if (relative.startsWith('..') || path.isAbsolute(relative)) break;
      try {
        const scripts = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'))?.scripts || {};
        const script = TEST_SCRIPTS.find((name) => typeof scripts[name] === 'string' && !/no test specified/i.test(scripts[name]));
        if (script) return { script, cwd: relative.replaceAll('\\', '/') || '.' };
      } catch { /* nessun package.json leggibile qui: si risale */ }
      if (!relative) break;
      directory = path.dirname(directory);
    }
  }
  return null;
}

/**
 * Frase sull'esito, solo fatti: i risultati degli strumenti sono dati non fidati per il modello, quindi cosa fare
 * (correggere, proporre i test) lo dicono la guida di sistema e il ciclo agentico, non questo testo.
 */
function checkNote(check, test) {
  if (!check) return '';
  if (check.status === 'failed') {
    const first = check.errors[0];
    const where = `${first.file}${first.line ? ` riga ${first.line}` : ''}`;
    const more = check.errors.length > 1 ? ` (e altri ${check.errors.length - 1})` : '';
    return ` Verifica automatica: errore di sintassi in ${where}: ${first.message}${more}. Il file è stato scritto con l’errore.`;
  }
  const parts = [];
  if (check.status === 'passed') parts.push(` Verifica automatica: sintassi corretta in ${check.checked} file.`);
  if (test) parts.push(` Script di test del progetto: npm run ${test.script}${test.cwd !== '.' ? ` (cartella ${test.cwd})` : ''}.`);
  return parts.join('');
}

// #endregion

module.exports = { checkSyntax, checkNote, findTestScript };
