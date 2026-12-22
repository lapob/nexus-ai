/**
 * @module remote/windows-system-info
 * @description Inventario di Windows per la sezione Sistema di Control, in due letture con tempi diversi:
 * - stato (ogni minuto): schede grafiche, unità, salute dei dischi, memoria virtuale, processi;
 * - scheda tecnica (ogni 30 minuti): scheda madre, BIOS, processore, moduli RAM, schermi, rete, protezioni.
 *
 * Solo la prima lettura in assoluto dello stato viene attesa: dopo, il valore precedente resta valido mentre
 * quello nuovo si prepara in secondo piano, così la telemetria al secondo non si ferma mai per interrogare
 * Windows. Nessun numero di serie, nome utente o percorso esce da qui.
 */
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const STATUS_TTL_MS = 60_000;
const DETAILS_TTL_MS = 30 * 60_000;
const RETRY_MS = 15_000;

// #region 01 — Letture PowerShell

const PRELUDE = "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
  + "function Format-When($d){if($d){([datetime]$d).ToUniversalTime().ToString('o')}else{$null}}\n";

const STATUS_SCRIPT = PRELUDE + String.raw`
# La quantità di memoria video oltre 4 GB sta solo nel registro: AdapterRAM è a 32 bit.
$registry=@(Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Video' -Recurse|Where-Object {$_.PSChildName -eq '0000'}|ForEach-Object {
  $p=Get-ItemProperty $_.PSPath; $raw=$p.'HardwareInformation.AdapterString'
  if($raw){ $n=if($raw -is [byte[]]){[Text.Encoding]::Unicode.GetString($raw)}else{[string]$raw}
    [pscustomobject]@{Name=($n -replace '[\x00\uFFFD]','');Memory=[long]$p.'HardwareInformation.qwMemorySize'} } })
$gpus=@(Get-CimInstance Win32_VideoController|Where-Object {$_.Name -notmatch 'Remote|Basic'}|ForEach-Object {
  $gpu=$_; $m=$registry|Where-Object {$_.Name -eq $gpu.Name}|Select-Object -First 1
  [pscustomobject]@{Name=$gpu.Name;Memory=if($m){$m.Memory}else{$gpu.AdapterRAM};Driver=$gpu.DriverVersion;DriverDate=(Format-When $gpu.DriverDate);Width=$gpu.CurrentHorizontalResolution;Height=$gpu.CurrentVerticalResolution;Hz=$gpu.CurrentRefreshRate} })
$volumes=@(Get-CimInstance Win32_LogicalDisk|Where-Object {$_.DriveType -eq 3}|Select-Object DeviceID,VolumeName,FileSystem,Size,FreeSpace)
$disks=@(Get-PhysicalDisk|ForEach-Object { $disk=$_; $r=$null; try{$r=$disk|Get-StorageReliabilityCounter -ErrorAction Stop}catch{}
  [pscustomobject]@{Name=$disk.FriendlyName;Media=[string]$disk.MediaType;Bus=[string]$disk.BusType;Health=[string]$disk.HealthStatus;Status=[string]($disk.OperationalStatus -join ', ');Size=[long]$disk.Size;Temperature=$r.Temperature;Wear=$r.Wear;Hours=$r.PowerOnHours} })
$os=Get-CimInstance Win32_OperatingSystem
$page=@(Get-CimInstance Win32_PageFileUsage)|Select-Object -First 1
@{gpus=$gpus;volumes=$volumes;disks=$disks;windows=@{Caption=$os.Caption;Version=$os.Version;Build=$os.BuildNumber;Installed=(Format-When $os.InstallDate);Processes=$os.NumberOfProcesses};
  commit=@{TotalKb=$os.TotalVirtualMemorySize;FreeKb=$os.FreeVirtualMemory;PageMb=$page.AllocatedBaseSize;PageUsedMb=$page.CurrentUsage}}|ConvertTo-Json -Compress -Depth 5
`;

const DETAILS_SCRIPT = PRELUDE + String.raw`
$cpu=Get-CimInstance Win32_Processor|Select-Object -First 1
$board=Get-CimInstance Win32_BaseBoard; $bios=Get-CimInstance Win32_BIOS
$ram=@(Get-CimInstance Win32_PhysicalMemory|ForEach-Object {[pscustomobject]@{Bytes=[long]$_.Capacity;Speed=$_.ConfiguredClockSpeed;Type=$_.SMBIOSMemoryType;Maker=([string]$_.Manufacturer).Trim();Part=([string]$_.PartNumber).Trim()}})
$screens=@(Get-CimInstance -Namespace root\wmi WmiMonitorID|ForEach-Object {-join($_.UserFriendlyName|Where-Object {$_}|ForEach-Object {[char]$_})}|Where-Object {$_})
$links=@(Get-NetAdapter -Physical|Where-Object Status -eq 'Up'|ForEach-Object {[pscustomobject]@{Name=$_.Name;Card=$_.InterfaceDescription;Bits=[long]$_.ReceiveLinkSpeed}})
$defender=Get-MpComputerStatus
$firewall=@(Get-NetFirewallProfile|ForEach-Object {[int]$_.Enabled})
$fix=Get-CimInstance Win32_QuickFixEngineering|Where-Object InstalledOn|Sort-Object InstalledOn -Descending|Select-Object -First 1
$plan=[string](powercfg /getactivescheme)
@{cpu=@{Cores=$cpu.NumberOfCores;Threads=$cpu.NumberOfLogicalProcessors;BaseMhz=$cpu.MaxClockSpeed;L2Kb=$cpu.L2CacheSize;L3Kb=$cpu.L3CacheSize;Socket=$cpu.SocketDesignation};
  board=@{Maker=$board.Manufacturer;Model=$board.Product}; bios=@{Version=$bios.SMBIOSBIOSVersion;Date=(Format-When $bios.ReleaseDate)};
  ram=$ram;screens=$screens;links=$links;plan=if($plan -match '\(([^()]+)\)\s*$'){$matches[1]}else{''};
  security=@{Antivirus=$defender.AntivirusEnabled;RealTime=$defender.RealTimeProtectionEnabled;Signatures=(Format-When $defender.AntivirusSignatureLastUpdated);Scan=(Format-When $defender.QuickScanEndTime);
    Firewall=if($firewall.Count){@($firewall|Where-Object {$_ -ne 1}).Count -eq 0}else{$null};
    SecureBoot=(Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State').UEFISecureBootEnabled;
    Update=$fix.HotFixID;UpdateAt=(Format-When $fix.InstalledOn);
    Restart=(Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')}}|ConvertTo-Json -Compress -Depth 5
`;

async function runPowerShell(script) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 20_000, maxBuffer: 256 * 1024 });
  return JSON.parse(String(stdout || '{}').replace(/^\uFEFF/, ''));
}

// #endregion

// #region 02 — Valori puliti e limitati

const list = (value) => (Array.isArray(value) ? value : value ? [value] : []).slice(0, 16);
const text = (value, length = 80) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, length);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
/** Numero vero oppure null: un dato che Windows non espone non diventa mai uno zero finto. */
const known = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const number = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isFinite(number) && number >= min && number <= max ? Math.round(number) : null;
};
const when = (value) => { const at = Date.parse(value || ''); return Number.isFinite(at) && at > 0 ? at : null; };
const flag = (value) => value === null || value === undefined ? null : value === true || Number(value) === 1;
const MEMORY_TYPES = { 24: 'DDR3', 26: 'DDR4', 30: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5' };

function parseStatus(value) {
  const commitTotal = count(value?.commit?.TotalKb) * 1024;
  return {
    gpus: list(value?.gpus).map((item) => ({
      available: true, name: text(item.Name, 100) || 'GPU', memoryBytes: count(item.Memory), driverVersion: text(item.Driver, 40),
      driverAt: when(item.DriverDate), width: count(item.Width), height: count(item.Height), refreshHz: count(item.Hz)
    })),
    storage: list(value?.volumes).map((item) => ({
      name: text(item.DeviceID, 8), label: text(item.VolumeName, 40), fileSystem: text(item.FileSystem, 12), totalBytes: count(item.Size), freeBytes: count(item.FreeSpace)
    })),
    physicalDisks: list(value?.disks).map((item) => ({
      name: text(item.Name, 100) || 'Unità', mediaType: text(item.Media, 30), bus: text(item.Bus, 20), health: text(item.Health, 30) || 'Unknown',
      operationalStatus: text(item.Status, 50), sizeBytes: count(item.Size),
      temperatureCelsius: known(item.Temperature, { min: 1, max: 150 }), wearPercent: known(item.Wear, { max: 100 }), powerOnHours: known(item.Hours, { min: 1 })
    })),
    windows: {
      caption: text(value?.windows?.Caption).replace(/^Microsoft\s+/i, ''), version: text(value?.windows?.Version, 32), build: text(value?.windows?.Build, 20),
      installedAt: when(value?.windows?.Installed), processes: count(value?.windows?.Processes)
    },
    commit: commitTotal ? {
      totalBytes: commitTotal, usedBytes: Math.max(0, commitTotal - count(value.commit.FreeKb) * 1024),
      pageFileBytes: count(value.commit.PageMb) * 1024 * 1024, pageFileUsedBytes: count(value.commit.PageUsedMb) * 1024 * 1024
    } : null
  };
}

function parseDetails(value) {
  const security = value?.security || {};
  return {
    cpu: {
      cores: count(value?.cpu?.Cores), threads: count(value?.cpu?.Threads), baseMhz: count(value?.cpu?.BaseMhz),
      l2Bytes: count(value?.cpu?.L2Kb) * 1024, l3Bytes: count(value?.cpu?.L3Kb) * 1024, socket: text(value?.cpu?.Socket, 20)
    },
    board: { maker: text(value?.board?.Maker, 60), model: text(value?.board?.Model, 80) },
    bios: { version: text(value?.bios?.Version, 40), at: when(value?.bios?.Date) },
    memoryModules: list(value?.ram).map((item) => ({
      bytes: count(item.Bytes), speed: count(item.Speed), type: MEMORY_TYPES[Number(item.Type)] || '', maker: text(item.Maker, 40), part: text(item.Part, 40)
    })),
    screens: list(value?.screens).map((name) => text(name, 40)).filter(Boolean),
    links: list(value?.links).map((item) => ({ name: text(item.Name, 40), card: text(item.Card, 80), bitsPerSecond: count(item.Bits) })),
    powerPlan: text(value?.plan, 60),
    security: {
      antivirus: flag(security.Antivirus), realTime: flag(security.RealTime), signaturesAt: when(security.Signatures), scannedAt: when(security.Scan),
      firewall: flag(security.Firewall), secureBoot: flag(security.SecureBoot), update: text(security.Update, 20), updatedAt: when(security.UpdateAt), restartPending: flag(security.Restart)
    }
  };
}

// #endregion

// #region 03 — Lettura con aggiornamento in secondo piano

const EMPTY_STATUS = Object.freeze({ gpus: [], storage: [], physicalDisks: [], windows: {}, commit: null });

function createWindowsSystemInfo({ run = runPowerShell, platform = process.platform, now = () => Date.now() } = {}) {
  /** Un valore, la sua scadenza e una sola lettura alla volta; un errore tiene l'ultimo valore buono e riprova presto. */
  const cached = (script, parse, ttlMs) => {
    const slot = { value: null, expiresAt: 0, pending: null };
    slot.refresh = () => {
      if (slot.pending || slot.expiresAt > now()) return slot.pending;
      slot.pending = Promise.resolve().then(() => run(script))
        .then((raw) => { slot.value = parse(raw); slot.expiresAt = now() + ttlMs; }, () => { slot.expiresAt = now() + RETRY_MS; })
        .finally(() => { slot.pending = null; });
      return slot.pending;
    };
    return slot;
  };
  const status = cached(STATUS_SCRIPT, parseStatus, STATUS_TTL_MS);
  const details = cached(DETAILS_SCRIPT, parseDetails, DETAILS_TTL_MS);
  return {
    async read() {
      if (platform !== 'win32') return { ...EMPTY_STATUS, hardware: null };
      const pending = status.refresh();
      if (!status.value && pending) await pending;
      // La scheda tecnica parte dopo lo stato: due PowerShell insieme rallenterebbero la prima apertura.
      void details.refresh();
      return { ...(status.value || EMPTY_STATUS), hardware: details.value };
    }
  };
}

// #endregion

module.exports = { createWindowsSystemInfo, parseStatus, parseDetails, runPowerShell, STATUS_SCRIPT, DETAILS_SCRIPT };