'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { archiveApk, controlVersion } = require('../scripts/tag-control-release');
const { cleanupAndroidReleases } = require('../scripts/clean-android-releases');

const androidMain = path.join(__dirname, '..', 'android', 'NexusConsole', 'app', 'src', 'main');

test('l\'APK taggato finisce in archivio, mai sovrascritto e ignorato dalla pulizia', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-android-'));
  const releaseDir = path.join(dir, 'release-android');
  fs.mkdirSync(releaseDir);
  try {
    assert.match(archiveApk({ version: '9.9.9', commitTime: 0, releaseDir }).reason, /non trovato/);
    const apk = path.join(releaseDir, 'NexusNXS-Control-9.9.9-nexus-control.apk');
    fs.writeFileSync(apk, 'apk-1');
    assert.match(archiveApk({ version: '9.9.9', commitTime: Date.now() / 1000 + 60, releaseDir }).reason, /prima del commit/);
    const first = archiveApk({ version: '9.9.9', commitTime: 0, releaseDir });
    assert.equal(first.archived, true);
    assert.equal(fs.readFileSync(first.target, 'utf8'), 'apk-1');
    assert.match(fs.readFileSync(`${first.target}.sha256`, 'utf8'), /^[0-9a-f]{64} {2}NexusNXS-Control-9\.9\.9\.apk\n$/);
    assert.equal(archiveApk({ version: '9.9.9', commitTime: 0, releaseDir }).already, true, 'stesso APK: nessuna copia doppia');
    fs.writeFileSync(apk, 'apk-2');
    assert.match(archiveApk({ version: '9.9.9', commitTime: 0, releaseDir }).reason, /lasciato intatto/);
    assert.equal(fs.readFileSync(first.target, 'utf8'), 'apk-1');
    const plan = cleanupAndroidReleases({ releaseRoot: releaseDir, dryRun: true });
    assert.ok(!plan.planned.some(name => name.includes('archivio')), 'la pulizia non tocca l\'archivio');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Immagini: richieste non arrivate al server ripartono da sole, mai i timeout lunghi', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'android', 'NexusConsole', 'app', 'src', 'main', 'java', 'local', 'nexus', 'console', 'ImagesSection.java'), 'utf8');
  const rule = source.match(/static boolean shouldRetry\(int code, long elapsedMs, int attempt\) \{([\s\S]*?)\n {4}\}/)?.[1] || '';
  assert.match(rule, /attempt >= RETRY_DELAYS_MS\.length\) return false/);
  assert.match(rule, /code == -1 && elapsedMs < QUICK_FAILURE_MS/);
  assert.match(rule, /502[\s\S]*503[\s\S]*504/);
  assert.doesNotMatch(rule, /code == 4\d\d|code >= 400/);
  assert.match(source, /QUICK_FAILURE_MS = 20_000L/);
  const callback = source.slice(source.indexOf('session.requestImage(body'), source.indexOf('private void share()'));
  assert.ok(callback.indexOf('shouldRetry(') < callback.indexOf('runNextQueued()'), 'il ritentativo precede lo scorrimento della coda');
  assert.match(callback, /retryAttempt = 0;[\s\S]*Pronta in/);
});

test('scorciatoia «Ripeti l\'ultima» collegata dall\'icona fino alla sezione Immagini', () => {
  const shortcuts = fs.readFileSync(path.join(androidMain, 'res', 'xml', 'shortcuts.xml'), 'utf8');
  assert.match(shortcuts, /android:shortcutId="repeat_image"[\s\S]*?local\.nexus\.console\.REPEAT_IMAGE/);
  const activity = fs.readFileSync(path.join(androidMain, 'java', 'local', 'nexus', 'console', 'NativeMainActivity.java'), 'utf8');
  assert.match(activity, /ACTION_REPEAT_IMAGE\.equals\(action\)\) pendingImageShortcut = "repeat"/);
  const dashboard = fs.readFileSync(path.join(androidMain, 'java', 'local', 'nexus', 'console', 'DashboardScreen.java'), 'utf8');
  assert.match(dashboard, /"repeat"\.equals\(mode\)\) images\.repeatLast\(\)/);
  assert.match(dashboard, /setOnLongClickListener\(view -> \{ showBuildIdentity/, 'tocco lungo sul nome del server');
});

test('il tag di Control nasce dalla versione in build.gradle', () => {
  assert.equal(controlVersion('versionCode 70\n        versionName "1.33.0-nexus-control"'), '1.33.0');
  assert.throws(() => controlVersion('versionName "1.33.0"'), /non trovato/);
  const gradle = fs.readFileSync(path.join(__dirname, '..', 'android', 'NexusConsole', 'app', 'build.gradle'), 'utf8');
  assert.match(controlVersion(gradle), /^\d+\.\d+\.\d+$/, 'la build reale ha una versione taggabile');
});

test('le note Novità di Control sono brevi e locali', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'android', 'NexusConsole', 'app', 'src', 'main', 'java', 'local', 'nexus', 'console', 'WhatsNewCard.java'), 'utf8');
  const notes = [...source.matchAll(/^\s{8}"([^"]+)",$/gm)].map(match => match[1]);
  assert.ok(notes.length >= 1 && notes.length <= 3, 'da una a tre note');
  for (const note of notes) assert.ok(note.length <= 90, `nota troppo lunga: ${note}`);
  assert.doesNotMatch(source, /https?:|session\.|request/, 'nessun dato dal server o dalla rete');
});

test('Control mostra licenza AGPL, componenti inclusi e link HTTPS a codice e licenze', () => {
  const system = fs.readFileSync(path.join(androidMain, 'java', 'local', 'nexus', 'console', 'SystemSection.java'), 'utf8');
  assert.match(system, /group\(system, "OPEN SOURCE"\)/);
  assert.match(system, /SOURCE_URL = "https:\/\/github\.com\/lapob\/nexus-ai"/);
  assert.match(system, /NOTICES_URL = SOURCE_URL \+ "\/blob\/main\/THIRD_PARTY_NOTICES\.md"/);
  assert.match(system, /AGPL-3\.0/);
  // Senza browser l'app mostra un avviso invece di chiudersi.
  assert.match(system, /catch \(android\.content\.ActivityNotFoundException missing\)/);
  // I testi delle licenze dei componenti inclusi viaggiano nell'APK.
  for (const asset of ['licenses/Inter-OFL.txt', 'material-symbols-license.txt']) {
    assert.ok(fs.existsSync(path.join(androidMain, 'assets', asset)), asset);
  }
});
