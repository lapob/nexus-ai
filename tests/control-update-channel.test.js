const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { controlUpdateStatus, readControlPackage, latestControlRelease, parseVersion } = require('../src/remote/control-update-channel');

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
    const status = controlUpdateStatus('1.34.0-nexus-control', directory);
    assert.deepEqual(status, { available: true, latestVersion: '1.40.2', sizeBytes: 3, sha256: crypto.createHash('sha256').update('new').digest('hex') });
    assert.doesNotMatch(JSON.stringify(status), /archive|[\\/]/, 'no file path leaves the server');
    assert.deepEqual(controlUpdateStatus('1.40.2-nexus-control', directory), { available: false, latestVersion: '1.40.2' });
    assert.deepEqual(controlUpdateStatus('garbage', directory), { available: false });
    assert.deepEqual(controlUpdateStatus('1.0.0', path.join(directory, 'missing')), { available: false });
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
  try { assert.deepEqual(controlUpdateStatus('1.34.0', directory), { available: false }); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
