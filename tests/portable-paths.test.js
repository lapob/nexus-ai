const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { localDataLayout } = require('../src/infrastructure/storage/portable-paths');

test('colloca archivi, registro e spazio di lavoro sotto i dati locali del PC', () => {
  const layout = localDataLayout('C:/Users/Test/AppData/Local/NexusAI');
  assert.equal(layout.database, path.join(layout.root, 'database'));
  assert.equal(layout.logs, path.join(layout.root, 'logs'));
  assert.equal(layout.workspace, path.join(layout.root, 'workspace'));
});
