/**
 * @module infrastructure/windows/display-state
 * @description Monitor collegati: accesi o in attesa e luminosità, chiesti al monitor stesso (DDC/CI).
 *
 * Gira nella sessione dell'utente (ponte Presence): il servizio non vede gli schermi. Sola lettura: non cambia mai
 * un'impostazione. Nessun nome o numero di serie.
 */
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const MAX_DISPLAYS = 8;

// #region 01 — Lettura dai monitor

/** Codici DDC: 0x10 luminosità, 0xD6 alimentazione (1 = acceso). */
const DISPLAY_SCRIPT = String.raw`
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class NexusDisplays {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Physical { public IntPtr Handle; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Name; }
  delegate bool Each(IntPtr monitor, IntPtr context, IntPtr area, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr context, IntPtr clip, Each each, IntPtr data);
  [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr monitor, out uint count);
  [DllImport("dxva2.dll", CharSet = CharSet.Unicode)] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr monitor, uint count, [Out] Physical[] list);
  [DllImport("dxva2.dll")] static extern bool GetVCPFeatureAndVCPFeatureReply(IntPtr handle, byte code, IntPtr type, out uint value, out uint maximum);
  [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitors(uint count, Physical[] list);
  public static string Read() {
    var text = new StringBuilder();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (monitor, context, area, data) => {
      uint count; if (!GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, out count) || count == 0) return true;
      var list = new Physical[count]; if (!GetPhysicalMonitorsFromHMONITOR(monitor, count, list)) return true;
      foreach (var item in list) {
        uint value, maximum;
        string light = GetVCPFeatureAndVCPFeatureReply(item.Handle, 0x10, IntPtr.Zero, out value, out maximum) && maximum > 0 ? (value * 100 / maximum).ToString() : "";
        string power = GetVCPFeatureAndVCPFeatureReply(item.Handle, 0xD6, IntPtr.Zero, out value, out maximum) ? value.ToString() : "";
        text.Append(light + "," + power + ";");
      }
      DestroyPhysicalMonitors(count, list);
      return true;
    }, IntPtr.Zero);
    return text.ToString();
  }
}
'@
[Console]::Out.Write([NexusDisplays]::Read())
`;

/** «100,1;,;» → un elemento per monitor; `null` dove il monitor non risponde. */
function parseDisplays(text) {
  return String(text || '').trim().split(';').filter((item) => /^\d{0,3},\d{0,3}$/.test(item)).slice(0, MAX_DISPLAYS).map((item) => {
    const [light, power] = item.split(',');
    return { brightness: light === '' ? null : Math.min(100, Number(light)), on: power === '' ? null : Number(power) === 1 };
  });
}

async function readDisplays({ run = promisify(execFile) } = {}) {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(DISPLAY_SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024 });
  return { displays: parseDisplays(stdout) };
}

// #endregion

// #region 02 — Ultimo stato noto al servizio

/** Chiede lo stato ogni cinque minuti e conserva l'ultima risposta per un quarto d'ora. */
function createDisplayWatch({ read, now = Date.now, everyMs = 5 * 60_000, holdMs = 16 * 60_000 }) {
  let askedAt = 0, latest = null;
  return () => {
    if (!askedAt || now() - askedAt >= everyMs) {
      askedAt = now();
      Promise.resolve().then(read).then((value) => { if (Array.isArray(value?.displays)) latest = { at: now(), displays: value.displays.slice(0, MAX_DISPLAYS) }; }).catch(() => {});
    }
    return latest && now() - latest.at <= holdMs ? latest.displays : null;
  };
}

// #endregion

module.exports = { createDisplayWatch, parseDisplays, readDisplays };
