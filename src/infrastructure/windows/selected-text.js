/**
 * @module infrastructure/windows/selected-text
 * @description Testo selezionato nel programma in primo piano, letto con l'accessibilità di Windows (UI Automation).
 * Nessun tasto simulato e nessun uso degli appunti: un Ctrl+C finto in un terminale fermerebbe il comando in corso.
 * Legge una volta sola, su richiesta esplicita (Alt+Maiusc+Spazio); i campi password sono sempre esclusi.
 */
const { execFile } = require('node:child_process');

const MAX_SELECTION = 8_000;
const TIMEOUT_MS = 4_000;

/**
 * Browser e app Chromium preparano l'albero di accessibilità solo alla prima richiesta: se nessun elemento espone testo si riprova.
 * Dall'elemento col fuoco risale fino al documento che espone la selezione. L'uscita è base64 UTF-8: nessun problema di codifica.
 */
const SCRIPT = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
for($try=0; $try -lt 4; $try++){
  $element=[System.Windows.Automation.AutomationElement]::FocusedElement
  $readable=$false
  for($depth=0; $element -and $depth -lt 6; $depth++){
    if($element.Current.IsPassword){ exit 0 }
    $pattern=$null
    if($element.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$pattern)){
      $readable=$true
      $text=(($pattern.GetSelection() | ForEach-Object { $_.GetText(${MAX_SELECTION + 1}) }) -join [Environment]::NewLine)
      if($text.Trim()){ [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text))); exit 0 }
    }
    $element=$walker.GetParent($element)
  }
  if($readable){ exit 0 }
  Start-Sleep -Milliseconds 180
}
`;

function decodeSelection(output) {
  const encoded = String(output || '').trim();
  if (!encoded || !/^[A-Za-z0-9+/]+=*$/.test(encoded)) return null;
  const text = Buffer.from(encoded, 'base64').toString('utf8').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffc]/g, '').trim();
  return text ? { text: text.slice(0, MAX_SELECTION), truncated: text.length > MAX_SELECTION } : null;
}

/** Selezione corrente come { text, truncated }, oppure null se il programma non la espone o non c'è. */
function readSelectedText({ run = execFile, platform = process.platform } = {}) {
  if (platform !== 'win32') return Promise.resolve(null);
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 256 * 1024 },
      (error, stdout) => resolve(error ? null : decodeSelection(stdout)));
  });
}

module.exports = { MAX_SELECTION, decodeSelection, readSelectedText };
