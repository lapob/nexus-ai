'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { controlVersion } = require('../scripts/tag-control-release');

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
