/**
 * @module tests/android-wear-contract
 * @description Contratti di Control per orologio: stessa sicurezza del telefono, conferme obbligatorie, niente pezzi superflui.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { controlFile, gradleFor, watchFile, watchSources } = require('./support/android-sources');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// #region Sicurezza
test('orologio: manifest minimo, nessun backup, nessun ingresso da altre app', () => {
  const manifest = read('android/NexusConsole/wear/src/main/AndroidManifest.xml');
  for (const rule of [/android:allowBackup="false"/, /android:fullBackupContent="false"/, /android:usesCleartextTraffic="false"/,
    /android:networkSecurityConfig="@xml\/network_security_config"/, /android\.hardware\.type\.watch" android:required="true"/]) assert.match(manifest, rule);
  assert.doesNotMatch(manifest, /<provider\b|<data\b/);
  // Si guarda solo se esiste una voce di sistema, di riserva a quella del PC.
  assert.deepEqual(manifest.match(/<queries>[\s\S]*?<\/queries>/)[0].match(/android:name="[^"]+"/g), ['android:name="android.intent.action.TTS_SERVICE"']);
  // Due servizi, il quadrante e gli aggiornamenti: li può chiamare soltanto il sistema. L'unico ricevitore è chiuso agli altri.
  assert.equal((manifest.match(/<service\b/g) || []).length, 3);
  assert.match(manifest, /android:name="\.WakeJob"\s+android:exported="false"\s+android:permission="android\.permission\.BIND_JOB_SERVICE"/);
  assert.deepEqual(manifest.match(/<receiver\s[^>]*>/g).map((entry) => /android:exported="false"/.test(entry)), [true]);
  assert.match(manifest, /<service\s[^>]*FaceStatusService[^>]*android:permission="com\.google\.android\.wearable\.permission\.BIND_COMPLICATION_PROVIDER"/);
  // Il quadrante legge e basta: né associazione, né comandi.
  assert.doesNotMatch(watchFile('FaceStatusService.java'), /bootstrapConsole|requestWithProof|"POST"|rotateSession/);
  assert.deepEqual([...manifest.matchAll(/uses-permission android:name="android\.permission\.([A-Z_]+)"/g)].map((match) => match[1]).sort(),
    ['ACCESS_NETWORK_STATE', 'CHANGE_NETWORK_STATE', 'CHANGE_WIFI_MULTICAST_STATE', 'INTERNET', 'RECEIVE_BOOT_COMPLETED', 'RECORD_AUDIO', 'REQUEST_INSTALL_PACKAGES', 'UPDATE_PACKAGES_WITHOUT_USER_ACTION', 'USE_BIOMETRIC', 'VIBRATE']);
});

test('orologio: identità propria, stesse garanzie di rete e nessuna libreria proprietaria', () => {
  const gradle = gradleFor('wear');
  assert.match(gradle, /applicationId "local\.nexus\.console\.wear"/);
  assert.match(gradle, /requireHttpsEndpoint\("NEXUS_CONSOLE_URL"/);
  assert.doesNotMatch(gradle, /com\.google\.android\.gms|play-services/);
  assert.doesNotMatch(watchSources().replace(controlFile('HomeLink.java'), '').replace(controlFile('AssistantEars.java'), ''), /HostnameVerifier|X509TrustManager|TrustAll|SSLContext|AudioRecord|Log\.[dvi]\(/);
});

test('orologio: chi spegne o riavvia passa sempre da piano firmato, sblocco e comando firmato', () => {
  const activity = watchFile('WatchActivity.java');
  // Un solo punto apre le domande: senza PIN si ferma prima, senza biglietto del PC il tasto resta spento.
  assert.match(activity, /isDeviceSecure\(\)\) \{ outcome\("Serve un PIN"/);
  assert.match(activity, /if \(ticket\.isEmpty\(\)\) \{ failed\(spec\); return; \}/);
  assert.match(activity, /spec\.yes = \(\) -> authenticator\.authenticateThen\(\(\) -> \{\s*if \(question != spec\) return;/);
  for (const path of ['power/plan', 'power/execute', 'power/abort', 'service/plan', 'service/execute']) {
    for (const line of activity.split('\n').filter((entry) => entry.includes(`/api/system/${path}`))) assert.match(line, /requestWithProof\(|ask\(spec/, path);
  }
  assert.equal((activity.match(/power\/execute/g) || []).length, 1);
  assert.match(watchFile('WatchStage.java'), /setEnabled\(spec\.ready\)/);
  // La finestra biometrica degli orologi non offre il PIN: si passa dalla schermata di sblocco del sistema.
  assert.match(controlFile('DeviceAuthenticator.java'), /FEATURE_WATCH\)\) \{\s*KeyguardManager keyguard[\s\S]{0,120}!keyguard\.isDeviceSecure\(\)/);
});
// #endregion

test('orologio: si aggiorna dal proprio PC solo con impronta giusta, dopo un sì o da chiusa', () => {
  const updater = watchFile('WatchUpdater.java');
  const shared = controlFile('SelfUpdate.java');
  assert.match(updater, /SelfUpdate\.Kept verified = SelfUpdate\.verified\(result, latest, expected\);/);
  assert.match(shared, /version\.equals\(delivery\.optString\("versionName"\)\) && expected\.equals\(sha256\(bytes\)\)/);
  // Quello che resta su disco si riverifica prima di usarlo, e nessuno se la vede sostituire mentre la usa.
  assert.match(shared, /sha\.equals\(sha256\(bytes\)\)\)\s+return new Kept/);
  assert.match(shared, /if \(update == null \|\| inUse\(\) \|\| !automatic\(context, update\.version\)\) return;/);
  assert.doesNotMatch(shared, /https?:\/\//, 'nessun altro indirizzo');
  assert.match(updater, /RECEIVER_NOT_EXPORTED/);
  assert.match(updater, /EXTRA_SESSION_ID, -1\) != prefs\(\)\.getInt\("session", -2\)/);
  assert.match(shared, /setAppPackageName\(context\.getPackageName\(\)\)/, 'può sostituire solo sé stessa');
  assert.doesNotMatch(updater, /https?:\/\//, 'nessun altro indirizzo');
  const activity = watchFile('WatchActivity.java');
  assert.equal((activity.match(/updater\.install\(\)/g) || []).length, 1);
  assert.match(activity, /spec\.yes = \(\) -> \{ if \(question == spec && updater\.allowed\(\)\) installUpdate\(\); \};/);
});

test('orologio: raggiunge il PC attraverso il telefono, con la cifratura che resta fino al PC', () => {
  const route = controlFile('LinkRoute.java');
  const tunnel = controlFile('LinkTunnel.java');
  assert.match(route, /TRANSPORT_BLUETOOTH/);
  assert.match(route, /FEATURE_WATCH/);
  // Il passaggio vive solo dentro l'orologio e porta solo al PC: mai un proxy aperto agli altri.
  assert.match(tunnel, /new ServerSocket\(0, 16, InetAddress\.getLoopbackAddress\(\)\)/);
  assert.match(tunnel, /"CONNECT " \+ target \+ ":443 "/);
  // L'indirizzo del PC vale solo se è della rete privata, e in chiaro non passa nulla.
  assert.match(route, /PRIVATE_NET\.matcher\(found\)\.matches\(\)/);
  assert.doesNotMatch(route + tunnel, /http:\/\/|setHostname|setSSLSocketFactory/);
});

test('orologio: dal telefono il segnale parte solo se risponde proprio il router del PC', () => {
  const wake = controlFile('WakeOnLan.java');
  assert.match(wake, /if \(sign\.isEmpty\(\)\) return ELSEWHERE/);
  assert.match(wake, /found\.equals\(sign\) \? SAME_LAN : ELSEWHERE/);
  assert.match(wake, /EVERY_HOST = "224\.0\.0\.1"/);
});

test('orologio: accende il PC solo dalla sua stessa rete e lascia subito il Wi-Fi', () => {
  const wake = watchFile('WatchWake.java');
  assert.match(wake, /boolean ready\(\) \{[^}]*WakeOnLan\.place\(context, changed\) == WakeOnLan\.SAME_LAN/);
  assert.doesNotMatch(wake, /DatagramSocket|magicPacket/, 'il segnale parte solo dal codice condiviso con le verifiche');
  assert.match(watchFile('WatchActivity.java'), /onPause\(\) \{\s*foreground = false;\s*wake\.pause\(\);/);
  assert.match(watchFile('WatchActivity.java'), /spec\.hold = \(\) -> \{ retryMs = FIRST_RETRY_MS; wake\.send\(\);/, 'stesso gesto del telefono');
  assert.match(wake, /void pause\(\) \{\s*echo\.close\(\);\s*release\(\);/);
  // Se il PC risponde proprio da quel Wi-Fi, lasciarlo farebbe cadere il collegamento appena trovato.
  assert.match(wake, /void answered\(boolean byWifi\) \{[^}]*if \(!byWifi\) release\(\);/);
});

test('orologio: cerca il PC su tutte le strade insieme, anche in casa attraverso il telefono', () => {
  const home = controlFile('HomeLink.java'), session = controlFile('ConsoleSession.java'), activity = watchFile('WatchActivity.java');
  // Telefono in casa con la VPN spenta: l'indirizzo di casa passa da lui, sempre con la chiave del PC controllata qui.
  assert.match(home, /LinkRoute\.throughPhone\(context\) == null \? "" : url/);
  assert.match(home, /phone\.openConnection\(target, java\.net\.Proxy\.NO_PROXY\)[\s\S]{0,260}setSSLSocketFactory\(factory\(pin\)\)/);
  assert.match(session, /RoadRace\.<Object\[\]>run\(connectionCandidates\(\), HEAD_START_MS, ROADS_MS/);
  assert.match(activity, /session\.reach\("\/api\/system\/telemetry"/);
  assert.match(activity, /if \(mine != search\) return;/, 'una ricerca vecchia che cade non copre quella nuova');
  assert.match(watchFile('FaceStatusService.java'), /session\.race\("\/api\/system\/service"/);
});

test('orologio: tutte le app del PC, chiusura in due tocchi e nessuna riga che scappa', () => {
  const apps = watchFile('WatchApps.java'), scene = watchFile('WatchScene.java');
  assert.match(apps, /ids\.addAll\(library\.items\(\)\.keySet\(\)\)/, 'nessuna app nascosta');
  assert.match(apps, /if \(!id\.equals\(asking\)\) \{[\s\S]{0,160}return;\s*\}/, 'il primo tocco chiede soltanto');
  assert.match(apps, /KEEP_OPEN = List\.of\("nexusnxs", "claude", "supremo"\)/);
  assert.match(apps, /presence-plan[\s\S]*presence-execute/);
  assert.match(apps, /PER_MINUTE = 11/);
  assert.match(apps, /list\.setSelectionFromTop\(row, child\.getTop\(\)\)/);
  assert.match(scene, /&& !listScrolls\(dy < 0 \? 1 : -1\)\) begin\(PAGING\)/, 'l’elenco scorre prima della pagina');
});

test('orologio: ogni app che passa si sente, il dito vince sull\'aggancio e da fermo non si disegna', () => {
  const apps = watchFile('WatchApps.java');
  assert.match(apps, /moved && !next\.equals\(focused\)[^;]*WatchTouch\.feel\(WatchTouch\.STEP\)/);
  assert.match(apps, /if \(settling\) \{ settling = false; smoothScrollBy\(0, 0\); \}/);
  assert.match(apps, /if \(sliding \|\| touching \|\| child == null/);
  assert.match(watchFile('WatchSky.java'), /if \(moving\) postInvalidateOnAnimation\(\); else lastFrame = 0L;/);
});

test('orologio: la vibrazione ha tre forze e rispetta quella di sistema; la copertina si chiede una volta per brano', () => {
  const touch = watchFile('WatchTouch.java'), activity = watchFile('WatchActivity.java');
  assert.match(touch, /NAMES = \{ "leggera", "media", "forte" \}/);
  assert.match(read('android/shared-console/src/main/java/local/nexus/console/PowerTouch.java'), /VibrationAttributes\.USAGE_TOUCH/);
  for (const file of ['WatchApps.java', 'WatchScene.java', 'WatchPages.java', 'WatchKey.java', 'WatchActivity.java']) assert.doesNotMatch(watchFile(file), /performHapticFeedback/, file);
  assert.match(activity, /name\.isEmpty\(\) \|\| coverTries >= 4 \|\| coverInFlight\) return;/);
});

test('orologio: Indietro risale di un gradino e non esce mai da Control; una domanda toglie di mezzo i fogli', () => {
  const scene = watchFile('WatchScene.java');
  assert.match(scene, /float scale = \(1f - \.08f \* open\) \* \(1f \+ \.12f \* covered\);/, 'cambiando pagina la misura resta quella');
  assert.match(scene, /if \(trail\.isEmpty\(\)\) closeSheet\(\);\s+else openSheet\(trail\.peek\(\)/);
  assert.match(scene, /if \(page == WatchPages\.CORE\) \{ listener\.onMenu\([^;]*\); return; \}/);
  assert.doesNotMatch(watchFile('WatchActivity.java'), /[^.\w]finish\(\)|moveTaskToBack/);
  assert.match(scene, /void ask\(WatchStage\.Spec spec\) \{\s+closeSheet\(\);/);
  assert.match(watchFile('WatchActivity.java'), /HISTORY_GAP_MS\) local\.nexus\.console\.ui\.MetricHistory\.forget\(\);/);
  assert.match(watchFile('WatchOutputs.java'), /if \(item\.optBoolean\("current"\)\) items\.add\(0, item\);/);
});

test('orologio: menu nello stesso ordine delle pagine, aperto anche con la pressione lunga', () => {
  const pages = watchFile('WatchPages.java'), menu = watchFile('WatchMenu.java'), scene = watchFile('WatchScene.java');
  assert.match(pages, /PC = 0, APPS = 1, CORE = 2, AUDIO = 3, SYSTEM = 4, COUNT = 5;/);
  const names = [...menu.slice(menu.indexOf('PAGES'), menu.indexOf('};')).matchAll(/\{ "([^"]+)", "/g)].map(match => match[1]);
  assert.deepEqual(names, ['Panoramica', 'App', 'Nucleo', 'Audio', 'Sistema'], 'lo stesso ordine del telefono');
  assert.match(scene, /-dx > slop[^;]*begin\(PAGING\); sideways = across = true;/, 'l’elenco delle app non fa da tappo');
  // Tenere premuto su «Spegni» apre il menu e, alzando il dito, non spegne nulla.
  assert.match(scene, /default: return gesture == HELD;/);
  assert.match(watchFile('WatchActivity.java'), /private void leaveLine\(\) \{[^}]*clearFlags\(WindowManager\.LayoutParams\.FLAG_KEEP_SCREEN_ON\);/, 'a PC spento lo schermo non resta acceso');
  // Uno scorrimento veloce non si perde quando le ultime coordinate arrivano in ritardo.
  assert.match(scene, /private static float speed\(float last, float whole\) \{ return Math\.abs\(last\) < 1f \? whole : last; \}/);
  assert.match(scene, /ACTION_MOVE \|\| Math\.hypot\([^;]*> slop\) removeCallbacks\(held\);/);
  // Vibrazione e aggiornamenti hanno un posto solo.
  assert.match(watchFile('WatchSettings.java'), /"Vibrazione"[\s\S]*"Aggiornamenti"[\s\S]*"Rete"/);
  assert.doesNotMatch(pages, /WatchTouch\.change|VERSION_NAME/);
});

test('orologio: la corona sfoglia le app aperte e un tocco le porta davanti, senza mai chiuderle', () => {
  const change = watchFile('WatchSwitch.java'), apps = watchFile('WatchApps.java'), scene = watchFile('WatchScene.java');
  assert.match(change, /apps\.bring\(/);
  assert.doesNotMatch(change, /close|Chiudi/);
  assert.match(change, /WatchTouch\.EDGE/, 'con una sola app la corona lo fa sentire');
  assert.match(scene, /onSwitch\(\)/);
  assert.match(watchFile('WatchMenu.java'), /canSwitch\(\)/, 'la stessa scelta si trova anche dal menu');
  assert.match(apps, /void bring\(/);
});

test('orologio: le righe scivolano senza ricrearsi e un attimo senza rete non cambia pagina', () => {
  const apps = watchFile('WatchApps.java');
  assert.match(apps, /id\.equals\(shownId\) && plate\.shows\([^;]*plate\.become\(now\);/);
  assert.match(apps, /ui\.dp\(90\)\) continue;/, 'chi va lontano non attraversa le altre righe');
  assert.match(watchFile('WatchActivity.java'), /if \(online && slips\+\+ == 0\) \{[^}]*postDelayed\(retry, SLIP_MS\);\s*return;/);
  assert.match(watchFile('WatchMenu.java'), /rows\.addAll\(choice\.favourites\(\)\);/);
});

test('orologio: il timer di spegnimento chiede la stessa conferma e la durata sta nel piano firmato', () => {
  const activity = watchFile('WatchActivity.java');
  assert.match(activity, /ask\(spec, "power-plan", "power-execute", "\/api\/system\/power\/plan", json\("action", shutdown \? "shutdown" : "restart", "afterMinutes", minutes\)/);
  assert.match(watchFile('WatchTimer.java'), /MINUTES = \{ 15, 30, 45, 60, 90, 120, 180 \}/);
  // Rientrare dal tasto dell'orologio porta alla pagina scelta, mai sopra una domanda aperta.
  assert.match(activity, /onNewIntent\(Intent intent\) \{\s*super\.onNewIntent\(intent\);\s*if \(online && question == null && !foreground\)/);
  // Sulle app la pressione lunga apre le loro azioni, altrove il menu.
  assert.match(activity, /scene\.page\(\) == WatchPages\.APPS && apps\.held\(x, y\)\) return;/);
});

test('orologio: aggiornamento dal tunnel anche a mano, con il permesso chiesto una volta', () => {
  const updater = watchFile('WatchUpdater.java');
  assert.match(updater, /void look\(\) \{[^}]*remove\(LATER\)[^}]*check\(\);/);
  assert.match(updater, /boolean justAllowed\(\)[^}]*canRequestPackageInstalls\(\)/);
  assert.match(watchFile('WatchActivity.java'), /if \(updater\.justAllowed\(\)\) installUpdate\(\);/);
});

test('aggiornamenti: si cercano e si scaricano da soli anche con Control chiusa, su telefono e orologio', () => {
  const job = controlFile('UpdateJob.java');
  assert.match(job, /setPeriodic\(EVERY_MS\)\.setPersisted\(lasts\)/);
  assert.match(job, /setRequiresBatteryNotLow\(true\)/);
  for (const app of ['app', 'wear']) {
    const manifest = read(`android/NexusConsole/${app}/src/main/AndroidManifest.xml`);
    // Il telefono non parte mai con il sistema: la ricerca riprende alla prima apertura.
    assert.equal(/RECEIVE_BOOT_COMPLETED/.test(manifest), app === 'wear');
    assert.match(manifest, /android:name="\.UpdateJob"\s+android:exported="false"\s+android:permission="android\.permission\.BIND_JOB_SERVICE"/);
    assert.match(manifest, /android:name="\.SelfUpdateReceiver"\s+android:exported="false"/);
  }
  // Un «no» rimanda la domanda, non lo scaricamento.
  const check = watchFile('WatchUpdater.java').split('void check()')[1].split('private void recall')[0];
  assert.doesNotMatch(check, /LATER/);
});

test('orologio: la pagina audio sa già che cosa suona e segue i cambiamenti senza chiedere di continuo', () => {
  const activity = watchFile('WatchActivity.java');
  assert.match(activity, /"\?wait=8000&seen=" \+ heard/);
  assert.match(activity, /else if \(page == WatchPages\.PC && online\) listen\(false\);/);
  assert.match(activity, /mediaInFlight = false;\s+main\.post\(media\);\s+connect\(\);/, 'al ritorno sullo schermo si rilegge');
  assert.match(controlFile('ConsoleSession.java'), /path\.contains\("\?wait="\)/, 'le attese non occupano le corsie delle letture');
});

test('privato e pubblico sono due facce del nucleo: passare di là non apre niente, apre solo il nucleo; vuole l’orologio sbloccato e la firma', () => {
  const pages = watchFile('WatchPages.java'), activity = watchFile('WatchActivity.java'), door = watchFile('WatchDoor.java');
  assert.match(pages, /if \(!PublicAccess\.viewing\) commands\.toggleAll\(\); else if [^;]*commands\.closePublic\(\); else commands\.openTo\(PublicAccess\.ALL\);/);
  // Gli altri hanno gli stessi tre moduli: AI, web e immagini si aprono uno per uno.
  assert.match(pages, /if \(!engine\.isSelected\(\)\) \{ commands\.openTo\(name\); return; \}/);
  assert.match(controlFile('PowerPanel.java'), /if \(ai\.lamp == OFF\) \{ open\(name\); return; \}/);
  assert.match(controlFile('PowerPanel.java'), /else if \(ai\.lamp == OFF\) open\(\); else controls\.closePublic\(this::render\);/);
  for (const source of [pages, controlFile('PowerPanel.java')]) assert.doesNotMatch(source, /(?:ai\.box|enginePart)\.setVisibility\([^V]*INVISIBLE/, 'l’AI resta in vista anche per gli altri');
  assert.match(controlFile('PowerPanel.java'), /if \(PublicAccess\.viewing\) toggleOpen\(\); else toggleAll\(\);/);
  for (const source of [door, controlFile('PublicDoor.java')]) {
    assert.match(source, /private void look\(boolean all\) \{\s+if \(all == PublicAccess\.viewing\) return;\s+PublicAccess\.viewing = all;/);
    assert.match(source, /implements SideDrag\.Track/, 'la luce si trascina');
    assert.doesNotMatch(source, /openTo|openPublic|closePublic|PublicAccess\.(?:choose|close|sent)\(/, 'l’interruttore non apre né chiude');
  }
  assert.doesNotMatch(watchFile('WatchMenu.java'), /Pubblico|people/, 'nel menu non c’è un secondo comando');
  assert.match(door, /NAMES = \{ "Privato", "Pubblico" \}/);
  assert.match(activity, /authenticator\.unlockedThen\(\(\) -> PublicAccess\.choose\(session, true, parts,/);
});

test('quanto è sotto sforzo il PC e per colpa di chi: stessa regola su telefono e orologio, si chiude solo con due tocchi', () => {
  const card = controlFile('StrainCard.java'), sheet = watchFile('WatchStrain.java'), activity = watchFile('WatchActivity.java');
  const heavy = read('android/shared-console/src/main/java/local/nexus/console/HeavyPrograms.java');
  assert.match(card, /if \(!id\.equals\(asking\)\) \{ asking = id; [^}]*return; \}/);
  assert.match(sheet, /apps\.askClose\(id\)/);
  assert.match(controlFile('DesktopApps.java'), /String closable\(HeavyPrograms\.Program program\) \{[\s\S]{0,200}!KEEP_OPEN\.contains\(id\)/, 'ciò che tiene in piedi il collegamento non si chiude');
  assert.match(heavy, /if \(!found\.isEmpty\(\)\) return "";/, 'se le app possibili sono due non si chiude nulla');
  assert.match(heavy, /!held && index < now\.length/, 'un elenco aperto non cambia risorsa sotto il dito');
  assert.match(activity, /if \(at <= strainedAt\) return;\s+strainedAt = at;\s+if \(foreground\) WatchTouch/, 'uno sforzo si sente una volta sola');
});

test('la luce di «Privato o Pubblico» è una sola su telefono e orologio, e al posto dell’orario c’è un filo', () => {
  const phone = controlFile('PublicDoor.java'), door = watchFile('WatchDoor.java');
  for (const source of [phone, door]) { assert.match(source, /LiquidLight/); assert.match(source, /PublicAccess\.remains\(/); }
  assert.doesNotMatch(phone, /setText\([^;]*clock\(/);
  // Un colore solo e nessun taglio: attese e conferme le racconta il nucleo, lo slancio si spegne contro la parete.
  const light = read('android/shared-console/src/main/java/local/nexus/console/ui/LiquidLight.java');
  assert.doesNotMatch(light, /flash|warmth|glint/);
  assert.match(light, /start = held\(from\), end = held\(to\)/);
  for (const source of [phone, door]) assert.match(source, /\.walls\(/);
  assert.match(read('android/shared-console/src/main/java/local/nexus/console/ui/NexusCanvasView.java'), /MeasureSpec\.EXACTLY \? MeasureSpec\.getSize\(heightSpec\) : getSuggestedMinimumHeight\(\)/, 'una luce di sfondo non allunga il suo contenitore');
  assert.match(controlFile('PowerPanel.java'), /part\.dye = android\.animation\.ValueAnimator/, 'un modulo cambia tinta senza lampeggiare');
});

test('ciò che pulsa non viene tagliato: né dalla riga né dai margini della scheda', () => {
  const ui = (name) => read(`android/shared-console/src/main/java/local/nexus/console/ui/${name}.java`), surge = ui('Surge');
  assert.match(ui('Motion'), /static void free\(View view\)[\s\S]{0,420}setClipChildren\(false\);\s+[^;]*setClipToPadding\(false\);/);
  assert.match(ui('Motion'), /void breathe\([\s\S]{0,500}free\(view\);/);
  assert.equal((surge.match(/Motion\.free\(/g) || []).length, 2);
  assert.match(surge, /setPivotX\([^;]*getLineLeft\(0\) \+ words\.getLineRight\(0\)/, 'il numero cresce da sé stesso');
  assert.match(read('android/NexusConsole/wear/src/main/java/local/nexus/console/WatchPages.java'), /fit\(values\[index\], percent\[index\] \+ "%"\);\s+ui\.motion\(\)\.countTo/, 'al polso 100% si legge intero');
  assert.match(ui('FoldView'), /if \(shown >= 1f\)[^}]*\}[\s\S]{0,260}canvas\.clipRect[\s\S]{0,300}canvas\.saveLayer[\s\S]{0,500}DST_OUT/, 'ciò che si apre si taglia da solo, col bordo che sfuma');
});

// #region Grafica
test('nessuna parola di stato sull’orologio: la dicono luce e segni, le parole restano a chi ascolta', () => {
  const pages = watchFile('WatchPages.java'), activity = watchFile('WatchActivity.java'), stage = watchFile('WatchStage.java');
  assert.doesNotMatch(pages, /set\([a-z]+, [^;]*(?:Tutto|Accendo|Spengo|Verifico|Niente in ascolto)/);
  assert.match(pages, /all\.setContentDescription\([\s\S]{0,260}"Tutto acceso\. "/);
  assert.doesNotMatch(activity, /spec\.title = "(?:Cerco|Il PC|PC )/);
  assert.match(stage, /title\.setVisibility\(spec\.title\.isEmpty\(\) \? GONE : VISIBLE\)/);
});

test('«Torna in cima» compare solo dove c’è strada da rifare, su ogni schermo', () => {
  assert.match(watchFile('WatchScene.java'), /boolean isLong = now\.getCount\(\) >= 2 \* now\.getChildCount\(\);/);
  assert.match(read('android/shared-console/src/main/java/local/nexus/console/ui/PageScrollView.java'), /page\.getHeight\(\) - view > view \* \.5f/);
  assert.match(read('android/NexusConsole/app/src/main/java/local/nexus/console/ConsoleShell.java'), /toTop\.follow\(scroll\.isLong\(\) && /);
});

test('ieri a quest’ora: stessa tacca su telefono e orologio, assente se non fu misurato', () => {
  assert.match(watchFile('WatchMetrics.java'), /day == null \? new int\[\] \{ -1, -1, -1, -1 \}/);
  assert.match(watchFile('WatchDial.java'), /if \(yesterday\[index\] < 0f \|\| [^)]*\) continue;/);
  assert.match(watchFile('WatchDial.java'), /LevelRingView\.notch\(/);
  assert.match(read('android/NexusConsole/app/src/main/java/local/nexus/console/HardwarePanel.java'), /day == null \? -1 : day\.optInt\(key, -1\)/);
});

test('orologio: il quadrante si fida di ciò che l’app sa da meno di un minuto, senza rileggere in continuazione', () => {
  assert.match(watchFile('FaceStatusService.java'), /elapsedRealtime\(\) - toldAt < KNOWN_MS\) \{ reply\(/);
  // Il centro della pagina del PC si dipinge a ogni lettura, non a ogni fotogramma.
  assert.match(watchFile('WatchWave.java'), /onDraw\(Canvas canvas\) \{\s*super\.onDraw\(canvas\);\s*if \(picture != null\) canvas\.drawBitmap/);
});

test('orologio: con Voicemeeter la corona regola il canale scelto', () => {
  const activity = watchFile('WatchActivity.java'), mixer = watchFile('WatchMixer.java');
  assert.match(mixer, /MixerChannels\./);
  assert.match(activity, /"channel"/);
});

test('orologio: l’equalizzatore ascolta il dito e la corona, e di traverso si torna indietro', () => {
  const sheet = watchFile('WatchEqualizer.java'), bands = read('android/shared-console/src/main/java/local/nexus/console/ui/EqualizerView.java');
  assert.match(sheet, /void step\(int direction\) \{ bands\.step\(direction\);/);
  assert.match(bands, /if \(whole && across > slop && across > up\) \{\s+held = false;\s+getParent\(\)\.requestDisallowInterceptTouchEvent\(false\);/);
});

test('orologio: stesso nucleo e stessi componenti di Control, in proporzione al diametro', () => {
  assert.match(watchFile('WatchScene.java'), /new ControlCoreView\(/);
  assert.match(watchFile('WatchPages.java'), /new WatchKey\([\s\S]*new MediaKeyView\(/);
  assert.match(watchFile('WatchActivity.java'), /\/ DESIGN_DP \* 160f/);
  // Gli esiti stanno nella scena: nessun messaggio copre i comandi.
  for (const file of ['WatchActivity.java', 'WatchScene.java', 'WatchPages.java', 'WatchStage.java']) assert.doesNotMatch(watchFile(file), /Notice\.|Toast/, file);
  // Fermo o in secondo piano non chiede fotogrammi né dati.
  assert.match(watchFile('WatchDial.java'), /if \(moving \|\| now < dotsUntil\) postInvalidateOnAnimation\(\);/);
  assert.match(watchFile('WatchActivity.java'), /onPause\(\) \{[\s\S]{0,360}live\.stop\(\);/);
});
// #endregion

test('le icone delle app sono sempre quelle vere: pronte dall’avvio, mai un segno generico nell’attesa', () => {
  const library = read('android/shared-console/src/main/java/local/nexus/console/AppLibrary.java');
  // Fuori dalla cache di Android, un file per icona già preparata: niente da riscaricare né da rielaborare.
  assert.match(library, /new File\(context\.getFilesDir\(\), "app-library"\)/);
  assert.match(library, /AppPlateDrawable\.Icon\.read\(/);
  assert.match(library, /content\.later\.contains\(id\) \|\| content\.loading\.contains\(id\)\) return "";/, 'in attesa la lastra è vuota');
  assert.match(watchFile('WatchApps.java'), /library\.restore\(this::arrange\);\s*\}\s*AbsListView list\(\)/, 'si leggono all’avvio, non entrando nella pagina');
  // Il menu non è una fotografia: si aggiorna mentre è aperto.
  assert.match(watchFile('WatchActivity.java'), /scene\.showing\(menu\)\) menu\.refresh\(\)/);
});

test('orologio: il nucleo comanda tutto o una parte, e spegnere l’AI chiede sempre conferma', () => {
  const pages = watchFile('WatchPages.java'), activity = watchFile('WatchActivity.java');
  for (const part of ['engine', 'search', 'images']) assert.match(pages, new RegExp(`place\\(page, ${part}, size`), part);
  assert.doesNotMatch(pages, /"Immagini", size/, 'le parti si riconoscono dal segno');
  const part = read('android/shared-console/src/main/java/local/nexus/console/PartPower.java');
  assert.match(part, /int next = waiting \? MOVING : on \? ON : OFF;/, 'la luce si accende solo quando il PC lo conferma');
  assert.match(part, /if \(begins \|\| shown == MOVING && now - movedAt < SEEN_MS\) next = MOVING;/, 'anche un cambio immediato si vede partire');
  assert.match(pages, /searchLamp = searchPower\.read\(research\);\s+imagesLamp = imagesPower\.read\(drawing\);/, 'ricerca e immagini seguono la stessa regola');
  assert.doesNotMatch(watchFile('WatchScene.java'), /onCore/, 'un solo nucleo e un solo comando');
  assert.match(watchFile('WatchStart.java'), /"Nucleo", "Valori", "Audio", "Nucleo", "Computer", "App"[\s\S]*PAGES\[page\]\[0\]\.equals\(name\)/, 'la pagina iniziale scelta resta quella');
  assert.match(watchFile('WatchScene.java'), /page == WatchPages\.AUDIO && pages\.volume\(\) >= 0 && now - pagedAt > 600L/, 'sfogliando con la corona non si cambia il volume');
  assert.match(activity, /toggleAll\(\)[\s\S]{0,700}ask\(spec, "service-plan", "service-execute"[^;]*"all-stop"/);
  assert.match(activity, /partFailed\(String part\) \{\s*scene\.pages\.forget\(\);/, 'un comando non riuscito non lascia luci in attesa');
  // L'anello prevede solo da misure vere.
  const shared = (name) => read(`android/shared-console/src/main/java/local/nexus/console/${name}.java`);
  assert.match(shared('PowerPace'), /if \(known\.length == 0\) return down\[part\] \? PartPower\.SEEN_MS : 0L;/);
  assert.match(shared('PowerPace'), /startedAt\[part\] != 0L && watched\) learn\(/, 'si impara solo da un comando partito da qui e seguito fino in fondo');
  // Accensione e spegnimento: nessuno stato compare o sparisce di colpo, e chi è già arrivato non resta in attesa.
  assert.match(shared('PowerPace'), /static void endAll\(\)/);
  assert.match(shared('AiPower'), /if \(lastRaw == UNKNOWN \|\| lastRaw == wanted\) return;/, 'un comando che non cambia il motore non lo lascia in attesa');
  assert.match(shared('PublicAccess'), /PowerPace\.promise\(PowerPace\.AI\);[\s\S]*PowerPace\.unpromise\(\);/, 'aprendo a tutti la luce parte dal tocco');
  for (const source of [pages, controlFile('PowerPanel.java')]) assert.match(source, /PublicAccess\.pace\(/, 'anche Web e Immagini per gli altri hanno il loro passo');
  assert.match(shared('ui/CommandKeyView'), /float trailing = wait\[index\] \* \(1f - sure\[index\]\);/);
  // Al tatto si contano: AI una spinta, Immagini tre colpi, Web due; insieme parlano a turno e seguono la vibrazione al tocco.
  const touch = shared('PowerTouch');
  const beats = touch.match(/BEATS = \{([\s\S]*?)\n    \};/)[1].trim().split('\n').map((line) => (line.match(/\{ \d/g) || []).length);
  assert.deepEqual(beats, [1, 3, 2]);
  assert.match(touch, /freeAt = at \+ TURN_MS;/);
  assert.match(touch, /USAGE_TOUCH/);
  assert.match(shared('PowerPace'), /watched\) PowerTouch\.arrive\(part\);/);
  assert.match(pages, /!order\[part\]\.isSelected\(\) && order\[part\]\.isEnabled\(\)/, 'il gesto accende soltanto');
  assert.match(watchFile('WatchScene.java'), /CommandKeyView\.aimingNow\(\)\) return;/, 'la scelta di una parte non apre il menu');
  // Una luce in attesa chiede fotogrammi solo mentre si vede.
  assert.match(watchFile('WatchKey.java'), /class WatchKey extends CommandKeyView/, 'lo stesso tasto del telefono');
  for (const view of ['CommandKeyView', 'LightLinksView']) assert.match(read(`android/shared-console/src/main/java/local/nexus/console/ui/${view}.java`), /if \(!motion\.enabled\(\) \|\| !isShown\(\)\) return;/);
});

test('dopo un picco: la scia, la calma e il peso di ogni programma, uguali su telefono e orologio', () => {
  const shared = (name) => read(`android/shared-console/src/main/java/local/nexus/console/${name}.java`);
  const phone = (name) => read(`android/NexusConsole/app/src/main/java/local/nexus/console/${name}.java`);
  assert.match(phone('DashboardScreen'), /if \(relief\.eased\(shownLoad\)\) shell\.relax\(\);/);
  assert.match(watchFile('WatchActivity.java'), /if \(relief\.eased\(load\)\) scene\.calm\(\);/);
  assert.match(phone('StrainCard'), /sign\.keepCrest\(\)/);
  assert.match(watchFile('WatchDial.java'), /crestAt\[/);
  // A riposo non si chiedono fotogrammi, e il filo del peso si anima solo ad elenco aperto.
  assert.match(shared('ui/LevelRingView'), /motion\.resting\(\)/);
  assert.match(phone('StrainCard'), /fold\.isOpen\(\) \? program\.percent : 0, box\.isShown\(\)/);
  assert.match(shared('ui/WeightLightDrawable'), /if \(next == length\.goal\(\)\) return;/);
});

test('il discorso passa da un dispositivo all’altro, e a chi sussurra si risponde piano', () => {
  const shared = (name) => read(`android/shared-console/src/main/java/local/nexus/console/${name}.java`);
  const talk = shared('AssistantTalk'), stage = shared('AssistantStage');
  // Vale su telefono e polso: il codice è lo stesso.
  assert.match(talk, /if \(value\.optBoolean\("carries"\)\) pickUp\(\)/);
  assert.match(stage, /!leaving\) talk\.greet\(\)/, 'il primo ascolto non cancella la risposta che riprende');
  assert.match(talk, /if \(working \|\| understanding\) \{ yielded = true; return; \}/, 'un lavoro cominciato finisce');
  assert.match(talk, /void rest\(\) \{\s+link\.unguard\(\);/, 'non più davanti, non aspetta più nulla');
  assert.match(talk, /voice\.setSoft\(value\.optBoolean\("soft"\)\)/);
  assert.match(shared('AssistantVoice'), /KEY_PARAM_VOLUME, quietly \? QUIET : 1f/);
});

test('un ritorno rapido non taglia mai ciò che sta entrando', () => {
  const shared = (name) => read(`android/shared-console/src/main/java/local/nexus/console/${name}.java`);
  const phone = (name) => read(`android/NexusConsole/app/src/main/java/local/nexus/console/${name}.java`);
  // Lasciato mentre nasce, il nucleo finisce di formarsi e solo allora si disperde: vale su telefono e polso.
  assert.match(shared('AssistantScene'), /postDelayed\(parting, LATEST_MS\);\s+cosmos\.complete\(parting\);/);
  assert.match(shared('AssistantScene'), /if \(parting == null\) return;/, 'si parte una volta sola');
  assert.match(shared('ui/CosmosView'), /public void pull\(float progress\) \{ pullGoal =/, 'il gesto non sposta la nascita');
  assert.match(shared('AssistantStage'), /present\(\) && !leaving/, 'uscendo non si mette in ascolto');
  // Fra due sezioni il passaggio in corso si volta dal punto in cui è.
  assert.match(phone('DashboardScreen'), /boolean turned = shell\.turnBack\(dashboardPanels\.get\(target\)\)/);
  assert.match(shared('ui/BackScene'), /leave == toLeave && !leaving\.running\(\)/);
  assert.match(shared('ui/BackScene'), /public void cancel\(\) \{ if \(!released\)/);
});
