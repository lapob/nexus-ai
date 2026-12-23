<#
  @module scripts/manage-search-control-task
  @description Installa le attività che accendono e spengono la ricerca locale (Docker Desktop + SearXNG) su richiesta di Control.
  Girano nella sessione interattiva dell'utente, nascoste, senza privilegi elevati e senza alcun avvio automatico.
#>
param(
  [ValidateSet('install', 'remove', 'status')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
$tasks = [ordered]@{ 'NexusNXS Search Start' = 'start'; 'NexusNXS Search Stop' = 'stop' }
$manager = Join-Path $PSScriptRoot 'manage-self-hosted-search.ps1'
$engine = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
$conhost = Join-Path $env:WINDIR 'System32\conhost.exe'

if ($Action -eq 'install') {
  if (-not (Test-Path -LiteralPath $manager -PathType Leaf)) { throw 'Gestore della ricerca locale non trovato.' }
  if (-not (Test-Path -LiteralPath $engine -PathType Leaf)) { throw 'PowerShell 7 non trovato.' }
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  # Accensione: Docker può impiegare un paio di minuti; nessuna istanza doppia, nessun trigger.
  $settings = New-ScheduledTaskSettingsSet -Priority 4 -ExecutionTimeLimit (New-TimeSpan -Minutes 6) -MultipleInstances IgnoreNew -Hidden -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  foreach ($name in $tasks.Keys) {
    # conhost --headless: nessuna finestra di console compare sul desktop.
    $arguments = "--headless `"$engine`" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$manager`" -Action $($tasks[$name])"
    $taskAction = New-ScheduledTaskAction -Execute $conhost -Argument $arguments -WorkingDirectory $PSScriptRoot
    Register-ScheduledTask -TaskName $name -Action $taskAction -Principal $principal -Settings $settings `
      -Description "NexusNXS: $($tasks[$name]) della ricerca locale, solo su richiesta di Control." -Force | Out-Null
  }
  Write-Output 'Comandi della ricerca locale installati.'
  exit 0
}

if ($Action -eq 'remove') {
  foreach ($name in $tasks.Keys) { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue }
  Write-Output 'Comandi della ricerca locale rimossi.'
  exit 0
}

$missing = @($tasks.Keys | Where-Object { -not (Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue) })
if ($missing.Count) { Write-Output 'not-installed'; exit 1 }
Write-Output 'installed'
