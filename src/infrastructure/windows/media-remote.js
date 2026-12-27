/**
 * @module infrastructure/windows/media-remote
 * @description Telecomando audio del PC: volume, muto, uscita e brano in ascolto (lo stesso pannello di Windows).
 * Vive nella sessione desktop, dove l'audio esiste davvero; un solo processo di appoggio parte alla prima richiesta e
 * si chiude da sé dopo un minuto senza richieste. Se l'audio passa da Voicemeeter comanda il suo mixer. Titolo, artista e copertina passano al telefono e non vengono mai registrati.
 */
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { PROGRAM_TYPE, normalizeProgram, programId, publicPrograms } = require('./program-volume');
const { createOutputMemory } = require('./output-memory');
const { MIXER_TYPE, OPEN_MIXER, normalizeChannel, publicMixer, publicLevels } = require('./voicemeeter');

const IDLE_MS = 60_000;
const REPLY_MS = 6_000;
/** Il primo comando aspetta anche che il processo si prepari: con il PC sotto sforzo serve più tempo. */
const START_MS = 10_000;
/** Tra una frase e l'altra il suono manca per un attimo: prima di dire «silenzio» si aspetta. */
const HUSH_MS = 3_000;
const OPERATIONS = Object.freeze(['status', 'volume', 'mute', 'toggle', 'next', 'previous', 'output', 'channel', 'program', 'mixer-restart', 'cover', 'levels']);
/** I livelli partono a piccoli gruppi: pochi messaggi, movimento continuo, e un comando dato intanto passa in mezzo. */
const LEVEL_FRAMES = 4;
const LEVEL_MS = 50;
/** Un messaggio del ponte locale porta al massimo 64 KB: la copertina resta ben sotto. */
const COVER_CHARS = 40_000;
const OUTPUT_ID = /^[0-9a-f]{12}$/;

// #region 01 — Processo di appoggio

const AUDIO_TYPE = String.raw`using System; using System.Collections.Generic; using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
[ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyClient { }
[StructLayout(LayoutKind.Sequential)] struct Key { public Guid Id; public int Pid; public Key(string g, int p) { Id = new Guid(g); Pid = p; } }
[StructLayout(LayoutKind.Sequential)] struct Variant { public short Type; short a, b, c; public IntPtr Value; IntPtr d; }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")] interface IEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int flow, int state, out ICollection list); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E")] interface ICollection { void GetCount(out int count); void Item(int index, out IDevice device); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("D666063F-1587-4E43-81F1-B948E807363F")] interface IDevice {
  void Activate(ref Guid id, int context, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); void OpenPropertyStore(int access, out IStore store); void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")] interface IStore { void GetCount(out int c); void GetAt(int i, out Key k); void GetValue(ref Key k, out Variant v); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("5CDF2C82-841E-4546-9722-0CF74078229A")] interface IVolume {
  void a(IntPtr p); void b(IntPtr p); void GetChannelCount(out int c); void SetLevel(float l, ref Guid g); void SetScalar(float l, ref Guid g); void GetLevel(out float l); void GetScalar(out float l);
  void c(int i, float l, ref Guid g); void d(int i, float l, ref Guid g); void e(int i, out float l); void f(int i, out float l); void SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid g); void GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("F8679F50-850A-41CF-9C72-430F290290C8")] interface IPolicy {
  void a(); void b(); void c(); void d(); void e(); void f(); void g(); void h(); void i(); void j(); void SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role); }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064")] interface IMeter { void GetPeakValue(out float peak); }
public static class NexusAudio {
  public static bool Sounding() { var d = Default(); if (d == null) return false; object o; var id = typeof(IMeter).GUID; d.Activate(ref id, 23, IntPtr.Zero, out o); float peak; ((IMeter)o).GetPeakValue(out peak); return peak > 0.0005f; }
  static IEnumerator All() { return (IEnumerator)(object)new DeviceEnumerator(); }
  internal static List<IDevice> Devices() { var found = new List<IDevice>(); ICollection list; int count; if (All().EnumAudioEndpoints(0, 1, out list) != 0) return found; list.GetCount(out count); for (int i = 0; i < count; i++) { IDevice d; list.Item(i, out d); found.Add(d); } return found; }
  static IDevice Default() { IDevice d; return All().GetDefaultAudioEndpoint(0, 1, out d) == 0 ? d : null; }
  static IVolume Volume() { var d = Default(); if (d == null) return null; object o; var id = typeof(IVolume).GUID; d.Activate(ref id, 23, IntPtr.Zero, out o); return (IVolume)o; }
  public static double[] Read() { var v = Volume(); if (v == null) return new double[] { -1, 0 }; float l; bool m; v.GetScalar(out l); v.GetMute(out m); return new double[] { Math.Round(l * 100), m ? 1 : 0 }; }
  public static void Set(int percent) { var v = Volume(); var g = Guid.Empty; if (v != null) { v.SetScalar(percent / 100f, ref g); if (percent > 0) v.SetMute(false, ref g); } }
  public static void Mute(bool on) { var v = Volume(); var g = Guid.Empty; if (v != null) v.SetMute(on, ref g); }
  public static string[][] Outputs() {
    var result = new List<string[]>(); ICollection list; int count; string current = ""; var chosen = Default(); if (chosen != null) chosen.GetId(out current);
    if (All().EnumAudioEndpoints(0, 1, out list) != 0) return result.ToArray();
    list.GetCount(out count);
    for (int i = 0; i < count; i++) { IDevice d; IStore s; Variant v; string id; list.Item(i, out d); d.GetId(out id); d.OpenPropertyStore(0, out s);
      var key = new Key("A45C254E-DF1C-4EFD-8020-67D146A850E0", 14); s.GetValue(ref key, out v);
      result.Add(new[] { id, v.Type == 31 ? Marshal.PtrToStringUni(v.Value) : "Uscita audio", id == current ? "1" : "" }); }
    return result.ToArray(); }
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, int flags, UIntPtr extra);
  public static void Press(int key) { keybd_event((byte)key, 0, 1, UIntPtr.Zero); keybd_event((byte)key, 0, 3, UIntPtr.Zero); }
  public static void Use(string id) { var p = (IPolicy)(object)new PolicyClient(); for (int role = 0; role < 3; role++) p.SetDefaultEndpoint(id, role); }
}`;

const HELPER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
${AUDIO_TYPE}
${MIXER_TYPE}
${PROGRAM_TYPE}
'@
${OPEN_MIXER}
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IInputStream' } | Select-Object -First 1
function Read-Cover($media) {
  if (-not $media -or -not $media.Thumbnail) { return '' }
  $opened = $null; $source = $null; $image = $null; $square = $null; $pen = $null; $out = $null
  try {
    $opened = Wait-Operation ($media.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if (-not $opened) { return '' }
    $source = $asStream.Invoke($null, @($opened))
    if ($source.CanSeek -and $source.Length -gt 12MB) { return '' }
    $image = [Drawing.Image]::FromStream($source)
    $side = [Math]::Min($image.Width, $image.Height)
    $square = New-Object Drawing.Bitmap 320, 320
    $pen = [Drawing.Graphics]::FromImage($square); $pen.InterpolationMode = 'HighQualityBicubic'
    $pen.DrawImage($image, (New-Object Drawing.Rectangle 0, 0, 320, 320), [int](($image.Width - $side) / 2), [int](($image.Height - $side) / 2), $side, $side, [Drawing.GraphicsUnit]::Pixel)
    $codec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
    foreach ($quality in 82, 60, 35) {
      $settings = New-Object Drawing.Imaging.EncoderParameters 1
      $settings.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]$quality)
      $out = New-Object IO.MemoryStream; $square.Save($out, $codec, $settings)
      if ($out.Length -le 29000) { return [Convert]::ToBase64String($out.ToArray()) }
    }
    return ''
  } catch { return '' } finally { foreach ($item in $pen, $square, $image, $source) { if ($item) { $item.Dispose() } } }
}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${'`'}1' })[0]
# Un programma può dichiararsi a Windows senza avere un brano: la sua risposta è un errore, e non deve portarsi via volume e uscite.
function Wait-Operation($operation, $type) { try { $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation)); if ($task.Wait(2500)) { $task.Result } } catch { } }
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$manager = $null
# Il programma che suona davvero; altrimenti quello scelto da Windows, poi il primo in elenco.
function Get-Player {
  if (-not $script:manager) { try { $script:manager = Wait-Operation ($managerType::RequestAsync()) $managerType } catch { } }
  if (-not $script:manager) { return $null }
  $all = @($script:manager.GetSessions())
  foreach ($one in $all) { try { if ([string]$one.GetPlaybackInfo().PlaybackStatus -eq 'Playing') { return $one } } catch { } }
  $current = $script:manager.GetCurrentSession()
  if ($current) { $current } elseif ($all.Count) { $all[0] } else { $null }
}
# Chi non si dichiara a Windows, o rifiuta il comando, ascolta comunque i tasti multimediali della tastiera.
# Lo stato si rilegge appena il programma ha davvero cambiato, senza aspettare a vuoto.
function Send-Player($action, [int]$key, [int]$pause, $look) {
  $before = if ($session) { & $look $session }
  $done = $false
  if ($session) { try { $done = [bool](Wait-Operation (& $action $session) ([bool])) } catch { } }
  if (-not $done) { [NexusAudio]::Press($key) }
  if (-not $session) { Start-Sleep -Milliseconds 250; return }
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do { Start-Sleep -Milliseconds 40 } while ($clock.ElapsedMilliseconds -lt $pause -and (& $look $session) -eq $before)
}
$status = { param($one) try { [string]$one.GetPlaybackInfo().PlaybackStatus } catch { } }
$song = { param($one) [string](Wait-Operation ($one.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])).Title }
# Con Voicemeeter come uscita di Windows il volume che si sente è quello delle sue uscite.
function Test-Mixer { [NexusMixer]::On() -and [bool](@([NexusAudio]::Outputs() | Where-Object { $_[2] -and $_[1] -like '*Voicemeeter*' }).Count) }
function Set-Channel($change) {
  if (-not [NexusMixer]::On()) { throw 'chiuso' }
  if ($null -ne $change.band) { [NexusMixer]::SetBand($change.id, [int]$change.band, [double]$change.gain); return }
  if ($change.flat) { [NexusMixer]::Flatten($change.id); return }
  foreach ($switch in @{ eq = 'EQ.on'; mono = 'Mono'; solo = 'Solo' }.GetEnumerator()) { if ($null -ne $change.($switch.Key)) { [NexusMixer]::SetSwitch($change.id, $switch.Value, [bool]$change.($switch.Key)); return } }
  foreach ($effect in 'Comp', 'Gate', 'Denoiser') { if ($null -ne $change.$effect) { [NexusMixer]::SetVoice($change.id, $effect, [double]$change.$effect); return } }
  if ($null -ne $change.gain) { [NexusMixer]::SetGain($change.id, [double]$change.gain) }
  elseif ($null -ne $change.muted) { [NexusMixer]::SetMute($change.id, [bool]$change.muted) }
  else { [NexusMixer]::SetRoute($change.id, $change.route, [bool]$change.on) }
}
# Un cursore non riguarda il brano: chi suona non si interroga, e un lettore lento non rallenta il volume.
$still = 'volume', 'mute', 'channel', 'program', 'listen', 'curve'
$playing = $null; $looked = $false
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $id = ''
  try {
    $request = $line | ConvertFrom-Json; $id = $request.id
    if ($request.op -eq 'levels') { [Console]::Out.WriteLine('{"id":"' + [int]$id + '","ok":true,"peaks":' + [NexusMixer]::Levels() + '}'); [Console]::Out.Flush(); continue }
    $quick = $looked -and $request.op -in $still
    $on = [int[]]@($request.on | Where-Object { $null -ne $_ })
    if (-not $quick) { $session = Get-Player }
    switch ($request.op) {
      'volume' { if (Test-Mixer) { [NexusMixer]::Volume([int]$request.value, $on); if ([int]$request.value -gt 0) { [NexusAudio]::Mute($false) } } else { [NexusAudio]::Set([int]$request.value) } }
      'mute' { if (Test-Mixer) { [NexusMixer]::Mute([bool]$request.value, $on); if (-not $request.value) { [NexusAudio]::Mute($false) } } else { [NexusAudio]::Mute([bool]$request.value) } }
      'channel' { Set-Channel $request.value }
      'listen' { [NexusMixer]::Listen([int]$request.value) }
      'curve' {
        if ($null -ne $request.value.gains) { [NexusMixer]::SetCurve($request.value.id, [bool]$request.value.on, [double[]]@($request.value.gains)) }
        if ($null -ne $request.value.level) { [NexusMixer]::SetGain($request.value.id, [double]$request.value.level) }
      }
      'program' { if ($null -ne $request.value.volume) { [NexusPrograms]::Set($request.value.key, [int]$request.value.volume) } else { [NexusPrograms]::Mute($request.value.key, [bool]$request.value.muted) } }
      'mixer-restart' { if (-not [NexusMixer]::On()) { throw 'chiuso' }; [NexusMixer]::Restart() }
      'output' { [NexusAudio]::Use([string]$request.value) }
      'toggle' { Send-Player { param($one) $one.TryTogglePlayPauseAsync() } 0xB3 600 $status }
      'next' { Send-Player { param($one) $one.TrySkipNextAsync() } 0xB0 900 $song }
      'previous' { Send-Player { param($one) $one.TrySkipPreviousAsync() } 0xB1 900 $song }
    }
    if (-not $quick) { $playing = $null; $looked = $true }
    # Chi si è appena fermato resta quello in mano: «riproduci» deve far ripartire lui.
    if (-not $quick -and -not ($session -and $request.op -in 'toggle', 'next', 'previous')) { $session = Get-Player }
    if ($session -and -not $quick) {
      $info = $null; try { $info = $session.GetPlaybackInfo() } catch { }
      $active = $info -and [string]$info.PlaybackStatus -eq 'Playing'
      $media = Wait-Operation ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $title = if ($media) { [string]$media.Title } else { '' }
      if (-not $title -and $active) { $title = 'In riproduzione' }
      if ($title) { $playing = @{ title = $title; artist = [string]$media.Artist; active = [bool]$active; next = [bool]$info.Controls.IsNextEnabled; previous = [bool]$info.Controls.IsPreviousEnabled } }
    }
    if ($request.op -eq 'cover') {
      $jpeg = if ($session) { Read-Cover $media } else { '' }
      [Console]::Out.WriteLine((@{ id = $id; ok = $true; playing = $playing; jpeg = [string]$jpeg } | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush()
      continue
    }
    $level = [NexusAudio]::Read()
    $outputs = @([NexusAudio]::Outputs() | ForEach-Object { @{ id = $_[0]; name = $_[1]; current = [bool]$_[2] } })
    $reply = @{ id = $id; ok = $true; volume = [int]$level[0]; muted = ($level[1] -eq 1); outputs = $outputs; playing = $playing; sounding = [NexusAudio]::Sounding(); programs = [NexusPrograms]::Read() }
    if ([NexusMixer]::On()) { $mixer = [NexusMixer]::Read(); $mixer['master'] = [bool](@($outputs | Where-Object { $_.current -and $_.name -like '*Voicemeeter*' }).Count); $reply.mixer = $mixer }
  } catch { $reply = @{ id = $id; ok = $false } }
  [Console]::Out.WriteLine(($reply | ConvertTo-Json -Compress -Depth 8)); [Console]::Out.Flush()
}
[NexusMixer]::Close()
`;

/** Lo script non entra in una riga di comando: arriva come prima riga dell'ingresso, senza passare da un file. */
const BOOT = "Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine())))";

// #endregion

// #region 02 — Comandi e stato

const clean = (value, limit) => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const outputId = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0, 12);
const failure = (message, code, status = 503) => Object.assign(new Error(message), { code, status });

/** Un comando ammesso, con il solo valore che gli serve; altrimenti errore. */
function normalizeMediaRequest(value) {
  const op = String(value?.op || 'status');
  if (!OPERATIONS.includes(op)) throw failure('Comando audio non consentito.', 'MEDIA_COMMAND_INVALID', 400);
  if (op === 'volume') {
    if (!Number.isInteger(value.value) || value.value < 0 || value.value > 100) throw failure('Volume non valido.', 'MEDIA_COMMAND_INVALID', 400);
    return Object.freeze({ op, value: value.value });
  }
  if (op === 'mute') return Object.freeze({ op, value: value.value === true });
  if (op === 'output') {
    if (!OUTPUT_ID.test(String(value.value || ''))) throw failure('Uscita audio non valida.', 'MEDIA_COMMAND_INVALID', 400);
    return Object.freeze({ op, value: value.value });
  }
  if (op === 'channel') {
    const change = normalizeChannel(value.value);
    if (!change) throw failure('Canale del mixer non valido.', 'MEDIA_COMMAND_INVALID', 400);
    return Object.freeze({ op, value: change });
  }
  if (op === 'program') {
    const change = normalizeProgram(value.value);
    if (!change) throw failure('Programma non valido.', 'MEDIA_COMMAND_INVALID', 400);
    return Object.freeze({ op, value: change });
  }
  return Object.freeze({ op });
}

/** L'uscita del mixer su cui sta ogni dispositivo; se sta su due vince quella che si ascolta. */
function busesByDevice(mixer, listening) {
  const found = new Map();
  for (const bus of mixer?.buses || []) if (bus.device && (!found.has(bus.device) || listening.includes(bus.id))) found.set(bus.device, bus.id);
  return found;
}

/** Stato essenziale: gli identificativi di Windows delle uscite restano sul PC. */
function publicState(reply, live, listening = []) {
  const title = clean(reply.playing?.title, 120), mixer = publicMixer(reply.mixer, live);
  // Quando l'audio passa dal mixer, l'uscita che si ascolta è quella delle cuffie o delle casse, non il mixer stesso.
  const through = mixer?.master ? busesByDevice(reply.mixer, listening) : new Map();
  const listed = (Array.isArray(reply.outputs) ? reply.outputs : []).slice(0, 12);
  const known = listed.some((entry) => listening.includes(through.get(entry.name)));
  const outputs = listed.map((entry) => {
    const bus = through.get(entry.name);
    return { id: outputId(entry.id), name: clean(entry.name, 60) || 'Uscita audio', current: known ? listening.includes(bus) : entry.current === true, ...(bus && { bus }) };
  });
  // Da -60 a 0 dB: la stessa scala su cui il volume generale scrive.
  const heard = (mixer?.buses || []).filter((bus) => listening.includes(bus.id)).map((bus) => bus.gain);
  const volume = mixer?.master ? ((heard.length ? Math.max(...heard) : Number(reply.mixer.top)) + 60) / 0.6 : Number(reply.volume);
  return {
    available: Number(reply.volume) >= 0,
    volume: Math.max(0, Math.min(100, Math.round(volume || 0))),
    muted: reply.muted === true || Boolean(mixer?.master && reply.mixer.muted),
    outputs,
    ...(mixer && { mixer }),
    programs: publicPrograms(reply.programs),
    /** C'è suono, anche da un programma che non dice a Windows che cosa sta suonando. */
    sounding: reply.sounding === true || reply.playing?.active === true,
    playing: title ? { title, artist: clean(reply.playing.artist, 80), active: reply.playing.active === true, next: reply.playing.next === true, previous: reply.playing.previous === true } : null
  };
}

/** Copertina del brano in ascolto, con titolo e artista per abbinarla a ciò che si vede; vuota se non c'è. */
function publicCover(reply) {
  const { playing } = publicState(reply), jpeg = String(reply.jpeg || '');
  const valid = playing && jpeg.length <= COVER_CHARS && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(jpeg);
  return { title: playing?.title || '', artist: playing?.artist || '', jpeg: valid ? jpeg : '' };
}

function createMediaRemote({ spawnImpl = spawn, idleMs = IDLE_MS, replyMs = REPLY_MS, startMs = Math.max(START_MS, replyMs), platform = process.platform, memory = createOutputMemory() } = {}) {
  let child = null, buffer = '', idle = null, sequence = 0, queue = Promise.resolve();
  const waiting = new Map();
  let fresh = false, mixed = new Map();
  let devices = new Map(), programs = new Map(), heardAt = -Infinity;
  const channelsHeard = new Map();

  function stop() {
    clearTimeout(idle);
    const current = child;
    child = null; buffer = '';
    memory.save();
    for (const { reject, timer } of waiting.values()) { clearTimeout(timer); reject(failure('Audio del PC non disponibile.', 'MEDIA_OFFLINE')); }
    waiting.clear();
    if (!current) return;
    // Chiuso l'ingresso il processo saluta il mixer ed esce da sé; se resta appeso lo si ferma.
    try { current.stdin?.end?.(); } catch { /* già terminato */ }
    const force = setTimeout(() => { try { current.kill?.(); } catch { /* già terminato */ } }, 1_500);
    force.unref?.();
    current.once?.('exit', () => clearTimeout(force));
  }

  function receive(line) {
    let reply;
    try { reply = JSON.parse(line); } catch { return; }
    const pending = waiting.get(reply.id);
    if (!pending) return;
    waiting.delete(reply.id);
    clearTimeout(pending.timer);
    if (reply.ok) pending.resolve(reply); else pending.reject(failure('Comando audio non riuscito.', 'MEDIA_COMMAND_FAILED'));
  }

  function ensure() {
    if (child) return child;
    if (platform !== 'win32') throw failure('Audio del PC non disponibile.', 'MEDIA_UNSUPPORTED');
    const started = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', BOOT], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child = started;
    fresh = true;
    started.stdout.setEncoding('utf8');
    started.stdout.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > 64 * 1024) { stop(); return; }
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        receive(line);
      }
    });
    started.stdin.on('error', () => { /* chiuso: lo segnala 'exit' */ });
    const gone = () => { if (child === started) stop(); };
    started.once('error', gone);
    started.once('exit', gone);
    started.stdin.write(`${Buffer.from(HELPER_SCRIPT, 'utf8').toString('base64')}\n`);
    return started;
  }

  async function send(request) {
    const helper = ensure();
    clearTimeout(idle);
    idle = setTimeout(stop, idleMs);
    idle.unref?.();
    const id = String(sequence += 1);
    const patience = fresh ? startMs : replyMs;
    fresh = false;
    const reply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(failure('L’audio del PC non risponde.', 'MEDIA_TIMEOUT')); stop(); }, patience);
      waiting.set(id, { resolve, reject, timer });
      helper.stdin.write(`${JSON.stringify({ id, ...request })}\n`);
    });
    if (request.op === 'cover') return publicCover(reply);
    if (request.op === 'levels') {
      if (!reply.peaks) throw failure('Il mixer è chiuso.', 'MIXER_CLOSED');
      return publicLevels(reply.peaks);
    }
    const curve = memory.follow(reply.mixer);
    if (curve) return send({ op: 'curve', value: curve });
    const listening = memory.listening(), buses = reply.mixer?.master ? busesByDevice(reply.mixer, listening) : new Map();
    mixed = new Map((reply.outputs || []).filter((entry) => buses.has(entry.name)).map((entry) => [outputId(entry.id), Number(buses.get(entry.name)[1])]));
    devices = new Map((reply.outputs || []).map((entry) => [outputId(entry.id), entry.id]));
    programs = new Map((reply.programs || []).map((entry) => [programId(entry.key), entry.key]));
    const now = Date.now();
    for (const strip of reply.mixer?.strips || []) if (strip.live === true) channelsHeard.set(strip.id, now);
    const live = (channel) => now - (channelsHeard.get(channel) ?? -Infinity) < HUSH_MS;
    if (reply.sounding === true || (reply.mixer?.strips || []).some((strip) => strip.live === true)) heardAt = now;
    return publicState({ ...reply, sounding: now - heardAt < HUSH_MS }, live, listening);
  }

  /** Uno alla volta: trascinando il volume i comandi arrivano in ordine. */
  async function execute(value) {
    const request = normalizeMediaRequest(value);
    return request.op === 'levels' ? levels() : enqueue(request);
  }

  async function levels() {
    const frames = [], from = Date.now();
    while (frames.length < LEVEL_FRAMES) {
      frames.push(await enqueue({ op: 'levels' }));
      await new Promise((resolve) => { setTimeout(resolve, Math.max(0, from + frames.length * LEVEL_MS - Date.now())); });
    }
    return { every: LEVEL_MS, frames };
  }

  function enqueue(request) {
    const run = queue.then(async () => {
      if (request.op === 'program') {
        const { id, ...change } = request.value;
        if (!programs.has(id)) await send({ op: 'status' });
        if (!programs.has(id)) throw failure('Il programma non ha più un suono da regolare.', 'MEDIA_PROGRAM_MISSING', 409);
        return send({ op: 'program', value: { ...change, key: programs.get(id) } });
      }
      if (request.op === 'volume' || request.op === 'mute') return send({ ...request, on: memory.listening().map((id) => Number(id[1])) });
      if (request.op !== 'output') return send(request);
      if (!devices.has(request.value)) await send({ op: 'status' });
      const target = devices.get(request.value);
      if (!target) throw failure('Uscita audio non più collegata.', 'MEDIA_OUTPUT_MISSING', 409);
      // Cuffie e casse già collegate al mixer si scelgono lì: così restano il volume, i canali e la loro curva.
      return mixed.has(request.value) ? send({ op: 'listen', value: mixed.get(request.value) }) : send({ op: 'output', value: target });
    });
    queue = run.catch(() => null);
    return run;
  }

  return { execute, stop, running: () => Boolean(child) };
}

// #endregion

module.exports = { createMediaRemote, normalizeMediaRequest, publicState, publicCover };
