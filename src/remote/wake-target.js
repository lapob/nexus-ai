/**
 * @module remote/wake-target
 * @description Scheda di rete cablata del PC per riaccenderlo dal telefono (Wake-on-LAN). Control la memorizza
 * mentre il server è online e, a PC spento, invia il pacchetto magico in broadcast quando è sulla stessa rete di
 * casa: dall'esterno non serve e non funziona. Solo l'interfaccia della rotta predefinita, mai schede virtuali o
 * tunnel. Con la scheda esce anche l'identità della rete: gateway e segno proprio del router. Il suo certificato non
 * basta: molti router ne hanno uno di fabbrica, uguale in tutte le case. Control offre l'accensione solo sulla stessa rete. Tutto esce solo verso Control (scope console).
 */
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const dgram = require('node:dgram');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

// #region 01 — Scheda e sottorete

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
  // Il gateway deve stare nella stessa sottorete della scheda.
  const gateway = subnetBroadcast(raw?.gateway, raw?.prefix) === broadcast ? String(raw.gateway) : '';
  const sign = gateway && /^[0-9a-f]{64}$/.test(String(raw?.sign || '')) ? raw.sign : '';
  const flag = (value) => (value === true || value === false ? value : null);
  return Object.freeze({
    mac: mac.match(/.{2}/g).join(':'), broadcast, port: 9, label: String(raw?.label || 'Ethernet').slice(0, 60),
    gateway, sign,
    magicPacket: flag(raw?.magicPacket), afterShutdown: flag(raw?.afterShutdown), armed: flag(raw?.armed)
  });
}

// #endregion

// #region 02 — Rilevamento e aggiornamento

const SEARCH = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: upnp:rootdevice\r\n\r\n');

/** SHA-256 dell'identificativo nella risposta di presentazione; vuoto se non c'è. */
function signIn(answer) {
  const id = /^USN:\s*uuid:([0-9a-f-]{32,40})/im.exec(String(answer || ''))?.[1];
  return id ? createHash('sha256').update(id.toLowerCase()).digest('hex') : '';
}

/**
 * Segno proprio del router: la domanda standard con cui gli apparecchi di casa si presentano, che non esce dalla rete.
 * Conta solo la risposta del gateway. Vuoto se non si presenta.
 */
function routerSign(gateway, address, { socket = dgram.createSocket('udp4'), rounds = 3, roundMs = 700 } = {}) {
  return new Promise((resolve) => {
    let timer = null, left = rounds;
    const finish = (value) => { clearTimeout(timer); try { socket.close(); } catch { /* già chiuso */ } resolve(value); };
    const ask = () => {
      if (left-- <= 0) { finish(''); return; }
      socket.send(SEARCH, 1900, '239.255.255.250', () => {});
      timer = setTimeout(ask, roundMs);
    };
    socket.on('error', () => finish(''));
    socket.on('message', (answer, from) => { const sign = from.address === gateway ? signIn(answer) : ''; if (sign) finish(sign); });
    socket.bind(0, address, () => { try { socket.setMulticastInterface(address); } catch { /* resta la scheda scelta dal sistema */ } ask(); });
  });
}

/** Interfaccia della rotta predefinita su Windows. */
async function detectWakeTarget({ platform = process.platform, run = execFileAsync, sign = routerSign } = {}) {
  if (platform !== 'win32') return null;
  const script = "$r=Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue|Sort-Object RouteMetric,InterfaceMetric|Select-Object -First 1;"
    + "if(-not $r){return};$a=Get-NetAdapter -InterfaceIndex $r.ifIndex -ErrorAction SilentlyContinue;"
    + "$i=Get-NetIPAddress -InterfaceIndex $r.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue|Select-Object -First 1;"
    + "if($a -and $i){$p=@{};Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue|ForEach-Object{$p[$_.RegistryKeyword]=[string]($_.RegistryValue|Select-Object -First 1)};"
    + "$f={param($k)if($p.ContainsKey($k)){$p[$k] -eq '1'}else{$null}};"
    + "$w=$null;try{$w=[bool]((powercfg.exe /devicequery wake_armed) -contains $a.InterfaceDescription)}catch{};"
    + "[pscustomobject]@{mac=$a.MacAddress;wired=($a.MediaType -eq '802.3' -and $a.InterfaceDescription -notmatch 'Virtual|VirtualBox|Hyper-V|VMware|Tailscale|TAP');"
    + "address=$i.IPAddress;prefix=$i.PrefixLength;gateway=$r.NextHop;label=$a.Name;magicPacket=(& $f '*WakeOnMagicPacket');afterShutdown=(& $f 'S5WakeOnLan');armed=$w}|ConvertTo-Json -Compress}";
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000, maxBuffer: 16 * 1024 });
    const raw = JSON.parse(String(stdout || '').trim() || 'null');
    const target = normalizeWakeTarget(raw);
    if (!target?.gateway) return target;
    return normalizeWakeTarget({ ...raw, sign: await sign(target.gateway, raw.address) });
  } catch { return null; }
}

/** Tiene aggiornata la scheda: rilegge ogni 6 ore, dopo 5 minuti se manca qualcosa (router lento all'accensione). */
function watchWakeTarget({ detect = detectWakeTarget, completeMs = 6 * 3_600_000, retryMs = 300_000 } = {}) {
  let current = null;
  let timer = null;
  let stopped = false;
  const refresh = async () => {
    const next = await detect().catch(() => null);
    if (stopped) return;
    // Router muto per un momento: ciò che si sapeva dello stesso gateway resta valido.
    const same = current?.gateway === next?.gateway;
    if (next) current = same ? Object.freeze({ ...next, sign: next.sign || current.sign }) : next;
    timer = setTimeout(refresh, next?.sign ? completeMs : retryMs);
    timer.unref?.();
  };
  void refresh();
  return { get: () => current, stop: () => { stopped = true; clearTimeout(timer); } };
}

// #endregion

module.exports = { detectWakeTarget, normalizeWakeTarget, routerSign, signIn, subnetBroadcast, watchWakeTarget };
