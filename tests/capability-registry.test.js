const test = require('node:test');
const assert = require('node:assert/strict');
const { createCapabilityManifest } = require('../src/core/capability-registry');

test('il manifesto pubblico espone solo capacita client-safe', () => {
  const manifest = createCapabilityManifest({
    audience: 'public',
    now: Date.UTC(2026, 7, 31),
    features: { chat: true, 'voice-input': 'degraded', 'device-actions': true, plugins: true }
  });
  assert.equal(manifest.product, 'NexusNXS AI');
  assert.equal(manifest.capabilities.some(({ id }) => id === 'device-actions'), false);
  assert.equal(manifest.capabilities.some(({ id }) => id === 'plugins'), false);
  assert.match(manifest.digest, /^[A-Za-z0-9_-]{43}$/);
  assert.doesNotMatch(JSON.stringify(manifest), /endpoint|workstation|127\.0\.0\.1|modelPath/i);
});
