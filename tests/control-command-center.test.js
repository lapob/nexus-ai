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

test('Control updates itself from the private server channel, verified and without exported entry points', () => {
  const manifest = fs.readFileSync(path.join(base, '../../../../AndroidManifest.xml'), 'utf8');
  const updater = read('ControlUpdater.java');
  const receiver = read('ControlUpdateReceiver.java');
  assert.match(manifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  assert.match(manifest, /android:name="\.ControlUpdateReceiver"\s+android:exported="false"/);
  assert.match(updater, /"\/api\/console\/control-update\?current="/);
  assert.match(updater, /expected\.equals\(sha256\(bytes\)\)/, 'fingerprint checked before install');
  assert.match(updater, /new Intent\(activity, ControlUpdateReceiver\.class\)/, 'explicit internal status receiver');
  assert.match(updater, /setAppPackageName\(activity\.getPackageName\(\)\)/, 'only Control itself can be installed');
  assert.match(receiver, /sessionId != ControlUpdater\.pendingSession\(context\)/, 'only the session Control started');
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

test('Control announces a ready update with an opaque notification and shows the notes in the card', () => {
  const notifications = read('ConsoleNotifications.java');
  const updater = read('ControlUpdater.java');
  const activity = read('NativeMainActivity.java');
  assert.match(notifications, /KIND_CONTROL_UPDATE = "control-update"/);
  assert.match(notifications, /LINK_UPDATE = "nexusnxs-control:\/\/open\/update"/);
  assert.match(notifications, /LINK_UPDATE\.equals\(value\)/, 'deep link accepted');
  assert.doesNotMatch(notifications.slice(notifications.indexOf('showControlUpdate'), notifications.indexOf('cancelControlUpdate')), /availableVersion|versionName/, 'no version in the notification');
  assert.match(updater, /optJSONArray\("notes"\)/);
  assert.match(updater, /setTag\("control-update-notes"\)/);
  assert.match(activity, /LINK_UPDATE\.equals[\s\S]{0,200}updater\.check\(true\)/);
});
