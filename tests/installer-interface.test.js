const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyInstallerInterface, INSTALLER_SCALES } = require('../scripts/lib/installer-interface');

const root = path.join(__dirname, '..');
const nsis = require('../package.json').build.nsis;
const source = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8');

test('installer: interfaccia vera entro i confini del setup pubblico', () => {
  assert.doesNotThrow(() => verifyInstallerInterface(root, nsis));
  assert.throws(() => verifyInstallerInterface(root, { ...nsis, include: 'altro.nsh' }), /non riconosciuta/);
  assert.throws(() => verifyInstallerInterface(root, { ...nsis, script: 'x.nsi' }), /non riconosciuta/);
});

test('installer: download, comandi, registro, componenti e file estranei sono rifiutati', (t) => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'nxs-installer-'));
  t.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
  fs.mkdirSync(path.join(sandbox, 'build'));
  for (const line of ['  inetc::get "x" "y"', '  NSISdl::download "x"', '  ExecWait "x.exe"', '  nsExec::Exec "cmd"', '  RMDir /r "$PROFILE"', '  WriteRegStr HKCU "a" "b" "c"',
    '  RequestExecutionLevel admin', '  Section "Modelli"', '  StrCpy $0 "https://example.invalid"', '  StrCpy $0 "--delete-app-data"', '  File "C:\\altro.exe"']) {
    fs.writeFileSync(path.join(sandbox, 'build', 'installer.nsh'), `${source}\n${line}\n`);
    assert.throws(() => verifyInstallerInterface(sandbox, nsis), /non può contenere|File non ammesso/, line);
  }
  fs.writeFileSync(path.join(sandbox, 'build', 'installer.nsh'), source.replaceAll('Call nxsOccupied', ''));
  assert.throws(() => verifyInstallerInterface(sandbox, nsis), /cartelle già occupate/);
});

test('installer: ogni ingrandimento ha immagini alla sua misura e ogni testo ha le due lingue', () => {
  for (const scale of INSTALLER_SCALES) {
    const folder = path.join(root, 'build', 'installer', scale); const size = (value) => Math.round(value * Number(scale) / 100);
    for (const [name, width, height] of [['panel-it', 264, 440], ['panel-en', 264, 440], ['field', 340, 44], ['update-it-rest', 164, 48], ['cancel-en-focus', 116, 48], ['on-hover', 48, 30]]) {
      const file = fs.readFileSync(path.join(folder, `${name}.bmp`));
      assert.equal(file.toString('latin1', 0, 2), 'BM', name);
      assert.deepEqual([file.readInt32LE(18), file.readInt32LE(22), file.readUInt16LE(28)], [size(width), size(height), 24], `${scale}% ${name}`);
    }
    const core = fs.readFileSync(path.join(folder, 'core.avi'));
    assert.equal(core.toString('latin1', 0, 4) + core.toString('latin1', 8, 12), 'RIFFAVI ');
    assert.equal(core.readUInt32LE(4), core.length - 8);
  }
  const ids = [...source.matchAll(/LangString (\w+) \$\{LANG_(\w+)\}/g)];
  for (const id of new Set(ids.map((match) => match[1]))) {
    const languages = ids.filter((match) => match[1] === id).map((match) => match[2]);
    assert.equal(languages.filter((name) => name === 'ITALIAN').length, languages.filter((name) => name === 'ENGLISH').length, id);
  }
});
