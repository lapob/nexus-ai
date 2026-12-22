/**
 * @module infrastructure/windows/application-icons
 * @description Icone originali dei programmi del catalogo, lette da Windows ad alta risoluzione per Control.
 * Sorgenti fisse: dal telefono non arriva mai un percorso, al telefono non ne esce nessuno.
 */
const path = require('node:path').win32;
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { DESKTOP_APPLICATIONS, resolveExecutable } = require('./desktop-application-catalog');

const ICON_SIZE = 144;
const MAX_ICON_BASE64 = 256 * 1024;
const BATCH = 40;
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
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern uint ExtractIconEx(string file, int index, IntPtr[] large, IntPtr[] small, uint count);
  static bool Clear(Bitmap image, int x, int y) { return image.GetPixel(x, y).A < 8; }
  public static int Side;
  public static string Read(string path, int size) {
    // Senza un'icona propria Windows darebbe quella generica: meglio passare alla sorgente successiva.
    if (!path.StartsWith("shell:") && path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && ExtractIconEx(path, -1, null, null, 0) == 0) throw new InvalidDataException();
    Guid id = typeof(IFactory).GUID; IFactory item; IntPtr handle;
    Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(path, IntPtr.Zero, ref id, out item));
    SIZE box; box.cx = size; box.cy = size;
    // Di un programma serve l'icona, di un'immagine l'anteprima: altrimenti si vedrebbe l'icona del tipo di file.
    bool picture = path.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) || path.EndsWith(".png", StringComparison.OrdinalIgnoreCase);
    Marshal.ThrowExceptionForHR(item.GetImage(box, picture ? 8 : 4, out handle));
    try {
      BITMAP info; GetObject(handle, Marshal.SizeOf(typeof(BITMAP)), out info);
      if (info.bits != 32) throw new InvalidDataException();
      using (var shared = new Bitmap(info.width, info.height, info.stride, PixelFormat.Format32bppPArgb, info.data))
      using (var copy = new Bitmap(shared)) using (var memory = new MemoryStream()) {
        copy.RotateFlip(RotateFlipType.RotateNoneFlipY); // le bitmap della shell partono dal basso
        // Icona solo a 48 pixel: Windows la mette al centro di una cornice. Si richiede a misura, senza cornice.
        int w = copy.Width, h = copy.Height;
        if (size > 48 && w == size && h == size && !Clear(copy, 1, h / 2) && !Clear(copy, w / 2, 1) && Clear(copy, 8, h / 2) && Clear(copy, w / 2, 8) && Clear(copy, w - 9, h / 2)) return Read(path, 48);
        Side = Math.Max(w, h);
        copy.Save(memory, ImageFormat.Png);
        return Convert.ToBase64String(memory.ToArray());
      }
    } finally { DeleteObject(handle); }
  }
}
'@
$found=@{}
foreach ($entry in (ConvertFrom-Json $env:NEXUS_ICON_SOURCES)) {
  # Tra le sorgenti vince la più nitida: ci si ferma alla prima a grandezza piena.
  $best=0
  foreach ($source in $entry.sources) {
    try {
      $png=[NexusShellIcon]::Read($source,${ICON_SIZE}); $side=[NexusShellIcon]::Side
      if ($side -gt $best) { $best=$side; $found[$entry.id]=$png }
      if ($best -ge ${ICON_SIZE}) { break }
    } catch { }
  }
}
ConvertTo-Json -Compress $found
`;

/** Icone dei programmi con comandi propri; le altre voci portano le loro sorgenti. */
function catalogIconSources({ env = process.env, exists } = {}) {
  return DESKTOP_APPLICATIONS.filter(({ id }) => id !== 'server-console').map(({ id }) => {
    const executable = resolveExecutable(id, { env, exists });
    if (!executable) return null;
    return { id, sources: [STORE_APPS[id] && `shell:AppsFolder\\${STORE_APPS[id]}`, executable].filter(Boolean) };
  }).filter(Boolean);
}

// #endregion

// #region 02 — Lettura a gruppi

async function readApplicationIcons(sources, { env = process.env, execute = promisify(execFile) } = {}) {
  const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const icons = [];
  // A gruppi: una variabile d'ambiente non può superare i 32 KB.
  for (let index = 0; index < sources.length; index += BATCH) {
    const batch = sources.slice(index, index + BATCH);
    const { stdout = '' } = await execute(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ICON_SCRIPT], {
      windowsHide: true, timeout: 60_000, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      env: { ...env, NEXUS_ICON_SOURCES: JSON.stringify(batch) }
    });
    const images = JSON.parse(String(stdout).trim() || '{}');
    for (const { id } of batch) {
      const png = images[id];
      if (typeof png === 'string' && png.length <= MAX_ICON_BASE64 && /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(png)) icons.push({ id, png });
    }
  }
  return icons;
}

// #endregion

module.exports = { STORE_APPS, catalogIconSources, readApplicationIcons };
