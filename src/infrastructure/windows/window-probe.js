/**
 * @module infrastructure/windows/window-probe
 * @description Osservatore delle finestre: un solo processo di supporto, acceso alla prima domanda e chiuso dopo un
 * minuto senza richieste. Legge finestre e processi in pochi millisecondi, senza avviare PowerShell ogni volta.
 */
const path = require('node:path').win32;
const { spawn } = require('node:child_process');

const IDLE_MS = 60_000;
const ANSWER_MS = 6_000;

// #region 01 — Programma di supporto

const PROBE_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class NexusWindows {
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int count);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int length, StringBuilder name);
  static string Title(IntPtr window) { var title = new StringBuilder(64); GetWindowText(window, title, title.Capacity); return title.ToString(); }
  static int Console(IntPtr window) { return Title(window) == "NexusNXS Server Console" ? 1 : 0; }
  static uint Owner(IntPtr window, Dictionary<uint, string> paths) {
    uint id; GetWindowThreadProcessId(window, out id); string path;
    // Le app dello Store vivono dentro una cornice comune: il programma vero è il figlio di un altro processo.
    if (paths.TryGetValue(id, out path) && path.EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) {
      uint inner = 0;
      EnumChildWindows(window, delegate(IntPtr child, IntPtr data) { uint other; GetWindowThreadProcessId(child, out other); if (other != id) { inner = other; return false; } return true; }, IntPtr.Zero);
      return inner;
    }
    return id;
  }
  public static string Scan() {
    var text = new StringBuilder(); var paths = new Dictionary<uint, string>();
    foreach (var process in System.Diagnostics.Process.GetProcesses()) {
      uint id = (uint)process.Id; IntPtr handle = OpenProcess(0x1000, false, id);
      if (handle != IntPtr.Zero) {
        var name = new StringBuilder(1024); int size = name.Capacity;
        if (QueryFullProcessImageName(handle, 0, name, ref size)) {
          var family = new StringBuilder(256); int length = family.Capacity;
          if (GetPackageFamilyName(handle, ref length, family) != 0) family.Clear();
          paths[id] = name.ToString();
          text.Append("P\t").Append(id).Append('\t').Append(process.WorkingSet64 / 1048576).Append('\t').Append(family).Append('\t').Append(name).Append('\n');
        }
        CloseHandle(handle);
      }
      // Programma avviato come amministratore: il percorso non si legge, il nome sì.
      if (!paths.ContainsKey(id)) try { text.Append("P\t").Append(id).Append('\t').Append(process.WorkingSet64 / 1048576).Append("\t\t").Append(process.ProcessName).Append(".exe\n"); } catch { }
      process.Dispose();
    }
    EnumWindows(delegate(IntPtr window, IntPtr data) {
      int hidden;
      if (!IsWindowVisible(window) || Title(window).Length == 0) return true;
      if (DwmGetWindowAttribute(window, 14, out hidden, 4) == 0 && hidden != 0) return true;
      text.Append("W\t").Append(window.ToInt64()).Append('\t').Append(Owner(window, paths)).Append('\t').Append(Console(window)).Append('\n');
      return true;
    }, IntPtr.Zero);
    IntPtr front = GetForegroundWindow();
    text.Append("F\t").Append(front == IntPtr.Zero ? 0 : Owner(front, paths)).Append('\t').Append(front == IntPtr.Zero ? 0 : Console(front)).Append('\n');
    return text.ToString();
  }
  public static void Close(long window) { PostMessage(new IntPtr(window), 0x0010, IntPtr.Zero, IntPtr.Zero); }
  public static void Front(long value) {
    IntPtr window = new IntPtr(value);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    if (IsIconic(window)) ShowWindow(window, 9);
    SetForegroundWindow(window);
  }
}
'@
while ($null -ne ($line=[Console]::In.ReadLine())) {
  $parts=$line -split ' '
  try {
    if ($parts[0] -eq 'scan') { [Console]::Out.Write([NexusWindows]::Scan()) }
    elseif ($parts[0] -eq 'close') { foreach ($window in $parts[1..($parts.Count-1)]) { [NexusWindows]::Close([long]$window) } }
    elseif ($parts[0] -eq 'front') { [NexusWindows]::Front([long]$parts[1]) }
  } catch { }
  [Console]::Out.Write(".` + '`n' + String.raw`"); [Console]::Out.Flush()
}
`;

// #endregion

// #region 02 — Domande in fila, una risposta ciascuna

function parseScan(text) {
  const processes = new Map();
  const windows = [];
  let foreground = 0;
  let foregroundConsole = false;
  for (const line of String(text).split('\n')) {
    const [type, first, second, family, file] = line.replace(/\r$/, '').split('\t');
    if (type === 'P' && file) processes.set(Number(first), { id: Number(first), memoryMb: Number(second) || 0, family, file: file.toLowerCase() });
    else if (type === 'W') windows.push({ window: first, process: Number(second), console: family === '1' });
    else if (type === 'F') { foreground = Number(first); foregroundConsole = second === '1'; }
  }
  return { processes, windows, foreground, foregroundConsole };
}

function createWindowProbe({ env = process.env, spawnProcess = spawn, idleMs = IDLE_MS, answerMs = ANSWER_MS } = {}) {
  let child = null;
  let idle = null;
  let waiting = null;
  let queue = Promise.resolve();

  function stop() {
    clearTimeout(idle);
    const current = child;
    child = null;
    // Fine dell'ingresso: il processo di supporto esce da solo.
    try { current?.stdin.end(); } catch { /* già uscito */ }
    waiting?.reject(Object.assign(new Error('Osservatore delle finestre chiuso.'), { code: 'WINDOW_PROBE_CLOSED' }));
    return current;
  }

  function start() {
    const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const current = spawnProcess(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PROBE_SCRIPT], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
    });
    let buffer = '';
    current.stdout.setEncoding('utf8');
    current.stdout.on('data', (chunk) => {
      buffer += chunk;
      if (buffer !== '.\n' && !buffer.endsWith('\n.\n')) return;
      const answer = buffer.slice(0, -2);
      buffer = '';
      waiting?.resolve(answer);
    });
    current.stdin.on('error', () => {});
    const gone = () => { if (child === current) stop(); };
    current.once('exit', gone);
    current.once('error', gone);
    current.unref?.();
    return current;
  }

  function ask(command) {
    const turn = queue.then(() => new Promise((resolve, reject) => {
      clearTimeout(idle);
      child ||= start();
      const timer = setTimeout(() => stop()?.kill?.(), answerMs);
      const settle = (done) => (value) => { clearTimeout(timer); waiting = null; done(value); };
      waiting = { resolve: settle(resolve), reject: settle(reject) };
      child.stdin.write(`${command}\n`);
    }).finally(() => {
      clearTimeout(idle);
      if (child) { idle = setTimeout(stop, idleMs); idle.unref?.(); }
    }));
    queue = turn.catch(() => {});
    return turn;
  }

  return Object.freeze({
    scan: async () => parseScan(await ask('scan')),
    close: (windows) => windows.length ? ask(`close ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`) : Promise.resolve(''),
    front: (window) => /^-?\d+$/.test(window) ? ask(`front ${window}`) : Promise.resolve(''),
    dispose: () => { stop(); }
  });
}

// #endregion

module.exports = { createWindowProbe, parseScan };
