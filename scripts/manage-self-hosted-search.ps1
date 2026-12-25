<#
  @module scripts/manage-self-hosted-search
  @description Gestisce SearXNG locale come processo leggero (circa 100 MB), senza Docker né macchine virtuali.
  -Action install prepara programma e dipendenze alla revisione fissata in config/searxng.
#>
param(
  [ValidateSet('start', 'stop', 'status', 'install')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$workspaceRoot = [IO.Path]::GetFullPath((Split-Path $projectRoot -Parent))
$configRoot = Join-Path $projectRoot 'config\searxng'
$serviceRoot = Join-Path $workspaceRoot '.services\searxng'
$appRoot = Join-Path $serviceRoot 'app'
$venvRoot = Join-Path $serviceRoot 'venv'
$python = Join-Path $venvRoot 'Scripts\pythonw.exe'
$settingsPath = Join-Path $serviceRoot 'config\settings.yml'
$cacheDirectory = Join-Path $serviceRoot 'cache'
$logPath = Join-Path $serviceRoot 'search.log'
$port = 8080
# Domanda vuota: 400 = servizio pronto con risposte JSON attive, 403 = JSON disattivato. Non esce nulla su internet.
$healthUrl = "http://127.0.0.1:$port/search?q=&format=json"

#region 01 - Stato e processo

function Test-SearchReady {
  $client = [Net.Http.HttpClient]::new()
  $client.Timeout = [TimeSpan]::FromSeconds(4)
  try {
    $response = $client.GetAsync($healthUrl).GetAwaiter().GetResult()
    try { return [int]$response.StatusCode -eq 400 } finally { $response.Dispose() }
  } catch { return $false } finally { $client.Dispose() }
}

function Get-SearchProcess {
  # Solo i processi del Python di questo servizio che eseguono serve.py: mai altri programmi.
  $prefix = [IO.Path]::GetFullPath($venvRoot) + '\'
  Get-CimInstance Win32_Process -Filter "Name = 'pythonw.exe'" -ErrorAction SilentlyContinue | Where-Object {
    $_.ExecutablePath -and $_.CommandLine -like '*serve.py*' -and (
      $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -or $_.CommandLine -like "*$([WildcardPattern]::Escape($serviceRoot))*")
  }
}

function Stop-Search {
  Get-SearchProcess | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

#endregion

#region 02 - Installazione

if ($Action -eq 'install') {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  Add-Type -AssemblyName System.Net.Http
  $source = [IO.File]::ReadAllText((Join-Path $configRoot 'source.json')) | ConvertFrom-Json
  if ($source.repository -ne 'https://github.com/searxng/searxng.git' -or $source.revision -notmatch '^[a-f0-9]{40}$') { throw 'Origine di SearXNG non valida.' }
  $basePython = Join-Path $workspaceRoot '.toolchains\python-3.12\python.exe'
  if (-not (Test-Path -LiteralPath $basePython -PathType Leaf)) { throw 'Python 3.12 del progetto non trovato.' }
  Stop-Search
  $staging = Join-Path $serviceRoot 'install'
  if (Test-Path -LiteralPath $staging) { [IO.Directory]::Delete($staging, $true) }
  [IO.Directory]::CreateDirectory($staging) | Out-Null
  # Git verifica da sé che i file corrispondano alla revisione; si estrae solo il programma, non i modelli per Linux.
  $repository = Join-Path $staging 'source'
  & git init --quiet $repository
  & git -C $repository fetch --quiet --depth 1 $source.repository $source.revision
  if ($LASTEXITCODE -ne 0) { throw 'Download di SearXNG non riuscito.' }
  $archive = Join-Path $staging 'source.tar'
  & git -C $repository -c core.protectNTFS=false archive --format=tar -o $archive $source.revision searx LICENSE
  if ($LASTEXITCODE -ne 0) { throw 'Estrazione di SearXNG non riuscita.' }
  $newApp = Join-Path $staging 'app'
  [IO.Directory]::CreateDirectory($newApp) | Out-Null
  & (Join-Path $env:WINDIR 'System32\tar.exe') -xf $archive -C $newApp
  if ($LASTEXITCODE -ne 0) { throw 'Archivio di SearXNG non leggibile.' }
  # Versione scritta qui: altrimenti SearXNG la chiede a Git a ogni avvio.
  $short = $source.revision.Substring(0, 9)
  $frozen = "VERSION_STRING = '$short'`nVERSION_TAG = '$short'`nDOCKER_TAG = '$short'`nGIT_URL = 'https://github.com/searxng/searxng'`nGIT_BRANCH = 'master'`n"
  [IO.File]::WriteAllText((Join-Path $newApp 'searx\version_frozen.py'), $frozen)
  if (Test-Path -LiteralPath $venvRoot) { [IO.Directory]::Delete($venvRoot, $true) }
  & $basePython -m venv $venvRoot
  & (Join-Path $venvRoot 'Scripts\python.exe') -m pip install --quiet --disable-pip-version-check --only-binary=:all: --require-hashes -r (Join-Path $configRoot 'requirements.lock')
  if ($LASTEXITCODE -ne 0) { throw 'Dipendenze di SearXNG non installate.' }
  if (Test-Path -LiteralPath $appRoot) { [IO.Directory]::Delete($appRoot, $true) }
  [IO.Directory]::Move($newApp, $appRoot)
  Get-ChildItem -LiteralPath $staging -Recurse -Force -File | ForEach-Object { $_.IsReadOnly = $false }
  [IO.Directory]::Delete($staging, $true)
  Write-Output "SearXNG installato alla revisione $($source.revision.Substring(0, 9))."
  exit 0
}

#endregion

#region 03 - Accensione e spegnimento

Add-Type -AssemblyName System.Net.Http

if ($Action -eq 'start') {
  if (Test-SearchReady) { Write-Output 'NexusNXS Search gia disponibile su loopback.'; exit 0 }
  if (-not (Test-Path -LiteralPath $python -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $appRoot 'searx') -PathType Container)) {
    throw 'Ricerca locale non installata: esegui manage-self-hosted-search.ps1 -Action install.'
  }
  Stop-Search
  [IO.Directory]::CreateDirectory((Split-Path $settingsPath -Parent)) | Out-Null
  [IO.Directory]::CreateDirectory($cacheDirectory) | Out-Null
  if (-not (Test-Path -LiteralPath $settingsPath -PathType Leaf)) {
    $secretBytes = [byte[]]::new(32)
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($secretBytes) } finally { $random.Dispose() }
    $secret = ([BitConverter]::ToString($secretBytes) -replace '-', '').ToLowerInvariant()
    $template = [IO.File]::ReadAllText((Join-Path $configRoot 'settings.yml.template'))
    [IO.File]::WriteAllText($settingsPath, $template.Replace('__NEXUS_SEARXNG_SECRET__', $secret), [Text.UTF8Encoding]::new($false))
  }
  # ProcessStartInfo tratta alla lettera i percorsi con parentesi quadre; Start-Process le leggerebbe come caratteri jolly.
  $startInfo = [Diagnostics.ProcessStartInfo]::new()
  $startInfo.FileName = $python
  $startInfo.Arguments = "-B `"$(Join-Path $configRoot 'serve.py')`" `"$appRoot`" $port `"$logPath`""
  $startInfo.WorkingDirectory = $serviceRoot
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  # Legge pagine di sconosciuti: riceve solo le variabili indispensabili, mai chiavi o percorsi del resto del progetto.
  $startInfo.EnvironmentVariables.Clear()
  foreach ($name in 'SystemRoot', 'WINDIR', 'SystemDrive', 'NUMBER_OF_PROCESSORS') {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $startInfo.EnvironmentVariables[$name] = $value }
  }
  $startInfo.EnvironmentVariables['PATH'] = Join-Path $env:WINDIR 'System32'
  foreach ($name in 'TEMP', 'TMP') { $startInfo.EnvironmentVariables[$name] = $cacheDirectory }
  $startInfo.EnvironmentVariables['PYTHONUTF8'] = '1'
  $startInfo.EnvironmentVariables['SEARXNG_SETTINGS_PATH'] = $settingsPath
  $process = [Diagnostics.Process]::Start($startInfo)
  $deadline = (Get-Date).AddSeconds(40)
  while (-not (Test-SearchReady)) {
    if ($process.HasExited) { throw 'SearXNG si è chiuso durante l''avvio: vedi search.log.' }
    if ((Get-Date) -gt $deadline) { Stop-Search; throw 'SearXNG non pronto entro 40 secondi.' }
    Start-Sleep -Milliseconds 100
  }
  Write-Output 'NexusNXS Search disponibile su loopback.'
  exit 0
}

if ($Action -eq 'stop') {
  Stop-Search
  Write-Output 'NexusNXS Search spento; configurazione e cache conservate.'
  exit 0
}

if (Test-SearchReady) { Write-Output "NexusNXS Search disponibile su 127.0.0.1:$port."; exit 0 }
Write-Output 'NexusNXS Search non disponibile.'
exit 1

#endregion