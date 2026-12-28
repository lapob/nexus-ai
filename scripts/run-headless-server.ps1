<#
  @module scripts/run-headless-server
  @description Runs the NexusNXS headless process without creating an interactive console window.
#>
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$workspaceRoot = Split-Path $projectRoot -Parent
$launcher = Join-Path $projectRoot 'scripts\start-electron.js'
. (Join-Path $PSScriptRoot 'lib\development-paths.ps1')
$developmentLayout = Get-NexusDevelopmentLayout -ProjectRoot $projectRoot
Initialize-NexusScannerEnvironment -Layout $developmentLayout
Initialize-NexusModelLibrary -Layout $developmentLayout
$node = if ($env:NEXUS_NODE_EXECUTABLE) {
  if (-not (Test-Path -LiteralPath $env:NEXUS_NODE_EXECUTABLE -PathType Leaf)) { throw 'Runtime Node configurato non disponibile.' }
  $env:NEXUS_NODE_EXECUTABLE
} else { (Get-Command node.exe -ErrorAction Stop).Source }
$env:NEXUS_PUBLIC_PORT = '32147'
$env:NEXUS_PUBLIC_URL = 'https://ai.nexusnxs.com'
$env:NEXUS_WEB_SEARCH_PROVIDER = 'auto'
$env:NEXUS_SEARXNG_URL = 'http://127.0.0.1:8080/'
$imageRuntimeConfig = [IO.File]::ReadAllText((Join-Path $projectRoot 'config\local-image-runtime.json')) | ConvertFrom-Json
$env:NEXUS_IMAGE_API_MODE = [string]$imageRuntimeConfig.provider
$env:NEXUS_IMAGE_API_URL = [string]$imageRuntimeConfig.endpoint
$env:NEXUS_IMAGE_MODEL = [string]$imageRuntimeConfig.model.name
$env:NEXUS_IMAGE_TIMEOUT_MS = [string]$imageRuntimeConfig.timeoutMs
$env:NEXUS_IMAGE_TEXT_ENCODER = if ($imageRuntimeConfig.model.textEncoder) { [string]$imageRuntimeConfig.model.textEncoder.name } else { '' }
$env:NEXUS_IMAGE_WEIGHT_DTYPE = if ($imageRuntimeConfig.model.weightDtype) { [string]$imageRuntimeConfig.model.weightDtype } else { 'default' }
$env:NEXUS_IMAGE_VAE =if ($imageRuntimeConfig.model.vae) { [string]$imageRuntimeConfig.model.vae.name } else { '' }
$env:NEXUS_IMAGE_UPSCALE_MODEL = if ($imageRuntimeConfig.upscale) { [string]$imageRuntimeConfig.upscale.name } else { '' }
$env:NEXUS_IMAGE_UPSCALE_VAE = if ($imageRuntimeConfig.upscale) { [string]$imageRuntimeConfig.upscale.vae.name } else { '' }
$env:NEXUS_IMAGE_OUTPUT_ROOT = Join-Path $workspaceRoot '.services\comfyui\app\output'
# The dedicated public listener binds only to loopback behind cloudflared.
$env:NEXUS_TRUST_PUBLIC_CLOUDFLARE = '1'
$dataRoot = Join-Path (Split-Path $projectRoot -Parent) '.nexus-data'
$secretDirectory = Join-Path $dataRoot 'secrets'
$qaSecretPath = Join-Path $secretDirectory 'qa-browser.key'
if (-not (Test-Path -LiteralPath $qaSecretPath -PathType Leaf)) {
  [System.IO.Directory]::CreateDirectory($secretDirectory) | Out-Null
  $secretBytes = [byte[]]::new(48)
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($secretBytes)
  $secretValue = [Convert]::ToBase64String($secretBytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  [System.IO.File]::WriteAllText($qaSecretPath, $secretValue, [System.Text.UTF8Encoding]::new($false))
}
$env:NEXUS_QA_SECRET = [System.IO.File]::ReadAllText($qaSecretPath).Trim()
$env:NEXUS_QA_SECRET_FILE = $qaSecretPath

# Avvio leggero: il server non accende la ricerca locale (SearXNG).
# La ricerca web usa i fornitori leggeri finché il proprietario non la avvia con `npm run search:start`.

# Il generatore immagini (ComfyUI) non parte con il server: occupa ~4 GiB di RAM e diversi GiB di VRAM anche a
# riposo. Il server lo accende alla prima immagine o al preriscaldamento e lo spegne dopo 3 minuti senza disegni.

#region Headless gateway

Set-Location -LiteralPath $projectRoot
$launcherLogDirectory = Join-Path $dataRoot 'logs'
[IO.Directory]::CreateDirectory($launcherLogDirectory) | Out-Null
# Keep bootstrap failures visible even before the application's logger starts.
& $node $launcher --server *>&1 | Out-File -LiteralPath (Join-Path $launcherLogDirectory 'headless-launcher.log') -Append -Encoding utf8
exit $LASTEXITCODE

#endregion
