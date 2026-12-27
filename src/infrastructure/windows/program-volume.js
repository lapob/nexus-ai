/**
 * @module infrastructure/windows/program-volume
 * @description Il volume di ogni programma, lo stesso del mixer di Windows. Un programma con più finestre, o che suona in più
 * uscite, è una voce sola. Il nome del processo resta sul PC: fuori va un identificativo breve e il nome da leggere.
 */
const crypto = require('node:crypto');

// #region Sessioni audio di Windows
/** Usa le interfacce audio dichiarate in `media-remote`: i due testi si compilano insieme. */
const PROGRAM_TYPE = String.raw`
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")] interface ISessionManager { void a(); void b(); void GetSessionEnumerator(out ISessionList list); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")] interface ISessionList { void GetCount(out int count); void GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")] interface ISession {
  [PreserveSig] int GetState(out int state); void b(); void c(); void d(); void e(); void f(); void g(); void h(); void i(); void j(); void k(); [PreserveSig] int GetProcessId(out int pid); [PreserveSig] int IsSystemSounds(); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8")] interface ISessionVolume {
  void SetLevel(float level, ref Guid context); void GetLevel(out float level); void SetMute([MarshalAs(UnmanagedType.Bool)] bool on, ref Guid context); void GetMute([MarshalAs(UnmanagedType.Bool)] out bool on); }
public static class NexusPrograms {
  const int LookAgain = 1500, Most = 12;
  sealed class One { public string Key, Name; public readonly List<ISessionVolume> Volumes = new List<ISessionVolume>(); }
  static readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
  static Dictionary<int, string[]> names = new Dictionary<int, string[]>();
  static List<One> all = new List<One>();
  static long lookedAt = -LookAgain;
  static string[] Who(int pid) {
    try {
      using (var process = System.Diagnostics.Process.GetProcessById(pid)) {
        string key = process.ProcessName, name = "";
        try { name = process.MainModule.FileVersionInfo.FileDescription ?? ""; } catch { }
        return new[] { key.ToLowerInvariant(), name.Trim() == "" ? key : name.Trim() };
      }
    } catch { return new[] { "", "" }; }
  }
  static void Look() {
    if (clock.ElapsedMilliseconds - lookedAt < LookAgain) return;
    lookedAt = clock.ElapsedMilliseconds;
    var found = new SortedDictionary<string, One>(StringComparer.Ordinal); var known = new Dictionary<int, string[]>();
    foreach (var device in NexusAudio.Devices()) try {
      object raw; var id = typeof(ISessionManager).GUID; device.Activate(ref id, 23, IntPtr.Zero, out raw);
      ISessionList list; int count; ((ISessionManager)raw).GetSessionEnumerator(out list); list.GetCount(out count);
      for (int index = 0; index < count; index++) {
        object one; list.GetSession(index, out one); var session = (ISession)one; int state, pid;
        if (session.GetState(out state) != 0 || state == 2 || session.IsSystemSounds() == 0 || session.GetProcessId(out pid) < 0 || pid == 0) continue;
        string[] who; if (!known.TryGetValue(pid, out who)) known[pid] = who = names.TryGetValue(pid, out who) ? who : Who(pid);
        // Il mixer ha già i suoi canali: qui sarebbe un doppione.
        if (who[0] == "" || who[0].StartsWith("voicemeeter") || who[0] == "audiodg") continue;
        One entry; if (!found.TryGetValue(who[0], out entry)) found[who[0]] = entry = new One { Key = who[0], Name = who[1] };
        entry.Volumes.Add((ISessionVolume)one);
      }
    } catch { }
    names = known; all = new List<One>(found.Values);
  }
  public static List<object> Read() {
    Look(); var result = new List<object>();
    foreach (var one in all) try {
      float top = 0f; bool muted = true;
      foreach (var volume in one.Volumes) { float level; bool off; volume.GetLevel(out level); volume.GetMute(out off); top = Math.Max(top, level); muted &= off; }
      result.Add(new Dictionary<string, object> { { "key", one.Key }, { "name", one.Name }, { "volume", (int)Math.Round(top * 100) }, { "muted", muted } });
      if (result.Count == Most) break;
    } catch { lookedAt = -LookAgain; }
    return result;
  }
  static One Find(string key) { Look(); foreach (var one in all) if (one.Key == key) return one; throw new InvalidOperationException(); }
  public static void Set(string key, int percent) { var none = Guid.Empty; foreach (var volume in Find(key).Volumes) { volume.SetLevel(percent / 100f, ref none); if (percent > 0) volume.SetMute(false, ref none); } }
  public static void Mute(string key, bool on) { var none = Guid.Empty; foreach (var volume in Find(key).Volumes) volume.SetMute(on, ref none); }
}`;

// #endregion

// #region Comandi e stato pubblico

const PROGRAM_ID = /^[0-9a-f]{12}$/;
const clean = (value, limit) => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const programId = (key) => crypto.createHash('sha256').update(`programma:${key}`).digest('hex').slice(0, 12);

/** Un programma e una sola cosa da cambiare: volume o muto. Null se non è un comando valido. */
function normalizeProgram(value) {
  const id = String(value?.id || '');
  if (!PROGRAM_ID.test(id)) return null;
  if (Number.isInteger(value.volume) && value.volume >= 0 && value.volume <= 100) return Object.freeze({ id, volume: value.volume });
  if (typeof value.muted === 'boolean') return Object.freeze({ id, muted: value.muted });
  return null;
}

function publicPrograms(list) {
  return (Array.isArray(list) ? list : []).filter((entry) => entry?.key).slice(0, 12).map((entry) => ({
    id: programId(entry.key), name: clean(entry.name, 40) || 'Programma', volume: Math.max(0, Math.min(100, Math.round(Number(entry.volume) || 0))), muted: entry.muted === true
  }));
}

// #endregion

module.exports = { PROGRAM_TYPE, normalizeProgram, programId, publicPrograms };