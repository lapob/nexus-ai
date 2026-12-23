/**
 * @module infrastructure/windows/power-on-history
 * @description Quando il PC è stato acceso, dal registro eventi di Windows. Se manca lo spegnimento (corrente mancata o
 * blocco) vale l'ultimo evento scritto prima dell'avvio dopo. Si legge una volta sola: servono solo gli orari.
 */
const { execFile } = require('node:child_process');

const SCRIPT = `
$ErrorActionPreference='Stop'
$epoch={ param($t) [long]([DateTimeOffset]$t).ToUnixTimeMilliseconds() }
$out=@(); $on=$null
Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-General';Id=12,13} | Sort-Object TimeCreated,RecordId | ForEach-Object {
  if ($_.Id -eq 12) {
    if ($on) { $last=Get-WinEvent -FilterHashtable @{LogName='System';StartTime=$on;EndTime=$_.TimeCreated.AddSeconds(-1)} -MaxEvents 1 -ErrorAction SilentlyContinue
      if ($last) { $out+="$(& $epoch $on),$(& $epoch $last.TimeCreated)" } }
    $on=$_.TimeCreated
  } elseif ($on) { $out+="$(& $epoch $on),$(& $epoch $_.TimeCreated)"; $on=$null }
}
$out -join ';'`;

const parseSpans = (text) => String(text || '').trim().split(';').map((pair) => pair.split(',').map(Number))
  .filter((pair) => pair.length === 2 && pair.every((value) => Number.isSafeInteger(value) && value > 0) && pair[1] > pair[0]);

function readPowerOnHistory({ run = execFile } = {}) {
  return new Promise((resolve, reject) => {
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 90_000, maxBuffer: 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(parseSpans(stdout))));
  });
}

module.exports = { parseSpans, readPowerOnHistory };
