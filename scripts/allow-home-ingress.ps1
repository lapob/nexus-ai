<#
  @module scripts/allow-home-ingress
  @description Regola di Windows Firewall per l'ingresso di casa di Control: una porta, il solo programma del server,
  reti private e sola sottorete locale. Chiede i permessi di amministratore. Con -Remove la toglie.
#>
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'NexusNXS Control - rete di casa'
$port = [int]([regex]::Match((Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\src\remote\home-ingress.js')), 'HOME_PORT = (\d+)').Groups[1].Value)
$program = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\node_modules\electron\dist\electron.exe')).ProviderPath

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"") + $(if ($Remove) { '-Remove' })
    $child = Start-Process -FilePath (Get-Process -Id $PID).Path -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList $arguments
    exit $child.ExitCode
}

Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($Remove) { exit 0 }
New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -Program $program `
    -Profile Private -RemoteAddress LocalSubnet -EdgeTraversalPolicy Block `
    -Description 'Telefono e orologio associati raggiungono il PC dalla rete di casa, cifrato. Rimuovere: scripts\allow-home-ingress.ps1 -Remove' | Out-Null