<#
  @module scripts/manage-self-hosted-search
  @description Gestisce SearXNG locale mantenendo applicazione, configurazione e dati sull'SSD del progetto.
#>
param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$workspaceRoot = [IO.Path]::GetFullPath((Split-Path $projectRoot -Parent))
$dockerRoot = Join-Path $workspaceRoot '.toolchains\docker-desktop'
$dockerCli = Join-Path $dockerRoot 'resources\bin\docker.exe'
$dockerCompose = Join-Path $dockerRoot 'resources\bin\docker-compose.exe'
$dockerDesktop = Join-Path $dockerRoot 'Docker Desktop.exe'
$dockerConfig = Join-Path $workspaceRoot '.docker-config'
$serviceRoot = Join-Path $workspaceRoot '.services\searxng'
$settingsDirectory = Join-Path $serviceRoot 'config'
$settingsPath = Join-Path $settingsDirectory 'settings.yml'
$cacheDirectory = Join-Path $serviceRoot 'cache'
$templatePath = Join-Path $projectRoot 'config\searxng\settings.yml.template'
$composePath = Join-Path $projectRoot 'config\searxng\compose.yaml'
# Domanda vuota: 400 = servizio pronto con risposte JSON attive, 403 = JSON disattivato. Non esce nulla su internet.
$healthUrl = 'http://127.0.0.1:8080/search?q=&format=json'

#region 01 - Runtime Docker

if (-not (Test-Path -LiteralPath $dockerCli -PathType Leaf) -or -not (Test-Path -LiteralPath $dockerCompose -PathType Leaf)) {
  throw "Docker CLI portatile non trovato in $dockerRoot"
}

$env:PATH = "$(Split-Path $dockerCli -Parent);$env:PATH"
$env:DOCKER_CONFIG = $dockerConfig
$env:DOCKER_HOST = 'npipe:////./pipe/dockerDesktopLinuxEngine'

function Test-DockerReady {
  # Senza il canale del motore è inutile avviare la riga di comando: la risposta è immediata.
  if (-not [IO.File]::Exists('\\.\pipe\dockerDesktopLinuxEngine')) { return $false }
  $previousPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    & $dockerCli info --format '{{.ServerVersion}}' *> $null
    return $LASTEXITCODE -eq 0
  } finally { $ErrorActionPreference = $previousPreference }
}

function Wait-DockerReady([int]$TimeoutSeconds = 90) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    if (Test-DockerReady) { return $true }
    Start-Sleep -Milliseconds 150
  } while ((Get-Date) -lt $deadline)
  return $false
}

function Remove-StaleDockerSockets {
  # Docker Desktop 4.89 can leave Windows AF_UNIX reparse points behind after
  # an unclean shutdown. The next backend then fails before the engine starts.
  # Touch only the transient endpoints and only while the backend is stopped;
  # images, volumes, WSL disks and user configuration are never involved.
  if (Get-Process -Name 'com.docker.backend' -ErrorAction SilentlyContinue) { return }
  $runDirectory = Join-Path $env:LOCALAPPDATA 'Docker\run'
  $allowedRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Docker\run'))
  $blockedSocket = $false
  if (Test-Path -LiteralPath $runDirectory -PathType Container) {
    foreach ($socketName in @('sailor-ingest.sock', 'sailor-ingest.sock.stale', 'userAnalyticsOtlpHttp.sock')) {
      $socketPath = [IO.Path]::GetFullPath((Join-Path $allowedRoot $socketName))
      if (-not $socketPath.StartsWith("$allowedRoot\", [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Percorso socket Docker non valido.'
      }
      if (Test-Path -LiteralPath $socketPath) {
        try {
          Remove-Item -LiteralPath $socketPath -Force -ErrorAction Stop
        } catch {
          # AF_UNIX endpoints can remain undeletable even after WSL has stopped.
          # Renaming the transient run directory lets Docker recreate it cleanly.
          $blockedSocket = $true
        }
      }
    }
  }
  if ($blockedSocket) {
    $dockerLocalRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Docker'))
    $staleDirectory = [IO.Path]::GetFullPath((Join-Path $dockerLocalRoot "run.stale-$([DateTime]::UtcNow.ToString('yyyyMMddHHmmssfff'))"))
    if ($allowedRoot -ne (Join-Path $dockerLocalRoot 'run') -or
        -not $staleDirectory.StartsWith("$dockerLocalRoot\", [StringComparison]::OrdinalIgnoreCase)) {
      throw 'Percorso di recupero Docker non valido.'
    }
    Move-Item -LiteralPath $allowedRoot -Destination $staleDirectory
    [IO.Directory]::CreateDirectory($allowedRoot) | Out-Null
  }

  $secretsDirectory = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'docker-secrets-engine'))
  $secretsSocket = Join-Path $secretsDirectory 'engine.sock'
  if (Test-Path -LiteralPath $secretsSocket) {
    try {
      Remove-Item -LiteralPath $secretsSocket -Force -ErrorAction Stop
    } catch {
      $localRoot = [IO.Path]::GetFullPath($env:LOCALAPPDATA)
      $staleSecretsDirectory = [IO.Path]::GetFullPath((Join-Path $localRoot "docker-secrets-engine.stale-$([DateTime]::UtcNow.ToString('yyyyMMddHHmmssfff'))"))
      if ($secretsDirectory -ne (Join-Path $localRoot 'docker-secrets-engine') -or
          -not $staleSecretsDirectory.StartsWith("$localRoot\", [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Percorso di recupero del Docker secrets engine non valido.'
      }
      Move-Item -LiteralPath $secretsDirectory -Destination $staleSecretsDirectory
    }
  }
}

function Wait-SearchReady([int]$TimeoutSeconds = 60) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    try {
      $code = [int](Invoke-WebRequest -Uri $healthUrl -TimeoutSec 4 -SkipHttpErrorCheck).StatusCode
      if ($code -eq 400) { return $true }
      if ($code -eq 403) { return $false }
    } catch {}
    Start-Sleep -Milliseconds 150
  } while ((Get-Date) -lt $deadline)
  return $false
}

#endregion

#region 02 - Lifecycle ricerca

if ($Action -eq 'start') {
  [IO.Directory]::CreateDirectory($dockerConfig) | Out-Null
  [IO.Directory]::CreateDirectory($settingsDirectory) | Out-Null
  [IO.Directory]::CreateDirectory($cacheDirectory) | Out-Null
  $dockerConfigPath = Join-Path $dockerConfig 'config.json'
  if (-not (Test-Path -LiteralPath $dockerConfigPath -PathType Leaf)) {
    [IO.File]::WriteAllText($dockerConfigPath, "{}`n", [Text.UTF8Encoding]::new($false))
  }
  if (-not (Test-Path -LiteralPath $settingsPath -PathType Leaf)) {
    $secretBytes = [byte[]]::new(32)
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($secretBytes) } finally { $random.Dispose() }
    $secret = ([BitConverter]::ToString($secretBytes) -replace '-', '').ToLowerInvariant()
    $template = [IO.File]::ReadAllText($templatePath)
    [IO.File]::WriteAllText($settingsPath, $template.Replace('__NEXUS_SEARXNG_SECRET__', $secret), [Text.UTF8Encoding]::new($false))
  }
  if (-not (Test-DockerReady)) {
    if ((Get-Process -Id $PID).SessionId -eq 0) {
      Write-Warning 'Docker Desktop attende la sessione interattiva del proprietario; ricerca locale non ancora disponibile. Il Core AI resta indipendente.'
      exit 1
    }
    # The portable per-user installation may retain its uninstall record but
    # lose the launcher registration. Restore only the verified existing path.
    $launcherKey = 'HKCU:\Software\Docker Inc.\Docker Desktop'
    $installRecord = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Docker Desktop' -ErrorAction SilentlyContinue
    # Un record che punta altrove è un'altra installazione: stop. Un record assente (pulizia del registro) non
    # basta a bloccare: il launcher resta quello del percorso portatile fisso e la firma Authenticode qui sotto è obbligatoria.
    if ($installRecord -and $installRecord.InstallLocation -ne $dockerRoot) { throw 'Installazione Docker non corrispondente: avvio interrotto.' }
    if ((Get-AuthenticodeSignature -LiteralPath $dockerDesktop).Status -ne 'Valid') {
      throw 'Firma del launcher Docker non valida: ripristino registrazione interrotto.'
    }
    New-Item -Path $launcherKey -Force | Out-Null
    New-ItemProperty -LiteralPath $launcherKey -Name InstallLocation -Value $dockerRoot -PropertyType String -Force | Out-Null
    Remove-StaleDockerSockets
    # Non invasivo: Docker non apre la dashboard e non parte da solo all'accesso a Windows; lo accende solo Control.
    $dockerSettings = Join-Path $env:APPDATA 'Docker\settings-store.json'
    if (Test-Path -LiteralPath $dockerSettings -PathType Leaf) {
      $values = [IO.File]::ReadAllText($dockerSettings) | ConvertFrom-Json -AsHashtable
      if ($values.OpenUIOnStartupDisabled -ne $true -or $values.AutoStart -ne $false) {
        $values.OpenUIOnStartupDisabled = $true
        $values.AutoStart = $false
        [IO.File]::WriteAllText($dockerSettings, ($values | ConvertTo-Json -Depth 32), [Text.UTF8Encoding]::new($false))
      }
    }
    # ProcessStartInfo treats the working directory literally; Start-Process
    # interprets the square brackets in the portable volume name as wildcards.
    $startInfo = [Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = $dockerDesktop
    $startInfo.Arguments = '--autostart'
    $startInfo.WorkingDirectory = $dockerRoot
    $startInfo.UseShellExecute = $true
    $startInfo.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
    [Diagnostics.Process]::Start($startInfo) | Out-Null
  }
  if (-not (Wait-DockerReady)) { throw 'Docker Desktop non e diventato disponibile entro 90 secondi.' }
  # L'immagine è fissata per digest nel compose: se manca (dati Docker azzerati) si scarica esattamente quella, mai una più nuova.
  & $dockerCompose -f $composePath up -d --pull missing
  if ($LASTEXITCODE -ne 0) { throw 'Avvio del servizio di ricerca non riuscito.' }
  if (-not (Wait-SearchReady)) { throw 'SearXNG non ha superato la verifica JSON entro 60 secondi.' }
  Write-Output 'NexusNXS Search disponibile su loopback.'
  exit 0
}

if ($Action -eq 'stop') {
  # Spegnimento completo e non invasivo: Docker Desktop si chiude con la sua VM WSL e ferma da sé il contenitore, che
  # resta pronto su disco: alla prossima accensione riparte insieme al motore invece di essere ricreato.
  if (Test-DockerReady) {
    $previousPreference = $ErrorActionPreference
    # Docker's own clean shutdown (CLI plugin of the portable install, outside the config's plugin path).
    $desktopPlugin = Join-Path $dockerRoot 'resources\cli-plugins\docker-desktop.exe'
    if (Test-Path -LiteralPath $desktopPlugin -PathType Leaf) {
      try { $ErrorActionPreference = 'Continue'; & $desktopPlugin desktop stop *> $null } finally { $ErrorActionPreference = $previousPreference }
    }
  }
  # Ripiego: solo i processi del Docker portatile di questo progetto, riconosciuti dal percorso.
  $dockerPrefix = [IO.Path]::GetFullPath($dockerRoot) + '\'
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dockerPrefix, [StringComparison]::OrdinalIgnoreCase) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  $wsl = "$env:WINDIR\System32\wsl.exe"
  & $wsl --terminate docker-desktop *> $null
  # La macchina virtuale di WSL terrebbe ~1,6 GB per un altro minuto: si chiude subito, solo se nessun altro sistema la usa.
  $previousEncoding = [Console]::OutputEncoding
  try {
    [Console]::OutputEncoding = [Text.Encoding]::Unicode
    $running = @(& $wsl --list --running --quiet 2>$null | Where-Object { "$_".Trim() })
    $listed = @(& $wsl --list --quiet 2>$null | Where-Object { "$_".Trim() })
  } finally { [Console]::OutputEncoding = $previousEncoding }
  # L'elenco completo deve contenere docker-desktop: così una risposta illeggibile non viene scambiata per «nessuno in uso».
  if ($running.Count -eq 0 -and ($listed -contains 'docker-desktop')) { & $wsl --shutdown *> $null }
  Write-Output 'NexusNXS Search spento e Docker Desktop chiuso; configurazione e cache conservate.'
  exit 0
}

if (-not (Test-DockerReady)) {
  Write-Output 'Docker Desktop non attivo.'
  exit 1
}

if (Wait-SearchReady 5) {
  & $dockerCli ps --filter 'name=nexusnxs-searxng' --format 'NexusNXS Search: {{.Status}} | {{.Ports}}'
  exit 0
}

Write-Output 'NexusNXS Search non disponibile.'
exit 1

#endregion
