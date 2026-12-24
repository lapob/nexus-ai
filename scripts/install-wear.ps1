<#
  @module scripts/install-wear
  @description Installa Control sull'orologio Wear OS dalla stessa rete Wi-Fi, con il debug wireless dell'orologio.
#>
param([string]$PairAddress, [string]$Code, [string]$Address)
$ErrorActionPreference = 'Stop'

# #region Preparazione
$projectRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'lib\development-paths.ps1')
$layout = Get-NexusDevelopmentLayout -ProjectRoot $projectRoot
$adb = (Initialize-NexusAndroidBuildEnvironment -Layout $layout -AndroidProject (Join-Path $projectRoot 'android\NexusConsole')).SdkRoot | Join-Path -ChildPath 'platform-tools\adb.exe'
$apk = Join-Path $projectRoot 'release-android\NexusNXS-Wear.apk'
if (-not (Test-Path -LiteralPath $apk)) { throw 'APK non trovato: compila prima con npm run android:console.' }
$format = '^\d{1,3}(\.\d{1,3}){3}:\d{2,5}$'
# #endregion

# #region Collegamento e installazione
Write-Host 'Sull''orologio: Impostazioni, Opzioni sviluppatore, Debug wireless, Accoppia nuovo dispositivo.'
if (-not $PairAddress) { $PairAddress = Read-Host 'Indirizzo e porta di accoppiamento (es. 192.168.1.20:41234)' }
if (-not $Code) { $Code = Read-Host 'Codice di sei cifre' }
if ($PairAddress -notmatch $format -or $Code -notmatch '^\d{6}$') { throw 'Indirizzo o codice non validi.' }
& $adb pair $PairAddress $Code
if ($LASTEXITCODE -ne 0) { throw 'Accoppiamento non riuscito.' }
if (-not $Address) { $Address = Read-Host 'Indirizzo e porta nella schermata Debug wireless' }
if ($Address -notmatch $format) { throw 'Indirizzo non valido.' }
& $adb connect $Address
if ((& $adb -s $Address shell getprop ro.build.characteristics) -notmatch 'watch') { throw 'Il dispositivo collegato non è un orologio: non installo nulla.' }
& $adb -s $Address install -r $apk
if ($LASTEXITCODE -ne 0) { throw 'Installazione non riuscita.' }
# Da qui in poi l'orologio si aggiorna da solo attraverso il tunnel: il permesso vale solo per la nostra app.
& $adb -s $Address shell appops set local.nexus.console.wear REQUEST_INSTALL_PACKAGES allow
& $adb disconnect $Address | Out-Null
Write-Host 'Fatto. Ora puoi spegnere il debug wireless sull''orologio.'
# #endregion