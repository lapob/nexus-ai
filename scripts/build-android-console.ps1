<#
  @module scripts/build-android-console
  @description Compila, verifica e pubblica NexusNXS Control per telefono e per orologio.
#>
$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$developmentPaths = Join-Path $PSScriptRoot 'lib\development-paths.ps1'
. $developmentPaths
$developmentLayout = Get-NexusDevelopmentLayout -ProjectRoot $projectRoot
$androidProject = Join-Path $projectRoot "android\NexusConsole"
$endpointConfig = Join-Path $projectRoot "config\android-endpoints.local.properties"
if (Test-Path -LiteralPath $endpointConfig) {
    foreach ($line in Get-Content -LiteralPath $endpointConfig) {
        if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$' -and -not [Environment]::GetEnvironmentVariable($Matches[1], 'Process')) {
            [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim(), 'Process')
        }
    }
}
if ([string]::IsNullOrWhiteSpace($env:NEXUS_CONSOLE_URL)) {
    throw 'Configura NEXUS_CONSOLE_URL in config/android-endpoints.local.properties o nell ambiente prima di compilare Control.'
}
$androidEnvironment = Initialize-NexusAndroidBuildEnvironment -Layout $developmentLayout -AndroidProject $androidProject
$sdkRoot = $androidEnvironment.SdkRoot
$gradle = Resolve-NexusGradleExecutable -Layout $developmentLayout -Version '9.7.1'
if (-not $gradle) {
    throw 'Gradle 9.7.1 non trovato. Imposta NEXUS_GRADLE_HOME/NEXUS_GRADLE_USER_HOME oppure prepara la toolchain sul volume del progetto.'
}
# Commit del codice compilato, mostrato in Control con un tocco lungo sul nome del server.
# "+" segnala modifiche Android non ancora committate: l'APK non coincide con un tag.
$env:NEXUS_GIT_COMMIT = ''
if (Get-Command git -ErrorAction SilentlyContinue) {
    $commit = (& git -C $projectRoot rev-parse --short=7 HEAD 2>$null)
    if ($LASTEXITCODE -eq 0 -and $commit -match '^[0-9a-f]{7}$') {
        $dirty = (& git -C $projectRoot status --porcelain -- android 2>$null)
        $env:NEXUS_GIT_COMMIT = if ($dirty) { "$commit+" } else { $commit }
    }
}
$signedRelease = $env:NEXUS_ANDROID_KEYSTORE -and $env:NEXUS_ANDROID_STORE_PASSWORD -and $env:NEXUS_ANDROID_KEY_ALIAS -and $env:NEXUS_ANDROID_KEY_PASSWORD
$variant = if ($signedRelease) { "Release" } else { "Preview" }
& $gradle.FullName -p $androidProject --no-daemon --offline --console=plain "assemble$variant" "lint$variant"
if ($LASTEXITCODE -ne 0) {
    Write-Host "Dipendenza non presente nella cache: sincronizzazione sicura dai repository configurati..."
    & $gradle.FullName -p $androidProject --no-daemon --console=plain "assemble$variant" "lint$variant"
}
if ($LASTEXITCODE -ne 0) { throw "Compilazione NexusNXS Control non riuscita." }

$variantFolder = $variant.ToLowerInvariant()
$outputDir = Join-Path $projectRoot "release-android"
New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
$apksigner = [IO.Directory]::EnumerateFiles(
    (Join-Path $sdkRoot "build-tools"),
    "apksigner.bat",
    [IO.SearchOption]::AllDirectories
) | Sort-Object -Descending | Select-Object -First 1
if (-not $apksigner) { throw "apksigner non trovato nell'Android SDK." }

foreach ($client in @(@{ Module = 'app'; Name = 'NexusNXS-Control' }, @{ Module = 'wear'; Name = 'NexusNXS-Wear' })) {
    $sourceApk = Join-Path $androidProject "$($client.Module)\build\outputs\apk\$variantFolder\$($client.Module)-$variantFolder.apk"
    $gradleConfig = Get-Content -LiteralPath (Join-Path $androidProject "$($client.Module)\build.gradle") -Raw
    $version = [regex]::Match($gradleConfig, 'versionName\s+"([^"]+)"').Groups[1].Value
    if (-not $version) { throw "Versione di $($client.Name) non rilevata." }
    $outputApk = Join-Path $outputDir "$($client.Name)-$version.apk"
    $stableApk = Join-Path $outputDir "$($client.Name).apk"
    Copy-Item -LiteralPath $sourceApk -Destination $outputApk -Force
    Copy-Item -LiteralPath $sourceApk -Destination $stableApk -Force
    # Profilo di compilazione per Android 12 e successivi: viaggia accanto all'APK con lo stesso nome.
    $profile = Join-Path $androidProject "$($client.Module)\build\outputs\apk\$variantFolder\baselineProfiles\0\$($client.Module)-$variantFolder.dm"
    if (-not (Test-Path -LiteralPath $profile)) { throw "Profilo di avvio di $($client.Name) assente." }
    Copy-Item -LiteralPath $profile -Destination ([IO.Path]::ChangeExtension($outputApk, '.dm')) -Force
    & $apksigner verify --verbose --print-certs $outputApk
    if ($LASTEXITCODE -ne 0) { throw "Firma APK di $($client.Name) non valida." }
    Write-Host "APK pronto: $outputApk"
    Write-Host "Alias stabile: $stableApk"
    Write-Host "SHA256: $((Get-FileHash -LiteralPath $outputApk -Algorithm SHA256).Hash)"
}
