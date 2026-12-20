<#
  @module scripts/repair-docker-registration
  @description Ripristina la registrazione di sistema di Docker Desktop (installazione portatile su Z:).
  Docker Desktop 4.89 cerca il proprio percorso in HKLM\SOFTWARE\Docker Inc.\Docker Desktop (valori AppPath e InstallLocation):
  se una pulizia del registro la rimuove, il launcher si ferma con «getting backend binary path».
  Scrive solo quella chiave, solo verso il percorso fisso e solo se il launcher ha firma Authenticode valida.
  Va eseguito come amministratore.
#>
$ErrorActionPreference = 'Stop'
$dockerRoot = 'Z:\[AI]\NexusNXS\.toolchains\docker-desktop'
$launcher = Join-Path $dockerRoot 'Docker Desktop.exe'
$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Serve una console da amministratore.' }
if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) { throw 'Launcher Docker non trovato.' }
$signature = Get-AuthenticodeSignature -LiteralPath $launcher
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Docker') { throw 'Firma del launcher Docker non valida.' }
$key = 'HKLM:\SOFTWARE\Docker Inc.\Docker Desktop'
New-Item -Path $key -Force | Out-Null
# Il launcher legge AppPath (cartella dei binari); InstallLocation resta per gli strumenti di Docker che la usano.
foreach ($name in 'AppPath', 'InstallLocation') {
  New-ItemProperty -LiteralPath $key -Name $name -Value $dockerRoot -PropertyType String -Force | Out-Null
}
Write-Output "Registrazione Docker ripristinata: $dockerRoot"
Start-Sleep -Seconds 4
