const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { controlUpdateStatus, readControlPackage, latestControlRelease, parseVersion, startControlUpdateWatch } = require('../src/remote/control-update-channel');
const { controlNotes, writeReleaseNotes } = require('../scripts/tag-control-release');

/** Stato senza cronologia e versione desktop, verificate a parte. */
function core(status) { const { history, desktopVersion, ...rest } = status; return rest; }

function archive(entries) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-control-archive-'));
  for (const [version, content, declared] of entries) {
    const name = `NexusNXS-Control-${version}.apk`;
    fs.writeFileSync(path.join(directory, name), content);
    const sha = declared || crypto.createHash('sha256').update(content).digest('hex');
    fs.writeFileSync(path.join(directory, `${name}.sha256`), `${sha}  ${name}\n`);
  }
  return directory;
}

test('the channel offers only a newer archived release, with its declared fingerprint', () => {
  const directory = archive([['1.33.6', 'old'], ['1.34.0', 'mid'], ['1.40.2', 'new']]);
  try {
    assert.deepEqual(parseVersion('1.34.0-nexus-control'), [1, 34, 0]);
    assert.equal(latestControlRelease(directory).versionName, '1.40.2', 'numeric, not lexical, ordering');
    const status = core(controlUpdateStatus('1.34.0-nexus-control', directory));
    assert.deepEqual(core(status), { available: true, latestVersion: '1.40.2', sizeBytes: 3, sha256: crypto.createHash('sha256').update('new').digest('hex') });
    assert.doesNotMatch(JSON.stringify(status), /archive|[\\/]/, 'no file path leaves the server');
    assert.deepEqual(core(controlUpdateStatus('1.40.2-nexus-control', directory)), { available: false, latestVersion: '1.40.2' });
    assert.deepEqual(core(controlUpdateStatus('garbage', directory)), { available: false });
    assert.deepEqual(core(controlUpdateStatus('1.0.0', path.join(directory, 'missing'))), { available: false });
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('packages are delivered only for the latest version and never when the file changed after tagging', () => {
  const good = archive([['1.35.0', 'apk-bytes']]);
  const tampered = archive([['1.35.0', 'apk-bytes', 'a'.repeat(64)]]);
  try {
    const item = readControlPackage('1.35.0', good);
    assert.equal(Buffer.from(item.data, 'base64').toString(), 'apk-bytes');
    assert.equal(item.sha256, crypto.createHash('sha256').update('apk-bytes').digest('hex'));
    assert.equal(readControlPackage('1.34.0', good), null);
    assert.throws(() => readControlPackage('1.35.0', tampered), { code: 'CONTROL_PACKAGE_TAMPERED' });
  } finally { fs.rmSync(good, { recursive: true, force: true }); fs.rmSync(tampered, { recursive: true, force: true }); }
});

test('a release without a valid declared fingerprint is never offered', () => {
  const directory = archive([['1.35.0', 'x', 'not-a-hash']]);
  try { assert.deepEqual(core(controlUpdateStatus('1.34.0', directory)), { available: false }); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('archived release notes reach the update card, trimmed and limited', () => {
  const directory = archive([['1.36.0', 'apk']]);
  try {
    const source = 'static final String[] NOTES = {\n        "Prima riga.",\n        "Seconda \\"citata\\".",\n    };';
    const notes = controlNotes(source);
    assert.deepEqual(notes, ['Prima riga.', 'Seconda "citata".']);
    fs.mkdirSync(path.join(directory, 'archivio'));
    assert.equal(writeReleaseNotes({ version: '1.36.0', notes, releaseDir: directory }), true);
    fs.renameSync(path.join(directory, 'archivio', 'NexusNXS-Control-1.36.0.notes.json'), path.join(directory, 'NexusNXS-Control-1.36.0.notes.json'));
    assert.deepEqual(controlUpdateStatus('1.35.0', directory).notes, notes);
    fs.writeFileSync(path.join(directory, 'NexusNXS-Control-1.36.0.notes.json'), JSON.stringify(['x'.repeat(400), 7, '', 'b', 'c', 'd', 'e', 'f']));
    const trimmed = controlUpdateStatus('1.35.0', directory).notes;
    assert.equal(trimmed.length, 5);
    assert.equal(trimmed[0].length, 160);
    fs.writeFileSync(path.join(directory, 'NexusNXS-Control-1.36.0.notes.json'), '{not json');
    assert.equal(controlUpdateStatus('1.35.0', directory).available, true, 'broken notes never block the update');
    assert.equal(controlUpdateStatus('1.35.0', directory).notes, undefined);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('the ready-update alert is published once per newer version, only after Control reported its own', () => {
  const directory = archive([['1.36.0', 'apk']]);
  const stateFile = path.join(directory, 'state', 'control-update-state.json');
  const published = [];
  const hub = { publish: (kind, options) => { published.push([kind, options.reference]); return { kind }; } };
  const timers = [];
  const options = { hub, directory, stateFile, setTimer: (callback) => { timers.push(callback); return timers.length; }, clearTimer: () => {} };
  try {
    const watch = startControlUpdateWatch(options);
    assert.equal(watch.check(), null, 'no reported version: no alert');
    watch.report('1.36.0-nexus-control');
    assert.equal(watch.check(), null, 'already up to date');
    watch.report('1.35.0-nexus-control');
    assert.ok(watch.check());
    assert.equal(watch.check(), null, 'once per version');
    assert.deepEqual(published, [['control-update', 'control-1.36.0']]);
    watch.stop();
    const restarted = startControlUpdateWatch(options);
    assert.equal(restarted.check(), null, 'the announcement survives a server restart');
    restarted.report('garbage');
    assert.deepEqual(JSON.parse(fs.readFileSync(stateFile, 'utf8')), { reported: '1.35.0', announced: '1.36.0' });
    restarted.stop();
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('an archive altered after tagging is not even announced, and skipped versions bring all their notes', () => {
  const tampered = archive([['1.35.0', 'apk-bytes', 'a'.repeat(64)]]);
  const directory = archive([['1.46.0', 'a'], ['1.47.0', 'b'], ['1.48.0', 'c'], ['1.49.0', 'd']]);
  try {
    assert.deepEqual(core(controlUpdateStatus('1.34.0', tampered)), { available: false }, 'never announce a package that would be refused');
    const write = (version, notes) => fs.writeFileSync(path.join(directory, `NexusNXS-Control-${version}.notes.json`), JSON.stringify(notes));
    write('1.47.0', ['Nota 47.']);
    write('1.48.0', ['Nota 48a.', 'Comune.']);
    write('1.49.0', ['Nota 49.', 'Comune.']);
    const status = controlUpdateStatus('1.46.0-nexus-control', directory);
    assert.equal(status.latestVersion, '1.49.0');
    assert.deepEqual(status.notes, ['Nota 49.', 'Comune.', 'Nota 48a.', 'Nota 47.'], 'newest first, no duplicates');
    assert.equal(status.versionsBehind, 3);
    assert.equal(controlUpdateStatus('1.48.0', directory).versionsBehind, undefined, 'one version behind needs no count');
    fs.writeFileSync(path.join(directory, 'NexusNXS-Control-1.49.0.apk'), 'changed later');
    assert.equal(latestControlRelease(directory), null, 'a changed file is detected even with the hash cached');
  } finally { fs.rmSync(tampered, { recursive: true, force: true }); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('Control receives the release history: newest first, short fingerprint, a few notes, no paths', () => {
  const directory = archive([['1.48.0', 'a'], ['1.50.0', 'c'], ['1.49.0', 'b']]);
  try {
    fs.writeFileSync(path.join(directory, 'NexusNXS-Control-1.50.0.notes.json'), JSON.stringify(['Uno.', 'Due.', 'Tre.', 'Quattro.']));
    const status = controlUpdateStatus('1.50.0', directory);
    assert.deepEqual(status.history.map((item) => item.version), ['1.50.0', '1.49.0', '1.48.0']);
    assert.equal(status.history[0].sha256, crypto.createHash('sha256').update('c').digest('hex').slice(0, 12));
    assert.deepEqual(status.history[0].notes, ['Uno.', 'Due.', 'Tre.']);
    assert.ok(status.history[0].publishedAt > 0);
    assert.match(status.desktopVersion, /^\d+\.\d+\.\d+/);
    assert.doesNotMatch(JSON.stringify(status), /[\\/]/, 'no file path leaves the server');
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('the compile profile travels with the package, and a changed one is simply left out', () => {
  const directory = archive([['1.41.0', 'apk-bytes']]);
  const file = path.join(directory, 'NexusNXS-Control-1.41.0.dm'), sums = path.join(directory, 'NexusNXS-Control-1.41.0.apk.sha256');
  try {
    assert.equal(readControlPackage('1.41.0', directory).profile, undefined, 'older archives have none');
    fs.writeFileSync(file, 'profile');
    fs.appendFileSync(sums, `${crypto.createHash('sha256').update('profile').digest('hex')}  ${path.basename(file)}\n`);
    assert.equal(Buffer.from(readControlPackage('1.41.0', directory).profile, 'base64').toString(), 'profile');
    fs.writeFileSync(file, 'changed');
    const item = readControlPackage('1.41.0', directory);
    assert.equal(item.profile, undefined);
    assert.equal(Buffer.from(item.data, 'base64').toString(), 'apk-bytes', 'the update itself still arrives');
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
