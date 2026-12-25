<#
  @module scripts/manage-local-image-service
  @description Gestisce ComfyUI ROCm locale senza finestre e con listener limitato al loopback.
#>
param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$workspaceRoot = [IO.Path]::GetFullPath((Split-Path $projectRoot -Parent))
$serviceRoot = Join-Path $workspaceRoot '.services\comfyui'
$appRoot = Join-Path $serviceRoot 'app'
$python = Join-Path $serviceRoot 'venv\Scripts\python.exe'
$runtimeConfigPath = Join-Path $projectRoot 'config\local-image-runtime.json'
if (-not (Test-Path -LiteralPath $runtimeConfigPath -PathType Leaf)) { throw 'Configurazione immagini locale assente.' }
$runtimeConfig = [IO.File]::ReadAllText($runtimeConfigPath) | ConvertFrom-Json
$modelName = [string]$runtimeConfig.model.name
$expectedModelBytes = [long]$runtimeConfig.model.expectedBytes
$modelFamily = if ($runtimeConfig.model.family) { [string]$runtimeConfig.model.family } else { 'sdxl' }
# SDXL: checkpoint unico. FLUX.2 klein: modello di diffusione, encoder di testo e VAE separati.
$splitFamily = $modelFamily -eq 'flux2-klein'
$modelPath = if ($splitFamily) { Join-Path $appRoot "models\diffusion_models\$modelName" } else { Join-Path $appRoot "models\checkpoints\$modelName" }
$componentChecks = @()
if ($splitFamily) {
  $componentChecks += [pscustomobject]@{ Path = Join-Path $appRoot "models\text_encoders\$([string]$runtimeConfig.model.textEncoder.name)"; Bytes = [long]$runtimeConfig.model.textEncoder.expectedBytes }
  $componentChecks += [pscustomobject]@{ Path = Join-Path $appRoot "models\vae\$([string]$runtimeConfig.model.vae.name)"; Bytes = [long]$runtimeConfig.model.vae.expectedBytes }
}
. (Join-Path $PSScriptRoot 'lib\development-paths.ps1')
$developmentLayout = Get-NexusDevelopmentLayout -ProjectRoot $projectRoot
# Componenti attivi relativi alla radice modelli: la copia veloce vale solo se li contiene tutti, con la dimensione esatta.
$fastComponents = @([pscustomobject]@{ Relative = (Split-Path (Split-Path $modelPath -Parent) -Leaf) + "\$modelName"; Bytes = $expectedModelBytes })
foreach ($component in $componentChecks) { $fastComponents += [pscustomobject]@{ Relative = (Split-Path (Split-Path $component.Path -Parent) -Leaf) + '\' + (Split-Path $component.Path -Leaf); Bytes = $component.Bytes } }
$modelPathsConfig = Join-Path $developmentLayout.DataRoot 'runtime\comfyui-model-paths.yaml'
$storageStatePath = Join-Path $developmentLayout.DataRoot 'runtime\image-model-storage.json'
$pidPath = Join-Path $serviceRoot 'nexusnxs-image.pid'
$logDirectory = Join-Path $serviceRoot 'logs'
$stdoutPath = Join-Path $logDirectory 'service.stdout.log'
$stderrPath = Join-Path $logDirectory 'service.stderr.log'
$healthUrl = 'http://127.0.0.1:8188/system_stats'

function Get-NeutralWorkspaceAlias {
  if ($workspaceRoot -notmatch '[\[\]]') { return $workspaceRoot }
  $driveRoot = [IO.Path]::GetPathRoot($workspaceRoot)
  $aliasPath = Join-Path $driveRoot 'NXS'
  if (Test-Path -LiteralPath $aliasPath) {
    $aliasItem = Get-Item -LiteralPath $aliasPath -Force
    $target = @($aliasItem.Target)[0]
    if (-not $target -or [IO.Path]::GetFullPath([string]$target) -ne $workspaceRoot) {
      throw "L'alias portabile $aliasPath esiste ma non punta a $workspaceRoot"
    }
    return $aliasPath
  }
  New-Item -ItemType Junction -Path $aliasPath -Target $workspaceRoot -ErrorAction Stop | Out-Null
  return $aliasPath
}

$neutralWorkspaceRoot = Get-NeutralWorkspaceAlias
$neutralServiceRoot = Join-Path $neutralWorkspaceRoot '.services\comfyui'
$neutralAppRoot = Join-Path $neutralServiceRoot 'app'
$neutralPython = Join-Path $neutralServiceRoot 'venv\Scripts\python.exe'
$neutralStdoutPath = Join-Path $neutralServiceRoot 'logs\service.stdout.log'
$neutralStderrPath = Join-Path $neutralServiceRoot 'logs\service.stderr.log'

#region 01 - Stato e processo

# Porta chiusa: Windows riprova per 2 secondi prima di dirlo. L'elenco locale delle porte risponde subito.
function Test-ImagePort { return [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 8188 }

function Test-ImageReady {
  if (-not (Test-ImagePort)) { return $false }
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri $healthUrl -TimeoutSec 3
    return $response.StatusCode -eq 200
  } catch { return $false }
}

function Get-ManagedImageProcess {
  if (-not (Test-Path -LiteralPath $pidPath -PathType Leaf)) { return $null }
  $servicePid = [int]([IO.File]::ReadAllText($pidPath).Trim())
  if ($servicePid -le 0) { return $null }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $servicePid" -ErrorAction SilentlyContinue
  if (-not $process) { return $null }
  $commandLine = [string]$process.CommandLine
  if ([IO.Path]::GetFileName([string]$process.ExecutablePath) -ne 'python.exe' -or $commandLine -notlike '*main.py*') { return $null }
  return $process
}

function Wait-ImageReady([int]$TimeoutSeconds = 180) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    if (Test-ImageReady) { return $true }
    Start-Sleep -Milliseconds 150
  } while ((Get-Date) -lt $deadline)
  return $false
}

#endregion

#region 02 - Lifecycle

if ($Action -eq 'start') {
  if (Test-ImageReady) { Write-Output 'NexusNXS Images gia disponibile su loopback.'; exit 0 }
  if (-not (Test-Path -LiteralPath $python -PathType Leaf)) { throw "Runtime ComfyUI non trovato in $serviceRoot" }
  if (-not (Test-Path -LiteralPath (Join-Path $appRoot 'main.py') -PathType Leaf)) { throw 'Applicazione ComfyUI non installata.' }
  if (-not (Test-Path -LiteralPath $modelPath -PathType Leaf)) { throw "Modello immagini non installato: $modelName" }
  if ((Get-Item -LiteralPath $modelPath).Length -ne $expectedModelBytes) { throw "Modello immagini incompleto: $modelName" }
  foreach ($component in $componentChecks) {
    if (-not (Test-Path -LiteralPath $component.Path -PathType Leaf) -or (Get-Item -LiteralPath $component.Path).Length -ne $component.Bytes) { throw "Componente immagini mancante o incompleto: $(Split-Path $component.Path -Leaf)" }
  }
  [IO.Directory]::CreateDirectory($logDirectory) | Out-Null
  $arguments = @(
    "`"$(Join-Path $neutralAppRoot 'main.py')`"",
    '--listen', '127.0.0.1',
    '--port', '8188',
    '--disable-auto-launch',
    # Solo i nodi di base: quelli per servizi esterni e aggiuntivi non servono e costano 2,8 s a ogni avvio.
    '--disable-api-nodes',
    '--disable-all-custom-nodes',
    '--disable-metadata',
    # Misurato su RX 9070 XT: il campionamento dura <1 s, il tempo andava in ricarica del checkpoint
    # (cache a pressione RAM) e nella decodifica VAE con split attention. SDPA + cache LRU dei nodi.
    '--use-pytorch-cross-attention',
    '--cache-lru', '12',
    # Pesi parcheggiati in RAM normale, non bloccata: Windows può recuperarla se serve (misurati 10,75 GiB bloccati).
    '--disable-pinned-memory'
  )
  # Copia veloce verificata dei pesi (runtime/model-library.json): cercata per prima, la portatile resta di riserva.
  $fastRoot = Resolve-NexusImageModelRoot -Layout $developmentLayout -Components $fastComponents
  if ($fastRoot) {
    Write-NexusComfyModelPaths -ModelRoot $fastRoot -Path $modelPathsConfig
    $neutralModelPaths = Join-Path $neutralWorkspaceRoot ($modelPathsConfig.Substring($workspaceRoot.Length).TrimStart('\'))
    $arguments += @('--extra-model-paths-config', "`"$neutralModelPaths`"")
  } elseif (Test-Path -LiteralPath $modelPathsConfig) { [IO.File]::Delete($modelPathsConfig) }
  # Windows PowerShell interpreta [AI] come wildcard nei parametri di
  # Start-Process. L'alias e una junction verificata sullo stesso volume: non
  # duplica dati e segue automaticamente la lettera corrente dell'SSD.
  $process = Start-Process -FilePath $neutralPython -ArgumentList $arguments -WorkingDirectory $neutralAppRoot -WindowStyle Hidden -RedirectStandardOutput $neutralStdoutPath -RedirectStandardError $neutralStderrPath -PassThru
  [IO.File]::WriteAllText($pidPath, [string]$process.Id, [Text.UTF8Encoding]::new($false))
  # Stato letto dal server per Control: solo l'etichetta del disco e il processo a cui si riferisce, nessun percorso.
  $storageState = [ordered]@{ schemaVersion = 1; storage = $(if ($fastRoot) { 'fast' } else { 'portable' }); pid = $process.Id } | ConvertTo-Json -Compress
  [IO.Directory]::CreateDirectory((Split-Path $storageStatePath -Parent)) | Out-Null
  [IO.File]::WriteAllText($storageStatePath, $storageState, [Text.UTF8Encoding]::new($false))
  if (-not (Wait-ImageReady)) {
    $tail = if (Test-Path -LiteralPath $stderrPath) { (Get-Content -LiteralPath $stderrPath -Tail 8 -ErrorAction SilentlyContinue) -join ' ' } else { '' }
    throw "ComfyUI non e diventato disponibile entro 180 secondi. $tail"
  }
  Write-Output "NexusNXS Images disponibile su 127.0.0.1:8188 con $modelName."
  exit 0
}

if ($Action -eq 'stop') {
  $process = Get-ManagedImageProcess
  if (-not $process) {
    # Segnaposto perso: vale chi ascolta davvero sulla porta, se è ComfyUI.
    $listener = Get-NetTCPConnection -State Listen -LocalPort 8188 -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) {
      $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)" -ErrorAction SilentlyContinue
      # Avviato dal server con privilegi diversi: da qui non si legge e non si ferma. Mai dire «arrestato» se è acceso.
      if ([string]$process.CommandLine -notlike '*main.py*') { throw 'NexusNXS Images è acceso ma non si può fermare da qui: usa Control o il server.' }
    }
  }
  if ($process) { Stop-Process -Id ([int]$process.ProcessId) -Force -ErrorAction Stop }
  for ($attempt = 0; (Test-ImagePort) -and $attempt -lt 50; $attempt++) { Start-Sleep -Milliseconds 100 }
  if (Test-ImagePort) { throw 'NexusNXS Images non si è fermato.' }
  if (Test-Path -LiteralPath $pidPath) { [IO.File]::Delete($pidPath) }
  Write-Output 'NexusNXS Images arrestato.'
  exit 0
}

$listener = Get-NetTCPConnection -State Listen -LocalPort 8188 -ErrorAction SilentlyContinue | Select-Object -First 1
if ((Test-ImageReady) -and $listener -and $listener.LocalAddress -in @('127.0.0.1', '::1')) {
  $process = Get-ManagedImageProcess
  [pscustomobject]@{
    State = 'available'
    Endpoint = "$($listener.LocalAddress):8188"
    ProcessId = if ($process) { $process.ProcessId } else { '' }
    Model = $modelName
    Storage = $serviceRoot
    Weights = $(try { (Get-Content -LiteralPath $storageStatePath -Raw | ConvertFrom-Json).storage } catch { 'unknown' })
  } | Format-List
  exit 0
}

Write-Output 'NexusNXS Images non disponibile.'
exit 1

#endregion
