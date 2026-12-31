/**
 * @module infrastructure/windows/window-probe
 * @description Osservatore delle finestre: un solo processo di supporto, acceso alla prima domanda e chiuso dopo un
 * minuto senza richieste. Legge finestre e processi in pochi millisecondi, senza avviare PowerShell ogni volta.
 */
const path = require('node:path').win32;
const { spawn } = require('node:child_process');

const IDLE_MS = 60_000;
const ANSWER_MS = 6_000;
/** Lato lungo dell'anteprima: nitida su un telefono, leggera da spedire. */
const LOOK_SIDE = 1_440;

// #region 01 — Programma di supporto

const PROBE_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.Runtime.InteropServices; using System.Text;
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
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetStyle(IntPtr window, int index);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int length, StringBuilder name);
  [StructLayout(LayoutKind.Sequential)] struct Box { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box box);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetFrame(IntPtr window, int attribute, out Box box, int size);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr surface, uint flags);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  delegate bool MonitorProc(IntPtr monitor, IntPtr context, IntPtr area, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] struct Screen { public int Size; public Box Full, Work; public uint Flags; }
  [StructLayout(LayoutKind.Sequential)] struct Placement { public int Length, Flags, Show, MinX, MinY, MaxX, MaxY; public Box Normal; }
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr context, IntPtr clip, MonitorProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref Screen info);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref Box box, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr window, ref Placement placement);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [StructLayout(LayoutKind.Sequential)] struct Spot { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Spot spot);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Spot spot, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  static Screen Info(IntPtr monitor) { var info = new Screen(); info.Size = Marshal.SizeOf(typeof(Screen)); GetMonitorInfo(monitor, ref info); return info; }
  // Da sinistra a destra, poi dall'alto: lo stesso ordine con cui si guardano sulla scrivania.
  static List<IntPtr> Screens() {
    var list = new List<IntPtr>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr monitor, IntPtr context, IntPtr area, IntPtr data) { list.Add(monitor); return true; }, IntPtr.Zero);
    list.Sort(delegate(IntPtr a, IntPtr b) { Box one = Info(a).Full, two = Info(b).Full; return one.Left != two.Left ? one.Left.CompareTo(two.Left) : one.Top.CompareTo(two.Top); });
    return list;
  }
  // Ridotta a icona, una finestra sta dove tornerebbe.
  static IntPtr Where(IntPtr window) {
    if (!IsIconic(window)) return MonitorFromWindow(window, 2);
    var placement = new Placement(); placement.Length = Marshal.SizeOf(typeof(Placement));
    return GetWindowPlacement(window, ref placement) ? MonitorFromRect(ref placement.Normal, 2) : MonitorFromWindow(window, 2);
  }
  static int Shift(int place, int size, int from, int fromSize, int to, int toSize) {
    // Stessa posizione in proporzione; se avanza spazio la finestra resta tutta dentro.
    double share = fromSize == size ? 0 : (double)(place - from) / (fromSize - size);
    return size >= toSize ? to : to + (int)Math.Round(Math.Max(0, Math.Min(1, share)) * (toSize - size));
  }
  // La finestra più vicina a chi guarda passa al monitor seguente, grande e ingrandita com'era.
  public static string Move(string[] handles) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var screens = Screens(); if (screens.Count < 2) return "N\tsingle\n";
    var window = new IntPtr(long.Parse(handles[0]));
    foreach (var handle in handles) { var candidate = new IntPtr(long.Parse(handle)); if (!IsIconic(candidate)) { window = candidate; break; } }
    if (IsHungAppWindow(window)) return "N\tbusy\n";
    int next = (Math.Max(0, screens.IndexOf(Where(window))) + 1) % screens.Count;
    Screen from = Info(Where(window)), to = Info(screens[next]);
    if (IsIconic(window)) ShowWindow(window, 9);
    bool zoomed = IsZoomed(window); Box box;
    if (!GetWindowRect(window, out box)) return "N\tclosed\n";
    bool whole = !zoomed && box.Left <= from.Full.Left && box.Top <= from.Full.Top && box.Right >= from.Full.Right && box.Bottom >= from.Full.Bottom;
    if (zoomed) { ShowWindow(window, 9); GetWindowRect(window, out box); }
    int width = whole ? to.Full.Right - to.Full.Left : Math.Min(box.Right - box.Left, to.Work.Right - to.Work.Left);
    int height = whole ? to.Full.Bottom - to.Full.Top : Math.Min(box.Bottom - box.Top, to.Work.Bottom - to.Work.Top);
    int x = whole ? to.Full.Left : Shift(box.Left, box.Right - box.Left, from.Work.Left, from.Work.Right - from.Work.Left, to.Work.Left, to.Work.Right - to.Work.Left);
    int y = whole ? to.Full.Top : Shift(box.Top, box.Bottom - box.Top, from.Work.Top, from.Work.Bottom - from.Work.Top, to.Work.Top, to.Work.Bottom - to.Work.Top);
    SetWindowPos(window, IntPtr.Zero, x, y, width, height, 0x0010);
    if (zoomed) ShowWindow(window, 3);
    for (int wait = 0; wait < 12; wait++) { if (screens.IndexOf(MonitorFromWindow(window, 2)) == next) return "M\t" + next + "\n"; System.Threading.Thread.Sleep(50); }
    return "N\tdenied\n";
  }
  // Avvisi e finestre senza il loro pulsante non si riducono: farlo le lascerebbe a terra, fuori dalla barra.
  static bool Shrinks(IntPtr window) { return (GetStyle(window, -16) & 0x20000) != 0; }
  // Tutte le finestre dell'app vanno nella barra; conta solo se ci sono arrivate davvero.
  public static string Tuck(string[] handles) {
    var windows = new List<IntPtr>();
    foreach (var handle in handles) { var window = new IntPtr(long.Parse(handle)); if (!IsIconic(window) && Shrinks(window)) windows.Add(window); }
    if (windows.Count == 0) return "N\tdenied\n";
    foreach (var window in windows) { if (IsHungAppWindow(window)) return "N\tbusy\n"; ShowWindow(window, 6); }
    for (int wait = 0; wait < 12; wait++) { if (windows.TrueForAll(IsIconic)) return "M\t1\n"; System.Threading.Thread.Sleep(50); }
    return "N\tdenied\n";
  }
  // La scrivania si libera: chi non risponde o appartiene a un amministratore resta dov'è. Quella davanti per ultima, così il fuoco non salta dall'una all'altra.
  public static string Sweep(string[] handles) {
    IntPtr front = GetForegroundWindow(); var windows = new List<IntPtr>();
    foreach (var handle in handles) { var window = new IntPtr(long.Parse(handle)); if (!IsIconic(window) && Shrinks(window) && !IsHungAppWindow(window)) windows.Add(window); }
    foreach (var window in windows) if (window != front) ShowWindowAsync(window, 7);
    if (windows.Contains(front)) ShowWindowAsync(front, 6);
    return Settled(windows, true);
  }
  // Tornano nell'ordine in cui erano, dalla più lontana a quella che stava davanti.
  public static string Unsweep(string[] handles) {
    var windows = new List<IntPtr>();
    for (int index = handles.Length - 1; index >= 0; index--) { var window = new IntPtr(long.Parse(handles[index])); if (IsIconic(window) && !IsHungAppWindow(window)) windows.Add(window); }
    foreach (var window in windows) ShowWindow(window, 9);
    if (windows.Count > 0) Front(windows[windows.Count - 1].ToInt64());
    return Settled(windows, false);
  }
  static string Settled(List<IntPtr> windows, bool down) {
    for (int wait = 0; wait < 16 && !windows.TrueForAll(delegate(IntPtr window) { return IsIconic(window) == down; }); wait++) System.Threading.Thread.Sleep(50);
    var text = new StringBuilder("D");
    foreach (var window in windows) if (IsIconic(window) == down) text.Append('\t').Append(window.ToInt64());
    return text.Append('\n').ToString();
  }
  static IntPtr Nearest(string[] handles, int from, int until) {
    for (int index = from; index < until; index++) { var candidate = new IntPtr(long.Parse(handles[index])); if (!IsIconic(candidate)) return candidate; }
    return new IntPtr(long.Parse(handles[from]));
  }
  // Windows disegna attorno alle finestre un bordo che non si vede: senza toglierlo dal conto resterebbe una fessura.
  static bool Fit(IntPtr window, int left, int top, int right, int bottom) {
    if (IsIconic(window) || IsZoomed(window)) ShowWindow(window, 9);
    bool moved = false;
    // La seconda volta corregge chi cambia misura passando a un monitor con altri ingrandimenti.
    for (int pass = 0; pass < 2; pass++) {
      Box outer, frame;
      if (!GetWindowRect(window, out outer)) return false;
      if (DwmGetFrame(window, 9, out frame, 16) != 0) frame = outer;
      moved = SetWindowPos(window, IntPtr.Zero, left - (frame.Left - outer.Left), top - (frame.Top - outer.Top),
        right - left + (outer.Right - outer.Left) - (frame.Right - frame.Left), bottom - top + (outer.Bottom - outer.Top) - (frame.Bottom - frame.Top), 0x0014);
      System.Threading.Thread.Sleep(60);
    }
    return moved;
  }
  // Le due finestre si dividono il monitor della prima: fianco a fianco, una sopra l'altra se lo schermo è in verticale.
  public static string Pair(string[] parts) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    int count = int.Parse(parts[0]);
    IntPtr first = Nearest(parts, 1, 1 + count), second = Nearest(parts, 1 + count, parts.Length);
    if (first == second) return "N\tclosed\n";
    if (IsHungAppWindow(first) || IsHungAppWindow(second)) return "N\tbusy\n";
    IntPtr monitor = Where(first); Box work = Info(monitor).Work;
    bool tall = work.Bottom - work.Top > work.Right - work.Left;
    int x = (work.Left + work.Right) / 2, y = (work.Top + work.Bottom) / 2;
    bool done = Fit(first, work.Left, work.Top, tall ? work.Right : x, tall ? y : work.Bottom);
    done &= Fit(second, tall ? work.Left : x, tall ? y : work.Top, work.Right, work.Bottom);
    if (!done) return "N\tdenied\n";
    Front(first.ToInt64()); Front(second.ToInt64());
    return "M\t" + Screens().IndexOf(monitor) + "\n";
  }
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
  // Dove si sta lavorando: il monitor della finestra davanti; sulla scrivania vuota, quello del puntatore.
  static IntPtr Watched(IntPtr front) {
    Spot spot;
    if (front != IntPtr.Zero && front != GetShellWindow() && Title(front).Length > 0) return Where(front);
    return GetCursorPos(out spot) ? MonitorFromPoint(spot, 2) : IntPtr.Zero;
  }
  public static string Scan() {
    var screens = Screens();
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
      text.Append("W\t").Append(window.ToInt64()).Append('\t').Append(Owner(window, paths)).Append('\t').Append(Console(window)).Append('\t').Append(screens.IndexOf(Where(window))).Append('\t').Append(IsIconic(window) ? 1 : Shrinks(window) ? 0 : 2).Append('\n');
      return true;
    }, IntPtr.Zero);
    text.Append("S\t").Append(screens.Count).Append('\n');
    IntPtr front = GetForegroundWindow();
    // Appena ridotta a icona, Windows la dice ancora davanti: non lo è.
    if (front != IntPtr.Zero && IsIconic(front)) front = IntPtr.Zero;
    text.Append("F\t").Append(front == IntPtr.Zero ? 0 : Owner(front, paths)).Append('\t').Append(front == IntPtr.Zero ? 0 : Console(front)).Append('\t').Append(screens.IndexOf(Watched(front))).Append('\n');
    return text.ToString();
  }
  // Un'immagine della finestra più grande tra quelle date, ridotta e in memoria: la finestra non si sposta e non passa davanti.
  public static string Look(string[] handles, int side) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    IntPtr best = IntPtr.Zero; Box frame = new Box(); long area = 0; bool iconic = false;
    foreach (var handle in handles) {
      var window = new IntPtr(long.Parse(handle)); Box box;
      if (IsIconic(window)) { iconic = true; continue; }
      if (DwmGetFrame(window, 9, out box, 16) != 0 && !GetWindowRect(window, out box)) continue;
      long size = (long)(box.Right - box.Left) * (box.Bottom - box.Top);
      if (size > area) { area = size; best = window; frame = box; }
    }
    if (best == IntPtr.Zero) return iconic ? "N\tminimized\n" : "N\tclosed\n";
    if (IsHungAppWindow(best)) return "N\tbusy\n";
    Box outer; if (!GetWindowRect(best, out outer)) return "N\tclosed\n";
    using (var full = new Bitmap(Math.Max(1, outer.Right - outer.Left), Math.Max(1, outer.Bottom - outer.Top), PixelFormat.Format32bppRgb)) {
      bool drawn;
      using (var canvas = Graphics.FromImage(full)) { IntPtr surface = canvas.GetHdc(); drawn = PrintWindow(best, surface, 2); canvas.ReleaseHdc(surface); }
      if (!drawn) return "N\thidden\n";
      int width = frame.Right - frame.Left, height = frame.Bottom - frame.Top;
      double scale = Math.Min(1.0, (double)side / Math.Max(width, height));
      using (var small = new Bitmap(Math.Max(1, (int)Math.Round(width * scale)), Math.Max(1, (int)Math.Round(height * scale)), PixelFormat.Format24bppRgb)) {
        using (var canvas = Graphics.FromImage(small)) {
          canvas.InterpolationMode = InterpolationMode.HighQualityBicubic; canvas.PixelOffsetMode = PixelOffsetMode.HighQuality;
          canvas.DrawImage(full, new Rectangle(0, 0, small.Width, small.Height), new Rectangle(frame.Left - outer.Left, frame.Top - outer.Top, width, height), GraphicsUnit.Pixel);
        }
        // Tutta di un nero solo: il programma vieta la cattura o non ha disegnato nulla.
        bool blank = true;
        for (int y = 0; blank && y < small.Height; y += Math.Max(1, small.Height / 24)) for (int x = 0; blank && x < small.Width; x += Math.Max(1, small.Width / 24)) { var dot = small.GetPixel(x, y); blank = dot.R + dot.G + dot.B < 6; }
        if (blank) return "N\thidden\n";
        using (var stream = new System.IO.MemoryStream()) {
          var quality = new EncoderParameters(1); quality.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 78L);
          small.Save(stream, Array.Find(ImageCodecInfo.GetImageEncoders(), delegate(ImageCodecInfo codec) { return codec.MimeType == "image/jpeg"; }), quality);
          return "J\t" + small.Width + "\t" + small.Height + "\t" + Convert.ToBase64String(stream.ToArray()) + "\n";
        }
      }
    }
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
    elseif ($parts[0] -eq 'look') { [Console]::Out.Write([NexusWindows]::Look([string[]]$parts[2..($parts.Count-1)], [int]$parts[1])) }
    elseif ($parts[0] -eq 'move') { [Console]::Out.Write([NexusWindows]::Move([string[]]$parts[1..($parts.Count-1)])) }
    elseif ($parts[0] -eq 'tuck') { [Console]::Out.Write([NexusWindows]::Tuck([string[]]$parts[1..($parts.Count-1)])) }
    elseif ($parts[0] -eq 'sweep') { [Console]::Out.Write([NexusWindows]::Sweep([string[]]$parts[1..($parts.Count-1)])) }
    elseif ($parts[0] -eq 'unsweep') { [Console]::Out.Write([NexusWindows]::Unsweep([string[]]$parts[1..($parts.Count-1)])) }
    elseif ($parts[0] -eq 'pair') { [Console]::Out.Write([NexusWindows]::Pair([string[]]$parts[1..($parts.Count-1)])) }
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
  let monitors = 0;
  let active = -1;
  for (const line of String(text).split('\n')) {
    const [type, first, second, family, file, held] = line.replace(/\r$/, '').split('\t');
    if (type === 'P' && file) processes.set(Number(first), { id: Number(first), memoryMb: Number(second) || 0, family, file: file.toLowerCase() });
    else if (type === 'W') windows.push({ window: first, process: Number(second), console: family === '1', ...(Number(file) >= 0 && file ? { monitor: Number(file) } : {}), ...(held === '1' ? { iconic: true } : held === '2' ? { fixed: true } : {}) });
    else if (type === 'S') monitors = Number(first) || 0;
    else if (type === 'F') { foreground = Number(first); foregroundConsole = second === '1'; active = family === undefined || family === '' ? -1 : Number(family); }
  }
  return { processes, windows, foreground, foregroundConsole, monitors, active };
}

/** Immagine della finestra, oppure il motivo per cui non c'è. */
function parseLook(text) {
  const [type, first, second, jpeg] = String(text).trim().split('\t');
  if (type === 'J' && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(jpeg || '')) return { width: Number(first), height: Number(second), jpeg };
  return { reason: type === 'N' ? first : 'hidden' };
}

/** Monitor di arrivo, oppure il motivo per cui la finestra non si è mossa. */
function parseMove(text) {
  const [type, value] = String(text).trim().split('\t');
  return type === 'M' && /^\d+$/.test(value) ? { monitor: Number(value) } : { reason: type === 'N' ? value : 'denied' };
}

/** Le finestre che Windows conferma arrivate dove si voleva. */
function parseSettled(text) {
  const [type, ...windows] = String(text).trim().split('\t');
  return type === 'D' ? windows.filter((id) => /^-?\d+$/.test(id)) : [];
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
    look: async (windows, side = LOOK_SIDE) => parseLook(await ask(`look ${side} ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`)),
    close: (windows) => windows.length ? ask(`close ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`) : Promise.resolve(''),
    move: async (windows) => parseMove(await ask(`move ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`)),
    tuck: async (windows) => parseMove(await ask(`tuck ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`)),
    sweep: async (windows) => parseSettled(await ask(`sweep ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`)),
    unsweep: async (windows) => parseSettled(await ask(`unsweep ${windows.filter((id) => /^-?\d+$/.test(id)).join(' ')}`)),
    /** La prima a sinistra e la seconda a destra, sul monitor della prima. */
    pair: async (first, second) => {
      const [left, right] = [first, second].map((windows) => windows.filter((id) => /^-?\d+$/.test(id)));
      return left.length && right.length ? parseMove(await ask(`pair ${left.length} ${[...left, ...right].join(' ')}`)) : { reason: 'closed' };
    },
    front: (window) => /^-?\d+$/.test(window) ? ask(`front ${window}`) : Promise.resolve(''),
    dispose: () => { stop(); }
  });
}

// #endregion

module.exports = { createWindowProbe, parseLook, parseMove, parseScan, parseSettled };
