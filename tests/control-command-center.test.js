const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const base = path.join(__dirname, '../android/NexusConsole/app/src/main/java/local/nexus/console');
const read = (name) => fs.readFileSync(path.join(base, name), 'utf8');

test('Panoramica offers four quick commands, each gated by phone unlock or the existing stop confirmation', () => {
  const overview = read('OverviewSection.java');
  const apps = read('DesktopApps.java');
  const activity = read('NativeMainActivity.java');
  for (const glyph of ['chat', 'terminal', 'close-app', 'stop']) assert.match(overview, new RegExp(`quickAction\\("[^"]+", "${glyph}"`));
  assert.match(overview, /planServerStop\)\), second\)/, 'server stop reuses the confirmation flow of Servizi');
  for (const method of ['quickOpenChat', 'quickOpenTerminal', 'quickCloseForeground']) {
    assert.match(apps, new RegExp(`void ${method}\\(\\) \\{[^}]*host\\.confirmThen\\(`), `${method} asks for unlock first`);
  }
  assert.match(activity, /public void confirmThen\(Runnable action\) \{ authenticator\.authenticateThen\(action\); \}/);
});

test('high-load notifications stay opaque and open Sistema, which shows the heaviest process', () => {
  const notifications = read('ConsoleNotifications.java');
  const activity = read('NativeMainActivity.java');
  const system = read('SystemSection.java');
  assert.match(notifications, /KIND_HIGH_LOAD = "high-load"/);
  assert.match(notifications, /LINK_LOAD = "nexusnxs-control:\/\/open\/load"/);
  assert.match(notifications, /LINK_LOAD\.equals\(value\)/, 'deep link is accepted');
  assert.match(notifications, /setPublicVersion\(publicVersion\)[\s\S]*NOTIFICATION_HIGH_LOAD, value/);
  assert.match(activity, /LINK_LOAD\.equals\(data\.toString\(\)\)[\s\S]{0,160}pendingSection = DashboardScreen\.SYSTEM/);
  assert.match(system, /optJSONObject\("loadAlert"\)[\s\S]{0,200}"CARICO ALTO"/);
  assert.match(system, /"Processo più pesante"/);
});
