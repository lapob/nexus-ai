/**
 * @module remote/gpu-memory
 * @description Lettura della memoria video dai contatori di Windows, per il monitor delle risorse.
 */
const { execFile } = require('node:child_process');

// #region Lettura dei contatori Windows

/**
 * One PowerShell pass: total VRAM of the largest adapter (registry, 64 bit),
 * its dedicated/shared usage, and the usage of the owned process tree (a venv
 * python.exe is a launcher, so descendants count).
 */
function windowsProbeScript(ownPid) {
  const pid = Number.isInteger(ownPid) && ownPid > 0 ? ownPid : 0;
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    "$root='Registry::HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'",
    "$total=(@(Get-ChildItem -LiteralPath $root | ForEach-Object { [uint64](Get-ItemProperty -LiteralPath $_.PSPath).'HardwareInformation.qwMemorySize' }) | Measure-Object -Maximum).Maximum",
    "$c=(Get-Counter '\\GPU Adapter Memory(*)\\Dedicated Usage','\\GPU Adapter Memory(*)\\Shared Usage','\\GPU Process Memory(*)\\Dedicated Usage','\\GPU Process Memory(*)\\Shared Usage').CounterSamples",
    "$luid=$null; $used=0; foreach($s in $c){ if($s.Path -like '*gpu adapter memory*dedicated usage' -and $s.CookedValue -gt $used){ $used=$s.CookedValue; $luid=($s.InstanceName -replace '_phys.*','') } }",
    "$shared=0; foreach($s in $c){ if($luid -and $s.Path -like '*gpu adapter memory*shared usage' -and $s.InstanceName -like \"$luid*\"){ $shared+=$s.CookedValue } }",
    `$ids=@(${pid}); if(${pid}){ $all=Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId; $n=0; while($n -ne $ids.Count){ $n=$ids.Count; $ids=@($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object ProcessId) | Sort-Object -Unique) } }`,
    "$od=0; $os=0; foreach($s in $c){ if($s.Path -like '*gpu process memory*' -and $luid -and $s.InstanceName -like \"*$luid*\"){ $p=[int]([regex]::Match($s.InstanceName,'pid_(\\d+)').Groups[1].Value); if($p -and $ids -contains $p){ if($s.Path -like '*dedicated usage'){ $od+=$s.CookedValue } elseif($s.Path -like '*shared usage'){ $os+=$s.CookedValue } } } }",
    "[pscustomobject]@{ totalMb=[math]::Round($total/1MB); usedMb=[math]::Round($used/1MB); sharedMb=[math]::Round($shared/1MB); ownDedicatedMb=[math]::Round($od/1MB); ownSharedMb=[math]::Round($os/1MB) } | ConvertTo-Json -Compress"
  ].join('; ');
}

function parseSnapshot(text) {
  try {
    const value = JSON.parse(String(text || '').trim());
    const numbers = ['totalMb', 'usedMb', 'sharedMb', 'ownDedicatedMb', 'ownSharedMb'].map((key) => [key, Number(value?.[key])]);
    if (!numbers.every(([, number]) => Number.isFinite(number) && number >= 0)) return null;
    const snapshot = Object.fromEntries(numbers);
    return snapshot.totalMb > 0 ? snapshot : null;
  } catch { return null; }
}

function readWindowsSnapshot({ ownPid, runFile = execFile, timeoutMs = 15_000 } = {}) {
  return new Promise((resolve) => {
    try {
      runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsProbeScript(ownPid)],
        { windowsHide: true, timeout: timeoutMs, encoding: 'utf8' },
        (error, stdout) => resolve(error ? null : parseSnapshot(stdout)));
    } catch { resolve(null); }
  });
}

// #endregion

module.exports = { parseSnapshot, readWindowsSnapshot, windowsProbeScript };
