/**
 * @module infrastructure/windows/application-icons
 * @description Icone originali dei programmi del catalogo, lette da Windows ad alta risoluzione per Control.
 * Sorgenti fisse: dal telefono non arriva mai un percorso, al telefono non ne esce nessuno.
 */
const fs = require('node:fs');
const path = require('node:path').win32;
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { DESKTOP_APPLICATIONS, resolveExecutable } = require('./desktop-application-catalog');

const ICON_SIZE = 160;
const MAX_ICON_BASE64 = 256 * 1024;
const RETRY_MS = 60_000;
/** App dello Store: il loro eseguibile è un segnaposto senza icona, quella vera sta nel pacchetto. */
const STORE_APPS = Object.freeze({
  notepad: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App',
  terminal: 'Microsoft.WindowsTerminal_8wekyb3d8bbwe!App'
});

// #region 01 — Lettura dalla shell di Windows

// Le sorgenti arrivano da una variabile d'ambiente in JSON: nessun percorso entra nel testo del comando.
const ICON_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices;
public static class NexusShellIcon {
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int type, width, height, stride; public short planes, bits; public IntPtr data; }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr bitmap); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, [MarshalAs(UnmanagedType.Interface)] out IFactory item);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr handle);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr handle, int size, out BITMAP value);
  public static string Read(string path, int size) {
    Guid id = typeof(IFactory).GUID; IFactory item; IntPtr handle;
    Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(path, IntPtr.Zero, ref id, out item));
    SIZE box; box.cx = size; box.cy = size;
    Marshal.ThrowExceptionForHR(item.GetImage(box, 4, out handle));
    try {
      BITMAP info; GetObject(handle, Marshal.SizeOf(typeof(BITMAP)), out info);
      if (info.bits != 32) throw new InvalidDataException();
      using (var shared = new Bitmap(info.width, info.height, info.stride, PixelFormat.Format32bppPArgb, info.data))
      using (var copy = new Bitmap(shared)) using (var memory = new MemoryStream()) {
        copy.RotateFlip(RotateFlipType.RotateNoneFlipY); // le bitmap della shell partono dal basso
        copy.Save(memory, ImageFormat.Png);
        return Convert.ToBase64String(memory.ToArray());
      }
    } finally { DeleteObject(handle); }
  }
}
'@
$found=@{}
foreach ($entry in (ConvertFrom-Json $env:NEXUS_ICON_SOURCES)) {
  foreach ($source in $entry.sources) {
    try { $found[$entry.id]=[NexusShellIcon]::Read($source,${ICON_SIZE}); break } catch { }
  }
}
ConvertTo-Json -Compress $found
`;

function iconSources({ env = process.env, exists = fs.existsSync, extra = {} } = {}) {
  const catalog = DESKTOP_APPLICATIONS.filter(({ id }) => id !== 'server-console').map(({ id }) => {
    const executable = resolveExecutable(id, { env, exists });
    if (!executable) return null;
    return { id, sources: [STORE_APPS[id] && `shell:AppsFolder\\${STORE_APPS[id]}`, executable].filter(Boolean) };
  }).filter(Boolean);
  return [...Object.entries(extra).map(([id, source]) => ({ id, sources: [source] })), ...catalog];
}

// #endregion

// #region 02 — Una lettura sola per tutta la vita del server

function createApplicationIcons({ env = process.env, extra = {}, execute = promisify(execFile), exists, now = Date.now } = {}) {
  let cached = null;
  let running = null;
  let retryAt = 0;

  async function extract() {
    const sources = iconSources({ env, exists, extra });
    const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout = '' } = await execute(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ICON_SCRIPT], {
      windowsHide: true, timeout: 8_000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
      env: { ...env, NEXUS_ICON_SOURCES: JSON.stringify(sources) }
    });
    const images = JSON.parse(String(stdout).trim() || '{}');
    return sources
      .filter(({ id }) => typeof images[id] === 'string' && images[id].length <= MAX_ICON_BASE64 && /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(images[id]))
      .map(({ id }) => Object.freeze({ id, png: images[id] }));
  }

  return Object.freeze({
    async read() {
      if (cached) return cached;
      if (running) return running;
      if (now() < retryAt) return [];
      running = extract().then((icons) => {
        if (icons.length) cached = icons;
        else retryAt = now() + RETRY_MS;
        return icons;
      }, (error) => { retryAt = now() + RETRY_MS; throw error; }).finally(() => { running = null; });
      return running;
    }
  });
}

// #endregion

module.exports = { createApplicationIcons, iconSources };
