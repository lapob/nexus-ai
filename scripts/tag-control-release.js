#!/usr/bin/env node
/**
 * @module scripts/tag-control-release
 * @description Segna con un tag Git il codice dell'APK di Control appena installato: `control-<versione>` sul commit
 * corrente, così si sa sempre quale codice gira sul telefono. Rifiuta se l'app Android ha modifiche non
 * committate (il tag non descriverebbe l'APK) o se il tag esiste già su un altro commit.
 * Uso: npm run android:tag            crea il tag locale
 *      npm run android:tag -- --push  lo invia anche a origin
 */
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const gradle = path.join(root, 'android', 'NexusConsole', 'app', 'build.gradle');

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function controlVersion(source) {
  const match = /versionName\s+"(\d+\.\d+\.\d+)-nexus-control"/.exec(source);
  if (!match) throw new Error('versionName di Control non trovato in build.gradle.');
  return match[1];
}

function main() {
  const version = controlVersion(fs.readFileSync(gradle, 'utf8'));
  const tag = `control-${version}`;
  const dirty = git('status', '--porcelain', '--', 'android');
  if (dirty) throw new Error(`L'app Android ha modifiche non committate: committale prima di creare ${tag}.`);
  const head = git('rev-parse', 'HEAD');
  let existing = '';
  try { existing = git('rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`); } catch { existing = ''; }
  if (existing && existing !== head) throw new Error(`${tag} esiste già su un altro commit (${existing.slice(0, 7)}).`);
  if (!existing) git('tag', '-a', tag, '-m', `Control ${version}`);
  console.log(`${existing ? 'Tag già presente' : 'Tag creato'}: ${tag} → ${head.slice(0, 7)}`);
  if (process.argv.includes('--push')) {
    git('push', 'origin', `refs/tags/${tag}`);
    console.log(`Inviato a origin: ${tag}`);
  }
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}

module.exports = { controlVersion };
