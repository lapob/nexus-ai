/**
 * @module infrastructure/windows/flight-recorder
 * @description Scatola nera del PC: gli ultimi cinque minuti di carico e temperature, scritti su disco ogni cinque
 * secondi, così restano leggibili dopo un blocco, una schermata blu o un salto di corrente.
 *
 * Alla ripartenza confronta la sessione precedente con il registro eventi di Windows (evento 41, Kernel-Power): se il
 * PC si è fermato senza spegnersi, o il server si è chiuso da solo, conserva quei minuti e la causa che Windows
 * conosce davvero. Senza un indizio lo dice: non si indovina. Solo numeri: nessun processo, titolo o indirizzo.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { SAME_BOOT_TOLERANCE_MS } = require('./power-ledger');

const execFileAsync = promisify(execFile);
const SAMPLE_MS = 5_000;
const POINTS = 60;
const MAX_INCIDENTS = 8;
const RECENT_MS = 60 * 60_000;
/** Lo standard ATX ammette il 5% sotto i 12 V. */
const RAIL_MIN_MV = 11_400;
const POWER_LOSS = 'Corrente mancata o blocco totale';
const SESSION_FILE = 'black-box.json';
const TAPES = Object.freeze(['black-box-a.ndjson', 'black-box-b.ndjson']);

// #region 01 — Cosa ha registrato Windows

/** Arresti improvvisi degli ultimi quattro mesi, con gli indizi che Windows ha lasciato vicino a ciascuno. */
const CRASH_SCRIPT = String.raw`$ErrorActionPreference='SilentlyContinue'
$found=@(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-Power';Id=41;StartTime=(Get-Date).AddDays(-120)} -MaxEvents 8|ForEach-Object {
  $on=$_.TimeCreated; $d=@{}; ([xml]$_.ToXml()).Event.EventData.Data|ForEach-Object {$d[$_.Name]=$_.'#text'}
  $before=Get-WinEvent -FilterHashtable @{LogName='System';EndTime=$on.AddSeconds(-60)} -MaxEvents 1
  $off=if($before){$before.TimeCreated}else{$on}
  $from=$off.AddMinutes(-10)
  $gpu=@(Get-WinEvent -FilterHashtable @{LogName='System';Id=4101;StartTime=$from;EndTime=$on} -MaxEvents 1).Count
  $hw=@(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-WHEA-Logger';Level=1,2;StartTime=$from;EndTime=$on.AddMinutes(3)} -MaxEvents 1).Count
  [pscustomobject]@{on=([DateTimeOffset]$on).ToUnixTimeMilliseconds();off=([DateTimeOffset]$off).ToUnixTimeMilliseconds();bugcheck=[long]$d.BugcheckCode;
    button=($d.LongPowerButtonPressDetected -eq 'true' -or [long]$d.PowerButtonTimestamp -gt 0);gpu=$gpu -gt 0;hardware=$hw -gt 0}})
ConvertTo-Json -Compress -InputObject $found`;

async function readWindowsCrashes({ platform = process.platform, run = execFileAsync } = {}) {
  if (platform !== 'win32') return [];
  const encoded = Buffer.from(CRASH_SCRIPT, 'utf16le').toString('base64');
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 30_000, maxBuffer: 64 * 1024 });
  const rows = JSON.parse(String(stdout || '[]').trim() || '[]');
  return (Array.isArray(rows) ? rows : [rows]).filter((row) => Number(row?.on) > 0).map((row) => ({
    onAt: Number(row.on), offAt: Math.min(Number(row.off) || Number(row.on), Number(row.on)), bugcheck: Math.max(0, Number(row.bugcheck) || 0),
    button: row.button === true, gpu: row.gpu === true, hardware: row.hardware === true
  }));
}

/** Titolo e spiegazione: prima i fatti registrati da Windows, poi gli ultimi valori misurati. */
function explain(kind, evidence, points) {
  const last = points.slice(-6);
  const peak = (key) => Math.max(0, ...last.map((point) => Number(point[key]) || 0));
  if (kind === 'server') {
    if (peak('ram') >= 97) return { title: 'Il server si è chiuso con la memoria piena', detail: `RAM al ${peak('ram')}% negli ultimi secondi.` };
    return { title: 'Il server si è chiuso da solo', detail: 'Il PC è rimasto acceso e il server è ripartito.' };
  }
  if (evidence.bugcheck) return { title: 'Schermata blu di Windows', detail: `Codice 0x${evidence.bugcheck.toString(16).toUpperCase().padStart(2, '0')}.` };
  if (evidence.button) return { title: 'Spento tenendo premuto il tasto', detail: 'Windows ha registrato la pressione lunga del tasto di accensione.' };
  if (evidence.hardware) return { title: 'Errore hardware', detail: 'Windows ha registrato un errore di processore, memoria o scheda madre.' };
  if (evidence.gpu) return { title: 'Scheda grafica bloccata', detail: 'Il driver video si era fermato poco prima.' };
  if (peak('cpuC') >= 95 || peak('gpuC') >= 100) return { title: 'Temperatura troppo alta', detail: `CPU ${peak('cpuC') || '–'} °C, GPU ${peak('gpuC') || '–'} °C negli ultimi secondi.` };
  if (peak('ram') >= 97) return { title: 'Memoria piena', detail: `RAM al ${peak('ram')}% negli ultimi secondi.` };
  const rails = last.map((point) => Number(point.mv12) || 0).filter(Boolean);
  if (rails.length && Math.min(...rails) < RAIL_MIN_MV) return { title: 'Tensione dell’alimentatore troppo bassa', detail: `La linea a 12 V era scesa a ${(Math.min(...rails) / 1000).toFixed(2).replace('.', ',')} V negli ultimi secondi.` };
  const watts = peak('cpuW') + peak('gpuW');
  const load = last.length ? ` Un attimo prima: CPU ${peak('cpu')}%, GPU ${peak('gpu')}%${watts ? `, ${watts} W fra le due` : ''}.` : '';
  return { title: POWER_LOSS, detail: `Windows non ha registrato alcun errore: di solito è l’alimentazione, oppure un blocco di RAM, scheda madre o scheda grafica.${load}` };
}

/**
 * Più arresti senza alcuna traccia non sono un caso: cosa controllare, dal più probabile e meno costoso. Con i minuti
 * registrati si distingue il blocco sotto sforzo (alimentatore) da quello a riposo (RAM, stati di risparmio, prese).
 */
function findPattern(incidents) {
  const silent = incidents.filter((incident) => incident.kind === 'pc' && incident.title === POWER_LOSS);
  if (silent.length < 2) return null;
  const measured = silent.filter((incident) => incident.points.length > 5);
  const busy = measured.filter((incident) => incident.points.slice(-6).some((point) => (Number(point.gpu) || 0) >= 70 || (Number(point.cpu) || 0) >= 70)).length;
  const title = `${silent.length} arresti senza alcun errore`;
  if (measured.length >= 2 && busy === measured.length) return { count: silent.length, title, detail: 'Succede sempre sotto sforzo: prova prima l’alimentatore e i cavi della scheda grafica.' };
  if (measured.length >= 2 && busy === 0) return { count: silent.length, title, detail: 'Succede sempre a riposo: controlla presa e ciabatta, poi il profilo EXPO della RAM nel BIOS.' };
  return { count: silent.length, title, detail: 'Nell’ordine: presa e ciabatta, cavi dell’alimentatore, profilo EXPO della RAM, aggiornamento del BIOS.' };
}

// #endregion

// #region 02 — Registrazione

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

/** I due nastri insieme, in ordine; l'ultima riga può essere tronca se la corrente è mancata durante la scrittura. */
function readTapes(root) {
  const points = [];
  for (const name of TAPES) {
    let text = '';
    try { text = fs.readFileSync(path.join(root, name), 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      try { const point = JSON.parse(line); if (Number(point?.at) > 0) points.push(point); } catch { /* riga incompleta */ }
    }
  }
  return points.sort((left, right) => left.at - right.at).slice(-POINTS);
}

function cpuTimes() {
  let idle = 0; let total = 0;
  for (const cpu of os.cpus()) { for (const value of Object.values(cpu.times)) total += value; idle += cpu.times.idle; }
  return { idle, total };
}

/**
 * @param {{ root: string, sensors?: (busy: boolean) => object|null, crashes?: () => Promise<object[]>, notify?: (incident: object) => void }} options
 * `sensors` riceve `true` solo mentre il PC lavora: a riposo non deve avviare alcun processo.
 */
function createFlightRecorder({
  root, sensors = () => null, crashes = () => readWindowsCrashes(), notify = null, logger = null, now = Date.now, sampleMs = SAMPLE_MS,
  bootTimeMs = () => now() - os.uptime() * 1000, readCpu = cpuTimes, totalmem = () => os.totalmem(), freemem = () => os.freemem()
}) {
  const sessionPath = path.join(root, SESSION_FILE);
  let state = { session: null, incidents: [] };
  let timer = null;
  let writing = Promise.resolve();
  let tape = 0;
  let lines = 0;
  let previousCpu = null;
  let delay = null;

  const save = () => {
    const temporary = `${sessionPath}.${process.pid}.tmp`;
    try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(temporary, JSON.stringify(state)); fs.renameSync(temporary, sessionPath); }
    catch (error) { logger?.warn?.('Scatola nera non salvata.', { error: error?.message }); }
  };

  /** Scrittura forzata su disco: senza `sync` gli ultimi secondi resterebbero nella memoria che un blocco cancella. */
  async function append(point) {
    const file = path.join(root, TAPES[tape]);
    const handle = await fs.promises.open(file, lines === 0 ? 'w' : 'a');
    try { await handle.write(`${JSON.stringify(point)}\n`); await handle.sync(); } finally { await handle.close(); }
    lines += 1;
    if (lines >= POINTS) { lines = 0; tape = 1 - tape; }
  }

  function measure() {
    const cpu = readCpu();
    const span = previousCpu ? cpu.total - previousCpu.total : 0;
    const load = span > 0 ? Math.round((1 - (cpu.idle - previousCpu.idle) / span) * 100) : 0;
    previousCpu = cpu;
    const total = totalmem();
    const ram = total ? Math.round((1 - freemem() / total) * 100) : 0;
    let live = null;
    try { live = sensors(load >= 15 || ram >= 85); } catch { live = null; }
    const known = (value) => (Number.isFinite(Number(value)) && value !== null && value !== undefined ? Math.round(Number(value)) : null);
    const lag = delay ? Math.round(delay.max / 1e6) : 0;
    delay?.reset();
    const point = { at: now(), cpu: load, ram, gpu: known(live?.gpuPercent), gpuC: known(live?.gpuTemperatureC), cpuC: known(live?.cpuTemperatureC), lag };
    // Sensori che non tutte le schede hanno: si scrivono solo quando esistono, così il nastro resta leggero.
    for (const [key, value] of [['cpuW', live?.cpuPowerW], ['gpuW', live?.gpuPowerW], ['vrmC', live?.vrmTemperatureC], ['psuC', live?.psuTemperatureC], ['mv12', live?.rail12Mv]]) if (known(value)) point[key] = known(value);
    return point;
  }

  function sample() {
    const point = measure();
    writing = writing.then(() => append(point)).catch((error) => logger?.debug?.('Campione della scatola nera saltato.', { error: error?.message }));
    return writing;
  }

  function add(incident) {
    if (state.incidents.some((entry) => entry.kind === incident.kind && Math.abs(entry.backAt - incident.backAt) < SAME_BOOT_TOLERANCE_MS)) return false;
    state.incidents = [incident, ...state.incidents].sort((left, right) => right.at - left.at).slice(0, MAX_INCIDENTS);
    return true;
  }

  /** Confronta la sessione precedente con questa accensione e con il registro di Windows. */
  async function inspect(previous, points) {
    const boot = Number(state.session.bootAt);
    const sameBoot = previous && Math.abs(Number(previous.bootAt) - boot) < SAME_BOOT_TOLERANCE_MS;
    const lastAt = points.at(-1)?.at || 0;
    const fresh = [];
    if (sameBoot) {
      if (!previous.clean && lastAt >= Number(previous.startedAt)) {
        const incident = { id: `server-${lastAt}`, kind: 'server', at: lastAt, backAt: now(), ...explain('server', {}, points), points };
        if (add(incident)) fresh.push(incident);
      }
    } else {
      for (const crash of await crashes()) {
        // I minuti registrati appartengono solo al blocco avvenuto fra l'ultimo campione e questa accensione.
        const mine = previous && !previous.clean && lastAt > 0 && lastAt < crash.onAt && Math.abs(crash.onAt - boot) < SAME_BOOT_TOLERANCE_MS;
        const tapePoints = mine ? points : [];
        const incident = { id: `pc-${crash.onAt}`, kind: 'pc', at: mine ? lastAt : crash.offAt, backAt: crash.onAt, ...explain('pc', crash, tapePoints), points: tapePoints };
        if (add(incident)) fresh.push(incident);
      }
    }
    if (!fresh.length) return;
    save();
    const latest = fresh.sort((left, right) => right.backAt - left.backAt)[0];
    logger?.warn?.('Scatola nera: arresto improvviso registrato.', { kind: latest.kind, title: latest.title, points: latest.points.length });
    if (now() - latest.backAt < RECENT_MS) { try { notify?.(latest); } catch { /* avviso facoltativo */ } }
  }

  return {
    /** Avvia la registrazione; la promessa si risolve quando la sessione precedente è stata esaminata. */
    start() {
      if (timer) return Promise.resolve();
      const saved = readJson(sessionPath);
      const points = readTapes(root);
      state = { session: { startedAt: now(), bootAt: Math.round(bootTimeMs()), clean: false }, incidents: Array.isArray(saved?.incidents) ? saved.incidents.slice(0, MAX_INCIDENTS) : [] };
      for (const name of TAPES) { try { fs.rmSync(path.join(root, name), { force: true }); } catch { /* si riscrive da capo */ } }
      save();
      delay = monitorEventLoopDelay({ resolution: 50 });
      delay.enable();
      previousCpu = readCpu();
      timer = setInterval(() => { void sample(); }, sampleMs);
      timer.unref?.();
      return inspect(saved?.session || null, points).catch((error) => logger?.warn?.('Registro eventi di Windows non letto.', { error: error?.message }));
    },
    /** Chiusura ordinata: la prossima partenza non la scambia per un blocco. */
    async stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
      delay?.disable();
      await writing;
      state.session = { ...state.session, clean: true };
      save();
    },
    sample,
    summary: () => ({ available: true, recording: Boolean(timer), minutes: Math.round(POINTS * sampleMs / 60_000), incidents: state.incidents, pattern: findPattern(state.incidents) })
  };
}

// #endregion

module.exports = { createFlightRecorder, explain, findPattern, readWindowsCrashes, POINTS };