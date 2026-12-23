/**
 * @module scripts/lib/installer-interface
 * @description Confini dell'interfaccia dell'installer: solo grafica, testi e scelta della cartella.
 */
const fs = require('node:fs');
const path = require('node:path');

const SCALES = ['100', '125', '150', '175', '200'];
const ART = ['panel-it.bmp', 'panel-en.bmp', 'field.bmp', 'core.avi', 'install-it-rest.bmp', 'install-en-rest.bmp', 'remove-it-rest.bmp', 'on-rest.bmp', 'off-rest.bmp'];
// Ciò che un setup pubblico non deve mai fare da sé: scaricare, eseguire, toccare registro o dati, chiedere componenti.
const FORBIDDEN = [
  [/\b(?:inetc|NSISdl|nsisdl|nsExec|https?)\s*(?:::|:\/\/)/i, 'download o comandi esterni'],
  [/^\s*(?:Exec|ExecWait|ExecShell|ExecShellWait)\b/im, 'esecuzione di programmi'],
  [/^\s*(?:RMDir|WriteReg\w*|DeleteReg\w*|WriteIni\w*|RequestExecutionLevel|Section|SectionGroup)\b/im, 'cartelle, registro, permessi o componenti'],
  [/MUI_(?:UN)?PAGE_COMPONENTS|--delete-app-data|DELETE_APP_DATA/i, 'componenti o cancellazione dei dati'],
  [/ollama|whisper|kokoro|\bmodell[oi]\b/i, 'motori o modelli locali']
];

/** Codice senza commenti: le parole nei commenti non contano, quelle nei comandi sì. */
const withoutComments = (source) => source.replace(/^\s*[;#].*$/gm, '').replace(/\s;\s[^"`']*$/gm, '');

function verifyInstallerInterface(root, nsis = {}) {
  const file = path.join(root, 'build', 'installer.nsh');
  if (nsis.include !== 'build/installer.nsh' || nsis.script || !fs.existsSync(file)) throw new Error('Interfaccia dell’installer non riconosciuta: è ammesso solo build/installer.nsh.');
  const code = withoutComments(fs.readFileSync(file, 'utf8'));
  for (const [pattern, reason] of FORBIDDEN) if (pattern.test(code)) throw new Error(`L’interfaccia dell’installer non può contenere ${reason}.`);
  for (const [, source] of code.matchAll(/^\s*File\s+(.+)$/gm)) {
    if (!/^(?:\/x "[^"]+" )?"\$\{NXS_ART\}\\/.test(source)) throw new Error(`File non ammesso nell’installer: ${source.trim()}`);
  }
  if (!code.includes('nsDialogs::SelectFolderDialog')) throw new Error('Il setup pubblico deve consentire la scelta della cartella.');
  // La disinstallazione svuota la cartella dell'app: installare sopra file altrui li cancellerebbe.
  if ((code.match(/Call nxsOccupied/g) || []).length < 2) throw new Error('Manca la protezione delle cartelle già occupate.');
  const missing = SCALES.flatMap((scale) => ART.map((name) => `${scale}/${name}`)).concat('geist.ttf').filter((name) => !fs.existsSync(path.join(root, 'build', 'installer', name)));
  if (missing.length) throw new Error(`Grafica dell’installer mancante: ${missing.join(', ')}. Esegui node scripts/generate-installer-art.mjs.`);
}

module.exports = { verifyInstallerInterface, INSTALLER_SCALES: SCALES };
