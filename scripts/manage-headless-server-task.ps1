<#
  @module scripts/manage-headless-server-task
  @description Installs, removes, or inspects the portable headless server task.
#>
param(
  [ValidateSet('install', 'install-watchdog', 'install-bridge', 'install-console', 'remove', 'start', 'stop', 'restart', 'status')]
  [string]$Action = 'status',
  [ValidateSet('Boot', 'Logon')]
  [string]$StartupMode = 'Boot'
)

$ErrorActionPreference = 'Stop'
$taskName = 'NexusNXS Server'
$presenceTaskName = 'NexusNXS Presence'
$desktopBridgeTaskName = 'NexusNXS Desktop Bridge'
$deviceCoreTaskName = 'NexusNXS Connectivity'
$legacyTaskName = 'Nexus AI Server'
$watchdogTaskName = 'NexusNXS Watchdog'
$consoleTaskName = 'NexusNXS Console'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$pwshPath = (Get-Command pwsh.exe -ErrorAction Stop).Source
# Windows 11 inoltra le console a Windows Terminal, che ignora -WindowStyle Hidden:
# ogni esecuzione di un task interattivo aprirebbe una finestra. conhost --headless
# crea una console senza finestra e senza delega al terminale predefinito.
$conhostPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
$runnerPath = Join-Path $projectRoot 'scripts\run-headless-server.ps1'
$shutdownRequester = Join-Path $projectRoot 'scripts\request-headless-shutdown.js'
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$dataRoot = Join-Path (Split-Path $projectRoot -Parent) '.nexus-data'
$headlessLockPath = Join-Path $dataRoot 'headless-server.lock'
$presenceLockPath = Join-Path $dataRoot 'system-presence.lock'
# Arresto voluto dal proprietario: il watchdog non riavvia il server finché esiste
# (scade da solo al riavvio del PC, così l'accensione riporta sempre il servizio).
$ownerStopFlag = Join-Path $dataRoot 'server-stopped.flag'
$gatewayPorts = @(32145, 32147)
$coldStartTimeoutSeconds = 360

#region Lifecycle helpers

function Get-GatewayReadiness([int]$Port) {
  try {
    $status = (Invoke-RestMethod -Uri "http://127.0.0.1:$Port/readyz" -TimeoutSec 1).status
    if ($status -eq 'ready') { return 'ready' }
    return 'offline'
  } catch {
    $statusCode = try { [int]$_.Exception.Response.StatusCode } catch { 0 }
    # Motore AI spento dal proprietario (Control): il server è avviato e fa ciò che gli è stato chiesto.
    if ($statusCode -eq 503 -and "$($_.ErrorDetails.Message)" -match '"status"\s*:\s*"paused"') { return 'paused' }
    if ($statusCode -eq 503) {
      try {
        if ((Invoke-RestMethod -Uri "http://127.0.0.1:$Port/healthz" -TimeoutSec 1).status -eq 'ok') {
          return 'warming'
        }
      } catch {}
      return 'offline'
    }
    if ($statusCode -notin @(401, 404)) { return 'offline' }
    # Compatibilita durante un aggiornamento: le versioni precedenti esponevano
    # soltanto /healthz oppure proteggevano /readyz. Il fallback sparisce al
    # primo avvio della nuova build, senza interrompere l'istanza gia attiva.
    try {
      if ((Invoke-RestMethod -Uri "http://127.0.0.1:$Port/healthz" -TimeoutSec 1).status -eq 'ok') {
        return 'legacy'
      }
    } catch {}
    return 'offline'
  }
}

function Wait-ForGateway([bool]$Expected, [int]$TimeoutSeconds = 20, [switch]$ReportProgress) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $started = [Diagnostics.Stopwatch]::StartNew()
  $lastPhase = ''
  $lastReportSeconds = -15
  do {
    $activePorts = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
      Where-Object LocalPort -in $gatewayPorts |
      Select-Object -ExpandProperty LocalPort -Unique)
    $portsReady = @($gatewayPorts | Where-Object { $_ -in $activePorts }).Count -eq $gatewayPorts.Count
    $ready = $false
    $readiness = @()
    if ($portsReady) {
      $readiness = @($gatewayPorts | ForEach-Object { Get-GatewayReadiness -Port $_ })
      $ready = @($readiness | Where-Object { $_ -in @('ready', 'legacy', 'paused') }).Count -eq $gatewayPorts.Count
    }
    if ($Expected -and $ReportProgress) {
      $phase = if ($ready -and 'paused' -in $readiness) { 'Server pronto, motore AI spento dal proprietario' }
        elseif ($ready) { 'Server pronto' }
        elseif (-not $portsReady) { 'Avvio processo e verifica del runtime' }
        elseif ('warming' -in $readiness) { 'Gateway raggiungibile, preparazione del motore AI' }
        else { 'Gateway attivo, verifica disponibilita del servizio' }
      $elapsed = [int]$started.Elapsed.TotalSeconds
      if ($phase -ne $lastPhase -or ($elapsed - $lastReportSeconds) -ge 15) {
        Write-Host "NexusNXS: $phase ($elapsed s)."
        $lastPhase = $phase
        $lastReportSeconds = $elapsed
      }
    }
    $stopped = $activePorts.Count -eq 0
    if (($Expected -and $ready) -or (-not $Expected -and $stopped)) { return $true }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)
  return $false
}

function Get-InstalledTaskName {
  foreach ($candidate in @($taskName, $legacyTaskName)) {
    if (Get-ScheduledTask -TaskName $candidate -ErrorAction SilentlyContinue) { return $candidate }
  }
  return $null
}

function Start-OwnerDesktopBridge {
  # Session 0 must never try to create an interactive desktop. At login the
  # existing owner-only task owns this bridge; manual server starts can recover
  # it after the owner exited the pet for an update, without opening the pet.
  if ((Get-Process -Id $PID).SessionId -le 0) { return }
  try {
    $bridge = Get-ScheduledTask -TaskName $desktopBridgeTaskName -ErrorAction SilentlyContinue
    if ($bridge -and $bridge.Settings.Enabled -and $bridge.State -ne 'Running') {
      Start-ScheduledTask -TaskName $desktopBridgeTaskName
      Write-Host 'NexusNXS: collegamento desktop privato richiesto in background.'
    }
  } catch {
    Write-Warning 'Il server AI e pronto, ma il collegamento desktop privato non e stato avviato. Verifica il task NexusNXS Desktop Bridge.'
  }
}

function Stop-HeadlessProcessesForced {
  $processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $commandLine = [string]$_.CommandLine
    $executable = [string]$_.ExecutablePath
    $belongsToProject = $commandLine.IndexOf($projectRoot, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
      $executable.IndexOf($projectRoot, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    $belongsToProject -and (
      ($_.Name -eq 'pwsh.exe' -and $commandLine -like '*run-headless-server.ps1*') -or
      ($_.Name -eq 'node.exe' -and $commandLine -like '*start-electron.js*--server*') -or
      ($_.Name -eq 'node.exe' -and $commandLine -like '*electron*cli.js*--server*') -or
      ($_.Name -eq 'electron.exe' -and $commandLine -like '*--server*')
    )
  })
  $processIds = @($processes.ProcessId | ForEach-Object { [int]$_ })
  $roots = @($processes | Where-Object { [int]$_.ParentProcessId -notin $processIds })
  if (-not $roots.Count) { $roots = $processes }
  foreach ($process in $roots) {
    & taskkill.exe /PID ([string]$process.ProcessId) /T /F 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
    }
  }
}

function Request-GracefulProcessShutdown([string]$LockPath) {
  if (-not (Test-Path -LiteralPath $LockPath)) { return $false }
  & $nodePath $shutdownRequester $LockPath 2>$null | Out-Null
  return $LASTEXITCODE -eq 0
}

function Stop-PresenceProcess {
  $requested = Request-GracefulProcessShutdown -LockPath $presenceLockPath
  if ($requested) {
    $deadline = (Get-Date).AddSeconds(8)
    do {
      if (-not (Test-Path -LiteralPath $presenceLockPath)) {
        Stop-ScheduledTask -TaskName $desktopBridgeTaskName -ErrorAction SilentlyContinue
        return
      }
      Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
  }
  Stop-ScheduledTask -TaskName $presenceTaskName -ErrorAction SilentlyContinue
  Stop-ScheduledTask -TaskName $desktopBridgeTaskName -ErrorAction SilentlyContinue
}

function Stop-HeadlessServer([string]$InstalledTaskName) {
  # Le build correnti osservano una richiesta firmata con il nonce del lock e
  # attraversano app.quit()/shutdownApplication. Stop-ScheduledTask e taskkill
  # restano soltanto il fallback per una vecchia build o un processo bloccato.
  $requested = Request-GracefulProcessShutdown -LockPath $headlessLockPath
  if ($requested -and (Wait-ForGateway $false 12)) {
    # Il gateway puo essere terminato mentre il launcher conserva pipe ereditate.
    # Libera anche il task: IgnoreNew altrimenti rifiuta il riavvio successivo.
    if ($InstalledTaskName) {
      Stop-ScheduledTask -TaskName $InstalledTaskName -ErrorAction SilentlyContinue
    }
    return
  }
  if ($InstalledTaskName) {
    Stop-ScheduledTask -TaskName $InstalledTaskName -ErrorAction SilentlyContinue
  }
  if (Wait-ForGateway $false 3) { return }
  Stop-HeadlessProcessesForced
}

function Get-PortableTaskArguments([Parameter(Mandatory)][string]$EntryPoint, [switch]$Interactive) {
  $volumeRoot = [IO.Path]::GetPathRoot($projectRoot)
  $driveLetter = $volumeRoot.TrimEnd('\').TrimEnd(':')
  $volume = Get-Volume -DriveLetter $driveLetter -ErrorAction Stop
  if (-not $volume.UniqueId) { throw "Identita del volume non disponibile per $volumeRoot." }
  $entryPointFull = [IO.Path]::GetFullPath($EntryPoint)
  if (-not $entryPointFull.StartsWith($volumeRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'L entry point del task deve restare sul volume del progetto.'
  }
  $relativeEntryPoint = $entryPointFull.Substring($volumeRoot.Length)

  $uniqueId = ([string]$volume.UniqueId).Replace("'", "''")
  $relative = $relativeEntryPoint.Replace("'", "''")
  $nodeExecutable = $nodePath.Replace("'", "''")
  $nonInteractive = if ($StartupMode -eq 'Boot' -and -not $Interactive) { '1' } else { '0' }
  $bridgeOnly = if ($Interactive) { '1' } else { '0' }
  $command = @"
`$ErrorActionPreference = 'Stop'
`$deadline = [DateTime]::UtcNow.AddSeconds(120)
function Get-OwnDrive {
  # mountvol risponde in pochi ms: il modulo Storage (Get-Volume) a freddo costava secondi a ogni accensione.
  foreach (`$root in @('$volumeRoot') + [IO.Directory]::GetLogicalDrives()) {
    if ((& mountvol.exe `$root /L 2>`$null | Out-String).Trim() -eq '$uniqueId') { return `$root }
  }
}
do {
  `$drive = Get-OwnDrive
  if (`$drive) {
    `$entryPoint = [IO.Path]::Combine(`$drive, '$relative')
    if (Test-Path -LiteralPath `$entryPoint -PathType Leaf) { break }
  }
  Start-Sleep -Milliseconds 250
} while ([DateTime]::UtcNow -lt `$deadline)
if (-not `$drive) { exit 20 }
if (-not `$entryPoint -or -not (Test-Path -LiteralPath `$entryPoint -PathType Leaf)) { exit 21 }
`$env:NEXUS_NODE_EXECUTABLE = '$nodeExecutable'
`$env:NEXUS_WINDOWS_NONINTERACTIVE = '$nonInteractive'
`$env:NEXUS_DESKTOP_BRIDGE_ONLY = '$bridgeOnly'
& `$entryPoint
exit `$LASTEXITCODE
"@
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
  return "-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand $encoded"
}

# Le attività di Windows nascono a priorità 7: processore, disco e memoria ridotti, ereditati da server, motore AI e
# verifiche. Misurato il 23/12/2026: motore e modello pronti in 19,9 s contro 9,6 s a priorità normale.
$taskPriority = 4

function New-OwnerSessionTaskAction([Parameter(Mandatory)][string]$Arguments) {
  # Task nella sessione del proprietario: nessuna finestra, mai. Il codice di uscita
  # di pwsh non risale attraverso conhost; questi script scrivono il proprio registro.
  if (Test-Path -LiteralPath $conhostPath -PathType Leaf) {
    return New-ScheduledTaskAction -Execute $conhostPath -Argument ('--headless "{0}" {1}' -f $pwshPath, $Arguments) -WorkingDirectory $env:SystemRoot
  }
  return New-ScheduledTaskAction -Execute $pwshPath -Argument $Arguments -WorkingDirectory $env:SystemRoot
}

function Install-DesktopBridgeTask {
  # Session 0 cannot display windows or inspect the owner's foreground app.
  # Reuse the authenticated, lightweight bridge in the interactive session;
  # it owns neither the AI runtime nor either remote gateway.
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $bridgeArguments = Get-PortableTaskArguments -EntryPoint (Join-Path $projectRoot 'scripts\run-presence.ps1') -Interactive
  $bridgeAction = New-OwnerSessionTaskAction -Arguments $bridgeArguments
  $bridgeTrigger = New-ScheduledTaskTrigger -AtLogOn -User $ownerSid
  $bridgePrincipal = New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
  $bridgeSettings = New-ScheduledTaskSettingsSet -Priority $taskPriority -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $desktopBridgeTaskName -Action $bridgeAction -Trigger $bridgeTrigger `
    -Principal $bridgePrincipal -Settings $bridgeSettings `
    -Description 'Owner-session desktop controls and tray; no AI runtime or public gateway; no console window.' -Force | Out-Null
  Write-Output 'NexusNXS Desktop Bridge installed (logon, no window).'
}

function Install-ConsoleTask {
  # Console di controllo solo su richiesta (menu Start o Control): all'accesso non si apre, così il PC resta
  # libero. Il server è un servizio separato, quindi chiudere la console non lo arresta mai.
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $opener = Join-Path $projectRoot 'scripts\open-server-console.ps1'
  $arguments = Get-PortableTaskArguments -EntryPoint $opener -Interactive
  $action = New-OwnerSessionTaskAction -Arguments $arguments
  $principal = New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $consoleTaskName -Action $action -Principal $principal -Settings $settings `
    -Description 'Opens the NexusNXS Server Console on demand. Closing it never stops the server.' -Force | Out-Null

  # Collegamento nel menu Start per riaprirla quando serve.
  $programs = [Environment]::GetFolderPath('Programs')
  $shortcutPath = Join-Path $programs 'NexusNXS Server Console.lnk'
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $conhostPath
  $shortcut.Arguments = ('--headless "{0}" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{1}" -Normal' -f $pwshPath, $opener)
  $shortcut.WorkingDirectory = $env:SystemRoot
  $shortcut.Description = 'NexusNXS Server Console'
  $icon = Join-Path $projectRoot 'build\icon.ico'
  if (Test-Path -LiteralPath $icon) { $shortcut.IconLocation = "$icon,0" }
  $shortcut.Save()
  Write-Output "NexusNXS Console installed (on demand) with Start menu shortcut."
}

function Install-WatchdogTask {
  # Sorvegliante esterno ogni 2 minuti: riavvia il server se il processo è vivo ma non pronto
  # (scripts/server-watchdog.ps1). Stesso utente e stesso tipo di accesso del server, nessun privilegio extra.
  $arguments = Get-PortableTaskArguments -EntryPoint (Join-Path $projectRoot 'scripts\server-watchdog.ps1')
  $action = New-OwnerSessionTaskAction -Arguments $arguments
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 2)
  $principal = if ($StartupMode -eq 'Boot') {
    New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType S4U -RunLevel Limited
  } else {
    New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
  }
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
  $description = 'NexusNXS health watchdog: restarts the server only when it stays not ready (max 2/hour).'
  try {
    Register-ScheduledTask -TaskName $watchdogTaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
      -Description $description -Force -ErrorAction Stop | Out-Null
    Write-Output "NexusNXS Watchdog installed (every 2 minutes, $($principal.LogonType))."
  } catch [Microsoft.Management.Infrastructure.CimException] {
    if ($principal.LogonType -ne 'S4U') { throw }
    # S4U richiede un PowerShell amministratore. Riserva: gira mentre il proprietario è connesso.
    $interactive = New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $watchdogTaskName -Action $action -Trigger $trigger -Principal $interactive -Settings $settings `
      -Description $description -Force -ErrorAction Stop | Out-Null
    Write-Warning 'NexusNXS Watchdog installed only for the logged-on session. Run this action from an administrator PowerShell to cover boot without logon.'
  }
}

function Install-ServerTask {
  # La workstation usa --server come unico Core autorevole. Una vecchia attivita
  # --background della distribuzione pubblica condividerebbe lo stesso lock e
  # introdurrebbe una race al login. Anche la vecchia Presence automatica viene
  # rimossa: al login deve partire soltanto l'infrastruttura headless, mentre
  # l'assistente visibile resta un'applicazione esplicitamente on-demand.
  $arguments = Get-PortableTaskArguments -EntryPoint $runnerPath
  $taskAction = New-ScheduledTaskAction -Execute $pwshPath -Argument $arguments -WorkingDirectory $env:SystemRoot
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($StartupMode -eq 'Boot') {
    # S4U keeps the existing owner's profile without storing a Windows password
    # or granting SYSTEM privileges. Dependencies requiring interactive logon
    # (Docker Desktop, DPAPI) must be verified separately on this workstation.
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType S4U -RunLevel Limited
  } else {
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $ownerSid
    $principal = New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
  }
  $settings = New-ScheduledTaskSettingsSet `
    -Priority $taskPriority `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -MultipleInstances IgnoreNew

  Register-ScheduledTask `
    -TaskName $taskName `
    -Action $taskAction `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Description "NexusNXS headless server ($StartupMode); waits for its external SSD; no desktop UI." `
    -Force | Out-Null

  if ($StartupMode -eq 'Boot') { Install-DesktopBridgeTask }

  # Do not alter existing tasks if primary registration fails (e.g. access denied).
  Unregister-ScheduledTask -TaskName $deviceCoreTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Stop-PresenceProcess
  Unregister-ScheduledTask -TaskName $presenceTaskName -Confirm:$false -ErrorAction SilentlyContinue
  if ($StartupMode -eq 'Logon') {
    Unregister-ScheduledTask -TaskName $desktopBridgeTaskName -Confirm:$false -ErrorAction SilentlyContinue
  }
  if ($legacyTaskName -ne $taskName) {
    Unregister-ScheduledTask -TaskName $legacyTaskName -Confirm:$false -ErrorAction SilentlyContinue
  }
  Install-WatchdogTask
  Install-ConsoleTask
  Write-Output "NexusNXS Server autostart installed ($StartupMode) from $projectRoot."
}

if ($Action -eq 'remove') {
  $installedTaskName = Get-InstalledTaskName
  # Rimuove anche una Presence automatica installata da versioni precedenti.
  Stop-PresenceProcess
  Stop-HeadlessServer -InstalledTaskName $installedTaskName
  if (-not (Wait-ForGateway $false)) {
    throw 'NexusNXS Server non ha liberato le porte 32145 e 32147 prima della rimozione.'
  }
  foreach ($candidate in @($taskName, $legacyTaskName)) {
    Unregister-ScheduledTask -TaskName $candidate -Confirm:$false -ErrorAction SilentlyContinue
  }
  Unregister-ScheduledTask -TaskName $presenceTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $desktopBridgeTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $watchdogTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $consoleTaskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Programs')) 'NexusNXS Server Console.lnk') -ErrorAction SilentlyContinue
  Write-Output 'NexusNXS Server autostart removed.'
  exit 0
}

if ($Action -in @('start', 'stop', 'restart')) {
  $installedTaskName = Get-InstalledTaskName
  $task = if ($installedTaskName) { Get-ScheduledTask -TaskName $installedTaskName -ErrorAction SilentlyContinue } else { $null }
  if ($Action -eq 'stop') {
    # Prima dell'arresto: il watchdog non deve riaccendere un server spento di proposito.
    [IO.Directory]::CreateDirectory($dataRoot) | Out-Null
    [IO.File]::WriteAllText($ownerStopFlag, [DateTime]::UtcNow.ToString('o'), [Text.UTF8Encoding]::new($false))
  } elseif (Test-Path -LiteralPath $ownerStopFlag) {
    Remove-Item -LiteralPath $ownerStopFlag -Force -ErrorAction SilentlyContinue
  }
  if ($Action -in @('stop', 'restart')) {
    Stop-HeadlessServer -InstalledTaskName $installedTaskName
    if (-not (Wait-ForGateway $false)) {
      throw 'NexusNXS Server non ha liberato le porte 32145 e 32147 durante l arresto.'
    }
    # ComfyUI serve solo al server, che lo riaccende alla prima immagine: senza server non deve tenere RAM e VRAM.
    $imageManager = Join-Path $PSScriptRoot 'manage-local-image-service.ps1'
    if (Test-Path -LiteralPath $imageManager) {
      & $pwshPath -NoLogo -NoProfile -NonInteractive -File $imageManager -Action stop *> $null
    }
  }
  if ($Action -in @('start', 'restart')) {
    if (-not (Wait-ForGateway $true 1)) {
      if ($task -and $task.Settings.Enabled) {
        Start-ScheduledTask -TaskName $installedTaskName
      } else {
        # A manual start must preserve the owner's disabled Windows autostart.
        Start-Process -FilePath $pwshPath -ArgumentList @('-NoLogo', '-NoProfile', '-NonInteractive', '-File', ('"' + $runnerPath + '"')) -WorkingDirectory $env:SystemRoot -WindowStyle Hidden | Out-Null
      }
    }
    # Il primo avvio dopo un aggiornamento può includere la verifica del runtime
    # AI sull'SSD e la scansione antivirus del binario. Il gateway resta nascosto
    # e supervisionato, ma il gestore non deve dichiarare un falso errore mentre
    # l'avvio a freddo sta ancora procedendo correttamente.
    if (-not (Wait-ForGateway $true $coldStartTimeoutSeconds -ReportProgress)) {
      throw "NexusNXS Server did not become ready within $coldStartTimeoutSeconds seconds. Inspect .nexus-data/logs/headless-launcher.log and nexus.log before retrying."
    }
    Start-OwnerDesktopBridge
  }
  Write-Output "NexusNXS Server $($Action) completed."
  exit 0
}

#endregion

#region Status and installation

if ($Action -eq 'status') {
  $installedTaskName = Get-InstalledTaskName
  $task = if ($installedTaskName) { Get-ScheduledTask -TaskName $installedTaskName -ErrorAction SilentlyContinue } else { $null }
  if (-not $task) {
    Write-Output 'NexusNXS Server autostart is not installed.'
    exit 1
  }
  $info = Get-ScheduledTaskInfo -TaskName $installedTaskName
  $serverProcesses = Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -eq 'electron.exe' -and $_.CommandLine -like '*--server*') -or
    ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*start-electron.js*--server*')
  }
  $presenceProcesses = Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -eq 'electron.exe' -and $_.CommandLine -like '*--presence*') -or
    ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*start-electron.js*--presence*')
  }
  $processIds = @($serverProcesses.ProcessId | Where-Object { [int]$_ -gt 0 })
  $runtimeProcesses = if ($processIds.Count) {
    Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -in $processIds }
  } else { @() }
  $listener = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object LocalPort -eq 32145 | Select-Object -First 1
  $publicListener = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object LocalPort -eq 32147 | Select-Object -First 1
  $health = Get-GatewayReadiness -Port 32145
  $tailscaleService = Get-CimInstance Win32_Service -Filter "Name='Tailscale'" -ErrorAction SilentlyContinue
  $serveStatus = if (Get-Command tailscale.exe -ErrorAction SilentlyContinue) {
    (tailscale serve status 2>$null) -join [Environment]::NewLine
  } else { 'not installed' }
  $drive = Get-PSDrive -Name ([IO.Path]::GetPathRoot($projectRoot).TrimEnd(':\'))
  $logPath = Join-Path (Split-Path $projectRoot -Parent) '.nexus-data\logs\nexus.log'
  $lastLog = if (Test-Path -LiteralPath $logPath) {
    Get-Content -LiteralPath $logPath -Tail 1 -ErrorAction SilentlyContinue
  } else { '' }
  [pscustomobject]@{
    TaskName = $installedTaskName
    TaskState = $task.State
    StartupTriggers = ($task.Triggers.CimClass.CimClassName -join ', ')
    StartupLogonType = $task.Principal.LogonType
    AssistantAutostart = 'disabled'
    LastRunTime = $info.LastRunTime
    LastTaskResult = $info.LastTaskResult
    Health = $health
    Gateway = if ($listener) { "$($listener.LocalAddress):$($listener.LocalPort)" } else { 'offline' }
    PublicGateway = if ($publicListener) { "$($publicListener.LocalAddress):$($publicListener.LocalPort)" } else { 'offline' }
    ServerProcessIds = ($processIds -join ', ')
    AssistantProcessIds = (@($presenceProcesses.ProcessId | Where-Object { [int]$_ -gt 0 }) -join ', ')
    RuntimeProcesses = (@($runtimeProcesses.Name | Sort-Object -Unique) -join ', ')
    Tailscale = if ($tailscaleService) { "$($tailscaleService.State) / $($tailscaleService.StartMode)" } else { 'not installed' }
    TailscaleServe = $serveStatus
    ExternalDriveFreeGB = [math]::Round($drive.Free / 1GB, 1)
    ProjectRoot = $projectRoot
    DataRoot = Join-Path (Split-Path $projectRoot -Parent) '.nexus-data'
    LastLogEvent = $lastLog
  } | Format-List
  exit 0
}

if ($Action -eq 'install-watchdog') {
  Install-WatchdogTask
  exit 0
}

if ($Action -eq 'install-bridge') {
  Install-DesktopBridgeTask
  exit 0
}

if ($Action -eq 'install-console') {
  Install-ConsoleTask
  exit 0
}

Install-ServerTask

#endregion
