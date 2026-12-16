/**
 * @module tests/android-security-contract
 * @description Contratti MASVS per i due client Android NexusNXS.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

const consoleManifest = () => read('android/NexusConsole/app/src/main/AndroidManifest.xml');
const consoleDir = path.join(root, 'android/NexusConsole/app/src/main/java/local/nexus/console');
// La Console e divisa in schermate e componenti: il contratto vale per tutti i sorgenti.
const consoleActivity = () => fs.readdirSync(consoleDir, { recursive: true })
  .filter((file) => String(file).endsWith('.java')).sort()
  .map((file) => fs.readFileSync(path.join(consoleDir, String(file)), 'utf8')).join('\n');

test('manifest minimizzano backup, debug e componenti esportati', () => {
  for (const manifest of [consoleManifest()]) {
    assert.match(manifest, /android:allowBackup="false"/);
    assert.match(manifest, /android:fullBackupContent="false"/);
    assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
    assert.match(manifest, /android:usesCleartextTraffic="false"/);
    // Unico receiver ammesso: il widget della home. Esportato per forza (lo invoca il launcher), ma
    // accetta solo APPWIDGET_UPDATE e ridisegna dati già locali: nessuna rete, nessun comando.
    const receivers = manifest.match(/<receiver\b[\s\S]*?<\/receiver>/g) || [];
    assert.equal(receivers.length, 1);
    assert.match(receivers[0], /android:name="\.ControlWidget"/);
    assert.deepEqual(receivers[0].match(/<action android:name="[^"]+"/g), ['<action android:name="android.appwidget.action.APPWIDGET_UPDATE"']);
    // Gli altri receiver sono interni: senza intent-filter, non esportati, raggiungibili solo dai PendingIntent di Control
    // (esito installazioni e testo scritto nella notifica «Chiedi a NexusNXS»).
    const internal = manifest.match(/<receiver\b[^>]*\/>/g) || [];
    assert.deepEqual(internal.map((entry) => entry.match(/android:name="([^"]+)"/)[1]).sort(), ['.AskReceiver', '.ControlUpdateReceiver']);
    for (const entry of internal) assert.match(entry, /android:exported="false"/);
    // Nessun contenuto in ingresso da altre app: niente SEND, MIME, schemi o provider di file.
    assert.doesNotMatch(manifest, /android\.intent\.action\.SEND|android:mimeType=|<data android:scheme=|<provider\b/);
    // Scorciatoie dell'icona (1.37.0): statiche, solo navigazione verso l'Activity già esportata come launcher.
    const shortcuts = read('android/NexusConsole/app/src/main/res/xml/shortcuts.xml');
    for (const intent of shortcuts.match(/<intent\b[\s\S]*?\/>/g) || []) {
      assert.match(intent, /android:action="android\.intent\.action\.VIEW"/);
      assert.match(intent, /android:data="nexusnxs-control:\/\/open\/section\/(?:home|system|apps|services)"/);
      assert.match(intent, /android:targetClass="local\.nexus\.console\.NativeMainActivity"/);
    }
  }
  // Servizi ammessi: il JobService delle notifiche, non esportato e invocabile soltanto
  // da JobScheduler (BIND_JOB_SERVICE), e il riquadro delle impostazioni rapide, che
  // solo l'interfaccia di sistema può collegare (BIND_QUICK_SETTINGS_TILE).
  const services = consoleManifest().match(/<service\b[^>]*>/g) || [];
  assert.equal(services.length, 2);
  const job = services.find((entry) => /android:name="\.NotificationWatchJob"/.test(entry));
  assert.ok(job);
  assert.match(job, /android:exported="false"/);
  assert.match(job, /android:permission="android\.permission\.BIND_JOB_SERVICE"/);
  const tile = services.find((entry) => /android:name="\.ControlTile"/.test(entry));
  assert.ok(tile);
  assert.match(tile, /android:permission="android\.permission\.BIND_QUICK_SETTINGS_TILE"/);
  assert.doesNotMatch(consoleManifest(), /FOREGROUND_SERVICE|RECEIVE_BOOT_COMPLETED|WAKE_LOCK/);
  assert.doesNotMatch(consoleManifest(), /android\.permission\.CAMERA|QrScannerActivity|android\.intent\.category\.BROWSABLE/);
  assert.equal(fs.existsSync(path.join(root, 'android/NexusConsole/app/src/main/java/local/nexus/console/QrScannerActivity.java')), false);
  // Visibilità di pacchetti: soltanto i motori di sintesi vocale (lettura del riepilogo), nessuna app nominata.
  const queries = consoleManifest().match(/<queries>[\s\S]*?<\/queries>/g) || [];
  assert.ok(queries.length <= 1);
  for (const block of queries) {
    assert.deepEqual(block.match(/<action android:name="[^"]+"/g), ['<action android:name="android.intent.action.TTS_SERVICE"']);
    assert.doesNotMatch(block, /<package\b|<provider\b|<data\b/);
  }
  assert.doesNotMatch(consoleManifest(), /com\.tailscale\.ipn/);
});

test('rete Android richiede TLS, endpoint validi e nessun trust manager permissivo', () => {
  for (const app of ['NexusConsole']) {
    const config = read(`android/${app}/app/src/main/res/xml/network_security_config.xml`);
    assert.match(config, /<base-config cleartextTrafficPermitted="false"\s*\/>/);
    assert.doesNotMatch(config, /cleartextTrafficPermitted="true"|certificates src="user"/);
  }
  const sources = [consoleActivity()].join('\n');
  assert.doesNotMatch(sources, /HostnameVerifier|X509TrustManager|TrustAll|SSLContext/);
  assert.match(consoleActivity(), /setInstanceFollowRedirects\(false\)/);
  assert.match(read('android/NexusConsole/app/build.gradle'), /requireHttpsEndpoint/);
  assert.doesNotMatch(read('android/NexusConsole/app/build.gradle'), /work-runtime/);
});

test('sessioni restano cifrate con Android Keystore e fuori dai backup', () => {
  for (const file of [
    'android/NexusConsole/app/src/main/java/local/nexus/console/SecureTokenStore.java',
  ]) {
    const store = read(file);
    assert.match(store, /AndroidKeyStore/);
    assert.match(store, /AES\/GCM\/NoPadding/);
    assert.doesNotMatch(store, /MODE_WORLD_READABLE|MODE_WORLD_WRITEABLE/);
  }
});

test('azioni di alimentazione falliscono chiuse anche su Android 8', () => {
  const activity = consoleActivity();
  assert.match(activity, /isDeviceSecure\(\)/);
  assert.match(activity, /createConfirmDeviceCredentialIntent/);
  assert.match(activity, /REQUEST_DEVICE_CREDENTIAL/);
  assert.match(activity, /resultCode == RESULT_OK && action != null/);
  assert.doesNotMatch(activity, /VERSION\.SDK_INT < 28\) \{ action\.run\(\)/);
});

test('build Preview sono ottimizzate ma non debuggable e la release pubblica esclude endpoint privati', () => {
  for (const file of ['android/NexusConsole/app/build.gradle']) {
    const gradle = read(file);
    assert.match(gradle, /preview \{[\s\S]*initWith(?:\s*\(\s*release\s*\)|\s+release)[\s\S]*debuggable\s*(?:=\s*)?false/);
  }
  const consoleBuild = read('scripts/build-android-console.ps1');
  assert.match(consoleBuild, /if \(\$signedRelease\) \{ "Release" \} else \{ "Preview" \}/);
});
