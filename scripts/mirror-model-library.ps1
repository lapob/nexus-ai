<#
  @module scripts/mirror-model-library
  @description Riporta sulla libreria Ollama portatile i modelli presenti solo nella copia veloce locale. Aggiunge e
  aggiorna, non cancella mai: ogni peso passa da un file .partial verificato con il suo SHA-256 prima di diventare
  definitivo. -WhatIf mostra cosa copierebbe senza scrivere.
#>
param(
  [switch]$WhatIf,
  # Librerie esplicite (verifiche e casi particolari); di norma si leggono da runtime/model-library.json.
  [string]$FastLibrary = '',
  [string]$PortableLibrary = ''
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $PSScriptRoot 'lib\development-paths.ps1')

#region 01 - Librerie

$layout = Get-NexusDevelopmentLayout -ProjectRoot $projectRoot
if ($FastLibrary) { $fast = [IO.Path]::GetFullPath($FastLibrary) } else {
  $settings = Read-NexusModelLibrarySettings -Layout $layout
  if (-not $settings -or [string]::IsNullOrWhiteSpace($settings.libraryDirectory)) { Write-Output 'Nessuna copia veloce configurata: niente da rispecchiare.'; exit 0 }
  $fast = Resolve-NexusConfiguredPath -Value $settings.libraryDirectory -BasePath $layout.DataRoot
}
Assert-NexusRealDirectory -Paths @($fast, (Join-Path $fast 'blobs'), (Join-Path $fast 'manifests'))
if ($PortableLibrary) { $portable = [IO.Path]::GetFullPath($PortableLibrary) } else {
  $savedOverride = $env:NEXUS_OLLAMA_MODELS
  try { $env:NEXUS_OLLAMA_MODELS = $null; $portable = Resolve-NexusOllamaModels -Layout $layout } finally { $env:NEXUS_OLLAMA_MODELS = $savedOverride }
}
if (-not $portable) { throw 'Libreria portatile non trovata sul volume del progetto.' }
Assert-NexusRealDirectory -Paths @($portable, (Join-Path $portable 'blobs'))
if ([IO.Path]::GetFullPath($portable).TrimEnd('\') -ieq [IO.Path]::GetFullPath($fast).TrimEnd('\')) { Write-Output 'La copia veloce coincide con la portatile.'; exit 0 }

#endregion

#region 02 - Pesi (blobs)

$copiedBlobs = 0; $copiedBytes = 0L
foreach ($blob in Get-ChildItem -LiteralPath (Join-Path $fast 'blobs') -File -Force) {
  if ($blob.Name -notmatch '^sha256-([a-f0-9]{64})$') { Write-Warning "Ignorato, nome inatteso: $($blob.Name)"; continue }
  $digest = $Matches[1]
  $target = Join-Path $portable "blobs\$($blob.Name)"
  if ((Test-Path -LiteralPath $target -PathType Leaf) -and (Get-Item -LiteralPath $target -Force).Length -eq $blob.Length) { continue }
  if ($WhatIf) { Write-Output "Copierebbe $($blob.Name) ($([math]::Round($blob.Length / 1GB, 2)) GB)"; $copiedBlobs++; $copiedBytes += $blob.Length; continue }
  $partial = "$target.partial"
  Copy-Item -LiteralPath $blob.FullName -Destination $partial -Force
  if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash.ToLowerInvariant() -ne $digest) {
    Remove-Item -LiteralPath $partial -Force
    throw "Copia non integra: $($blob.Name). Nessun file definitivo scritto."
  }
  Move-Item -LiteralPath $partial -Destination $target -Force
  $copiedBlobs++; $copiedBytes += $blob.Length
}

#endregion

#region 03 - Manifest

# Dopo i pesi: un manifest non deve mai indicare un peso che la libreria portatile non ha ancora.
$copiedManifests = 0
foreach ($kind in 'manifests', 'manifests-v2') {
  $root = Join-Path $fast $kind
  if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
  foreach ($manifest in Get-ChildItem -LiteralPath $root -Recurse -File -Force) {
    $relative = $manifest.FullName.Substring($fast.TrimEnd('\').Length).TrimStart('\')
    $target = Join-Path $portable $relative
    if ((Test-Path -LiteralPath $target -PathType Leaf) -and (Get-FileHash -LiteralPath $target).Hash -eq (Get-FileHash -LiteralPath $manifest.FullName).Hash) { continue }
    if ($WhatIf) { Write-Output "Aggiornerebbe $relative"; $copiedManifests++; continue }
    [IO.Directory]::CreateDirectory((Split-Path $target -Parent)) | Out-Null
    Copy-Item -LiteralPath $manifest.FullName -Destination $target -Force
    $copiedManifests++
  }
}

#endregion

$verb = if ($WhatIf) { 'Da copiare' } else { 'Copiati' }
Write-Output ("{0}: {1} pesi ({2:N2} GB), {3} manifest. Nulla è stato cancellato." -f $verb, $copiedBlobs, ($copiedBytes / 1GB), $copiedManifests)
