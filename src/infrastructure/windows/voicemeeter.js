/**
 * @module infrastructure/windows/voicemeeter
 * @description Il mixer Voicemeeter, comandato con la sua libreria ufficiale già installata sul PC. Quando l'audio di
 * Windows passa da lui, il volume che conta è quello delle sue uscite: il cursore di Windows non cambia ciò che si sente.
 * Vale per le tre versioni; senza Voicemeeter, o se è chiuso, il telecomando resta quello di Windows.
 */

const FLOOR = -60;
const CEILING = 12;
const CHANNEL = /^[sb][0-7]$/;
const BUS = /^b[0-7]$/;

// #region 01 — Libreria del mixer

const MIXER_TYPE = String.raw`
public static class NexusMixer {
  const string Lib = "VoicemeeterRemote64.dll";
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr LoadLibrary(string path);
  [DllImport(Lib)] static extern int VBVMR_Login(); [DllImport(Lib)] static extern int VBVMR_Logout();
  [DllImport(Lib)] static extern int VBVMR_GetVoicemeeterType(out int type); [DllImport(Lib)] static extern int VBVMR_IsParametersDirty();
  [DllImport(Lib, CharSet = CharSet.Ansi)] static extern int VBVMR_GetParameterFloat(string name, out float value);
  [DllImport(Lib, CharSet = CharSet.Unicode)] static extern int VBVMR_GetParameterStringW([MarshalAs(UnmanagedType.LPStr)] string name, [Out, MarshalAs(UnmanagedType.LPArray, SizeConst = 512)] char[] value);
  [DllImport(Lib, CharSet = CharSet.Ansi)] static extern int VBVMR_SetParameters(string script);
  [DllImport(Lib)] static extern int VBVMR_GetLevel(int type, int channel, out float value);
  // Canali fisici, canali dei programmi, uscite A, uscite B: normale, Banana, Potato.
  static readonly int[][] Shapes = { null, new[] { 2, 1, 1, 1 }, new[] { 3, 2, 3, 2 }, new[] { 5, 3, 5, 3 } };
  static readonly double[] Offsets = new double[8];
  static bool opened;
  static int[] shape;
  public static void Open(string folder) {
    if (LoadLibrary(System.IO.Path.Combine(folder, Lib)) == IntPtr.Zero) return;
    opened = VBVMR_Login() >= 0;
    if (opened && On()) Wait(600);
  }
  public static void Close() { if (opened) VBVMR_Logout(); opened = false; }
  /** Il mixer è aperto adesso. */
  public static bool On() { int type = 0; shape = opened && VBVMR_GetVoicemeeterType(out type) == 0 && type > 0 && type < 4 ? Shapes[type] : null; return shape != null; }
  /** Una scrittura si rilegge giusta solo dopo che il mixer ha detto di averla presa. */
  static void Wait(int most) {
    var clock = System.Diagnostics.Stopwatch.StartNew();
    while (VBVMR_IsParametersDirty() != 1 && clock.ElapsedMilliseconds < most) System.Threading.Thread.Sleep(5);
    while (VBVMR_IsParametersDirty() == 1 && clock.ElapsedMilliseconds < most) System.Threading.Thread.Sleep(5);
  }
  static float Number(string name) { float value; return VBVMR_GetParameterFloat(name, out value) == 0 ? value : 0f; }
  static string Text(string name) { var value = new char[512]; if (VBVMR_GetParameterStringW(name, value) != 0) return ""; var text = new string(value); int end = text.IndexOf('\0'); return end < 0 ? text : text.Substring(0, end); }
  static void Write(string script) { VBVMR_SetParameters(script); Wait(150); }
  static string Gain(string target, double value) { return target + ".Gain=" + Decimal(Math.Max(-60, Math.Min(12, value))) + ";"; }
  static string Decimal(double value) { return value.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture); }
  static string Name(string id) { return (id[0] == 's' ? "Strip[" : "Bus[") + id[1] + "]"; }
  static string Tag(int bus) { return bus < shape[2] ? "A" + (bus + 1) : "B" + (bus - shape[2] + 1); }
  /** Le uscite che si sentono davvero: quelle con una scheda collegata. */
  static List<int> Heard() {
    var heard = new List<int>();
    for (int bus = 0; bus < shape[2]; bus++) if (Text("Bus[" + bus + "].device.name") != "") heard.Add(bus);
    if (heard.Count == 0) heard.Add(0);
    return heard;
  }
  /** Le uscite che si stavano ascoltando; se non si sa, tutte. */
  static List<int> Chosen(List<int> heard, int[] on) { var kept = heard.FindAll(bus => Array.IndexOf(on, bus) >= 0); return kept.Count > 0 ? kept : heard; }
  static string Hush(int bus, bool on) { return "Bus[" + bus + "].Mute=" + (on ? 1 : 0) + ";"; }
  /** Volume generale: si muovono solo le uscite che si ascoltano, insieme e con la differenza che avevano; le altre tengono il loro livello. */
  public static void Volume(int percent, int[] on) {
    var heard = Chosen(Heard(), on); double top = -60, low = 12; var gains = new double[8];
    foreach (int bus in heard) { gains[bus] = Number("Bus[" + bus + "].Gain"); top = Math.Max(top, gains[bus]); low = Math.Min(low, gains[bus]); }
    if (low > -59.9) foreach (int bus in heard) Offsets[bus] = gains[bus] - top;
    var script = "";
    foreach (int bus in heard) script += Gain("Bus[" + bus + "]", percent * .6 - 60 + Offsets[bus]);
    if (percent > 0 && heard.TrueForAll(bus => Number("Bus[" + bus + "].Mute") > 0)) foreach (int bus in heard) script += Hush(bus, false);
    Write(script);
  }
  public static void Mute(bool silent, int[] on) { var script = ""; var heard = Heard(); foreach (int bus in silent ? heard : Chosen(heard, on)) script += Hush(bus, silent); Write(script); }
  /** Si ascolta da un'uscita sola. */
  public static void Listen(int only) { var script = ""; foreach (int bus in Heard()) script += Hush(bus, bus != only); Write(script); }
  public static void SetGain(string id, double value) { Write(Gain(Name(id), value)); }
  public static void SetMute(string id, bool on) { Write(Name(id) + ".Mute=" + (on ? 1 : 0) + ";"); }
  public static void SetRoute(string id, string bus, bool on) { int index = bus[1] - '0'; if (index < shape[2] + shape[3]) Write(Name(id) + "." + Tag(index) + "=" + (on ? 1 : 0) + ";"); }
  static bool Physical(string id) { return id[0] == 's' && id[1] - '0' < shape[0]; }
  /** I canali dei programmi hanno tre toni; le uscite, e in Potato i microfoni, sei bande su ogni lato. */
  static bool Banded(string id) { return shape != Shapes[1] && (id[0] == 'b' || shape == Shapes[3] && Physical(id)); }
  static bool Toned(string id) { return id[0] == 's' && !Physical(id); }
  static string Bands(string id, int band, double value) {
    var script = ""; var name = Name(id); value = Math.Max(-12, Math.Min(12, value));
    if (Toned(id)) return band < 3 ? name + ".EQGain" + (band + 1) + "=" + Decimal(value) + ";" : "";
    if (Banded(id)) for (int side = 0; side < (id[0] == 'b' ? 8 : 2); side++) script += name + ".EQ.channel[" + side + "].cell[" + band + "].gain=" + Decimal(value) + ";";
    return script;
  }
  /** Una banda che si muove deve sentirsi: se l'equalizzatore del canale era spento si accende. */
  public static void SetBand(string id, int band, double value) { Write(Bands(id, band, value) + (Banded(id) ? Name(id) + ".EQ.on=1;" : "")); }
  public static void Flatten(string id) { var script = ""; for (int band = 0; band < 6; band++) script += Bands(id, band, 0); Write(script); }
  /** Tutta la curva di un'uscita in una volta. */
  public static void SetCurve(string id, bool on, double[] gains) { if (!Banded(id)) return; var script = ""; for (int band = 0; band < Math.Min(6, gains.Length); band++) script += Bands(id, band, gains[band]); Write(script + Name(id) + ".EQ.on=" + (on ? 1 : 0) + ";"); }
  public static void SetSwitch(string id, string what, bool on) { Write(Name(id) + "." + what + "=" + (on ? 1 : 0) + ";"); }
  public static void SetVoice(string id, string what, double value) { if (Physical(id)) Write(Name(id) + "." + what + "=" + Decimal(Math.Max(0, Math.Min(10, value))) + ";"); }
  public static void Restart() { VBVMR_SetParameters("Command.Restart=1;"); }
  /** Toni, effetti della voce e interruttori: solo quelli che questa versione del mixer ha davvero. */
  static Dictionary<string, object> Finish(Dictionary<string, object> one, string id, string name) {
    if (Toned(id)) one["eq"] = new Dictionary<string, object> { { "gains", new[] { Number(name + ".EQGain1"), Number(name + ".EQGain2"), Number(name + ".EQGain3") } } };
    else if (Banded(id)) {
      var gains = new float[6]; var centers = new float[6];
      for (int band = 0; band < 6; band++) { var cell = name + ".EQ.channel[0].cell[" + band + "]."; gains[band] = Number(cell + "gain"); centers[band] = Number(cell + "f"); }
      one["eq"] = new Dictionary<string, object> { { "on", Number(name + ".EQ.on") > 0 }, { "gains", gains }, { "bands", centers } };
    }
    if (id[0] == 's') one["solo"] = Number(name + ".Solo") > 0;
    if (!Toned(id)) one["mono"] = Number(name + ".Mono") > 0;
    if (Physical(id) && shape != Shapes[1]) one["voice"] = shape == Shapes[3] ? new[] { Number(name + ".Comp"), Number(name + ".Gate"), Number(name + ".Denoiser") } : new[] { Number(name + ".Comp"), Number(name + ".Gate") };
    return one;
  }
  static Dictionary<string, object> Channel(string id, string name, string device) {
    return Finish(new Dictionary<string, object> { { "id", id }, { "label", Text(name + ".Label") }, { "device", device }, { "gain", Math.Round(Number(name + ".Gain"), 1) }, { "muted", Number(name + ".Mute") > 0 } }, id, name);
  }
  /** Picco di adesso, dopo il cursore, sulla stessa scala della barra: da -60 a +12 dB in cento parti. Solo i canali che si sentono. */
  static void Peak(System.Text.StringBuilder all, string id, int type, int first) {
    float top = 0f;
    for (int side = 0; side < 2; side++) { float peak; if (VBVMR_GetLevel(type, first + side, out peak) == 0 && peak > top) top = peak; }
    int part = top < .001f ? 0 : (int)Math.Round((20 * Math.Log10(top) + 60) / .72);
    if (part > 0) all.Append(all.Length > 1 ? "," : "").Append('"').Append(id).Append("\":").Append(Math.Min(100, part));
  }
  /** Una lettura leggerissima: nessun nome, nessun parametro. */
  public static string Levels() {
    if (!On()) return "null";
    var all = new System.Text.StringBuilder("{");
    for (int strip = 0; strip < shape[0] + shape[1]; strip++) Peak(all, "s" + strip, 1, strip < shape[0] ? strip * 2 : shape[0] * 2 + (strip - shape[0]) * 8);
    for (int bus = 0; bus < shape[2] + shape[3]; bus++) Peak(all, "b" + bus, 3, bus * 8);
    return all.Append('}').ToString();
  }
  public static Dictionary<string, object> Read() {
    Wait(0);
    var strips = new List<object>(); var buses = new List<object>(); var used = new HashSet<int>(); var heard = Heard();
    for (int strip = 0; strip < shape[0] + shape[1]; strip++) {
      var name = "Strip[" + strip + "]"; bool physical = strip < shape[0]; var device = physical ? Text(name + ".device.name") : "";
      if (physical && device == "") continue;
      var one = Channel("s" + strip, name, device); var routes = new List<string>(); bool live = false;
      for (int bus = 0; bus < shape[2] + shape[3]; bus++) if (Number(name + "." + Tag(bus)) > 0) { routes.Add("b" + bus); used.Add(bus); }
      // Prima dei cursori: un programma che suona si riconosce anche con il canale abbassato.
      if (!physical) for (int side = 0; side < 2; side++) { float peak; if (VBVMR_GetLevel(0, shape[0] * 2 + (strip - shape[0]) * 8 + side, out peak) == 0 && peak > .0005f) live = true; }
      one["routes"] = routes; one["live"] = live; one["place"] = physical ? -1 : strip - shape[0]; strips.Add(one);
    }
    double top = -60; bool muted = true;
    for (int bus = 0; bus < shape[2] + shape[3]; bus++) {
      bool real = bus < shape[2];
      if (real ? !heard.Contains(bus) : !used.Contains(bus)) continue;
      var name = "Bus[" + bus + "]"; var one = Channel("b" + bus, name, real ? Text(name + ".device.name") : ""); one["tag"] = Tag(bus); buses.Add(one);
      if (real) { top = Math.Max(top, (double)one["gain"]); muted &= (bool)one["muted"]; }
    }
    return new Dictionary<string, object> { { "strips", strips }, { "buses", buses }, { "top", top }, { "muted", muted } };
  }
}`;

/** Cartella del mixer: la scrive solo il suo programma di installazione, con i permessi di amministratore. */
const OPEN_MIXER = String.raw`
foreach ($place in 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*') {
  $found = Get-ItemProperty $place -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Voicemeeter*' -and $_.UninstallString } | Select-Object -First 1
  if ($found) { try { [NexusMixer]::Open((Split-Path -Parent ([string]$found.UninstallString).Trim('"'))) } catch { }; break }
}
`;

// #endregion

// #region 02 — Comandi e stato

const clean = (value, limit) => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const level = (value) => Math.round(Math.max(FLOOR, Math.min(CEILING, Number(value) || 0)) * 10) / 10;
const PROGRAM_CHANNELS = Object.freeze(['Voicemeeter Input', 'Voicemeeter AUX', 'Voicemeeter VAIO3']);

const TONE = 12, BANDS = 6, VOICE = Object.freeze(['comp', 'gate', 'denoiser']);
const tenth = (value, low, high) => Math.round(Math.max(low, Math.min(high, Number(value) || 0)) * 10) / 10;
const within = (value, low, high) => typeof value === 'number' && value >= low && value <= high;

/** Un canale e una sola cosa da cambiare: livello, muto, uscite, toni, effetti. Null se non è un comando valido. */
function normalizeChannel(value) {
  const id = String(value?.id || '');
  if (!CHANNEL.test(id)) return null;
  if (value.band !== undefined) return Number.isInteger(value.band) && within(value.band, 0, BANDS - 1) && within(value.gain, -TONE, TONE) ? Object.freeze({ id, band: value.band, gain: tenth(value.gain, -TONE, TONE) }) : null;
  if (value.flat === true) return Object.freeze({ id, flat: true });
  for (const name of id[0] === 's' ? ['eq', 'mono', 'solo'] : ['eq', 'mono']) if (typeof value[name] === 'boolean') return Object.freeze({ id, [name]: value[name] });
  if (id[0] === 's') for (const name of VOICE) if (within(value[name], 0, 10)) return Object.freeze({ id, [name]: tenth(value[name], 0, 10) });
  if (typeof value.gain === 'number' && value.gain >= FLOOR && value.gain <= CEILING) return Object.freeze({ id, gain: level(value.gain) });
  if (typeof value.muted === 'boolean') return Object.freeze({ id, muted: value.muted });
  if (id[0] === 's' && BUS.test(String(value.route || '')) && typeof value.on === 'boolean') return Object.freeze({ id, route: value.route, on: value.on });
  return null;
}

/** Un'etichetta di sole barre o puntini non è un nome. */
const named = (text) => (/[\p{L}\p{N}]/u.test(text) ? clean(text, 40) : '');

/** Toni, effetti e interruttori di un canale: c'è solo ciò che il mixer ha davvero. */
function extras(entry) {
  const gains = Array.isArray(entry.eq?.gains) ? entry.eq.gains.slice(0, BANDS).map((value) => tenth(value, -TONE, TONE)) : [];
  const voice = Array.isArray(entry.voice) ? entry.voice.slice(0, VOICE.length).map((value) => tenth(value, 0, 10)) : [];
  return {
    ...(gains.length && { eq: { gains, ...(typeof entry.eq.on === 'boolean' && { on: entry.eq.on }), ...(Array.isArray(entry.eq.bands) && { bands: entry.eq.bands.slice(0, BANDS).map((value) => Math.round(Number(value) || 0)) }) } }),
    ...(voice.length && { voice }),
    ...(typeof entry.mono === 'boolean' && { mono: entry.mono }),
    ...(typeof entry.solo === 'boolean' && { solo: entry.solo })
  };
}

/** Il mixer come lo vede Control; `master` dice se il volume generale è il suo. */
function publicMixer(mixer, live = () => false) {
  if (!mixer) return null;
  const list = (value) => (Array.isArray(value) ? value : []).filter((entry) => CHANNEL.test(entry?.id)).slice(0, 8);
  return {
    master: mixer.master === true,
    strips: list(mixer.strips).map((entry) => ({
      id: entry.id, name: named(entry.label) || clean(entry.device, 40) || PROGRAM_CHANNELS[entry.place] || 'Canale', mic: !(entry.place >= 0),
      gain: level(entry.gain), muted: entry.muted === true, live: live(entry.id), routes: (entry.routes || []).filter((bus) => BUS.test(bus)), ...extras(entry)
    })),
    buses: list(mixer.buses).map((entry) => ({
      id: entry.id, tag: clean(entry.tag, 2), name: clean(entry.device, 60) || (String(entry.tag)[0] === 'B' ? 'Microfono virtuale' : named(entry.label) || 'Uscita'),
      gain: level(entry.gain), muted: entry.muted === true, ...extras(entry)
    }))
  };
}

/** Livelli di un istante: solo canali veri e numeri da 1 a 100. */
function publicLevels(peaks) {
  return Object.fromEntries(Object.entries(peaks || {}).filter(([id, part]) => CHANNEL.test(id) && Number.isInteger(part) && part > 0 && part <= 100));
}

// #endregion

module.exports = { MIXER_TYPE, OPEN_MIXER, normalizeChannel, publicMixer, publicLevels };