/**
 * @module tests/release-integrity
 * @description Verifica firma distaccata, digest artefatti e feed aggiornamenti senza chiavi persistenti di test.
 */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { artifactRecord, releaseManifest } = require('../scripts/release-manifest');
const {
  publicKeyDerBase64,
  signatureEnvelope,
  verifyArtifactRecords,
  verifyElectronUpdateManifest,
  verifyRemoteUpdateManifestText,
  verifySignatureEnvelope,
  verifyRemoteReleaseFeed
} = require('../src/security/release-integrity');
const verifyRemoteReleaseManifest = async (options) => (await verifyRemoteReleaseFeed(options)).manifest;

function signingKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }),
    publicKey: publicKey.export({ format: 'pem', type: 'spki' })
  };
}

test('firma e verifica una distinta Ed25519 senza generare chiavi nel repository', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-release-sign-'));
  try {
    const artifact = path.join(root, 'release', 'client.bin');
    fs.mkdirSync(path.dirname(artifact), { recursive: true });
    fs.writeFileSync(artifact, 'release-content');
    const manifest = releaseManifest({
      product: 'NexusNXS', version: '1.2.3', channel: 'stable', visibility: 'public',
      releaseClass: 'production', signatureRequired: true,
      artifacts: [artifactRecord(root, artifact, { visibility: 'public' })]
    });
    const payload = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
    const keys = signingKeys();
    const envelope = signatureEnvelope(payload, { privateKey: keys.privateKey, keyId: 'release-2026' });
    assert.equal(verifySignatureEnvelope(payload, envelope, { publicKey: keys.publicKey, keyId: 'release-2026' }), true);
    assert.deepEqual(verifyArtifactRecords(root, manifest), ['release/client.bin']);
    assert.throws(() => verifySignatureEnvelope(Buffer.concat([payload, Buffer.from('tamper')]), envelope, { publicKey: keys.publicKey, keyId: 'release-2026' }), /Digest/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('le rappresentazioni alternative del feed firmato non cambiano installer o introducono web package', () => {
  const sha512 = crypto.createHash('sha512').update('synthetic bytes').digest('base64');
  const manifest = { version: '2.0.0', artifacts: [{ kind: 'installer', path: 'release/NexusNXS-2.0.0-Setup.exe', bytes: 15, sha256: 'A'.repeat(64) }] };
  const legacy = `version: 2.0.0\npath: NexusNXS-2.0.0-Setup.exe\nsha512: ${sha512}\n`;
  const safe = verifyRemoteUpdateManifestText(legacy, manifest);
  assert.equal(safe.updateInfo.files[0].url, 'NexusNXS-2.0.0-Setup.exe');
  assert.equal(safe.updateInfo.files[0].sha2, 'a'.repeat(64));
  const nsis = verifyRemoteUpdateManifestText(legacy + `files:\n  - url: NexusNXS-2.0.0-Setup.exe\n    sha512: ${sha512}\n    isAdminRightsRequired: true\n`, manifest);
  assert.equal(nsis.updateInfo.files[0].isAdminRightsRequired, true);
  for (const alternate of [
    `files:\n  - url: https://attacker.invalid/evil.exe\n    sha512: ${sha512}\n`,
    `files:\n  - url: NexusNXS-2.0.0-Setup.exe\n    sha512: ${'B'.repeat(86)}==\n`,
    `files:\n  - url: NexusNXS-2.0.0-Setup.exe\n    sha512: ${sha512}\n    size: 999\n`,
    'files: []\n',
    'packages: {x64: {path: "other.7z", sha512: "attacker"}}\n',
    `files:\n  - url: NexusNXS-2.0.0-Setup.exe\n    sha512: ${sha512}\n    packageInfo: {path: other.7z}\n`,
    'path: other.exe\n',
    `sha2: ${'B'.repeat(64)}\n`
  ]) assert.throws(() => verifyRemoteUpdateManifestText(legacy + alternate, manifest));
  for (const path of ['../other.exe', '//attacker.invalid/other.exe', 'https://attacker.invalid/other.exe', 'a%2fother.exe', 'a\\other.exe']) {
    assert.throws(() => verifyRemoteUpdateManifestText(legacy.replace('NexusNXS-2.0.0-Setup.exe', path), manifest), /Percorso/);
  }
});

test('verifica che latest.yml punti esattamente all installer atteso', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-release-yml-'));
  try {
    const release = path.join(root, 'release');
    fs.mkdirSync(release);
    const installer = path.join(release, 'NexusNXS-1.2.3-Setup.exe');
    fs.writeFileSync(installer, 'installer');
    const digest = crypto.createHash('sha512').update(fs.readFileSync(installer)).digest('base64');
    const latest = path.join(release, 'latest.yml');
    fs.writeFileSync(latest, `version: 1.2.3\npath: NexusNXS-1.2.3-Setup.exe\nsha512: ${digest}\n`);
    assert.deepEqual(verifyElectronUpdateManifest(root, latest, '1.2.3'), {
      version: '1.2.3', installer: 'release/NexusNXS-1.2.3-Setup.exe'
    });
    fs.appendFileSync(installer, 'tampered');
    assert.throws(() => verifyElectronUpdateManifest(root, latest, '1.2.3'), /sha512/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('il preflight remoto accetta soltanto distinta firmata del canale richiesto', async () => {
  const keys = signingKeys();
  const installerPath = 'NexusNXS-2.0.0-Setup.exe';
  const installerSha512 = crypto.createHash('sha512').update('installer').digest('base64');
  const latestText = `version: 2.0.0\npath: ${installerPath}\nsha512: ${installerSha512}\n`;
  const manifest = releaseManifest({
    product: 'NexusNXS', version: '2.0.0', channel: 'beta', visibility: 'public',
    releaseClass: 'beta', signatureRequired: true,
    artifacts: [
      { name: installerPath, path: `release/${installerPath}`, feedPath: installerPath, kind: 'installer', bytes: 9, sha256: 'A'.repeat(64), visibility: 'public' },
      { name: 'latest.yml', path: 'release/latest.yml', feedPath: 'latest.yml', kind: 'update-manifest', bytes: Buffer.byteLength(latestText), sha256: crypto.createHash('sha256').update(latestText).digest('hex'), visibility: 'public' }
    ]
  });
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const envelope = signatureEnvelope(Buffer.from(manifestText), { privateKey: keys.privateKey, keyId: 'beta-key' });
  const fetchImpl = async (url) => new Response(url.endsWith('.sig.json') ? JSON.stringify(envelope) : url.endsWith('/latest.yml') ? latestText : manifestText);
  const verified = await verifyRemoteReleaseManifest({
    updateUrl: 'https://updates.example.test/beta',
    publicKey: publicKeyDerBase64(keys.publicKey), keyId: 'beta-key', channel: 'beta', fetchImpl
  });
  assert.equal(verified.version, '2.0.0');
  await assert.rejects(
    verifyRemoteReleaseManifest({
      updateUrl: 'https://updates.example.test/stable',
      publicKey: publicKeyDerBase64(keys.publicKey), keyId: 'beta-key', channel: 'stable', fetchImpl
    }),
    /canale/
  );
  const tamperedFeed = async (url) => new Response(url.endsWith('.sig.json') ? JSON.stringify(envelope) : url.endsWith('/latest.yml') ? latestText.replace('2.0.0', '9.9.9') : manifestText);
  await assert.rejects(
    verifyRemoteReleaseManifest({
      updateUrl: 'https://updates.example.test/beta',
      publicKey: publicKeyDerBase64(keys.publicKey), keyId: 'beta-key', channel: 'beta', fetchImpl: tamperedFeed
    }),
    /non corrisponde/
  );
});

test('il feed senza Content-Length interrompe la lettura prima di accumulare tutto il corpo', async () => {
  let chunks = 0; let cancelled = false;
  const oversized = new ReadableStream({
    pull(controller) {
      if (++chunks <= 100) controller.enqueue(new Uint8Array(64 * 1024));
      else controller.close();
    },
    cancel() { cancelled = true; }
  });
  await assert.rejects(verifyRemoteReleaseManifest({
    updateUrl: 'https://updates.example.test/beta', keyId: 'test', publicKey: '', channel: 'beta',
    fetchImpl: async (url) => new Response(url.endsWith('.sig.json') ? '{}' : oversized)
  }), /troppo grande/);
  assert.equal(cancelled, true);
  assert.ok(chunks < 100, 'non deve leggere tutto il payload unsigned');
});

test('il fallimento di una risposta annulla anche la lettura parallela', async () => {
  let siblingSignal;
  await assert.rejects(verifyRemoteReleaseManifest({
    updateUrl: 'https://updates.example.test/beta', keyId: 'test', publicKey: '', channel: 'beta',
    fetchImpl: async (url, { signal }) => {
      if (!url.endsWith('.sig.json')) return new Response('', { headers: { 'content-length': '999999999' } });
      siblingSignal = signal;
      return new Response(new ReadableStream({ start(controller) {
        signal.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true });
      } }));
    }
  }), /troppo grande/);
  assert.equal(siblingSignal.aborted, true, 'il finally deve annullare le operazioni rimaste');
});
