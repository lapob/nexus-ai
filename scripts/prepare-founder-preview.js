/**
 * @module scripts/prepare-founder-preview
 * @description Prepara un pacchetto Preview pubblico e verificabile per tester invitati,
 * escludendo in modo esplicito applicazioni private, credenziali e dati operativi.
 */
const fs = require('node:fs');
const path = require('node:path');
const { verifyArtifactRecords } = require('./release-manifest');

// #region 01 - Contratto del pacchetto

const REQUIRED_KINDS = Object.freeze(['installer']);

function option(argumentsList, name, fallback) {
  const value = argumentsList.find((argument) => argument.startsWith(`--${name}=`));
  return value ? value.slice(name.length + 3) : fallback;
}

function assertInsideProject(root, candidate) {
  const absolute = path.resolve(root, candidate);
  const relative = path.relative(root, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Destinazione Founder Preview non valida: ${candidate}`);
  }
  return absolute;
}

function selectedPublicArtifacts(manifest) {
  if (manifest.visibility !== 'public' || manifest.containsPrivateArtifacts !== false) {
    throw new Error('La distinta Founder Preview deve essere esclusivamente pubblica.');
  }
  if (manifest.releaseClass !== 'preview' || manifest.channel !== 'preview') {
    throw new Error('Il pacchetto per amici deve derivare dal canale Preview.');
  }
  const selected = manifest.artifacts.filter((artifact) => REQUIRED_KINDS.includes(artifact.kind));
  for (const kind of REQUIRED_KINDS) {
    if (selected.filter((artifact) => artifact.kind === kind).length !== 1) {
      throw new Error(`La distinta deve contenere un solo artefatto pubblico ${kind}.`);
    }
  }
  if (selected.some((artifact) => artifact.visibility !== 'public' || /control|console|private/i.test(artifact.name))) {
    throw new Error('Il pacchetto Founder Preview contiene un artefatto privato o ambiguo.');
  }
  return selected;
}

function testerGuide({ manifest, artifacts }) {
  const installer = artifacts.find((artifact) => artifact.kind === 'installer');
  return [
    `NexusNXS ${manifest.version} (preview) for Windows 11`,
    '',
    `1. In PowerShell: Get-FileHash .\\${installer.name} -Algorithm SHA256`,
    `2. The result must be: ${installer.sha256}`,
    '3. Open the installer. Windows may show a notice, because this preview is not signed with a commercial certificate.',
    '',
    'If the code is different, do not open the file. Do not turn off your antivirus or any protection.',
    'The app updates itself. Site: https://nexusnxs.com',
    ''
  ].join('\n');
}

// #endregion
// #region 02 - Generazione ripetibile

function prepareFounderPreview({ projectRoot, manifestPath, outputDirectory }) {
  const root = path.resolve(projectRoot);
  const absoluteManifest = assertInsideProject(root, manifestPath);
  const destination = assertInsideProject(root, outputDirectory);
  const manifest = JSON.parse(fs.readFileSync(absoluteManifest, 'utf8'));
  verifyArtifactRecords(root, manifest);
  const artifacts = selectedPublicArtifacts(manifest);

  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  for (const artifact of artifacts) {
    fs.copyFileSync(path.resolve(root, artifact.path), path.join(destination, artifact.name));
  }

  const publicManifest = {
    schemaVersion: manifest.schemaVersion,
    product: manifest.product,
    version: manifest.version,
    generatedAt: manifest.generatedAt,
    channel: manifest.channel,
    visibility: manifest.visibility,
    containsPrivateArtifacts: false,
    artifacts
  };
  fs.writeFileSync(path.join(destination, 'release-manifest.preview.json'), `${JSON.stringify(publicManifest, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(destination, 'CHECKSUMS.sha256'), `${artifacts.map((artifact) => `${artifact.sha256}  ${artifact.name}`).join('\n')}\n`, 'utf8');
  fs.writeFileSync(path.join(destination, 'README.txt'), testerGuide({ manifest, artifacts }), 'utf8');

  return { destination, files: fs.readdirSync(destination).sort(), artifacts };
}

// #endregion
// #region 03 - CLI

if (require.main === module) {
  try {
    const projectRoot = path.resolve(__dirname, '..');
    const result = prepareFounderPreview({
      projectRoot,
      manifestPath: option(process.argv.slice(2), 'manifest', 'release/release-manifest.json'),
      outputDirectory: option(process.argv.slice(2), 'output', 'artifacts/founder-preview')
    });
    process.stdout.write(`Founder Preview pronta: ${result.destination}\n${result.files.map((file) => `- ${file}`).join('\n')}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { prepareFounderPreview, selectedPublicArtifacts };

// #endregion
