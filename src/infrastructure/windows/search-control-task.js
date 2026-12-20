/**
 * @module infrastructure/windows/search-control-task
 * @description Accende e spegne la ricerca locale (Docker Desktop + SearXNG) su richiesta di Control.
 * Il server gira come attività S4U fuori dalla sessione utente, dove Docker Desktop non può aprirsi: le due
 * attività di Windows (installate da scripts/manage-search-control-task.ps1) girano nella sessione interattiva,
 * nascoste e senza privilegi elevati. Nessun avvio automatico: partono solo con questo comando.
 */
'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const SEARCH_TASKS = Object.freeze({ start: 'NexusNXS Search Start', stop: 'NexusNXS Search Stop' });

async function runSearchControlTask(action, { env = process.env, platform = process.platform, execute = execFileAsync } = {}) {
  const taskName = SEARCH_TASKS[action];
  if (!taskName) throw Object.assign(new Error('Comando della ricerca locale non consentito.'), { code: 'SEARCH_ACTION_NOT_ALLOWED' });
  if (platform !== 'win32') throw Object.assign(new Error('Ricerca locale controllabile solo su Windows.'), { code: 'SEARCH_CONTROL_UNSUPPORTED' });
  const taskScheduler = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'schtasks.exe');
  try {
    await execute(taskScheduler, ['/Run', '/TN', taskName], { windowsHide: true, timeout: 5_000, encoding: 'utf8', maxBuffer: 64 * 1024 });
  } catch (error) {
    throw Object.assign(new Error('Comando della ricerca locale non installato sul PC.'), { code: 'SEARCH_CONTROL_NOT_INSTALLED', cause: error });
  }
  return { action, taskName };
}

module.exports = { SEARCH_TASKS, runSearchControlTask };
