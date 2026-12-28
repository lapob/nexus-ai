/**
 * @module infrastructure/windows/desktop-application-catalog
 * @description Catalogo statico delle applicazioni Windows controllabili dalla Console privata.
 * Espone soltanto stato e identificatori pubblici: mai percorsi, argomenti o processi grezzi.
 */
const fs = require('node:fs');
const path = require('node:path').win32;
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const { programsField } = require('./program-key');

const execFileAsync = promisify(execFile);
const SUPREMO_WINDOW_ACTIONS = new Set(['status', 'open', 'close']);
const SUPREMO_OPEN_TASK = 'NexusNXS Open Supremo';
const SUPREMO_CLOSE_TASK = 'NexusNXS Close Supremo';
/** Margine dopo un «Apri»: la finestra elevata impiega qualche istante. Poi conta solo ciò che si vede davvero. */
const SUPREMO_OPENING_MS = 6_000;
let supremoOpeningUntil = 0;
/** Titolo fisso della finestra dedicata (scripts/open-server-console.ps1): distingue la console dal Terminale. */
const SERVER_CONSOLE_TITLE = 'NexusNXS Server Console';
const FOREGROUND_WINDOW_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
$signature='[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);'
Add-Type -MemberDefinition $signature -Name ForegroundWindowText -Namespace NexusNXS -ErrorAction SilentlyContinue
$handle=[NexusNXS.ForegroundWindowText]::GetForegroundWindow()
$processIdValue=[uint32]0
if ($handle -eq [IntPtr]::Zero) { @{process='';title=''}|ConvertTo-Json -Compress; exit 0 }
[void][NexusNXS.ForegroundWindowText]::GetWindowThreadProcessId($handle,[ref]$processIdValue)
$text=New-Object System.Text.StringBuilder 256
[void][NexusNXS.ForegroundWindowText]::GetWindowText($handle,$text,256)
$process=Get-Process -Id $processIdValue -ErrorAction SilentlyContinue
@{process=if($process){$process.ProcessName}else{''};title=$text.ToString()}|ConvertTo-Json -Compress
`;
// Finestre di primo livello: elenco dei processi con finestra (la console dedicata non conta come Terminale),
// chiusura ordinata (WM_CLOSE) delle sole finestre console o delle sole finestre Terminale, focus della console.
const TOP_WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
function Get-TopWindows {
  Add-Type -Namespace NexusNXS -Name TopWindows -ErrorAction SilentlyContinue -MemberDefinition @'
[DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
public static System.Collections.Generic.List<string> List() {
  var rows = new System.Collections.Generic.List<string>();
  EnumWindows((hWnd, lParam) => {
    if (!IsWindowVisible(hWnd)) return true;
    var text = new System.Text.StringBuilder(256);
    GetWindowText(hWnd, text, text.Capacity);
    if (text.Length == 0) return true;
    uint processId; GetWindowThreadProcessId(hWnd, out processId);
    rows.Add(hWnd.ToInt64() + "|" + processId + "|" + text);
    return true;
  }, IntPtr.Zero);
  return rows;
}
'@
  $names = @{}
  Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $names[[uint32]$_.Id] = $_.ProcessName }
  foreach ($row in [NexusNXS.TopWindows]::List()) {
    $parts = $row -split '\|', 3
    [pscustomobject]@{ Handle = [IntPtr][long]$parts[0]; Name = [string]$names[[uint32]$parts[1]]; Console = ($parts[2] -eq $title) }
  }
}
if ($action -eq 'list') {
  $visible = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -ne 'WindowsTerminal' } | Select-Object -ExpandProperty ProcessName)
  if (Get-Process -Name WindowsTerminal -ErrorAction SilentlyContinue) {
    if (@(Get-TopWindows | Where-Object { $_.Name -eq 'WindowsTerminal' -and -not $_.Console }).Count) { $visible += 'WindowsTerminal' }
  }
  ConvertTo-Json -Compress -InputObject @($visible)
  exit 0
}
$windows = @(Get-TopWindows)
if ($action -like 'focus-*') {
  $target = $windows | Where-Object { if ($action -eq 'focus-console') { $_.Console } else { -not $_.Console -and $processes -contains $_.Name } } | Select-Object -First 1
  if ($target) {
    # Un tasto Alt sintetico autorizza il cambio di primo piano richiesto da un processo in background.
    [NexusNXS.TopWindows]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [NexusNXS.TopWindows]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    # Solo se ridotta a icona: su una finestra a tutto schermo il ripristino la rimpicciolirebbe.
    if ([NexusNXS.TopWindows]::IsIconic($target.Handle)) { [void][NexusNXS.TopWindows]::ShowWindow($target.Handle, 9) }
    [void][NexusNXS.TopWindows]::SetForegroundWindow($target.Handle)
  }
  @{ found = [bool]$target } | ConvertTo-Json -Compress
  exit 0
}
$targets = if ($action -eq 'close-console') { $windows | Where-Object Console } else { $windows | Where-Object { $_.Name -eq 'WindowsTerminal' -and -not $_.Console } }
$count = 0
foreach ($target in @($targets)) { if ([NexusNXS.TopWindows]::PostMessage($target.Handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)) { $count += 1 } }
@{ closed = $count } | ConvertTo-Json -Compress
`;
const TOP_WINDOW_ACTIONS = new Set(['list', 'focus-console', 'focus-app', 'close-console', 'close-terminal']);
const SUPREMO_WINDOW_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
$signature='[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd,int nCmdShow); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);'
Add-Type -MemberDefinition $signature -Name WindowControl -Namespace NexusNXS -ErrorAction SilentlyContinue
$process=Get-Process -Name Supremo -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $process) { @{found=$false;visible=$false}|ConvertTo-Json -Compress; exit 0 }
$handle=[IntPtr]$process.MainWindowHandle
$wasVisible=[NexusNXS.WindowControl]::IsWindowVisible($handle)
if ($action -eq 'open') { [void][NexusNXS.WindowControl]::ShowWindow($handle,9); [void][NexusNXS.WindowControl]::SetForegroundWindow($handle) }
if ($action -eq 'close') { [void][NexusNXS.WindowControl]::ShowWindow($handle,0) }
if ($action -ne 'status') { Start-Sleep -Milliseconds 120 }
$visible=[NexusNXS.WindowControl]::IsWindowVisible($handle)
@{found=$true;visible=$visible;changed=($wasVisible -ne $visible)}|ConvertTo-Json -Compress
`;

// #region 01 — Catalogo e risoluzione confinata

const DESKTOP_APPLICATIONS = Object.freeze([
  Object.freeze({ id: 'brave', label: 'Brave', icon: 'browser', processes: ['brave.exe'], args: ['--new-window'], restore: ['--restore-last-session'] }),
  Object.freeze({ id: 'chrome', label: 'Chrome', icon: 'browser', processes: ['chrome.exe'], args: ['--new-window'], restore: ['--restore-last-session'] }),
  // Un pwsh headless può appartenere al server: soltanto Windows Terminal
  // indica una finestra realmente aperta e controllabile dall'utente.
  Object.freeze({ id: 'terminal', label: 'Terminale', icon: 'terminal', processes: ['WindowsTerminal.exe', 'wt.exe'] }),
  // Supremo.exe e soltanto la superficie interattiva. Helper e servizio non
  // vengono mai terminati: la console puo chiudere la finestra senza spezzare
  // la disponibilita remota configurata dall'utente.
  Object.freeze({ id: 'supremo', label: 'Supremo', icon: 'supremo', processes: ['Supremo.exe'] }),
  Object.freeze({ id: 'notepad', label: 'Note', icon: 'note', processes: ['Notepad.exe', 'notepad.exe'] }),
  Object.freeze({ id: 'vscode', label: 'VS Code', icon: 'code', processes: ['Code.exe'], gentle: true }),
  Object.freeze({ id: 'vlc', label: 'VLC', icon: 'video', processes: ['vlc.exe'] }),
  // OBS può essere in registrazione: si chiude solo se accetta la richiesta, mai con la forza. Cerca i propri file
  // nella cartella di lavoro, quindi parte da quella dell'eseguibile.
  Object.freeze({ id: 'obs', label: 'OBS Studio', icon: 'video', processes: ['obs64.exe'], gentle: true, ownDirectory: true }),
  Object.freeze({ id: 'amd-software', label: 'AMD Software', icon: 'gpu', processes: ['RadeonSoftware.exe'] }),
  // La console del server non ha un eseguibile proprio: si apre con l'opener del progetto (una sola
  // istanza, in primo piano) e si riconosce dal PID che lei stessa scrive. Chiuderla non ferma il server.
  Object.freeze({ id: 'server-console', label: 'Console server', icon: 'console', processes: [] })
]);
const APPLICATION_BY_ID = new Map(DESKTOP_APPLICATIONS.map((entry) => [entry.id, entry]));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const CONSOLE_PROCESSES = new Set(['pwsh.exe', 'powershell.exe']);

function serverConsoleScript() { return path.join(PROJECT_ROOT, 'scripts', 'server-console.ps1'); }

function serverConsolePidPath(env = process.env) {
  const root = String(env.NEXUS_SHARED_DATA_ROOT || '');
  return root ? path.join(root, 'runtime', 'server-console.pid') : '';
}

function readServerConsolePid(env = process.env, read = fs.readFileSync) {
  const file = serverConsolePidPath(env);
  if (!file) return 0;
  try {
    const pid = Number.parseInt(String(read(file, 'utf8')).trim(), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : 0;
  } catch { return 0; }
}

/** PID → nome immagine da tasklist CSV ("nome","pid",...). */
function parseTaskListPids(value) {
  const pids = new Map();
  for (const line of String(value || '').split(/\r?\n/)) {
    const match = line.match(/^"([^"]+)","(\d+)"/);
    if (match) pids.set(Number(match[2]), match[1].toLowerCase());
  }
  return pids;
}

function executableCandidates(id, env = process.env) {
  const local = String(env.LOCALAPPDATA || '');
  const programFiles = String(env.ProgramFiles || env.PROGRAMFILES || '');
  const programFilesX86 = String(env['ProgramFiles(x86)'] || env.PROGRAMFILES_X86 || '');
  const windows = String(env.WINDIR || 'C:\\Windows');
  if (id === 'brave') return [
    path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(programFilesX86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
  ];
  if (id === 'chrome') return [
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')
  ];
  if (id === 'vscode') return [
    path.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    path.join(programFiles, 'Microsoft VS Code', 'Code.exe')
  ];
  if (id === 'vlc') return [path.join(programFiles, 'VideoLAN', 'VLC', 'vlc.exe')];
  if (id === 'obs') return [path.join(programFiles, 'obs-studio', 'bin', '64bit', 'obs64.exe')];
  if (id === 'amd-software') return [path.join(programFiles, 'AMD', 'CNext', 'CNext', 'RadeonSoftware.exe')];
  if (id === 'terminal') return [
    path.join(local, 'Microsoft', 'WindowsApps', 'wt.exe'),
    path.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
    path.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  ];
  if (id === 'supremo') return [
    path.join(programFilesX86, 'Supremo', 'Supremo.exe'),
    path.join(programFiles, 'Supremo', 'Supremo.exe'),
    path.join(local, 'Supremo', 'Supremo.exe')
  ];
  if (id === 'notepad') return [
    path.join(local, 'Microsoft', 'WindowsApps', 'notepad.exe'),
    path.join(windows, 'System32', 'notepad.exe')
  ];
  // Disponibile solo se esistono l'opener del progetto e PowerShell 7 (la console lo richiede).
  if (id === 'server-console') return [path.join(programFiles, 'PowerShell', '7', 'pwsh.exe')];
  return [];
}

/**
 * Esiste? Gli alias d'esecuzione delle app (WindowsApps\wt.exe, notepad.exe) sono reparse point a 0 byte:
 * fs.existsSync li segue, riceve EACCES e risponde false. Senza lstat il Terminale ripiegava su un pwsh
 * lanciato senza console, che si chiudeva subito senza mostrare nulla.
 */
function pathExists(candidate) {
  if (fs.existsSync(candidate)) return true;
  try { fs.lstatSync(candidate); return true; } catch { return false; }
}

async function controlTopWindows(action, { env = process.env, execute = execFileAsync, applicationId = '' } = {}) {
  if (!TOP_WINDOW_ACTIONS.has(action)) throw Object.assign(new Error('Azione finestra non consentita.'), { code: 'DESKTOP_APP_NOT_ALLOWED' });
  const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Nomi dei processi solo dal catalogo statico: nello script non entra alcun testo ricevuto da fuori.
  const names = (APPLICATION_BY_ID.get(applicationId)?.processes || []).map((name) => `'${name.replace(/\.exe$/i, '')}'`).join(',');
  const command = `$action='${action}'\n$title='${SERVER_CONSOLE_TITLE}'\n$processes=@(${names})\n${TOP_WINDOWS_SCRIPT}`;
  const { stdout = '' } = await execute(powershell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command
  ], { windowsHide: true, timeout: 6_000, encoding: 'utf8', maxBuffer: 256 * 1024 });
  return String(stdout).trim().split(/\r?\n/).filter(Boolean).at(-1) || '';
}

/** La console è aperta se il PID che ha scritto appartiene ancora a un PowerShell (niente PID riciclati). */
async function serverConsoleProcess({ env = process.env, readFile, listProcesses = execFileAsync } = {}) {
  const pid = readServerConsolePid(env, readFile);
  if (!pid) return 0;
  try {
    const { stdout = '' } = await listProcesses('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      windowsHide: true, timeout: 2_000, encoding: 'utf8', maxBuffer: 64 * 1024
    });
    return CONSOLE_PROCESSES.has(parseTaskListPids(stdout).get(pid) || '') ? pid : 0;
  } catch { return 0; }
}

function resolveExecutable(id, { env = process.env, exists = pathExists } = {}) {
  if (id === 'server-console') {
    // Serve lo script della console con PowerShell 7; la finestra dedicata usa Windows Terminal se presente.
    const pwsh = executableCandidates(id, env)[0];
    if (!exists(serverConsoleScript()) || !exists(pwsh)) return '';
    const terminal = path.join(String(env.LOCALAPPDATA || ''), 'Microsoft', 'WindowsApps', 'wt.exe');
    return env.LOCALAPPDATA && exists(terminal) ? terminal : pwsh;
  }
  return executableCandidates(id, env).find((candidate) => candidate && exists(candidate)) || '';
}

async function controlSupremoWindow(action, { env = process.env, execute = execFileAsync } = {}) {
  if (!SUPREMO_WINDOW_ACTIONS.has(action)) throw Object.assign(new Error('Azione finestra non consentita.'), { code: 'DESKTOP_APP_NOT_ALLOWED' });
  const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `$action='${action}'\n${SUPREMO_WINDOW_SCRIPT}`;
  const { stdout = '' } = await execute(powershell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-Command', command
  ], { windowsHide: true, timeout: 3_000, encoding: 'utf8', maxBuffer: 64 * 1024 });
  const line = String(stdout).trim().split(/\r?\n/).filter(Boolean).at(-1) || '{}';
  const state = JSON.parse(line);
  return Object.freeze({ found: state.found === true, visible: state.visible === true, changed: state.changed === true });
}

async function runSupremoPrivilegedTask(taskName, { env = process.env, execute = execFileAsync } = {}) {
  const taskScheduler = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'schtasks.exe');
  try {
    await execute(taskScheduler, ['/Run', '/TN', taskName], {
      windowsHide: true, timeout: 3_000, encoding: 'utf8', maxBuffer: 64 * 1024
    });
  } catch (error) {
    throw Object.assign(new Error('Il controllo Supremo richiede la configurazione amministrativa una tantum.'), {
      code: 'DESKTOP_APP_ELEVATION_REQUIRED', cause: error
    });
  }
}

async function openSupremoPrivileged(options = {}) {
  await runSupremoPrivilegedTask(SUPREMO_OPEN_TASK, options);
  supremoOpeningUntil = Date.now() + SUPREMO_OPENING_MS;
  return Object.freeze({ found: true, launched: true, elevated: true });
}

async function supremoPrivilegeReady({ env = process.env, execute = execFileAsync } = {}) {
  const taskScheduler = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'schtasks.exe');
  try {
    await execute(taskScheduler, ['/Query', '/TN', SUPREMO_OPEN_TASK], {
      windowsHide: true, timeout: 2_000, encoding: 'utf8', maxBuffer: 64 * 1024
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Supremo.exe è in esecuzione? Si guarda il processo, non la finestra: ridotto
 * nell'area di notifica non ha una finestra principale ma resta aperto.
 */
async function supremoProcessRunning({ listProcesses = execFileAsync } = {}) {
  const { stdout = '' } = await listProcesses('tasklist.exe', ['/FI', 'IMAGENAME eq Supremo.exe', '/FO', 'CSV', '/NH'], {
    windowsHide: true, timeout: 2_000, encoding: 'utf8', maxBuffer: 64 * 1024
  });
  return parseTaskList(stdout).has('supremo.exe');
}

async function closeSupremoPrivileged({ env = process.env, execute = execFileAsync, isRunning = () => supremoProcessRunning(), wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  await runSupremoPrivilegedTask(SUPREMO_CLOSE_TASK, { env, execute });
  // Conferma sul processo: una finestra nascosta non significa chiuso.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await wait(150);
    if (!(await isRunning().catch(() => true))) {
      supremoOpeningUntil = 0;
      return Object.freeze({ found: true, closed: true });
    }
  }
  throw Object.assign(new Error('Supremo non ha confermato la chiusura.'), { code: 'DESKTOP_APP_CLOSE_UNCONFIRMED' });
}

// #endregion

// #region 02 — Stato metadata-only e avvio statico

function parseTaskList(value) {
  const names = new Set();
  for (const line of String(value || '').split(/\r?\n/)) {
    const match = line.match(/^"([^"]+)"/);
    if (match) names.add(match[1].toLowerCase());
  }
  return names;
}

/** RAM per nome di processo, in MB: ultima colonna di tasklist, con i separatori della lingua di Windows. */
function parseTaskListMemory(value) {
  const memory = new Map();
  for (const line of String(value || '').split(/\r?\n/)) {
    const match = line.match(/^"([^"]+)","\d+",.*"([^"]*)"\s*$/);
    if (!match) continue;
    const name = match[1].toLowerCase();
    memory.set(name, (memory.get(name) || 0) + Number(match[2].replace(/\D/g, '')) / 1024);
  }
  return memory;
}

function parseVisibleProcessNames(value) {
  let rows = [];
  try { rows = JSON.parse(String(value || '[]')); } catch { return new Set(); }
  if (!Array.isArray(rows)) rows = rows ? [rows] : [];
  return new Set(rows
    .map((name) => String(name || '').trim().toLowerCase())
    .filter(Boolean)
    .map((name) => name.endsWith('.exe') ? name : `${name}.exe`));
}

/** Processi con una finestra visibile; Windows Terminal conta solo con una finestra diversa dalla console del server. */
async function visibleWindowProcessNames({ env = process.env, execute = execFileAsync } = {}) {
  return parseVisibleProcessNames(await controlTopWindows('list', { env, execute }));
}

/** Fotografia dell'osservatore delle finestre nella forma usata dal catalogo: una lettura al posto di quattro comandi. */
function snapshotFromScan(scan) {
  const snapshot = { running: new Set(), pids: new Map(), memory: new Map(), visible: new Set(), foreground: '' };
  const nameOf = (id) => path.basename(scan.processes.get(id)?.file || '');
  for (const { id, memoryMb } of scan.processes.values()) {
    const name = nameOf(id);
    snapshot.running.add(name);
    snapshot.pids.set(id, name);
    snapshot.memory.set(name, (snapshot.memory.get(name) || 0) + memoryMb);
  }
  // La finestra dedicata alla console del server non conta come Terminale.
  for (const window of scan.windows) if (!window.console) snapshot.visible.add(nameOf(window.process));
  if (scan.foregroundConsole) snapshot.foreground = 'server-console';
  else {
    const name = nameOf(scan.foreground);
    if (snapshot.visible.has(name)) snapshot.foreground = DESKTOP_APPLICATIONS.find((entry) => entry.processes.some((process) => process.toLowerCase() === name))?.id || '';
  }
  return snapshot;
}

async function foregroundDesktopApplication({ platform = process.platform, env = process.env, execute = execFileAsync } = {}) {
  if (platform !== 'win32') return null;
  const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const { stdout = '' } = await execute(powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', FOREGROUND_WINDOW_SCRIPT
    ], { windowsHide: true, timeout: 2_000, encoding: 'utf8', maxBuffer: 64 * 1024 });
    const line = String(stdout).trim().split(/\r?\n/).filter(Boolean).at(-1) || '{}';
    const foreground = JSON.parse(line) || {};
    if (String(foreground.title || '') === SERVER_CONSOLE_TITLE) return Object.freeze({ id: 'server-console', label: 'Console server' });
    const processName = String(foreground.process || '').trim().toLowerCase();
    if (!processName) return null;
    const executable = processName.endsWith('.exe') ? processName : `${processName}.exe`;
    const application = DESKTOP_APPLICATIONS.find((entry) => entry.processes.some((name) => name.toLowerCase() === executable));
    return application ? Object.freeze({ id: application.id, label: application.label }) : null;
  } catch {
    return null;
  }
}

async function desktopApplicationStatus({ platform = process.platform, listProcesses = execFileAsync, listVisibleWindows = visibleWindowProcessNames, env = process.env, exists, supremoWindow = controlSupremoWindow, supremoPrivilege = supremoPrivilegeReady, readFile, onMemory, snapshot = null } = {}) {
  if (platform !== 'win32') return DESKTOP_APPLICATIONS.map(({ id, label, icon }) => ({ id, label, icon, available: false, open: false, canClose: false }));
  let running = new Set();
  let pids = new Map();
  let memory = new Map();
  if (snapshot) {
    ({ running, pids, memory } = snapshot);
    onMemory?.({ claude: Math.round(memory.get('claude.exe') || 0) });
  } else try {
    const { stdout = '' } = await listProcesses('tasklist.exe', ['/FO', 'CSV', '/NH'], {
      windowsHide: true, timeout: 2_000, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024
    });
    running = parseTaskList(stdout);
    pids = parseTaskListPids(stdout);
    memory = parseTaskListMemory(stdout);
    // Claude non è nel catalogo ma la sua RAM è già in questa lettura: nessun secondo tasklist.
    onMemory?.({ claude: Math.round(memory.get('claude.exe') || 0) });
  } catch {}
  // Aperta solo se il PID scritto dalla console appartiene ancora a un PowerShell (niente PID riciclati).
  const consolePid = readServerConsolePid(env, readFile);
  const consoleOpen = Boolean(consolePid && CONSOLE_PROCESSES.has(pids.get(consolePid)));
  let visible = running;
  if (snapshot) visible = snapshot.visible;
  else try { visible = await listVisibleWindows({ env }); } catch {}
  const supremoRunning = running.has('supremo.exe');
  if (!supremoRunning) supremoOpeningUntil = 0;
  let supremoVisible = supremoRunning && Date.now() < supremoOpeningUntil;
  if (snapshot) supremoVisible ||= visible.has('supremo.exe');
  else if (supremoRunning) {
    try { supremoVisible = (await supremoWindow('status', { env })).visible || supremoVisible; } catch {}
  }
  const supremoAdminReady = await supremoPrivilege({ env });
  const isRunning = (entry) => entry.processes.some((name) => running.has(name.toLowerCase()));
  return DESKTOP_APPLICATIONS.map((entry) => ({
    id: entry.id,
    label: entry.label,
    icon: entry.icon,
    // Attiva senza finestra, per esempio nell'area di notifica: non è aperta, ma nemmeno spenta.
    background: isRunning(entry),
    available: Boolean(resolveExecutable(entry.id, { env, exists })),
    // Per le app interattive "aperta" significa finestra realmente visibile:
    // i processi Chromium residenti non devono trasformare il tap Apri in Chiudi.
    open: entry.id === 'supremo' ? supremoVisible
      : entry.id === 'server-console' ? consoleOpen
        : entry.processes.some((name) => visible.has(name.toLowerCase())),
    canClose: entry.processes.length > 0 || entry.id === 'server-console',
    ...programsField(entry.processes),
    memoryMb: Math.round([...new Set(entry.processes.map((name) => name.toLowerCase()))].reduce((sum, name) => sum + (memory.get(name) || 0), 0)),
    ...(entry.id === 'supremo' ? { adminReady: supremoAdminReady } : {})
  }));
}

/** Ambiente della console: le variabili del task portatile servono al server e al bridge, non alla finestra. */
function consoleEnvironment(env) {
  const clean = { ...env };
  for (const name of ['NEXUS_DESKTOP_BRIDGE_ONLY', 'NEXUS_WINDOWS_NONINTERACTIVE', 'NO_COLOR']) delete clean[name];
  return clean;
}

/**
 * Argomenti di avvio. Un programma console lanciato `detached` (DETACHED_PROCESS) non riceve alcuna finestra:
 * pwsh e powershell passano quindi da `cmd /c start`, che crea una console nuova e visibile.
 */
function launchPlan(id, executable, env, restore = false) {
  const fileName = path.basename(executable).toLowerCase();
  const consoleHost = CONSOLE_PROCESSES.has(fileName);
  const windowsTerminal = fileName === 'wt.exe';
  // Il browser sa già riaprire le sue pagine: gli si dice soltanto di farlo.
  const known = APPLICATION_BY_ID.get(id);
  let args = [...(restore && known?.restore || known?.args || [])];
  if (id === 'server-console') {
    const pwsh = executableCandidates('server-console', env)[0];
    const consoleArgs = [pwsh, '-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(PROJECT_ROOT, 'scripts', 'server-console.ps1'), '-Color'];
    args = windowsTerminal
      ? ['-w', 'new', '--size', '132,44', 'new-tab', '--title', SERVER_CONSOLE_TITLE, '--suppressApplicationTitle', '--tabColor', '#0E111A', ...consoleArgs]
      : consoleArgs.slice(1);
  }
  if (!consoleHost) return { file: executable, args, env: id === 'server-console' ? consoleEnvironment(env) : env };
  const quote = (value) => /[\s"]/.test(value) ? `"${String(value).replace(/"/g, '\\"')}"` : value;
  const comspec = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'cmd.exe');
  const title = id === 'server-console' ? SERVER_CONSOLE_TITLE : 'Terminale';
  return {
    file: comspec,
    // Il titolo esplicito impedisce a start di scambiare l'eseguibile quotato per il titolo della finestra.
    args: ['/d', '/s', '/c', `"start "${title}" "${executable}"${args.length ? ` ${args.map(quote).join(' ')}` : ''}"`],
    env: id === 'server-console' ? consoleEnvironment(env) : env,
    verbatim: true
  };
}

async function openDesktopApplication(id, { platform = process.platform, env = process.env, restore = false, exists, spawnProcess = spawn, supremoWindow = controlSupremoWindow, supremoOpen = openSupremoPrivileged, topWindows = controlTopWindows, consoleProcess = serverConsoleProcess, readFile } = {}) {
  const application = APPLICATION_BY_ID.get(String(id || ''));
  if (!application) throw Object.assign(new Error('Applicazione non consentita.'), { code: 'DESKTOP_APP_NOT_ALLOWED' });
  if (platform !== 'win32') throw Object.assign(new Error('Applicazione disponibile solo su Windows.'), { code: 'DESKTOP_APP_UNSUPPORTED' });
  if (application.id === 'supremo') {
    try {
      const state = await supremoWindow('open', { env });
      if (state.found && state.visible) {
        supremoOpeningUntil = Date.now() + SUPREMO_OPENING_MS;
        return Object.freeze({ id: application.id, launched: true, elevated: null });
      }
    } catch {}
    try {
      await supremoOpen({ env });
      return Object.freeze({ id: application.id, launched: true, elevated: true });
    } catch (error) {
      if (error?.code !== 'DESKTOP_APP_ELEVATION_REQUIRED') throw error;
    }
  }
  const executable = resolveExecutable(application.id, { env, exists });
  if (!executable) throw Object.assign(new Error('Applicazione non installata.'), { code: 'DESKTOP_APP_UNAVAILABLE' });
  if (application.id === 'server-console' && await consoleProcess({ env, readFile })) {
    // Già aperta: una sola istanza, riportata in primo piano.
    try { await topWindows('focus-console', { env }); } catch {}
    return Object.freeze({ id: application.id, launched: false, focused: true });
  }
  // Già aperta: la finestra torna davanti invece di aprirne un'altra.
  if (application.processes.length && application.id !== 'supremo') {
    try {
      if (JSON.parse(await topWindows('focus-app', { env, applicationId: application.id }) || '{}').found === true) {
        return Object.freeze({ id: application.id, launched: false, focused: true });
      }
    } catch { /* stato delle finestre non leggibile: si avvia normalmente */ }
  }
  const plan = launchPlan(application.id, executable, env, restore);
  await new Promise((resolve, reject) => {
    // windowsHide solo per il cmd di passaggio: su Chromium crea un processo senza finestra visibile.
    const child = spawnProcess(plan.file, plan.args, {
      detached: true, stdio: 'ignore', windowsHide: Boolean(plan.verbatim), env: plan.env,
      ...(application.ownDirectory ? { cwd: path.dirname(plan.file) } : {}),
      ...(plan.verbatim ? { windowsVerbatimArguments: true } : {})
    });
    child.once('spawn', resolve);
    child.once('error', reject);
    child.unref?.();
  });
  if (application.id === 'supremo') supremoOpeningUntil = Date.now() + SUPREMO_OPENING_MS;
  return Object.freeze({ id: application.id, launched: true });
}

/** Vero se entro mezzo secondo nessun processo ha più quel nome; nel dubbio (elenco non leggibile) risponde di no. */
async function processGone(processName, { listProcesses, wait }) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await wait(170);
    try {
      const { stdout = '' } = await listProcesses('tasklist.exe', ['/FO', 'CSV', '/NH', '/FI', `IMAGENAME eq ${processName}`], {
        windowsHide: true, timeout: 2_000, encoding: 'utf8'
      });
      if (!parseTaskList(stdout).has(processName)) return true;
    } catch { return false; }
  }
  return false;
}

async function closeDesktopApplication(id, { platform = process.platform, env = process.env, terminateProcess = execFileAsync, listProcesses = execFileAsync, supremoClose = closeSupremoPrivileged, readFile, topWindows = controlTopWindows, consoleProcess = serverConsoleProcess, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const application = APPLICATION_BY_ID.get(String(id || ''));
  if (!application) throw Object.assign(new Error('Applicazione non consentita.'), { code: 'DESKTOP_APP_NOT_ALLOWED' });
  if (platform !== 'win32') throw Object.assign(new Error('Applicazione disponibile solo su Windows.'), { code: 'DESKTOP_APP_UNSUPPORTED' });
  if (application.id === 'supremo') {
    // Prima la finestra visibile decideva tutto: con Supremo nell'area di
    // notifica (o appena avviato, senza finestra principale) il secondo tocco
    // dalla Console rispondeva "già chiusa" e non chiudeva nulla.
    const isRunning = () => supremoProcessRunning({ listProcesses });
    if (!(await isRunning().catch(() => true))) {
      supremoOpeningUntil = 0;
      return Object.freeze({ id: application.id, closed: false, alreadyClosed: true });
    }
    try {
      await supremoClose({ env, isRunning });
    } catch (error) {
      if (error?.code !== 'DESKTOP_APP_ELEVATION_REQUIRED') throw error;
      // Senza broker elevato: chiusura ordinata, poi forzata, sempre e solo di Supremo.exe.
      try { await terminateProcess('taskkill.exe', ['/IM', 'Supremo.exe', '/T'], { windowsHide: true, timeout: 4_000, encoding: 'utf8' }); }
      catch { await terminateProcess('taskkill.exe', ['/IM', 'Supremo.exe', '/T', '/F'], { windowsHide: true, timeout: 5_000, encoding: 'utf8' }); }
      supremoOpeningUntil = 0;
    }
    return Object.freeze({ id: application.id, closed: true, alreadyClosed: false });
  }
  if (application.id === 'server-console') {
    // Prima la finestra (WM_CLOSE: Terminal chiude la scheda e la console esce), poi, solo se serve, il PID
    // scritto dalla console e solo se è ancora un PowerShell: mai il server né altri terminali. Uccidere
    // soltanto il PID lasciava aperta in Terminal una scheda morta con lo stesso titolo.
    const pid = await consoleProcess({ env, readFile, listProcesses });
    if (!pid) {
      try { await topWindows('close-console', { env }); } catch {}
      return Object.freeze({ id: application.id, closed: false, alreadyClosed: true });
    }
    try { await topWindows('close-console', { env }); } catch {}
    for (let attempt = 0; attempt < 20 && await consoleProcess({ env, readFile, listProcesses }); attempt += 1) await wait(150);
    if (await consoleProcess({ env, readFile, listProcesses })) {
      await terminateProcess('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5_000, encoding: 'utf8' });
      try { await topWindows('close-console', { env }); } catch {}
    }
    return Object.freeze({ id: application.id, closed: true, alreadyClosed: false });
  }
  if (application.id === 'terminal' && await consoleProcess({ env, readFile, listProcesses })) {
    // Windows Terminal è un solo processo per tutte le finestre: con la console del server aperta si chiudono
    // soltanto le altre finestre, mai il processo (che chiuderebbe anche la console).
    const state = JSON.parse(await topWindows('close-terminal', { env }) || '{}');
    return Object.freeze({ id: application.id, closed: Number(state.closed) > 0, alreadyClosed: !(Number(state.closed) > 0) });
  }
  let matched = false;
  const processNames = [...new Set(application.processes.map((name) => name.toLowerCase()))];
  for (const processName of processNames) {
    try {
      await terminateProcess('taskkill.exe', ['/IM', processName, '/T'], {
        windowsHide: true, timeout: 4_000, encoding: 'utf8'
      });
      matched = true;
    } catch (error) {
      const output = `${error?.stdout || ''}\n${error?.stderr || ''}`;
      if (/not found|non trovato|impossibile trovare|nessuna attivit|no running instance/i.test(output)) continue;
      // Un'app con più processi (il Blocco note) si chiude, ma taskkill segnala errore per il figlio già morto col padre.
      if (await processGone(processName, { listProcesses, wait })) { matched = true; continue; }
      if (application.gentle) throw Object.assign(new Error(`${application.label} non si è chiusa: forse chiede di salvare sul PC.`), { code: 'DESKTOP_APP_CLOSE_REFUSED', status: 409, cause: error });
      // Alcune app multi-processo (in particolare i browser Chromium) non
      // accettano WM_CLOSE tramite taskkill /T. Il comando e gia passato da
      // plan + approvazione esplicita: il fallback /F resta confinato ai soli
      // nomi statici dell'allowlist e non accetta input libero dal client.
      try {
        await terminateProcess('taskkill.exe', ['/IM', processName, '/T', '/F'], {
          windowsHide: true, timeout: 5_000, encoding: 'utf8'
        });
      } catch (forced) {
        if (!(await processGone(processName, { listProcesses, wait }))) throw forced;
      }
      matched = true;
    }
  }
  return Object.freeze({ id: application.id, closed: matched, alreadyClosed: !matched });
}

// #endregion

module.exports = {
  DESKTOP_APPLICATIONS,
  closeDesktopApplication,
  launchPlan,
  closeSupremoPrivileged,
  desktopApplicationStatus,
  foregroundDesktopApplication,
  openDesktopApplication,
  openSupremoPrivileged,
  parseVisibleProcessNames,
  parseTaskList,
  snapshotFromScan,
  supremoPrivilegeReady,
  resolveExecutable
};
