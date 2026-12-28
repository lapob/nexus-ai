/**
 * @module tests/desktop-application-catalog
 * @description Verifica il telecomando applicativo allowlist-only e privo di dettagli locali.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { APPLICATION_IDS, normalizeDesktopPresenceStatus } = require('../src/remote/desktop-presence-contract');
const { programKey } = require('../src/infrastructure/windows/program-key');
const {
  DESKTOP_APPLICATIONS,
  closeDesktopApplication,
  closeSupremoPrivileged,
  desktopApplicationStatus,
  openDesktopApplication,
  openSupremoPrivileged,
  foregroundDesktopApplication,
  parseVisibleProcessNames,
  parseTaskList,
  launchPlan,
  resolveExecutable
} = require('../src/infrastructure/windows/desktop-application-catalog');

test('rileva la finestra in primo piano soltanto se appartiene al catalogo statico', async () => {
  const env = { WINDIR: 'C:\\Windows' };
  const brave = await foregroundDesktopApplication({
    platform: 'win32', env,
    execute: async () => ({ stdout: '{"process":"brave"}' })
  });
  assert.deepEqual(brave, { id: 'brave', label: 'Brave' });
  const explorer = await foregroundDesktopApplication({
    platform: 'win32', env,
    execute: async () => ({ stdout: '{"process":"explorer"}' })
  });
  assert.equal(explorer, null);
});

test('interpreta tasklist senza esporre righe o percorsi al client', async () => {
  const source = '"brave.exe","100","Console","1","20.000 K"\r\n"WindowsTerminal.exe","200","Console","1","30.000 K"\r\n"Supremo.exe","300","Console","1","15.000 K"';
  assert.deepEqual([...parseTaskList(source)], ['brave.exe', 'windowsterminal.exe', 'supremo.exe']);
  const applications = await desktopApplicationStatus({
    platform: 'win32',
    listProcesses: async () => ({ stdout: source }),
    env: { LOCALAPPDATA: 'C:\\Profile', ProgramFiles: 'C:\\Programs', 'ProgramFiles(x86)': 'C:\\Programs x86', WINDIR: 'C:\\Windows' },
    exists: () => true,
    listVisibleWindows: async () => new Set(['brave.exe', 'windowsterminal.exe', 'supremo.exe']),
    supremoWindow: async () => ({ found: true, visible: true }),
    supremoPrivilege: async () => false
  });
  assert.equal(applications.find((entry) => entry.id === 'brave').open, true);
  assert.equal(applications.find((entry) => entry.id === 'terminal').open, true);
  assert.equal(applications.find((entry) => entry.id === 'supremo').open, true);
  assert.equal(applications.find((entry) => entry.id === 'supremo').adminReady, false);
  assert.equal(JSON.stringify(applications).includes('C:\\'), false);
});

test('risolve soltanto candidati statici e avvia senza shell', async () => {
  const launched = [];
  const env = { LOCALAPPDATA: 'C:\\Profile', ProgramFiles: 'C:\\Programs', WINDIR: 'C:\\Windows' };
  assert.equal(resolveExecutable('notepad', { env, exists: () => true }), 'C:\\Profile\\Microsoft\\WindowsApps\\notepad.exe');
  await openDesktopApplication('notepad', {
    platform: 'win32', env, exists: () => true, topWindows: async () => '{"found":false}',
    spawnProcess: (file, args, options) => {
      launched.push({ file, args, options });
      return { once: (name, done) => { if (name === 'spawn') queueMicrotask(done); }, unref() {} };
    }
  });
  assert.equal(launched[0].file, 'C:\\Profile\\Microsoft\\WindowsApps\\notepad.exe');
  assert.deepEqual(launched[0].args, []);
  assert.equal(launched[0].options.windowsHide, false);
  await assert.rejects(openDesktopApplication('arbitrary', { platform: 'win32' }), { code: 'DESKTOP_APP_NOT_ALLOWED' });
});

test('Brave distingue i processi residenti da una finestra davvero visibile', async () => {
  assert.deepEqual([...parseVisibleProcessNames('["brave","Notepad"]')], ['brave.exe', 'notepad.exe']);
  const env = { LOCALAPPDATA: 'C:\\Profile', ProgramFiles: 'C:\\Programs', WINDIR: 'C:\\Windows' };
  const applications = await desktopApplicationStatus({
    platform: 'win32', env, exists: () => true,
    listProcesses: async () => ({ stdout: '"brave.exe","100","Console","1","20.000 K"' }),
    listVisibleWindows: async () => new Set(),
    supremoWindow: async () => ({ found: false, visible: false })
  });
  assert.equal(applications.find((entry) => entry.id === 'brave').open, false);
  const launched = [];
  await openDesktopApplication('brave', {
    platform: 'win32', env, exists: () => true, topWindows: async () => '{"found":false}',
    spawnProcess: (file, args, options) => {
      launched.push({ file, args, options });
      return { once: (name, done) => { if (name === 'spawn') queueMicrotask(done); }, unref() {} };
    }
  });
  assert.deepEqual(launched[0].args, ['--new-window']);
  assert.equal(launched[0].options.windowsHide, false);
});

test('Supremo usa il client installato e non arresta helper o servizio', async () => {
  const launched = [];
  const env = { LOCALAPPDATA: 'C:\\Profile', ProgramFiles: 'C:\\Programs', 'ProgramFiles(x86)': 'C:\\Programs x86' };
  await openDesktopApplication('supremo', {
    platform: 'win32', env, exists: (candidate) => candidate === 'C:\\Programs x86\\Supremo\\Supremo.exe',
    supremoWindow: async () => ({ found: false, visible: false }),
    supremoOpen: async () => { throw Object.assign(new Error('not installed'), { code: 'DESKTOP_APP_ELEVATION_REQUIRED' }); },
    spawnProcess: (file, args, options) => {
      launched.push({ file, args, options });
      return { once: (name, done) => { if (name === 'spawn') queueMicrotask(done); }, unref() {} };
    }
  });
  assert.equal(launched[0].file, 'C:\\Programs x86\\Supremo\\Supremo.exe');
  const calls = [];
  await closeDesktopApplication('supremo', {
    platform: 'win32',
    listProcesses: async () => ({ stdout: '"Supremo.exe","300","Console","1","15.000 K"' }),
    supremoClose: async () => { calls.push(['broker', ['close']]); },
    terminateProcess: async (file, args) => calls.push([file, args])
  });
  assert.deepEqual(calls, [['broker', ['close']]]);
  assert.equal(JSON.stringify(calls).includes('SupremoService'), false);
  assert.equal(JSON.stringify(calls).includes('SupremoHelper'), false);
});

test('Supremo si chiude al secondo tocco anche senza finestra visibile (area di notifica)', async () => {
  let running = true;
  const listProcesses = async (file, args) => {
    assert.equal(file, 'tasklist.exe');
    assert.deepEqual(args.slice(0, 2), ['/FI', 'IMAGENAME eq Supremo.exe']);
    return { stdout: running ? '"Supremo.exe","300","Console","1","15.000 K"' : 'INFO: No tasks are running which match the specified criteria.' };
  };
  const brokerCalls = [];
  const result = await closeDesktopApplication('supremo', {
    platform: 'win32', listProcesses,
    supremoClose: (options) => closeSupremoPrivileged({ ...options, wait: async () => {},
      execute: async (file, args) => { brokerCalls.push(args); running = false; } })
  });
  assert.deepEqual(result, { id: 'supremo', closed: true, alreadyClosed: false });
  assert.deepEqual(brokerCalls, [['/Run', '/TN', 'NexusNXS Close Supremo']]);

  // Già chiuso: nessun broker, nessun taskkill.
  const idle = await closeDesktopApplication('supremo', { platform: 'win32', listProcesses,
    supremoClose: async () => { throw new Error('non deve chiudere'); }, terminateProcess: async () => { throw new Error('non deve chiudere'); } });
  assert.equal(idle.alreadyClosed, true);
});

test('Supremo senza broker elevato: chiusura confinata a Supremo.exe, ordinata e poi forzata', async () => {
  const calls = [];
  await closeDesktopApplication('supremo', {
    platform: 'win32',
    listProcesses: async () => ({ stdout: '"Supremo.exe","300","Console","1","15.000 K"' }),
    supremoClose: async () => { throw Object.assign(new Error('task missing'), { code: 'DESKTOP_APP_ELEVATION_REQUIRED' }); },
    terminateProcess: async (file, args) => { calls.push([file, args]); if (!args.includes('/F')) throw new Error('refused'); }
  });
  assert.deepEqual(calls, [['taskkill.exe', ['/IM', 'Supremo.exe', '/T']], ['taskkill.exe', ['/IM', 'Supremo.exe', '/T', '/F']]]);
});

test('una chiusura non confermata dal processo resta un errore esplicito', async () => {
  await assert.rejects(closeSupremoPrivileged({ execute: async () => {}, isRunning: async () => true, wait: async () => {} }), { code: 'DESKTOP_APP_CLOSE_UNCONFIRMED' });
});

test('Supremo usa il broker elevato statico e non accetta un falso stato visibile', async () => {
  const launched = [];
  const result = await openDesktopApplication('supremo', {
    platform: 'win32',
    env: { WINDIR: 'C:\\Windows', 'ProgramFiles(x86)': 'C:\\Programs x86' },
    exists: () => true,
    supremoWindow: async () => ({ found: true, visible: false }),
    supremoOpen: async () => { launched.push('broker'); },
    spawnProcess: () => { throw new Error('non deve usare il fallback'); }
  });
  assert.deepEqual(launched, ['broker']);
  assert.equal(result.elevated, true);

  const calls = [];
  await openSupremoPrivileged({
    env: { WINDIR: 'C:\\Windows' },
    execute: async (file, args, options) => calls.push({ file, args, options })
  });
  assert.deepEqual(calls[0].args, ['/Run', '/TN', 'NexusNXS Open Supremo']);
  assert.equal(calls[0].options.windowsHide, true);
});

test('chiude solo processi statici del catalogo senza shell', async () => {
  const calls = [];
  await closeDesktopApplication('notepad', {
    platform: 'win32',
    terminateProcess: async (file, args, options) => calls.push({ file, args, options })
  });
  assert.deepEqual(calls.map((entry) => [entry.file, entry.args]), [
    ['taskkill.exe', ['/IM', 'notepad.exe', '/T']]
  ]);
  assert.equal(calls.every((entry) => entry.options.windowsHide), true);
  await assert.rejects(closeDesktopApplication('arbitrary', { platform: 'win32' }), { code: 'DESKTOP_APP_NOT_ALLOWED' });
});

test('usa /F soltanto come fallback approvato quando la chiusura ordinata viene rifiutata', async () => {
  const calls = [];
  await closeDesktopApplication('brave', {
    platform: 'win32',
    wait: async () => {},
    listProcesses: async () => ({ stdout: '"brave.exe","10","Console","1","9.000 K"' }),
    terminateProcess: async (file, args) => {
      calls.push([file, args]);
      if (!args.includes('/F')) {
        const error = new Error('force required');
        error.stderr = 'This process can only be terminated forcefully';
        throw error;
      }
    }
  });
  assert.deepEqual(calls, [
    ['taskkill.exe', ['/IM', 'brave.exe', '/T']],
    ['taskkill.exe', ['/IM', 'brave.exe', '/T', '/F']]
  ]);
});

test('un errore di taskkill su un programma già chiuso non è un comando fallito', async () => {
  const calls = [];
  const result = await closeDesktopApplication('notepad', {
    platform: 'win32',
    wait: async () => {},
    listProcesses: async () => ({ stdout: 'INFO: No tasks are running which match the specified criteria.' }),
    terminateProcess: async (file, args) => {
      calls.push(args);
      throw Object.assign(new Error('Command failed'), { stderr: 'ERROR: The process with PID 19368 (child process of PID 7) could not be terminated.' });
    }
  });
  assert.equal(result.closed, true);
  assert.deepEqual(calls, [['/IM', 'notepad.exe', '/T']], 'niente /F su un programma che si sta già chiudendo da solo');
});

test('i broker elevati sono confinati al solo eseguibile Supremo firmato', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'manage-supremo-control-task.ps1'), 'utf8');
  assert.match(script, /NexusNXS Open Supremo/);
  assert.match(script, /NexusNXS Close Supremo/);
  assert.match(script, /Get-AuthenticodeSignature/);
  assert.match(script, /Nanosystems S\\\.r\\\.l\\\./);
  assert.match(script, /ProgramFiles/);
  assert.match(script, /taskkill\.exe/);
  assert.match(script, /\/IM Supremo\.exe \/T \/F/);
  assert.match(script, /RunLevel Highest/);
  assert.doesNotMatch(script, /Invoke-Expression|Start-Process|\$args|CommandLine/);
});


test('console del server: aperta solo dal PID scritto da lei, apertura in primo piano, chiusura confinata a quel PID', async () => {
  const env = { NEXUS_SHARED_DATA_ROOT: 'C:\\Data', ProgramFiles: 'C:\\Programs', WINDIR: 'C:\\Windows' };
  const pidFile = 'C:\\Data\\runtime\\server-console.pid';
  const status = async (taskList, pid = '4242') => (await desktopApplicationStatus({
    platform: 'win32', env, exists: () => true,
    listProcesses: async () => ({ stdout: taskList }),
    listVisibleWindows: async () => new Set(),
    supremoWindow: async () => ({ found: false, visible: false }),
    supremoPrivilege: async () => false,
    readFile: (file) => { assert.equal(file, pidFile); return pid; }
  })).find((entry) => entry.id === 'server-console');
  const open = await status('"pwsh.exe","4242","Console","1","90.000 K"');
  assert.equal(open.open, true);
  assert.equal(open.available, true);
  assert.equal(open.canClose, true);
  // PID riciclato da un altro processo o file assente: chiusa.
  assert.equal((await status('"notepad.exe","4242","Console","1","9.000 K"')).open, false);
  assert.equal((await status('"pwsh.exe","4242","Console","1","90.000 K"', '')).open, false);

  // Apertura: finestra dedicata in Windows Terminal, lanciata direttamente (niente opener staccato e invisibile),
  // senza le variabili del task portatile.
  const launched = [];
  const spawnProcess = (file, args, options) => {
    launched.push({ file, args, options });
    return { once: (name, done) => { if (name === 'spawn') queueMicrotask(done); }, unref() {} };
  };
  const terminalEnv = { ...env, LOCALAPPDATA: 'C:\\Local', NEXUS_DESKTOP_BRIDGE_ONLY: '1', NEXUS_WINDOWS_NONINTERACTIVE: '0' };
  await openDesktopApplication('server-console', {
    platform: 'win32', env: terminalEnv, exists: () => true, spawnProcess, consoleProcess: async () => 0
  });
  assert.equal(launched[0].file, 'C:\\Local\\Microsoft\\WindowsApps\\wt.exe');
  assert.match(launched[0].args.join(' '), /--title NexusNXS Server Console .*C:\\Programs\\PowerShell\\7\\pwsh\.exe .*-File \S+server-console\.ps1 -Color$/);
  assert.equal(launched[0].options.detached, true);
  assert.equal(launched[0].options.windowsHide, false);
  assert.equal(launched[0].options.env.NEXUS_DESKTOP_BRIDGE_ONLY, undefined);
  assert.equal(launched[0].options.env.NEXUS_WINDOWS_NONINTERACTIVE, undefined);
  // Senza Windows Terminal: PowerShell 7 in una console nuova e visibile tramite cmd /c start.
  await openDesktopApplication('server-console', {
    platform: 'win32', env: terminalEnv, exists: (file) => !file.endsWith('wt.exe'), spawnProcess, consoleProcess: async () => 0
  });
  assert.equal(launched[1].file, 'C:\\Windows\\System32\\cmd.exe');
  assert.match(launched[1].args.at(-1), /^"start "NexusNXS Server Console" "C:\\Programs\\PowerShell\\7\\pwsh\.exe" .*server-console\.ps1 -Color"$/);
  assert.equal(launched[1].options.windowsVerbatimArguments, true);
  // Già aperta: nessuna seconda istanza, la finestra torna in primo piano.
  const focus = [];
  const focused = await openDesktopApplication('server-console', {
    platform: 'win32', env: terminalEnv, exists: () => true, spawnProcess,
    consoleProcess: async () => 4242, topWindows: async (action) => { focus.push(action); return '{"found":true}'; }
  });
  assert.equal(focused.focused, true);
  assert.deepEqual(focus, ['focus-console']);
  assert.equal(launched.length, 2);

  // Chiusura: prima la finestra (WM_CLOSE), il PID forzato solo se la console non esce.
  const windows = [];
  const calls = [];
  let alive = true;
  const closed = await closeDesktopApplication('server-console', {
    platform: 'win32', env, wait: async () => {},
    consoleProcess: async () => alive ? 4242 : 0,
    topWindows: async (action) => { windows.push(action); alive = false; return '{"closed":1}'; },
    terminateProcess: async (file, args) => calls.push([file, args])
  });
  assert.equal(closed.closed, true);
  assert.deepEqual(windows, ['close-console']);
  assert.deepEqual(calls, []);
  const forced = await closeDesktopApplication('server-console', {
    platform: 'win32', env, wait: async () => {},
    consoleProcess: async () => 4242,
    topWindows: async () => '{"closed":0}',
    terminateProcess: async (file, args) => calls.push([file, args])
  });
  assert.equal(forced.closed, true);
  assert.deepEqual(calls, [['taskkill.exe', ['/PID', '4242', '/T', '/F']]]);
  const refused = await closeDesktopApplication('server-console', {
    platform: 'win32', env, readFile: () => '4242',
    listProcesses: async (file, args) => { assert.deepEqual(args.slice(0, 2), ['/FI', 'PID eq 4242']); return { stdout: '"electron.exe","4242","Console","1","90.000 K"' }; },
    topWindows: async () => '{"closed":0}',
    terminateProcess: async () => { throw new Error('non deve terminare un processo non console'); }
  });
  assert.equal(refused.alreadyClosed, true);
});

test('Terminale: alias WindowsApps riconosciuto, fallback console visibile, chiusura che risparmia la console del server', async () => {
  const env = { LOCALAPPDATA: 'C:\\Local', ProgramFiles: 'C:\\Programs', WINDIR: 'C:\\Windows' };
  // L'alias wt.exe è un reparse point: deve contare come installato.
  assert.equal(resolveExecutable('terminal', { env, exists: () => true }), 'C:\\Local\\Microsoft\\WindowsApps\\wt.exe');
  const plan = launchPlan('terminal', 'C:\\Programs\\PowerShell\\7\\pwsh.exe', env);
  assert.equal(plan.file, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(plan.args.slice(0, 3), ['/d', '/s', '/c']);
  assert.equal(plan.args[3], '"start "Terminale" "C:\\Programs\\PowerShell\\7\\pwsh.exe""');
  assert.deepEqual(launchPlan('terminal', 'C:\\Local\\Microsoft\\WindowsApps\\wt.exe', env).args, []);

  const windows = [];
  const closed = await closeDesktopApplication('terminal', {
    platform: 'win32', env, consoleProcess: async () => 4242,
    topWindows: async (action) => { windows.push(action); return '{"closed":2}'; },
    terminateProcess: async () => { throw new Error('con la console aperta non si termina Windows Terminal'); }
  });
  assert.deepEqual(windows, ['close-terminal']);
  assert.equal(closed.closed, true);
  const kills = [];
  await closeDesktopApplication('terminal', {
    platform: 'win32', env, consoleProcess: async () => 0,
    terminateProcess: async (file, args) => { kills.push(args[1]); }
  });
  assert.deepEqual(kills, ['windowsterminal.exe', 'wt.exe']);
});

test('i launcher giochi sono rimossi: nessun eseguibile fuori catalogo e nessun comando remoto', () => {
  const env = { ProgramFiles: 'C:\\Programs', 'ProgramFiles(x86)': 'C:\\Programs x86' };
  for (const id of ['steam', 'epic', 'steam; shutdown /s', 'brave; shutdown /s']) assert.equal(resolveExecutable(id, { env, exists: () => true }), '');
});

test('ogni app del catalogo è nel contratto remoto e viceversa', () => {
  assert.deepEqual(DESKTOP_APPLICATIONS.map((entry) => entry.id).sort(), [...APPLICATION_IDS].sort());
});

test('un’app già aperta torna davanti invece di aprire una seconda finestra, e dice quanta RAM usa', async () => {
  const env = { LOCALAPPDATA: 'C:\\Local', ProgramFiles: 'C:\\Programs', WINDIR: 'C:\\Windows' };
  const asked = [];
  const result = await openDesktopApplication('chrome', {
    platform: 'win32', env, exists: () => true,
    topWindows: async (action, options) => { asked.push([action, options.applicationId]); return '{"found":true}'; },
    spawnProcess: () => { throw new Error('non deve avviare una seconda finestra'); }
  });
  assert.deepEqual([result.focused, asked], [true, [['focus-app', 'chrome']]]);
  const applications = await desktopApplicationStatus({
    platform: 'win32', env, exists: () => true, supremoPrivilege: async () => false,
    listProcesses: async () => ({ stdout: '"chrome.exe","1","Console","1","204.800 K"\r\n"chrome.exe","2","Console","1","102,400 K"\r\n"obs64.exe","3","Console","1","1.024 K"' }),
    listVisibleWindows: async () => new Set(['chrome.exe'])
  });
  assert.equal(applications.find((entry) => entry.id === 'chrome').memoryMb, 300);
  // Lo stesso segno della classifica di chi pesa sul PC: da lì si chiude l'app giusta anche se il nome è diverso.
  assert.deepEqual(applications.find((entry) => entry.id === 'chrome').programs, [programKey('chrome')]);
  const [seen] = normalizeDesktopPresenceStatus({ available: true, applications: [{ id: 'chrome', label: 'Chrome', available: true, open: true, canClose: true, programs: [programKey('chrome'), 'C:\\chrome.exe'] }] }).applications;
  assert.deepEqual(seen.programs, [programKey('chrome')]);
});

test('OBS e VS Code non si chiudono mai con la forza: potrebbero registrare o chiedere di salvare', async () => {
  for (const id of ['obs', 'vscode']) {
    const calls = [];
    await assert.rejects(closeDesktopApplication(id, {
      platform: 'win32', wait: async () => {}, listProcesses: async () => ({ stdout: '"obs64.exe","10"\n"code.exe","11"' }),
      terminateProcess: async (_file, args) => { calls.push(args); throw Object.assign(new Error('refused'), { stderr: 'forcefully' }); }
    }), { code: 'DESKTOP_APP_CLOSE_REFUSED' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].includes('/F'), false);
  }
});
