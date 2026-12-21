/**
 * @module remote/wake-target
 * @description Scheda di rete cablata del PC per riaccenderlo dal telefono (Wake-on-LAN). Control la memorizza
 * mentre il server è online e, a PC spento, invia il pacchetto magico in broadcast quando è sulla stessa rete di
 * casa: dall'esterno non serve e non funziona. Solo l'interfaccia della rotta predefinita, mai schede virtuali o
 * tunnel. Indirizzo MAC e broadcast escono solo verso Control (scope console).
 */
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

/** Broadcast della sottorete IPv4 privata (es. 192.168.1.20/24 → 192.168.1.255); null se non privata. */
function subnetBroadcast(address, prefixLength) {
  const octets = String(address || '').split('.').map(Number);
  const prefix = Number(prefixLength);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) return null;
  const privateRange = octets[0] === 10 || (octets[0] === 192 && octets[1] === 168) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
  if (!privateRange) return null;
  const value = ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const broadcast = ((value & mask) | (~mask >>> 0)) >>> 0;
  return [broadcast >>> 24, (broadcast >>> 16) & 255, (broadcast >>> 8) & 255, broadcast & 255].join('.');
}

/** Valida il risultato del rilevamento: MAC unicast, cablata, broadcast privato. */
function normalizeWakeTarget(raw) {
  const mac = String(raw?.mac || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
  if (!/^[0-9a-f]{12}$/.test(mac) || /^0{12}$|^f{12}$/.test(mac) || (Number.parseInt(mac.slice(0, 2), 16) & 1)) return null;
  if (raw?.wired !== true) return null;
  const broadcast = subnetBroadcast(raw?.address, raw?.prefix);
  if (!broadcast) return null;
  // Impostazioni della scheda lette da Windows: true/false se note, null se il driver non le espone.
  const flag = (value) => (value === true || value === false ? value : null);
  return Object.freeze({
    mac: mac.match(/.{2}/g).join(':'), broadcast, port: 9, label: String(raw?.label || 'Ethernet').slice(0, 60),
    magicPacket: flag(raw?.magicPacket), afterShutdown: flag(raw?.afterShutdown), armed: flag(raw?.armed)
  });
}

/** Interfaccia della rotta predefinita su Windows (PowerShell, una sola volta all'avvio). */
async function detectWakeTarget({ platform = process.platform, run = execFileAsync } = {}) {
  if (platform !== 'win32') return null;
  const script = "$r=Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue|Sort-Object RouteMetric,InterfaceMetric|Select-Object -First 1;"
    + "if(-not $r){return};$a=Get-NetAdapter -InterfaceIndex $r.ifIndex -ErrorAction SilentlyContinue;"
    + "$i=Get-NetIPAddress -InterfaceIndex $r.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue|Select-Object -First 1;"
    + "if($a -and $i){$p=@{};Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue|ForEach-Object{$p[$_.RegistryKeyword]=[string]($_.RegistryValue|Select-Object -First 1)};"
    + "$f={param($k)if($p.ContainsKey($k)){$p[$k] -eq '1'}else{$null}};"
    + "$w=$null;try{$w=[bool]((powercfg.exe /devicequery wake_armed) -contains $a.InterfaceDescription)}catch{};"
    + "[pscustomobject]@{mac=$a.MacAddress;wired=($a.MediaType -eq '802.3' -and $a.InterfaceDescription -notmatch 'Virtual|VirtualBox|Hyper-V|VMware|Tailscale|TAP');"
    + "address=$i.IPAddress;prefix=$i.PrefixLength;label=$a.Name;magicPacket=(& $f '*WakeOnMagicPacket');afterShutdown=(& $f 'S5WakeOnLan');armed=$w}|ConvertTo-Json -Compress}";
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000, maxBuffer: 16 * 1024 });
    return normalizeWakeTarget(JSON.parse(String(stdout || '').trim() || 'null'));
  } catch { return null; }
}

module.exports = { detectWakeTarget, normalizeWakeTarget, subnetBroadcast };
