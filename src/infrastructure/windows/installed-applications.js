/**
 * @module infrastructure/windows/installed-applications
 * @description Programmi e giochi installati sul PC: menu Start, pacchetti dello Store e librerie di Steam, Epic, EA,
 * Ubisoft e Rockstar, più quelli portatili che si usano davvero. Ogni voce ha un identificatore opaco: percorsi e comandi di avvio non lasciano mai il PC.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path').win32;
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { DESKTOP_APPLICATIONS, resolveExecutable } = require('./desktop-application-catalog');
const { STORE_APPS } = require('./application-icons');

const MAX_APPLICATIONS = 300;
/** Programmi di servizio che da soli non hanno una finestra propria riconoscibile. */
const HOST_PROGRAMS = new Set(['wsl.exe', 'wslg.exe', 'node.exe', 'python.exe', 'pythonw.exe', 'cmd.exe', 'pwsh.exe', 'powershell.exe', 'conhost.exe', 'msiexec.exe', 'mmc.exe']);
const NOT_A_PROGRAM = /\buninstall\b|disinstalla|read ?me|manual\b|documentation|website|homepage|\bhelp\b|licen[sc]e|release notes|troubleshoot|error reporter|recovery|updater|bug report|get started|feedback hub|click to do|python|redistributable|steamworks|soundtrack|\bruntime\b|private browsing|\blegacy\b|audio processing|audio console|install manager|driverhub|wsl settings/i;
const GAME_LAUNCHER = /^(steam$|fivem|vodka|epic games|ea$|ea app|ubisoft connect|rockstar games|client riot|riot client|xbox|minecraft|valorant|league of legends|battle\.net|gog galaxy)/i;
/** Programmi portatili: cartelle di lavoro o temporanee e strumenti di contorno non sono voci da mostrare. */
const NOT_PORTABLE = /\\(\.[^\\]+|\$[^\\]*|temp|te?mp\\.*|node_modules|windowsapps|package cache|pending|_?redist|downloads)\\|setup|unins|updat|install|anticheat|battleye|\beac\b|helper|crash|report|migrate|redirector|\btray\b/i;
/** App di Windows che servono da lontano; le altre preinstallate sarebbero solo rumore. */
const WINDOWS_APPS = /^(calculator|calcolatrice|photos|foto|paint|settings|impostazioni|snipping tool|strumento di cattura|camera|fotocamera|sticky notes|media player|microsoft store)/i;
const WINDOWS_PUBLISHER = /_(8wekyb3d8bbwe|cw5n1h2txyewy)$/;
/** Varianti dello stesso prodotto: resta una voce sola, la più completa installata. */
const SUITES = [
  { member: /^voicemeeter\b/i, order: ['Voicemeeter Potato', 'Voicemeeter Banana', 'Voicemeeter'] },
  { member: /^libreoffice\b/i, order: ['LibreOffice'] }
];
const STEAM_TOOL = /3dmark|wallpaper engine|benchmark/i;
const DISPLAY_NAMES = new Map(Object.entries({
  LGHUB: 'Logitech G HUB', WATCH_DOGS2: 'Watch Dogs 2', XBOX: 'Xbox', 'Client Riot': 'Riot Client', Calculator: 'Calcolatrice', Photos: 'Foto', Settings: 'Impostazioni',
  'Snipping Tool': 'Strumento di cattura', Camera: 'Fotocamera', 'Sticky Notes': 'Note adesive', 'Media Player': 'Lettore multimediale'
}));
/** Cartelle condivise da programmi diversi: da sole non dicono di chi è una finestra. */
const SHARED_FOLDER = /^(program files( \(x86\))?|programs|programdata|windowsapps|local|roaming|games|common|desktop|downloads)$/i;

// #region 01 — Inventario di Windows

const DISCOVERY_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$start=@((New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder').Items() | ForEach-Object {
  @{ name=$_.Name; id=$_.Path; target=[string]$_.ExtendedProperty('System.Link.TargetParsingPath'); arguments=[string]$_.ExtendedProperty('System.Link.Arguments') } })
$games=@()
try { $games=@(Get-AppxPackage | Where-Object { -not $_.IsFramework -and (Test-Path -LiteralPath (Join-Path $_.InstallLocation 'MicrosoftGame.config')) } | ForEach-Object PackageFamilyName) } catch { }
$roots='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
$installed=@(Get-ItemProperty $roots -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^(EpicGames-|Uplay Install )' -or $_.Publisher -match '^(Rockstar Games|Electronic Arts)' } | ForEach-Object {
  @{ key=$_.PSChildName; name=[string]$_.DisplayName; publisher=[string]$_.Publisher; folder=[string]$_.InstallLocation; icon=[string]$_.DisplayIcon; uninstall=[string]$_.UninstallString } })
$cache=Get-Item 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache' -ErrorAction SilentlyContinue
$used=@($cache.Property | Where-Object { $_ -match '^[A-Za-z]:\\.+\.exe\.FriendlyAppName$' -and $_ -notlike "$env:WINDIR\*" } | ForEach-Object {
  $file=$_.Substring(0,$_.Length-16)
  if (Test-Path -LiteralPath $file -PathType Leaf) { @{ file=$file; name=[string]$cache.GetValue($_); product=[string](Get-Item -LiteralPath $file).VersionInfo.ProductName } } })
$steam=[string](Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam' -ErrorAction SilentlyContinue).InstallPath
@{ start=$start; games=$games; installed=$installed; used=$used; steam=$steam } | ConvertTo-Json -Compress -Depth 4
`;

async function readInventory({ env = process.env, execute = promisify(execFile) } = {}) {
  const powershell = path.join(String(env.WINDIR || 'C:\\Windows'), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout = '' } = await execute(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', DISCOVERY_SCRIPT], {
    windowsHide: true, timeout: 20_000, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  });
  return JSON.parse(String(stdout).trim() || '{}');
}

function valveField(text, name) {
  return String(text).match(new RegExp(`"${name}"\\s+"([^"]*)"`, 'i'))?.[1]?.replace(/\\\\/g, '\\') || '';
}

/** Giochi di tutte le librerie Steam: anche quelli senza collegamento nel menu Start. */
function steamGames(root, { files = fs } = {}) {
  const read = (file) => { try { return files.readFileSync(file, 'utf8'); } catch { return ''; } };
  if (!root) return [];
  const libraries = new Set([path.normalize(root)]);
  for (const [, folder] of read(path.join(root, 'steamapps', 'libraryfolders.vdf')).matchAll(/"path"\s+"([^"]+)"/g)) libraries.add(path.normalize(folder.replace(/\\\\/g, '\\')));
  // Icona scelta dal gioco per la libreria di Steam: sempre presente, anche quando l'eseguibile non ne ha una.
  const picture = (appid) => {
    const folder = path.join(root, 'appcache', 'librarycache', appid);
    try { return path.join(folder, files.readdirSync(folder).find((name) => /^[0-9a-f]{40}\.jpg$/.test(name)) || '.'); } catch { return ''; }
  };
  const games = [];
  for (const library of libraries) {
    let names = [];
    try { names = files.readdirSync(path.join(library, 'steamapps')).filter((name) => /^appmanifest_\d+\.acf$/.test(name)); } catch { /* libreria su un disco scollegato */ }
    for (const name of names) {
      const manifest = read(path.join(library, 'steamapps', name));
      const appid = valveField(manifest, 'appid');
      const folder = valveField(manifest, 'installdir');
      // Il bit 4 vale «installato del tutto»: un download a metà non si può avviare.
      if (/^\d+$/.test(appid) && folder && (Number(valveField(manifest, 'StateFlags')) & 4)) {
        games.push({ key: `steam:${appid}`, label: displayName(valveField(manifest, 'name')), kind: STEAM_TOOL.test(valveField(manifest, 'name')) ? 'app' : 'game', launch: `steam://rungameid/${appid}`, cover: picture(appid), folder: path.join(library, 'steamapps', 'common', folder) });
      }
    }
  }
  return games;
}

// #endregion

// #region 02 — Dalle voci grezze al catalogo

function ownFolder(executable) {
  const folder = path.dirname(path.normalize(executable));
  const parts = folder.split('\\').filter(Boolean);
  return parts.length < 3 || SHARED_FOLDER.test(parts.at(-1)) ? '' : folder;
}

function storeGame(entry, { files }) {
  const folder = entry.folder ? path.normalize(entry.folder) : '';
  if (!folder || !entry.name) return null;
  const base = { key: `installed:${entry.key}`, label: displayName(entry.name), kind: 'game', folder };
  if (/^EpicGames-/.test(entry.key)) {
    const application = entry.uninstall.match(/com\.epicgames\.launcher:\/\/apps\/([\w%:.-]+)\?action=uninstall/)?.[1];
    return application ? { ...base, launch: `com.epicgames.launcher://apps/${application}?action=launch&silent=true`, picture: entry.icon.replace(/,\d+$/, '') } : null;
  }
  const ubisoft = entry.key.match(/^Uplay Install (\d+)$/)?.[1];
  if (ubisoft) return { ...base, launch: `uplay://launch/${ubisoft}/0`, picture: path.normalize(entry.icon) };
  const icon = entry.icon.replace(/"/g, '').replace(/,\d+$/, '');
  if (/^Rockstar Games/.test(entry.publisher)) {
    // Launcher e SDK hanno lo stesso editore: un gioco ha il proprio «Play….exe» nella cartella.
    let starter = '';
    try { starter = files.readdirSync(folder).find((name) => /^Play\w+\.exe$/i.test(name)) || ''; } catch { /* cartella non leggibile */ }
    return starter ? { ...base, launch: path.join(folder, starter), picture: icon } : null;
  }
  let installer = '';
  try { installer = files.readFileSync(path.join(folder, '__Installer', 'installerdata.xml'), 'utf8'); } catch { return null; }
  const starter = installer.match(/<launcher[^>]*>[\s\S]*?<filePath>\[[^\]]*\]([\w .\\-]+\.exe)<\/filePath>/)?.[1];
  return starter && !starter.includes('..') ? { ...base, launch: path.join(folder, starter), picture: icon } : null;
}

/** Nome pulito: senza architettura, marchi registrati e sigle del disco. */
function displayName(value) {
  const name = String(value || '').replace(/[®™]/g, '').replace(/\s*(\((d|x64|64-bit)\)|\bx64|\b64)$/i, '').replace(/\s+/g, ' ').trim();
  return DISPLAY_NAMES.get(name) || name;
}

function startEntry(entry, { games, windows, files, metadata }) {
  const label = displayName(entry.name);
  const target = String(entry.target || '');
  if (!label || NOT_A_PROGRAM.test(label)) return null;
  // Riot lascia il collegamento anche a gioco rimosso: conta la scheda del prodotto installato.
  const riot = String(entry.arguments || '').match(/--launch-product=([\w-]+)/)?.[1];
  if (riot && !files.existsSync(path.join(metadata, `${riot}.live`))) return null;
  const base = { key: `start:${entry.id}`, label, launch: `shell:AppsFolder\\${entry.id}`, picture: `shell:AppsFolder\\${entry.id}`, plain: !entry.arguments };
  const family = String(entry.id).match(/^([\w.-]+_[a-z0-9]{13})!/)?.[1];
  if (family && !target && WINDOWS_PUBLISHER.test(family) && !games.has(family) && !GAME_LAUNCHER.test(label) && !WINDOWS_APPS.test(entry.name) && !WINDOWS_APPS.test(label)) return null;
  if (!target && family) return { ...base, kind: games.has(family) || GAME_LAUNCHER.test(label) ? 'game' : 'app', family };
  if (!/^[a-z]:\\.+\.exe$/i.test(target)) return null;
  const executable = path.normalize(target);
  // Gli strumenti di sistema chiedono spesso l'amministratore: la conferma va data davanti al PC.
  if (executable.toLowerCase().startsWith(`${windows}\\`) || HOST_PROGRAMS.has(path.basename(executable).toLowerCase())) return null;
  return { ...base, kind: GAME_LAUNCHER.test(label) ? 'game' : 'app', executable, folder: ownFolder(executable) };
}

/**
 * Programma senza collegamento nel menu Start ma già aperto da chi usa il PC (portatili, strumenti di sviluppo, progetti
 * propri). Il nome deve ritrovarsi nella cartella: così restano fuori i pezzi interni di altri programmi.
 */
function usedEntry({ file = '', name = '', product = '' }) {
  const executable = path.normalize(String(file));
  const generic = (value) => !value || /^electron$|\.exe$|^microsoft/i.test(value.trim());
  const label = displayName([product, name].find((value) => !generic(String(value))) || path.basename(executable, '.exe'));
  const folder = ownFolder(executable);
  if (!folder || !/^[a-z]:\\.+\.exe$/i.test(executable) || NOT_PORTABLE.test(executable) || NOT_A_PROGRAM.test(label) || HOST_PROGRAMS.has(path.basename(executable).toLowerCase())) return null;
  const place = plainText(folder);
  if (!label.split(/[^\p{L}\p{N}]+/u).some((word) => word.length > 3 && place.includes(plainText(word))) && !(plainText(label).length > 3 && place.includes(plainText(label)))) return null;
  return { key: `used:${executable.toLowerCase()}`, label, kind: GAME_LAUNCHER.test(label) ? 'game' : 'app', executable, folder, launch: executable, picture: executable, plain: true };
}

const plainText = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Un prodotto, una voce: via accessori della stessa cartella, sottoprogrammi, varianti e nomi ripetuti. */
function withoutDuplicates(entries) {
  const inFolder = entries.filter((entry) => {
    if (!entry.folder || !entry.executable) return true;
    const folder = entry.folder.toLowerCase();
    if (entries.some((other) => other !== entry && other.executable && other.folder && folder.startsWith(`${other.folder.toLowerCase()}\\`))) return false;
    // Nella stessa cartella resta chi porta il nome del prodotto, cioè della cartella che lo contiene.
    const named = (candidate) => candidate.folder.split('\\').slice(1).some((part) => plainText(part).length > 3 && plainText(candidate.label).startsWith(plainText(part)));
    const siblings = entries.filter((other) => other.executable && other.folder?.toLowerCase() === folder);
    return siblings.length < 2 || named(entry) || !siblings.some(named);
  });
  const suites = inFolder.filter((entry) => {
    const suite = SUITES.find(({ member }) => member.test(entry.label));
    const best = suite?.order.find((label) => inFolder.some((other) => other.label === label));
    return !best || entry.label === best;
  });
  const byName = new Map();
  for (const entry of suites) {
    const name = plainText(entry.label);
    const known = byName.get(name);
    // Un collegamento con opzioni è una scelta di chi usa il PC: vince, e riconosce anche le finestre dell'altro.
    if (!known) byName.set(name, entry);
    else if (!entry.plain && known.plain) byName.set(name, { ...entry, family: entry.family || known.family });
    else byName.set(name, { ...known, family: known.family || entry.family });
  }
  return [...byName.values()];
}

/** Alcuni programmi (EA) stanno dietro una cartella-collegamento che cambia a ogni versione: Windows dà i processi dal percorso vero. */
function realPath(value, files) {
  try { return files.realpathSync.native(value) || value; } catch { return value; }
}

/** Catalogo finale: senza doppioni, senza le app già gestite una per una, ordinato per nome. */
function buildCatalog(inventory, { env = process.env, exists, files = fs, managed = [] } = {}) {
  const windows = String(env.WINDIR || 'C:\\Windows').toLowerCase();
  const games = new Set([].concat(inventory.games || []));
  const taken = new Set([...Object.values(STORE_APPS), ...managed].map((id) => `shell:AppsFolder\\${id}`.toLowerCase()));
  for (const { id } of DESKTOP_APPLICATIONS) {
    const executable = resolveExecutable(id, { env, exists });
    if (executable) taken.add(executable.toLowerCase());
  }
  const metadata = path.join(String(env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData'), 'Riot Games', 'Metadata');
  const starts = [].concat(inventory.start || []).map((entry) => startEntry(entry, { games, windows, files, metadata })).filter(Boolean)
    .filter((entry) => !taken.has(entry.launch.toLowerCase()) && !taken.has(String(entry.executable || '').toLowerCase()));
  // Stesso eseguibile con opzioni diverse (modalità provvisoria, ripristino): resta il programma, non le varianti.
  const plain = new Set(starts.filter((entry) => entry.plain && entry.executable).map((entry) => entry.executable.toLowerCase()));
  const programs = starts.filter((entry) => entry.plain || !entry.executable || !plain.has(entry.executable.toLowerCase()) || GAME_LAUNCHER.test(entry.label));
  const libraries = [...steamGames(inventory.steam, { files }), ...[].concat(inventory.installed || []).map((entry) => storeGame(entry, { files })).filter(Boolean)]
    .filter((entry) => entry.label && !NOT_A_PROGRAM.test(entry.label));
  const known = [...libraries, ...programs];
  const inside = (folder) => (other) => other.folder && `${folder.toLowerCase()}\\`.startsWith(`${other.folder.toLowerCase()}\\`);
  const named = (label) => known.some((other) => plainText(other.label).startsWith(plainText(label)) || plainText(label).startsWith(plainText(other.label)));
  const portable = [].concat(inventory.used || []).map(usedEntry)
    .filter((entry) => entry && !taken.has(entry.executable.toLowerCase()) && !named(entry.label) && !known.some(inside(entry.folder)));
  return withoutDuplicates([...libraries.map((entry) => ({ ...entry, plain: true })), ...programs, ...portable])
    .map(({ key, plain: _plain, ...entry }) => Object.freeze({
      ...entry, label: entry.label.slice(0, 48), standalone: _plain !== false,
      ...(entry.folder ? { folder: realPath(entry.folder, files) } : {}),
      ...(entry.executable ? { executable: realPath(entry.executable, files) } : {}),
      id: `pc-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 12)}`
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'it', { sensitivity: 'base', numeric: true }))
    .slice(0, MAX_APPLICATIONS);
}

/** Strumenti di contorno: la loro icona è quella dell'installer o dell'anticheat, non del programma. */
const SIDE_PROGRAM = /unins|setup|install|touchup|cleanup|crash|redist|report|anticheat|\beac\b|vcredist|import|convert|compiler|console|workshop|resource|webhelper/i;

/** Eseguibili del programma dal più grande (di solito il primo è lui), poi l'icona a immagine che porta con sé. */
function programsIn(root, files, label = '') {
  const found = [], pictures = [];
  const name = (String(label).match(/[\p{L}\p{N}]{3,}/u) || [''])[0].toLowerCase();
  let folders = [root];
  for (let depth = 0; depth < 6 && folders.length; depth += 1) {
    const deeper = [];
    for (const folder of folders.slice(0, 240)) {
      let entries = [];
      try { entries = files.readdirSync(folder, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) { if (!/^__?installer$/i.test(entry.name)) deeper.push(file); }
        else if (depth < 4 && /\.exe$/i.test(entry.name) && !SIDE_PROGRAM.test(entry.name)) found.push({ file, size: files.statSync(file).size });
        // «3DMark_icon_512px.png»: molti programmi hanno nell'eseguibile solo un'icona piccola e quella vera accanto.
        else if (name && /icon.*\.png$/i.test(entry.name) && entry.name.toLowerCase().includes(name)) pictures.push({ file, size: files.statSync(file).size });
      }
    }
    folders = deeper;
  }
  const largest = (list, count) => list.sort((a, b) => b.size - a.size).slice(0, count).map(({ file }) => file);
  return [...largest(found, 3), ...largest(pictures, 1)];
}

/** Immagini da provare per ogni voce, dalla più adatta: collegamento, icona del negozio, eseguibile più grande. */
function pictureSources(entry, { files = fs } = {}) {
  const programs = entry.folder && !entry.executable ? programsIn(entry.folder, files, entry.label) : [];
  // Un eseguibile senza icona darebbe quella vuota di Windows: in quel caso si passa alla copertina.
  return [entry.picture, ...programs, entry.cover].filter(Boolean);
}

// #endregion

module.exports = {
  programsIn, buildCatalog, pictureSources, readInventory, steamGames };
