/**
 * @module infrastructure/windows/window-driver
 * @description Legge e usa le finestre aperte con l'accessibilità di Windows (UI Automation): nessun clic a coordinate e nessun
 * tasto simulato, quindi un gesto non può finire nella finestra sbagliata. I dati viaggiano in base64 JSON su stdin e stdout,
 * mai dentro il testo dello script.
 */
const { spawn } = require('node:child_process');

const TIMEOUT_MS = 20_000;
const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_CONTROLS = 260;

// #region 01 — Script

const PRELUDE = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,UIAutomationClientsideProviders
# Senza questi fornitori i programmi classici (Win32, WinForms) mostrano solo riquadri anonimi.
$providers=New-Object System.Reflection.AssemblyName ([System.Windows.Automation.AutomationElement].Assembly.FullName -replace '^UIAutomationClient,','UIAutomationClientsideProviders,')
# La prima registrazione da uno script inciampa in un difetto noto di .NET Framework; la seconda riesce.
foreach($try in 1,2){ try{ [System.Windows.Automation.ClientSettings]::RegisterClientSideProviderAssembly($providers); break }catch{} }
$A=[System.Windows.Automation.AutomationElement]; $T=[System.Windows.Automation.TreeScope]
$in=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())) | ConvertFrom-Json
function Send($value){ [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Depth 5 -Compress)))) }
function Get-Target { $w=$A::FromHandle([IntPtr][long]$in.handle); if($w.Current.ProcessId -ne [int]$in.pid){ throw 'WINDOW_CHANGED' }; $w }
`;

const LIST = `${PRELUDE}
Add-Type -Namespace Nxs -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'
$front=[Nxs.Win]::GetForegroundWindow().ToInt64(); $names=@{}; Get-Process | ForEach-Object { $names[$_.Id]=$_.ProcessName }
$out=@(); foreach($w in $A::RootElement.FindAll($T::Children,[System.Windows.Automation.Condition]::TrueCondition)){ try{ $c=$w.Current; if(-not $c.Name -or $c.IsOffscreen){continue}; $out+=@{handle=[long]$c.NativeWindowHandle;pid=$c.ProcessId;process=[string]$names[$c.ProcessId];title=$c.Name;active=([long]$c.NativeWindowHandle -eq $front)} }catch{} }
Send @($out)
`;

const READ = `${PRELUDE}
$w=Get-Target; $types='Button','Edit','Document','ComboBox','CheckBox','RadioButton','MenuItem','ListItem','TabItem','Hyperlink','TreeItem','Text','DataItem','SplitButton'
$conditions=[System.Windows.Automation.Condition[]]($types | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty,[System.Windows.Automation.ControlType]::$_) })
$found=$null; for($try=0;$try -lt 3;$try++){ $found=$w.FindAll($T::Descendants,(New-Object System.Windows.Automation.OrCondition($conditions))); if($found.Count -gt 3){break}; Start-Sleep -Milliseconds 250 }
$out=@(); foreach($e in $found){ if($out.Count -ge ${MAX_CONTROLS}){break}; try{ $c=$e.Current; if($c.IsOffscreen){continue}; $kind=$c.ControlType.ProgrammaticName -replace 'ControlType.',''; $value=''
  if(-not $c.IsPassword -and $kind -in 'Edit','Document','ComboBox'){ $p=$null; if($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$p)){ $value=$p.Current.Value } elseif($e.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$p)){ $value=$p.DocumentRange.GetText(600) } }
  if(-not $c.Name -and -not $value -and $kind -notin 'Edit','Document','ComboBox'){continue}
  $out+=@{id=($e.GetRuntimeId() -join '.');type=$kind;name=[string]$c.Name;value=([string]$value).Substring(0,[Math]::Min(600,([string]$value).Length));enabled=$c.IsEnabled;password=$c.IsPassword} }catch{} }
Send @($out)
`;

const ACT = `${PRELUDE}
$w=Get-Target; $id=[int[]]($in.id -split '\\.'); $e=$w.FindFirst($T::Descendants,(New-Object System.Windows.Automation.PropertyCondition($A::RuntimeIdProperty,$id)))
if(-not $e){ throw 'CONTROL_GONE' }; $c=$e.Current; if($c.IsPassword){ throw 'SENSITIVE_FIELD' }; if([string]$c.Name -ne [string]$in.name){ throw 'CONTROL_CHANGED' }; if(-not $c.IsEnabled){ throw 'CONTROL_DISABLED' }
$p=$null; $done=$false
if($in.action -eq 'type'){
  if($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$p) -and -not $p.Current.IsReadOnly){ $p.SetValue([string]$in.text); $done=$true }
} elseif($in.action -eq 'select'){
  if($e.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p)){ $p.Select(); $done=$true }
}
if(-not $done -and $in.action -ne 'type'){
  if($e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$p)){ $p.Invoke(); $done=$true }
  elseif($e.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern,[ref]$p)){ $p.Toggle(); $done=$true }
  elseif($e.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p)){ if($p.Current.ExpandCollapseState -eq 'Expanded'){$p.Collapse()}else{$p.Expand()}; $done=$true }
  elseif($e.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p)){ $p.Select(); $done=$true }
}
if(-not $done){ throw 'CONTROL_UNSUPPORTED' }
$after=''; if($in.action -eq 'type'){ $after=[string]$p.Current.Value; $after=$after.Substring(0,[Math]::Min(400,$after.Length)) }
Send @{status='completed';value=$after}
`;

const REASONS = Object.freeze({
  WINDOW_CHANGED: 'La finestra non è più quella letta: chiama di nuovo window-list.', CONTROL_GONE: 'Il comando non c’è più: rileggi la finestra.',
  CONTROL_CHANGED: 'Il comando è cambiato dopo la lettura: rileggi la finestra.', CONTROL_DISABLED: 'Il comando è disattivato.',
  CONTROL_UNSUPPORTED: 'Questo comando non accetta il gesto richiesto.', SENSITIVE_FIELD: 'Le password le scrive solo l’utente, di persona.'
});

// #endregion

// #region 02 — Esecuzione

function decode(output) {
  const encoded = String(output || '').trim();
  if (!encoded || !/^[A-Za-z0-9+/]+=*$/.test(encoded)) throw new Error('Risposta di Windows non leggibile.');
  return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
}

function runScript(script, input = {}, { signal, start = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = start('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout: TIMEOUT_MS, signal });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { if (stdout.length < MAX_OUTPUT) stdout += chunk; });
    child.stderr.on('data', (chunk) => { if (stderr.length < 20_000) stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) { try { return resolve(decode(stdout)); } catch (error) { return reject(error); } }
      const reason = Object.keys(REASONS).find((key) => stderr.includes(key));
      return reject(Object.assign(new Error(REASONS[reason] || 'Windows non ha completato il gesto.'), { code: reason || 'WINDOW_DRIVER' }));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(Buffer.from(JSON.stringify(input), 'utf8').toString('base64'));
  });
}

const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);

/** Pilota delle finestre, oppure null fuori da Windows. `ownProcessIds` sono i processi di NexusNXS, sempre esclusi. */
function createWindowDriver({ platform = process.platform, ownProcessIds = () => [process.pid], start = spawn } = {}) {
  if (platform !== 'win32') return null;
  return {
    ownProcessIds,
    windows: async ({ signal } = {}) => asList(await runScript(LIST, {}, { signal, start })),
    controls: async (window, { signal } = {}) => asList(await runScript(READ, { handle: window.handle, pid: window.pid }, { signal, start })),
    act: (window, control, { action, text = '', signal } = {}) => runScript(ACT, { handle: window.handle, pid: window.pid, id: control.id, name: control.name, action, text }, { signal, start })
  };
}

// #endregion

module.exports = { createWindowDriver, decode };
