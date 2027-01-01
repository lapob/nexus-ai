/**
 * @module tests/android-client-contract
 * @description Blocca regressioni tra i due client Android NexusNXS.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
// Control è diviso in schermate e componenti: le garanzie valgono sull'insieme
// dei sorgenti del pacchetto (Activity, sessione, schermate, pacchetto ui).
const { controlFile, controlSources, gradleFor, phoneDir: controlDir } = require('./support/android-sources');

test('la release separa i due client pubblici dalla Console privata', () => {
  const packageJson = JSON.parse(read('package.json'));
  const release = read('scripts', 'release-all.js');
  assert.match(packageJson.scripts['release:all'], /release-all\.js/);
  assert.match(release, /NexusNXS-Control\.apk/);
  assert.match(release, /release-manifest\.json/);
  assert.match(release, /release-manifest\.private\.json/);
  assert.match(release, /visibility: 'public'/);
  assert.match(release, /visibility: 'private-owner'/);
  assert.match(release, /--public-only/);
  assert.match(release, /--private-only/);
});

test('la matrice visuale Android copre telefono font grande landscape e tablet', () => {
  const script = read('scripts/capture-android-visual-matrix.ps1');
  const packageJson = JSON.parse(read('package.json'));
  assert.match(packageJson.scripts['qa:android:visual'], /capture-android-visual-matrix\.ps1/);
  assert.match(script, /phone-compact/);
  assert.match(script, /phone-large-font/);
  assert.match(script, /phone-landscape/);
  assert.match(script, /tablet/);
  assert.match(script, /finally\s*\{[\s\S]*Restore-Display/);
  assert.match(script, /uiautomator dump/);
  assert.match(script, /dumpsys gfxinfo \$package reset/);
  assert.match(script, /MaxJankyPercent = 18/);
  assert.match(script, /JankyPercent = \$jankyPercent/);
});

test('la conferma privata sopravvive al ritorno biometrico e ai cambi rete', () => {
  const activity = controlSources();
  assert.match(activity, /else if \(currentScreen != SCREEN_POWER\) \{ if \(gate\.isRendered\(\)\) gate\.nudge\(\); else reconnect\.run\(\); \}/);
  // Al ritorno la conferma non si ricarica, ma decide lei: esito arrivato nel frattempo, piano scaduto o conto finito.
  assert.match(activity, /if \(currentScreen == SCREEN_POWER\) power\.resumed\(away\);\s+else if \(!session\.signedIn\(\)\)/);
  const power = controlFile('PowerConfirmations.java');
  assert.match(power, /if \(outcome != null\) \{ outcome\.run\(\); return; \}/, 'una risposta giunta a telefono bloccato si mostra al ritorno');
  assert.match(power, /if \(!sending && awayMs > TICKET_MS\) host\.cancelPowerConfirmation\(\)/, 'un piano scaduto non resta con i pulsanti morti');
  assert.doesNotMatch(power, /if \(!host\.isForegroundActive\(\)\) return;/, 'nessun esito viene scartato in silenzio');
  assert.match(activity, /if \(requestCode == REQUEST_DEVICE_CREDENTIAL\)[\s\S]*resultCode == RESULT_OK && action != null/);
});

test('la telemetria Android disegna lo storico senza allocazioni a ogni frame', () => {
  const activity = controlSources();
  const sparkline = controlFile('ui', 'SparklineView.java');
  assert.match(sparkline, /private final float\[\] samples = new float\[SAMPLE_CAPACITY\]/);
  assert.match(sparkline, /System\.arraycopy\(samples, 1, samples, 0, SAMPLE_CAPACITY - 1\)/);
  assert.doesNotMatch(sparkline, /toArray\s*\(/);
  assert.doesNotMatch(sparkline, /new Float\[/);
});

test('Control 1.67: la pagina scorre da ogni punto e non si ricostruisce sotto il dito', () => {
  const shell = controlFile('ConsoleShell.java');
  const main = controlFile('NativeMainActivity.java');
  assert.match(shell, /touches\(powerDock\) \|\| touches\(navigation\)/);
  assert.match(shell, /!scroll\.canScrollVertically\(1\) && !scroll\.canScrollVertically\(-1\)/);
  assert.match(main, /shell\.routePageDrag\(event, currentScreen == SCREEN_DASHBOARD/);
  // Neanche quando il collegamento si rinnova: stessa finestra, stessa pagina, cambiano solo i dati.
  assert.match(main, /if \(dashboard\.snapshot\(\) != null && \(shell\.scrolling\(\) \|\| windowShape\(\)\.equals\(drawnFor\)\)\) \{[^}]*updateDashboard\(snapshot\);/);
  assert.match(main, /postDelayed\(networkGone, currentScreen == SCREEN_POWER \|\| dashboardVisible \? HANDOVER_MS : 0L\)/, 'il passaggio da una rete all\'altra non lascia la pagina');
  const apps = controlFile('DesktopApps.java');
  // «Chiudi tutte» chiede conferma e non tocca ciò che tiene in piedi il lavoro e il collegamento.
  assert.match(apps, /KEEP_OPEN = List\.of\("nexusnxs", "claude", "supremo", SERVER_CONSOLE\)/);
  assert.match(apps, /closable\.removeAll\(KEEP_OPEN\)/);
  assert.match(apps, /if \(!button\.isSelected\(\)\)/);
});

test('NexusNXS Control non usa header navbar o footer persistenti', () => {
  const activity = controlSources();
  const shell = controlFile('ConsoleShell.java');
  assert.doesNotMatch(shell, /statePill|LinearLayout top|root\.addView\(top\)/);
  assert.doesNotMatch(activity, /Ogni azione richiede la tua conferma\./);
  assert.doesNotMatch(activity, /TextView state(?:Dot)?;/);
  assert.doesNotMatch(activity, /visibleState|setState\("/, 'nessuna parola di stato: solo il dock segue la schermata');
  assert.match(activity, /content\.setGravity\(wide \? Gravity\.CENTER : Gravity\.TOP\)/);
});

test('Console integra i segnali di sicurezza nei dettagli senza una pagina duplicata', () => {
  const activity = controlSources();
  const manifest = read('android/NexusConsole/app/src/main/AndroidManifest.xml');
  assert.match(activity, /if \(!session\.signedIn\(\)\) \{\s*connecting\.advance\(Opening\.LINKED\);\s*session\.bootstrapConsole\(\);\s*\} else restoreAuthenticatedScreen\(\);/);
  assert.match(activity, /if \(host\.isForeground\(\)\) host\.onSignedIn\(\)/);
  assert.match(activity, /void onSignedIn\(\) \{\s*restoreAuthenticatedScreen\(\);[\s\S]{0,160}main\.postDelayed\(securityRefresh, 1_000\);\s*\}/);
  // «Scollega» resta tale: niente ri-associazione automatica finché l'utente non tocca «Collega di nuovo».
  assert.match(activity, /if \(userDisconnected\(\)\) \{ if \(host\.isForeground\(\)\) host\.onUserDisconnected\(\); return; \}/);
  assert.match(activity, /void reconnectByUser\(\)/);
  assert.match(activity, /lastSecuritySummary/);
  assert.doesNotMatch(activity, /Centro sicurezza|loadSecurityCenter|SCREEN_SECURITY/);
  assert.match(activity, /appendSecurityOverview\(guard\.card\(\), security\.get\(\)\)/);
  assert.match(activity, /infoRow\("Protezione"/);
  assert.match(activity, /infoRow\("Avvisi 24 ore"/);
  assert.match(activity, /infoRow\("Ultimo evento"/);
  assert.match(activity, /updateSecurityOverview\(summary\)/, 'il refresh deve aggiornare il pannello tecnico senza ricostruire la dashboard');
  assert.match(activity, /private void returnToDashboard\(\)[\s\S]*lastDashboardSnapshot[\s\S]*renderDashboard\(lastDashboardSnapshot\)/, 'Indietro deve ripristinare subito la dashboard in cache');
  assert.match(activity, /symbolPaths\.get\(key\)/, 'i vettori operativi devono essere riusati senza parsing ad ogni aggiornamento');
  assert.doesNotMatch(activity, /density \* \.96f/, 'la densità non deve essere applicata due volte al tratto');
  assert.match(manifest, /android:enableOnBackInvokedCallback="true"/);
  assert.match(activity, /reverseContentTransition = true/);
  assert.match(activity, /content\.setTranslationX\(still \? 0f : reverse \? -dp\(NexusMotion\.CONTENT_TRAVEL_DP\) : dp\(NexusMotion\.CONTENT_TRAVEL_DP\)\)/);
  assert.doesNotMatch(activity, /MaterializationView/, 'nessun velo di particelle davanti ai contenuti');
  assert.match(activity, /abstract class NexusCanvasView extends View/);
  assert.match(activity, /new GateStage\.Action\("cancel", "Annulla"[^;]*host::cancelPowerConfirmation\)\)/, 'Annulla deve usare lo stesso ritorno immediato del Back Android');
  assert.match(activity, /getOnBackPressedDispatcher\(\)\.onBackPressed\(\)/, 'il ritorno alla Home deve restare gestito da Android');
  assert.match(activity, /handleOnBackCancelled\(\)/, 'annullare il gesto deve ripristinare il contenuto');
  assert.match(activity, /boolean enter = enterNextContent;/, 'la dissolvenza d\'ingresso deve valere per ogni cambio superficie');
});


test('NexusNXS Control espone diagnostica e alimentazione senza shell remota; il microfono è solo di Nexus', () => {
  const activity = controlSources();
  const secureStore = controlFile('SecureTokenStore.java');
  assert.match(activity, /authenticateThen\(\(\) -> executePower/);
  // La conferma si vede subito, ma senza il piano firmato del server il suo pulsante è spento e non esegue nulla.
  const confirmations = controlFile('PowerConfirmations.java');
  assert.match(confirmations, /boolean ready = !ticket\.isEmpty\(\) && !sending;/);
  assert.match(confirmations, /new GateStage\.Action\("confirm"[^;]*true, ready,/);
  assert.equal((confirmations.match(/String approved = ticket;\s*if \(approved\.isEmpty\(\)\) return;\s*authenticator\.authenticateThen/g) || []).length, 2);
  assert.match(confirmations, /if \(asking != ask\) return;/, 'il piano di una domanda precedente non abilita quella a schermo');
  assert.match(activity, /\/api\/system\/power\/plan/);
  assert.match(activity, /\/api\/system\/power\/execute/);
  const ears = controlFile('AssistantEars.java');
  assert.doesNotMatch(activity.replace(ears, ''), /executeRemoteAction|new AudioRecord|\/api\/voice\/transcribe|RecognizerIntent|ACTION_RECOGNIZE_SPEECH/);
  assert.match(ears, /finally \{\s*if \(microphone != null\)[\s\S]*microphone\.release\(\)/, 'il microfono si chiude sempre');
  assert.doesNotMatch(ears, /FileOutputStream|File\(|SharedPreferences|emulat|new byte\[4000\]/, 'la voce non si salva');
  assert.match(ears, /AcousticEchoCanceler[\s\S]*heard\.onCutIn\(\)/, 'gli si può parlare sopra');
  assert.match(controlFile('AssistantTalk.java'), /room\.present\(\) && room\.canListen\(\)\) ears\.overhear/, 'mentre parla ascolta solo a schermo e col permesso già dato');
  assert.match(ears, /heard\.onPause\(sofar, now\)/, 'si trascrive già nella pausa');
  assert.match(controlFile('AssistantLink.java'), /\.put\("flow", true\)|"flow", true/, 'la voce del PC si sente mentre nasce');
  const power = controlFile('PowerConfirmations.java');
  // Un tocco sceglie: basta il dispositivo sbloccato adesso, altrimenti si passa dallo sblocco. La firma serve sempre.
  assert.match(power, /openPublic\(String\[\] parts, Runnable settled\) \{\s+authenticator\.unlockedThen\(\(\) -> PublicAccess\.choose\(session, true, parts,/);
  assert.match(controlFile('DeviceAuthenticator.java'), /isDeviceSecure\(\) && !keyguard\.isDeviceLocked\(\)\) action\.run\(\); else authenticateThen\(action, onCancelled\);/);
  const access = controlFile('PublicAccess.java');
  assert.match(access, /requestWithProof\("service-plan"[\s\S]*requestWithProof\("service-execute"/);
  assert.match(access, /if \(goal != null && goal != open\) \{ carry\(session, goal, true, done, failed\); return; \}/, 'un tocco mentre il comando viaggia non si perde');
  assert.match(access, /static boolean shown\([^)]*\) \{ return known\(snapshot\) && \(waiting\(snapshot\) \? goal : measured\(snapshot\)\); \}/, 'se intanto sceglie un altro dispositivo la luce non si inverte');
  assert.match(power, /choosePublic\(\) \{ planPublic\([\s\S]{0,420}Aprire l’AI a tutti\?[\s\S]{0,900}ask\.confirm = \(\) -> withTicket\(/, 'aprire agli altri vuole domanda, sblocco e firma');
  assert.match(controlFile('PowerPanel.java'), /links\.link\(core, part\.box, true\)/);
  assert.doesNotMatch(controlFile('AllPower.java'), /public-open|PublicAccess/, '«Accendi tutto» non apre mai agli altri');
  assert.doesNotMatch(controlFile('AssistantScene.java'), /new ControlCoreView/, 'il nucleo di Nexus è uno solo');
  assert.match(activity, /Sistema|CPU|Core logici|GPU|Memoria video|RAM|Rete|Tempo di attività|Ultimo controllo/);
  assert.match(activity, /LIVE_REFRESH_MS = 750L/);
  assert.match(activity, /telemetryInFlight/);
  assert.match(activity, /bootstrapInFlight/);
  assert.match(activity, /dashboardLoadInFlight/);
  assert.match(activity, /sessionRotationInFlight/);
  assert.match(activity, /boolean rotateSessionIfDue\(Runnable completed\)/);
  assert.match(activity, /if \(session\.rotateSessionIfDue\(this::resumeForegroundRefreshes\)\) return;/);
  assert.match(activity, /final String requestToken = authenticated \? token : "";/, 'ogni richiesta deve conservare il token realmente inviato');
  assert.match(activity, /if \(!requestToken\.equals\(token\)\) return;/, 'un 401 tardivo non deve cancellare il token ottenuto da una rotazione successiva');
  assert.match(activity, /sessionRotationInFlight && !"\/api\/session\/rotate"\.equals\(path\)/, 'le risposte della vecchia sessione devono attendere la rotazione in corso');
  assert.match(activity, /private void handleTelemetryFailure\(\)/);
  assert.doesNotMatch(activity, /if \(!silentFailure\) showOffline\(null\);[\s\S]{0,260}telemetryInFlight = false/);
  assert.match(activity, /telemetryFailures >= 2[^\n]*\n\s*dim\(\);/, 'dati in ritardo: la pagina si abbassa di luce, senza scritte');
  assert.match(activity, /private void dim\(\) \{\s*dimmed = true;\s*refreshDock\(true\);/, 'e i comandi del PC aspettano');
  assert.match(activity, /panel\.addView\(power\.build\(snapshot\), ui\.wrapBlock\(\)\)/, 'la scheda servizi deve adattarsi a sessioni e font grandi senza tagliare righe');
  assert.doesNotMatch(activity, /content\.addView\(services, block\(dp\(178\)\)\)/, 'la scheda servizi non deve avere un altezza rigida');
  assert.match(activity, /serviceMetric\(metrics, "Sessioni"/);
  assert.match(activity, /serviceMetric\(metrics, "Connessi"/);
  assert.match(activity, /AiPower\.state\(snapshot\) != AiPower\.PAUSED;\s*usage\.present\(on\)/, 'a motore spento niente zeri');
  assert.match(activity, /"Preparazione", s -> measured\(s, "prepareP95Ms", true\)/);
  assert.match(activity, /"Prima parola", s -> measured\(s, "firstTokenP95Ms", true\)/);
  assert.match(activity, /"Risposta completa", s -> measured\(s, "inferenceP95Ms", true\)/);
  assert.match(activity, /"Verifica", s -> measured\(s, "verifyP95Ms", true\)/);
  assert.match(activity, /value\.contentEquals/, 'la telemetria non deve forzare un nuovo layout quando il valore non cambia');
  assert.doesNotMatch(activity, /infoRow\("Sessioni attive"/, 'le sessioni devono avere uno spazio proprio e non collidere con le righe descrittive');
  assert.match(activity, /onResume/);
  assert.match(activity, /extends androidx\.activity\.ComponentActivity/);
  assert.match(activity, /getOnBackPressedDispatcher\(\)\.addCallback/);
  assert.match(activity, /handleOnBackPressed\(\)/);
  assert.match(activity, /currentScreen == SCREEN_POWER/);
  assert.match(activity, /if \(host\.screen\(\) != SCREEN_POWER\) return;/, 'una risposta tardiva non deve riaprire la conferma dopo Indietro');
  assert.match(activity, /whenVisible\(\(\) -> \{\s+if \(host\.screen\(\) != SCREEN_POWER\) return;/, 'una conferma completata non deve riaprire la schermata dopo Indietro o in background');
  assert.doesNotMatch(activity, /SCREEN_SECURITY/);
  assert.match(activity, /contentSwapGeneration/);
  assert.match(activity, /content\.animate\(\)\.cancel\(\)/);
  assert.match(activity, /content\.postOnAnimation\(/, 'la transizione deve iniziare sul frame Android successivo');
  assert.match(activity, /content\.setTranslationX\(still \? 0f : reverse \? -dp\(NexusMotion\.CONTENT_TRAVEL_DP\) : dp\(NexusMotion\.CONTENT_TRAVEL_DP\)\)/, 'la Console deve mostrare avanzamento e ritorno con direzione distinta');
  assert.doesNotMatch(activity, /content\.setAlpha\(0f\)/, 'un refresh sovrapposto non deve lasciare tutta la console trasparente');
  assert.match(activity, /ValueAnimator\.areAnimatorsEnabled\(\)/);
  assert.doesNotMatch(activity, /new LayoutTransition\(\)/, 'nessuna animazione automatica dei cambi di layout');
  assert.match(activity, /NEXUS_LAN_URL/);
  const consoleBuild = gradleFor('app');
  assert.match(consoleBuild, /NEXUS_CONSOLE_FALLBACK_URL/);
  assert.doesNotMatch(consoleBuild, /providers\.gradleProperty\("NEXUS_FALLBACK_URL"\)/, 'la Console non deve ereditare il Funnel pubblico del client AI');
  assert.match(activity, /secureTokenStore\.read\(\)/);
  assert.doesNotMatch(activity, /WorkManager|enqueueUniquePeriodicWork/);
  assert.match(activity, /telemetryFailures >= 2/);
  assert.match(activity, /NET_CAPABILITY_INTERNET/);
  assert.match(secureStore, /AndroidKeyStore/);
  assert.match(secureStore, /AES\/GCM\/NoPadding/);
  assert.match(secureStore, /remove\("token"\)/);
  assert.equal(fs.existsSync(path.join(root, 'android', 'NexusConsole', 'app', 'src', 'main', 'java', 'local', 'nexus', 'console', 'ConnectionHealthWorker.java')), false);
  assert.doesNotMatch(activity, /\/api\/system\/processes|ProcessBuilder|Runtime\.getRuntime\(\)\.exec/);
  // Centro di comando: nessun campo di testo libero e nessuna generazione di immagini.
  const allSources = controlSources();
  // L'unico campo di testo è la ricerca nella raccolta: filtra sul telefono e non invia nulla.
  const searchField = controlFile('ui/SearchField.java');
  assert.ok(allSources.includes(searchField));
  assert.doesNotMatch(allSources.replace(searchField, ''), /EditText/);
  assert.doesNotMatch(searchField, /request\(|\/api\//);
  // La tastiera che scende non chiude la ricerca: lo fanno solo la croce e un Indietro a tastiera chiusa.
  assert.doesNotMatch(searchField, /post\(this::close\)/);
  assert.match(controlFile('NativeMainActivity.java'), /apps\.searching\(\)\) \{ apps\.leanSearch\(progress\); return; \}/);
  // Se tra barra e tastiera non c'è posto, è la barra a uscire: il campo in cui si scrive resta in vista.
  assert.match(controlFile('ConsoleShell.java'), /stepAside\(ime && root\.getHeight\(\) - bottomInset - navigation\.getHeight\(\) < dp\(WRITING_ROOM_DP\)\)/);
  assert.match(controlFile('ConsoleShell.java'), /ACTION_UP && along <= slop && across <= slop\) dismissKeyboard\(\)/);
  assert.doesNotMatch(allSources, /ImagesSection|\/api\/images\/|requestImage|ACTION_SEND\b/);
  assert.equal(fs.existsSync(path.join(controlDir, 'ImagesSection.java')), false);
});

test('NexusNXS Control offre controlli applicativi e server espliciti e sicuri', () => {
  const activity = controlSources();
  const consoleBuild = gradleFor('app');
  const sharedMotion = read('android/shared-motion/src/main/java/local/nexus/motion/NexusMotion.java');
  // Lo stato del server si aggiorna da solo: nessun pulsante di verifica manuale.
  assert.doesNotMatch(activity, /Verifica server/);
  assert.match(activity, /Arresta server/);
  assert.match(activity, /\/api\/system\/service/);
  assert.match(activity, /controlDesktopApp\("open-full-app"/);
  assert.match(activity, /controlDesktopApp\("close-full-app"/);
  assert.match(activity, /controlDesktopApp\("open-claude"/);
  assert.match(activity, /controlDesktopApp\("close-claude"/);
  assert.match(activity, /fill\(closedGrid, lastClosed, applications, animate\)/);
  assert.match(activity, /screenWidthDp < 360/);
  assert.match(activity, /fontScale >= 1\.25f/);
  assert.doesNotMatch(activity, /Mostra pannello completo|Vista essenziale|overviewMode/);
  assert.match(activity, /onConfigurationChanged/);
  assert.match(activity, /"open-application"/);
  assert.match(activity, /"close-application"/);
  // Un'app aperta ha due comandi separati: un tocco distratto sulla riga non la chiude.
  assert.match(activity, /"app-show:" \+ id[\s\S]*"Porta " \+ look\.label \+ " in primo piano sul PC"/);
  assert.match(activity, /"app-close:" \+ id[\s\S]*"Chiudi " \+ look\.label \+ " sul PC"/);
  assert.match(activity, /new LinearLayout\.LayoutParams\(ui\.dp\(48\), ui\.dp\(48\)\)/);
  assert.match(activity, /void quickCloseForeground\(\)/);
  assert.match(activity, /foregroundApplicationId/);
  assert.match(activity, /foregroundApplicationLabel/);
  assert.match(activity, /Il programma in primo piano non si può chiudere da qui\./);
  assert.match(activity, /Apertura…/);
  assert.match(activity, /Chiusura…/);
  assert.match(activity, /tile\.isEnabled\(\) \? \([^)]*", tocca per aprire"\) : ""/);
  assert.doesNotMatch(activity, /Aperta · tocca per chiudere|Chiusa · tocca per aprire/);
  assert.match(activity, /class NexusGlyphDrawable extends Drawable/);
  assert.match(activity, /class ControlCoreView extends NexusCanvasView/);
  assert.match(activity, /applicationId/);
  assert.match(activity, /app-tile:/);
  assert.match(activity, /configureMotionProfile\(\)/);
  assert.match(activity, /isLowRamDevice\(\)/);
  assert.match(activity, /isPowerSaveMode\(\)/);
  assert.match(activity, /getRefreshRate\(\)/);
  assert.match(activity, /\/api\/system\/service\/plan/);
  assert.match(activity, /\/api\/system\/service\/execute/);
  assert.match(activity, /withTicket\(this::executeServerStop\)/);
  assert.match(activity, /Claude è già aperto/);
  assert.match(activity, /requestCommandWithProof\("presence-plan"/);
  assert.match(activity, /requestWithProof\(purpose, path, body, done, true/);
  assert.match(activity, /verifyDesktopCommandOutcome/);
  assert.match(activity, /: la finestra non è ancora comparsa sul PC\. Attendi qualche secondo\./);
  assert.match(activity, /: il PC non ha risposto\. Controlla se il comando è riuscito\./);
  assert.match(activity, /"supremo", "Supremo"/);
  assert.match(fs.readFileSync(path.join(__dirname, '../android/shared-motion/src/main/java/local/nexus/motion/NexusSymbolPaths.java'), 'utf8'), /case "supremo": return "M/);
  assert.match(activity, /Configura UAC sul PC/);
  assert.match(activity, /, UAC limitato/);
  assert.doesNotMatch(activity, /"settings", "Impostazioni", "settings"/);
  assert.match(activity, /import local\.nexus\.motion\.NexusMotion/);
  assert.match(activity, /new PathInterpolator\(NexusMotion\.EMPHASIZED_X1/);
  assert.match(activity, /content\.setAlpha\(settling \|\| landing \? 0f : enter \? \.2f : 1f\)/, 'cambiando superficie la pagina è subito piena');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'android/shared-console/src/main/java/local/nexus/console/ui/BackScene.java'), 'utf8'), /\.setAlpha\([^)]*(?:glimpse|near)/, 'tra una sezione e l\'altra nessuna trasparenza');
  assert.match(consoleBuild, /shared-motion\/src\/main\/java/);
  assert.match(sharedMotion, /public static final int ENTER = 300/);
  assert.match(sharedMotion, /public static final int CONTENT_SWAP = 330/);
  assert.match(sharedMotion, /profileScale\(boolean lowRam, boolean powerSave\)/, 'uno schermo veloce non deve accorciare le animazioni');
  const { motion } = require('../config/nexus-design-tokens.json');
  assert.equal(Number(sharedMotion.match(/SPRING_DAMPING = ([\d.]+)/)[1]), motion.springDamping, 'la stessa molla su telefono, orologio, web e desktop');
  assert.equal(Number(sharedMotion.match(/SPRING_SPEED = ([\d.]+)/)[1]), motion.springSpeed);
  assert.doesNotMatch(activity, /motion(?:Duration|\.duration)\([0-9]/, 'le durate della Console non devono tornare a essere valori sparsi');
  assert.match(activity, /NexusSymbolPaths\.path\(name\)/, 'le icone devono provenire dal catalogo vettoriale condiviso');
  assert.match(activity, /NXS-CORE-01/);
  assert.doesNotMatch(activity, /corePulseSummary|core-pulse-detail/, 'il riepilogo ripeteva ciò che le schede mostrano già');
  assert.match(activity, /Executors\.newSingleThreadExecutor\(\)/);
  assert.match(activity, /\/api\/system\/telemetry\/stream/);
  assert.match(activity, /stopLiveTelemetry\(\)/);
  assert.match(activity, /if \(!live\.isActive\(\)\) main\.postDelayed\(refresh, LIVE_REFRESH_MS\)/);
  // Più app insieme: ogni comando blocca solo la sua app, con un tetto di comandi paralleli e al minuto.
  const apps = controlFile('DesktopApps.java');
  assert.doesNotMatch(apps, /launchCommandInFlight/);
  assert.match(apps, /tile\.setEnabled\(!pending && !desktopUnavailable\)/);
  assert.match(apps, /while \(running < PARALLEL && !waiting\.isEmpty\(\)\)/);
  const perMinute = Number(apps.match(/PER_MINUTE = (\d+);/)[1]);
  const planLimit = Number(read('src/remote/remote-session-gateway.js').match(/id: 'presence-plan'[^}]*limit: (\d+)/)[1]);
  assert.ok(perMinute < planLimit, 'Control resta sotto il limite del server');
  // Nessuna verifica manuale: la telemetria live e il varco offline classificano da soli.
  assert.match(activity, /boolean lost = telemetryFailures >= 3 \|\|[^\n]*\n\s*if \(lost && currentScreen == SCREEN_DASHBOARD && foreground\)/);
  assert.match(activity, /\/api\/presence\/status/);
  assert.match(activity, /applyDesktopControlState/);
  // Control è tutta in italiano: ore a 24 h e mesi in italiano anche con il telefono in un'altra lingua.
  assert.match(activity, /new java\.text\.SimpleDateFormat\("HH:mm", java\.util\.Locale\.ITALIAN\)/, 'gli orari sono in italiano a 24 ore');
  assert.doesNotMatch(activity, /getTimeFormat\(/, 'nessun orario nel formato della lingua del telefono');
  assert.match(activity, /Formats\.clock\(at\)/, 'la cronologia usa l\'ora italiana');
  const commandProof = controlFile('ConsoleSession.java')
    .split('void requestCommandWithProof')[1]?.split('void requestWithProof')[0] || '';
  assert.ok(commandProof.includes('requestWithProof('), 'il comando deve passare dalla prova hardware');
  assert.doesNotMatch(
    commandProof,
    /showOffline|onConnectionLost/,
    'un timeout di apertura non deve trasformarsi in una falsa disconnessione'
  );
  assert.doesNotMatch(activity, /ACTION_VIEW, Uri\.parse\("https:\/\/claude\.com"\)/);
  assert.doesNotMatch(activity, /Runtime\.getRuntime\(\)\.exec|\/bin\/sh|cmd\.exe/);
});

test('Control respira come il nucleo web/desktop, a tempo e non a frame', () => {
  const activity = controlSources();
  const breath = read('android/shared-motion/src/main/java/local/nexus/motion/NexusCoreBreath.java');
  const motion = read('android/shared-motion/src/main/java/local/nexus/motion/NexusMotion.java');
  const web = read('web/src/nexus-core.ts');
  const period = web.match(/CORE_BREATH_PERIOD = ([\d.]+)/)[1];
  const rate = web.match(/CORE_BREATH_RATE = ([\d.]+)/)[1];
  assert.match(breath, new RegExp(`PERIOD = ${period}f`), 'stesso periodo del respiro web');
  assert.match(breath, new RegExp(`RATE = ${rate.replace(/^0/, '')}f`), 'stessa velocità del respiro web');
  for (const constant of ['.34f) / .22f', '.66f) / .3f', '.44f * s * (.6f + .4f * seed)', '.58f * s * (.55f + .45f * seed)', '.1f * breath(seconds, -.03f)']) {
    assert.ok(breath.includes(constant), `costante del respiro allineata: ${constant}`);
  }
  const core = controlFile('ui', 'ControlCoreView.java');
  assert.match(core, /lived \+= dt \* tempo;/, 'il nucleo deve muoversi col tempo reale');
  const stars = controlFile('ui', 'StarBody.java');
  assert.match(stars, /NexusCoreBreath\.breath\(seconds, seed \* \.16f/, 'ogni stella ha il suo sfasamento');
  assert.match(core, /NexusCoreBreath\.zoom\(seconds\)/, 'fioritura e collasso con zoom');
  assert.doesNotMatch(core, /phase = \(phase \+/, 'nessun avanzamento a passo fisso per frame (scatti a 120 Hz)');
  assert.match(activity, /void waveChildren\(ViewGroup parent/);
  assert.match(activity, /NexusMotion\.waveDelay\(index, step\)/);
  assert.match(activity, /animateSectionEntry\(panel, direction\)/);
  assert.doesNotMatch(controlFile('DesktopApps.java'), /transition\.Fade/, 'un comando su un\'app non fa lampeggiare tutto l\'elenco');
  const back = controlFile('ui/BackScene.java');
  assert.match(back, /sky\.draw\(canvas\)/, 'la lastra ha per fondo il cielo vero: con una tinta sua lo sfondo lampeggiava a fine passaggio');
  assert.doesNotMatch(back, /drawPaint|PLATE/, 'nessun fondo pieno sopra il cielo');
  assert.match(activity, /sky\.onShift\(/, 'un solo cielo: il vetro delle barre lo segue passo per passo');
  assert.match(activity, /shell\.easeBars\(\);/, 'cambiando sezione le barre non saltano di tinta');
  assert.match(back, /recordedAt != scroll\.getDrawingTime\(\)/, 'le pagine del gesto Indietro restano vive: una copia sola perdeva le schede aggiornate dal PC');
  assert.doesNotMatch(back, /Bitmap|saveLayer\(/, 'nessuna immagine per il passaggio tra sezioni');
  assert.match(activity, /if \(imeVisible && !fromEdge\) \{\s+float across/, 'il gesto Indietro non deve chiudere la tastiera al primo contatto');
  assert.doesNotMatch(activity, /AutomationsPanel|\/api\/automations/, 'le attività programmate sono state tolte');
  assert.match(activity, /if \(!moving \|\| index >= count\)/, 'con animazioni ridotte nessun blocco resta nascosto');
  assert.match(motion, /public static long waveDelay\(int index, long stepMs\)/);
});

test('Control riduce il budget grafico con isteresi sui frame reali', () => {
  const privateMonitor = controlFile('FrameBudgetMonitor.java');
  const privateActivity = controlSources();
  for (const monitor of [privateMonitor]) {
    assert.match(monitor, /OnFrameMetricsAvailableListener/, 'conta il lavoro, non la cadenza dello schermo');
    assert.doesNotMatch(monitor, /Choreographer/);
    assert.match(monitor, /smoothedSlowRatio >= \.12f/);
    assert.match(monitor, /smoothedSlowRatio <= \.05f/);
    assert.match(monitor, /healthyWindows >= 3/);
    assert.match(monitor, /frameHealth\.constrained/);
  }
  assert.match(privateActivity, /new FrameBudgetMonitor/);
  assert.match(controlFile('DesktopApps.java'), /seen && ui\.motion\(\)\.enabled\(\);/, 'aprire e chiudere un’app si vede sempre, anche in risparmio');
  assert.match(privateActivity, /frameBudgetMonitor\.start\(\)/);
  assert.match(privateActivity, /frameBudgetMonitor\.stop\(\)/);
  assert.doesNotMatch(privateActivity, /setLayerType\(View\.LAYER_TYPE_SOFTWARE/);
  const coreDraw = controlFile('ui', 'ControlCoreView.java');
  assert.doesNotMatch(coreDraw, /onDraw\([\s\S]*new float\[/);
  assert.match(privateActivity, /NotificationChannel\(NOTIFICATION_CHANNEL, "Avvisi operativi"/);
  assert.match(privateActivity, /deleteNotificationChannel\("nexus_console"\)/);
  assert.match(privateActivity, /setVisibility\(Notification\.VISIBILITY_PRIVATE\)/);
  assert.match(privateActivity, /PendingIntent\.FLAG_UPDATE_CURRENT \| PendingIntent\.FLAG_IMMUTABLE/);
  assert.match(privateActivity, /notify\(notificationId, value\)/);
  assert.doesNotMatch(privateActivity, /notify\(\(int\) \(System\.currentTimeMillis\(\) & 0xfffffff\)/);
});

test('Control 1.27: vetro, respiro e tessere non sprecano GPU e restano accessibili', () => {
  const backdrop = controlFile('ControlBackdropView.java');
  // La banda sfocata registra solo la fascia sotto le barre, non l'intera pagina.
  assert.match(backdrop, /recording\.clipRect\(0, start, width, end\);/);
  // Sotto il titolo il fondale copre il testo nitido; maschera e fondale stanno nel
  // nodo gia sfocato, senza saveLayer per banda (4-6% di frame persi su Panoramica).
  assert.match(backdrop, /base\.draw\(recording\);\s*\n\s*\}\s*\n\s*source\.drawPage\(recording\);\s*\n\s*recording\.drawRect\(0, start, width, end, mask\);/);
  assert.doesNotMatch(backdrop, /saveLayer\(/);
  // Una sfocatura sola: telefono e orologio usano la stessa.
  for (const file of ['android/NexusConsole/app/src/main/java/local/nexus/console/ControlBackdropView.java', 'android/NexusConsole/wear/src/main/java/local/nexus/console/WatchLens.java']) assert.match(read(file), /GlassEdge\.blur\(/, file);
  // In basso si dissolve già il dock: una seconda sfocatura lì sotto si vedeva doppia.
  assert.match(controlFile('ConsoleShell.java'), /backdrop\.setBands\([^;]+, 0\);/);
  assert.match(controlFile('SystemSection.java'), /topic\(board, "Sicurezza"/);
  const motion = controlFile('ui', 'Motion.java');
  assert.match(motion, /setRequestedFrameRate\(BREATH_FRAME_RATE\)/);
  assert.match(motion, /if \(now - lastApplied\[0\] < BREATH_FRAME_MS\) return;/);
  const ui = controlFile('ui', 'NexusUi.java');
  assert.match(ui, /addState\(new int\[\] \{ android\.R\.attr\.state_focused \}, focused\)/);
  const apps = controlFile('DesktopApps.java');
  const dashboard = controlFile('DashboardScreen.java');
  // Tessere e schede ridisegnate non perdono lo stato di focus.
  assert.match(controlFile('AppRow.java'), /button\.setBackground\(ui\.pressable\(/);
  assert.match(apps, /if \(next\.equals\(layoutSignature\)\)/, 'la sezione App si ridisegna solo quando cambia qualcosa');
  assert.match(controlFile('TabStrip.java'), /state_focused \}, ring\)[\s\S]*tab\.setBackground\(new RippleDrawable\(/, 'le schede mostrano tocco e focus');
  assert.doesNotMatch(ui, /public Drawable ripple\(/);
  const gate = controlFile('OfflineGate.java');
  // Nessun pulsante "Riaccendi" morto senza punto di ripristino; la guardia resta.
  assert.match(gate, /boolean revives = server && gateRescueAvailable && gateKind == SERVER_OFFLINE && !rescueStartInFlight;/);
  assert.match(gate, /if \(rescueStartInFlight \|\| !gateRescueAvailable \|\| gateKind != SERVER_OFFLINE\) return;/);
  assert.match(gate, /authenticator\.authenticateThen\(/);
});

test('Control 1.42: riquadro Server nelle impostazioni rapide, sola lettura e senza rete', () => {
  const manifest = read('android/NexusConsole/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:name="\.ControlTile"[\s\S]*?android:permission="android\.permission\.BIND_QUICK_SETTINGS_TILE"[\s\S]*?android\.service\.quicksettings\.action\.QS_TILE/);
  const tile = controlFile('ControlTile.java');
  // Stesso stato del widget, nessuna rete propria e nessuna azione sul server.
  assert.match(tile, /getSharedPreferences\(ControlWidget\.PREFS, MODE_PRIVATE\)/);
  assert.doesNotMatch(tile, /ConsoleSession|HttpURLConnection|request\(|restart|shutdown|power/i);
  // Telefono bloccato: prima lo sblocco, poi l'app.
  assert.match(tile, /if \(isLocked\(\)\) unlockAndRun\(this::open\);/);
  assert.match(tile, /PendingIntent\.FLAG_IMMUTABLE/);
  assert.match(tile, /setStateDescription\(/, 'TalkBack legge stato e ora del contatto');
});

test('Control 1.43: offline un solo orologio, il conto alla rovescia non si azzera da solo', () => {
  const activity = controlFile('NativeMainActivity.java');
  const gate = controlFile('OfflineGate.java');
  // Nessun secondo ciclo di riconnessione con backoff parallelo al varco.
  assert.doesNotMatch(activity, /scheduleReconnect|reconnectAttempt/);
  assert.doesNotMatch(controlFile('ConsoleSession.java'), /onServerReachable/);
  // Richiamato a varco già aperto, ridisegna soltanto: controlla solo all'ingresso o a conto scaduto.
  assert.match(gate, /if \(entering \|\| \(!gateProbeInFlight && SystemClock\.elapsedRealtime\(\) >= nextProbeAt\)\) probeGate\(\);\s*else updateOrbit\(\);/);
  // Ogni controllo del varco ritenta anche l'app, nello stesso istante mostrato.
  assert.match(gate, /gateProbeInFlight = true;[\s\S]{0,320}host\.reconnectNow\(\);/);
  // Si sincronizza da solo: nessun tasto per riprovare, e un controllo vecchio non decide più nulla.
  assert.doesNotMatch(gate, /"Riprova"/);
  assert.match(gate, /if \(mine != probe\) return;/);
  // L'accensione sentita dall'orologio mostra soltanto: nessun comando parte da ciò che si ascolta.
  assert.match(gate, /void rest\(\) \{\s*echo\.close\(\);/, 'con Control in secondo piano nessun ascolto resta acceso');
  assert.match(activity, /shell\.mark\(\)\.drop\(\);\s+gate\.rest\(\);/);
});

test('Control 1.43: giornata del server da vedere e ascoltare, senza contenuti né microfono', () => {
  const day = controlFile('ServerDay.java');
  // Ogni evento nuovo entra nel diario, anche se non diventa notifica; interruzioni dal widget.
  assert.match(controlFile('ConsoleNotifications.java'), /ServerDay\.record\(context, kind, event\.optLong\("createdAt", 0L\) - skew\);/);
  assert.match(controlFile('ControlWidget.java'), /ServerDay\.record\(context, ServerDay\.KIND_OFFLINE/);
  assert.match(controlFile('InboxSection.java'), /ServerDay\.attach\(ui\.slot\(panel\), ui\);/);
  // Solo tipo e ora, solo oggi, diario limitato.
  assert.match(day, /DateUtils\.isToday\(at\)/);
  assert.match(day, /while \(entries\.size\(\) > MAX_EVENTS\) entries\.remove\(0\);/);
  assert.doesNotMatch(day, /optString\("(text|title|content|message)"/);
  // Lettura: sintesi vocale in uscita, rilasciata a fine lettura e alla chiusura dell'app.
  assert.match(day, /new TextToSpeech\(/);
  assert.match(day, /current\.shutdown\(\);/);
  assert.match(controlFile('NativeMainActivity.java'), /ServerDay\.stopVoice\(\);/);
  const manifest = read('android/NexusConsole/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.intent\.action\.TTS_SERVICE/);
});

test('Nexus: un solo nucleo per telefono e orologio, solo voce, aperto solo in primo piano', () => {
  const stage = controlFile('AssistantStage.java'), scene = controlFile('AssistantScene.java');
  for (const side of ['app', 'wear']) {
    const activity = read(`android/NexusConsole/${side}/src/main/java/local/nexus/console/AssistantActivity.java`);
    assert.match(activity, /extends AssistantStage/);
    assert.ok(activity.split('\n').length < 50, 'le due app non hanno una copia propria');
    // Da fuori lo si può solo aprire: niente dati, niente servizi che ascoltano di nascosto.
    const entry = read(`android/NexusConsole/${side}/src/main/AndroidManifest.xml`).match(/<activity\s+android:name="\.AssistantActivity"[\s\S]*?<\/activity>/)[0];
    assert.doesNotMatch(entry, /<data\b|VOICE_COMMAND|foregroundServiceType/);
  }
  assert.match(stage, /void onPause\(\)[\s\S]{0,400}talk\.rest\(\)/);
  assert.match(stage, /private static String owed/, 'una domanda di spegnimento nasce solo dentro l’app');
  assert.doesNotMatch(stage, /get(?:String|Boolean)Extra\(/);
  assert.doesNotMatch(scene, /EditText/);
  assert.match(controlFile('AssistantHands.java'), /approve\(/);
});

test('Control 1.44: chiedi dalla notifica solo con testo e sblocco, scudo AI senza dettagli sensibili', () => {
  const ask = controlFile('ControlAsk.java');
  // Campo di testo nella notifica: rispondere richiede lo sblocco, niente risposte suggerite dal sistema.
  assert.match(ask, /addRemoteInput\(input\)/);
  assert.match(ask, /setAuthenticationRequired\(true\)/);
  assert.match(ask, /setAllowGeneratedReplies\(false\)/);
  // Contenuto privato sul blocco schermo, versione pubblica generica.
  assert.match(ask, /setVisibility\(Notification\.VISIBILITY_PRIVATE\)[\s\S]*setPublicVersion\(publicVersion\)/);
  // Intent esplicito verso il receiver interno; il job non è persistente e la domanda non va su disco.
  assert.match(ask, /new Intent\(context, AskReceiver\.class\)/);
  assert.match(ask, /setPersisted\(false\)/);
  assert.doesNotMatch(ask, /SharedPreferences|AudioRecord|RECORD_AUDIO|RecognizerIntent/);
  assert.match(ask, /"\/api\/console\/ask"/);
  assert.match(controlFile('NotificationWatchJob.java'), /params\.getJobId\(\) == ControlAsk\.JOB_ID/);
  // Scudo: stato, giorni, versione e conteggi; mai advisory, hash o percorsi.
  const shield = controlFile('AiShield.java');
  assert.doesNotMatch(shield, /GO-\d|sha256|advisory|executable/i);
  assert.match(controlFile('OverviewSection.java'), /shield\.render\(snapshot\)/);
});

test('Control 1.43.1: risorse in Servizi pronte subito, senza attendere il giro da 6 s', () => {
  const panel = controlFile('ResourcePanel.java');
  // Prima lettura anche a sezione nascosta; aprendo una sezione si legge subito.
  assert.match(panel, /if \(slot\.isShown\(\) \|\| last == null\) refresh\(\);/);
  assert.match(controlFile('NativeMainActivity.java'), /onSectionChanged\(\) \{[\s\S]*?resourcePanel\.resume\(\);/);
  // Modalità gioco e risparmio VRAM solo a motore acceso: niente comandi che non possono servire.
  assert.match(panel, /if \(!charted && aiOff\) return;[\s\S]*if \(aiOff\) return;[\s\S]*idleRelease\(card/);
  // Il server risponde con l'ultimo valore GPU mentre lo rinnova in background.
  assert.match(read('src/remote/resource-monitor.js'), /return age < this\.staleMs \? this\.cached\.value : this\.inflight;/);
});

test('Control 1.41: avvio animato, tappe reali del collegamento e varco vivo', () => {
  // Una finestra sola: quella d'avvio ha il colore dell'app, nessun segno e se ne va appena la scena è pronta.
  const splashTheme = read('android/NexusConsole/app/src/main/res/values-v31/styles.xml');
  assert.match(splashTheme, /windowSplashScreenBackground">@color\/nexus_background/);
  assert.match(splashTheme, /windowSplashScreenAnimatedIcon">@android:color\/transparent/);
  assert.doesNotMatch(splashTheme, /AnimationDuration/, 'nessuna attesa prima della scena');
  const activity = controlFile('NativeMainActivity.java');
  assert.match(activity, /setOnExitAnimationListener\([^)]*SplashScreenView::remove\)/);
  // Si parte sempre dal nucleo che si forma e si entra solo quando il PC ha risposto: mai su una pagina ricordata.
  const opening = read('android/shared-console/src/main/java/local/nexus/console/Opening.java'), watch = read('android/NexusConsole/wear/src/main/java/local/nexus/console/WatchActivity.java');
  assert.match(activity, /motion\.onRest\([^\n]*\n\s*showConnecting\(\);/);
  assert.doesNotMatch(activity + watch, /LastState|remembered/i, 'nessuna pagina prima di una risposta vera');
  assert.match(activity, /private void arrive\(JSONObject snapshot\) \{\s*long wait = dashboardVisible \? 0L : opening\.hold\(snapshot\);\s*if \(wait == 0L\) \{ showDashboard\(snapshot\); return; \}/);
  assert.equal((activity.match(/[^d] showDashboard\(/g) || []).length, 1, 'una porta sola');
  assert.match(watch, /long wait = online \? 0L : opening\.hold\(value\);\s*if \(wait > 0L\) \{ arrive\(value, wait\); return; \}\s*snapshot = value;/);
  // Dopo un'assenza lunga si verifica di nuovo; uno sblocco o la scelta di un file non sono un'assenza.
  for (const app of [activity, watch]) assert.match(app, /Opening\.stale\(away\)/);
  assert.match(activity, /onActivityResult\(requestCode, resultCode, data\);\s*\/\/[^\n]*\n\s*pausedAt = 0L;/);
  assert.match(opening, /static boolean stale\(long awayMs\) \{ return awayMs > STALE_MS; \}/);
  // Le tappe seguono eventi reali e la schermata non dichiara mai un errore da sola.
  const connecting = controlFile('ConnectingScreen.java');
  assert.match(activity, /connecting\.advance\(Opening\.PAIRED\)/);
  assert.doesNotMatch(connecting, /"(?:Cerco|Leggo|Abbino)/, 'le tappe le mostra l\'orbita, non una parola');
  assert.match(connecting, /if \(done <= current\) return;/, 'le tappe avanzano soltanto');
  // Collegamento, varco e «Scollegato» sono stati di una sola scena: si cambiano sul posto, senza nuove schermate.
  const stage = controlFile('GateStage.java');
  assert.match(stage, /title\.setAccessibilityLiveRegion\(View\.ACCESSIBILITY_LIVE_REGION_POLITE\)/);
  assert.match(stage, /boolean inPlace = onScreen\(\) && wide == builtWide;/);
  assert.match(connecting, /stage\.present\(OWNER, spec, entrance\)/);
  assert.match(controlFile('OfflineGate.java'), /shell\.stage\(\)\.present\(OWNER, spec, true\)/);
  assert.match(controlFile('PowerConfirmations.java'), /shell\.stage\(\)\.present\(DISCONNECTED, spec, true\)/);
  assert.doesNotMatch(controlFile('OfflineGate.java'), /swapContent/, 'il varco non ricostruisce lo schermo a ogni stato');
  // Un solo nucleo per tutti gli stati.
  assert.equal((stage.match(/new ControlCoreView\(/g) || []).length, 1);
  assert.match(stage, /if \(!animate \|\| !words && !middle\) \{/, 'parole e centro cambiano solo se cambiano davvero');
  assert.doesNotMatch(stage, /ValueAnimator/, 'nessuna misura a ogni fotogramma: si muove solo il compositor');
  const shownText = (connecting.match(/"[^"]*"/g) || []).join(' ');
  assert.doesNotMatch(shownText, /raggiungibile|offline|errore/i, 'solo il varco dichiara il PC irraggiungibile');
  // Varco: conto alla rovescia reale del prossimo controllo, fermo fuori schermo.
  const gate = controlFile('OfflineGate.java');
  assert.match(gate, /nextProbeAt = probeEndedAt \+ delayMs;\s*main\.postDelayed\(gateProbe, delayMs\);/);
  assert.match(gate, /if \(answered \|\| !gateOnScreen\(\)\) return;/);
  // Solo segni: nessuna parola a schermo, tutte ai lettori di schermo; da fuori casa «spento» richiede la strada privata aperta.
  assert.doesNotMatch(gate, /spec\.(?:title|detail|single|actions)\b/);
  for (const sign of ['power', 'pc-off', 'away', 'no-network', 'vpn', 'restart', 'server-off']) assert.ok(gate.includes(`"${sign}"`), sign);
  assert.match(gate, /road == PrivateRoad\.CLOSED \|\| road == PrivateRoad\.OPEN && silences >= SURE_SILENCES/);
  // Le sezioni nascoste si preparano a piccoli passi, dopo l'ingresso e a pagina ferma.
  assert.match(controlFile('DashboardScreen.java'), /if \(!moving\(\)\) \{\s*if \(!steps\.isEmpty\(\)\) steps\.removeFirst\(\)\.run\(\);/);
});

test('Control 1.28: salute del runtime, accessibilità e nucleo allineato al core web', () => {
  const system = controlFile('SystemSection.java');
  // Salute e VRAM arrivano dalla telemetria privata e si aggiornano dal vivo.
  assert.match(system, /topic\(board, "Motore AI"/);
  // Una tessera chiusa non aggiorna la sua scheda: lavora solo ciò che si guarda.
  assert.match(system, /rows\.within\(topic::isOpen\)/);
  assert.match(system, /rows\.add\(health, "Salute", s -> runtimeHealth\(runtime\(s\)\)\)/);
  assert.match(system, /rows\.add\(health, "VRAM", s -> runtimeVram\(runtime\(s\)\)\)/);
  // L'avviso è testuale oltre che cromatico.
  assert.match(system, /text\.append\(" · attenzione:"\)/);
  assert.match(system, /day\.optInt\("blocked"\) > 0 \|\| day\.optInt\("recoveryFailed"\) > 0/);
  const ui = controlFile('ui', 'NexusUi.java');
  assert.match(ui, /button\.setMinHeight\(dp\(48\)\)/, 'bersagli tattili di almeno 48 dp');
  assert.match(ui, /row\.setScreenReaderFocusable\(true\)/, 'etichetta e valore letti insieme da TalkBack');
  const dashboard = controlFile('DashboardScreen.java');
  assert.match(dashboard, /tab\.setContentDescription\("Sezione " \+ key/);
  assert.match(dashboard, /tab\.setStateDescription\(selected \? "selezionata" : null\)/);
  // Pulsanti con altezza minima ma elastica: nessun taglio con il font al 200%.
  for (const file of ['OfflineGate.java', 'PowerConfirmations.java']) {
    assert.doesNotMatch(controlFile(file), /LayoutParams\([^)]*ui\.dp\((?:50|56|58)\)/, `${file}: nessuna altezza fissa sui pulsanti`);
  }
  assert.doesNotMatch(controlFile('OfflineGate.java'), /Color\.rgb\(92, 112, 114\)/, 'testo del varco sotto il contrasto AA');
  const core = controlFile('ui', 'ControlCoreView.java');
  const web = read('web/src/nexus-core.ts');
  for (const [state, value] of Object.entries({ IDLE: 0.15, LISTENING: 0.4, THINKING: 0.6, RESPONDING: 1, SPEAKING: 0.85, ERROR: 0.35 })) {
    assert.match(web, new RegExp(`${state.toLowerCase()}: ${value}`), `energia web ${state}`);
    assert.match(core, new RegExp(`ENERGY_${state} = ${String(value).replace(/^0/, '')}f`), `energia Control ${state}`);
  }
  const stars = controlFile('ui', 'StarBody.java');
  assert.match(stars, /seed \* \.16f \+ \.04f \+ \(1f - sy\) \* \.07f/, 'stesse fasi delle stelle del core web');
  for (const file of ['ControlCoreView.java', 'CosmosView.java', 'LoadEmblemView.java']) assert.match(controlFile('ui', file), /body\.draw\(sparks/, `${file}: il corpo è sempre lo stesso`);
  assert.doesNotMatch(controlFile('ui', 'CosmosView.java'), /drawArc|drawOrbit|ribbon/, 'attorno alla voce niente strisce di stato');
  assert.match(core, /float ramp = moving \? Math\.min\(1f, Math\.max\(0f, \(seconds - 1\.2f\) \/ 3f\)\) : 0f;/);
  assert.match(stars, /look\.limit - \.72f\) \/ \.28f/, 'dissolvenza radiale invece del taglio sul bordo');
  assert.match(core, /Math\.exp\(-2\.45f \* dt\)/, 'energia che converge col tempo reale');
});

test('Control: le scorciatoie dell\'icona aprono sezioni note; i comandi passano dallo sblocco', () => {
  const shortcuts = read('android/NexusConsole/app/src/main/res/xml/shortcuts.xml');
  const manifest = read('android/NexusConsole/app/src/main/AndroidManifest.xml');
  const notifications = read('android/NexusConsole/app/src/main/java/local/nexus/console/ConsoleNotifications.java');
  const activity = read('android/NexusConsole/app/src/main/java/local/nexus/console/NativeMainActivity.java');
  assert.match(manifest, /<meta-data android:name="android.app.shortcuts" android:resource="@xml\/shortcuts" \/>/);
  const links = [...shortcuts.matchAll(/android:data="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(links, ['assistant', 'wake', 'ai-stop', 'apps'].map((name) => `nexusnxs-control://open/section/${name}`));
  assert.equal((shortcuts.match(/android:targetClass="local.nexus.console.NativeMainActivity"/g) || []).length, 4);
  for (const [key, section] of [['home', 'Panoramica'], ['system', 'Sistema'], ['apps', 'App'], ['services', 'Nucleo']]) {
    assert.match(notifications, new RegExp(`case "${key}": return "${section}";`));
  }
  // Il link viene consumato e diventa una richiesta interna: accendere e spegnere restano dietro lo sblocco.
  assert.match(activity, /if \(canStop\) \{ power\.planAi\("ai-stop"\); return; \}/);
  assert.match(controlFile('OfflineGate.java'), /if \(canWake\(\)\) wakePc\(\);/);
  assert.match(controlFile('OfflineGate.java'), /private void wakePc\(\) \{[\s\S]{0,120}authenticator\.authenticateThen/);
  assert.match(activity, /String shortcut = ConsoleNotifications.sectionForLink\(data\);\s*if \(!shortcut.isEmpty\(\)\) \{\s*intent.setData\(null\);\s*pendingSection = shortcut;\s*return;/);
  for (const icon of ['wake', 'ai_stop', 'apps']) {
    assert.match(read(`android/NexusConsole/app/src/main/res/drawable/ic_shortcut_${icon}.xml`), /Lucide .*ISC/);
  }
});

test('Control: tenere premuta un\'app serve solo a trascinarla, mai a metterla sulla Home del telefono', () => {
  const activity = controlFile('NativeMainActivity.java'), apps = controlFile('DesktopApps.java');
  assert.match(apps, /tile\.setOnLongClickListener\(view -> host\.lift\(cargo\(id\)\)\);/);
  assert.doesNotMatch(apps + activity + controlFile('ConsoleNotifications.java'), /requestPinShortcut|setDynamicShortcuts|SHORTCUT_APP/);
  assert.match(activity, /SHORTCUT_AI\.equals\(pendingSection\)\) \{[\s\S]{0,420}confirmThen\(power::startAi\);/);
  for (const tile of ['AiTile.java', 'AppsTile.java']) assert.doesNotMatch(controlFile(tile), /restart|shutdown|power\.|ConsoleSession|request\(/, tile);
});

test('Control: righe e tessere delle app restano le stesse viste, l\'icona cambia stato sul posto', () => {
  const apps = controlFile('DesktopApps.java'), row = controlFile('AppRow.java');
  assert.match(apps, /openViews\.computeIfAbsent\(id/);
  assert.match(apps, /Button known = tiles\.get\(id\);\s*if \(known != null\) \{ dress\(known, id, label\); return known; \}/);
  assert.match(row, /if \(plate != null && plate\.shows\(glyph, icon\)\) plate\.become\(state\);/);
  assert.doesNotMatch(apps, /closedGrid\.removeAllViews|openCard\.removeAllViews|collection\.removeAllViews/);
  // Il controllo degli aggiornamenti cambia parole e segno, non ricostruisce la sua scheda.
  const updater = controlFile('ControlUpdater.java');
  assert.equal((updater.match(/historySlot\.removeAllViews\(\)/g) || []).length, 1);
  assert.match(controlFile('ui', 'UpdateRadarView.java'), /if \(sign\.draw\([^;]*\)\) postInvalidateOnAnimation\(\);/, 'fermo non chiede fotogrammi');
});

test('Control: accensione del PC solo dalla sua stessa rete, varco in una schermata sola', () => {
  const wake = controlFile('WakeOnLan.java');
  assert.match(wake, /!gateway\.isEmpty\(\) && sameSubnet\(link, broadcast\) && sameGateway\(link, gateway\)/);
  assert.match(wake, /if \(!local\.home\) return ELSEWHERE;/);
  // Con la VPN attiva Android dà al tunnel gli stessi trasporti del Wi-Fi: non è mai la rete di casa.
  assert.match(wake, /caps\.hasTransport\(NetworkCapabilities\.TRANSPORT_VPN\)\) continue;/);
  assert.match(wake, /socket\.close\(\); \}\s*for \(LinkAddress entry : local\.link\.getLinkAddresses\(\)\)/, 'senza vincolo parte dall\'indirizzo di casa');
  assert.match(wake, /place\(context, \(\) -> \{ \}\) != SAME_LAN\) \{ main\.post\(\(\) -> done\.sent\(false\)\); return; \}/, 'ricontrollo all\'invio');
  // Un'altra rete con gli stessi indirizzi, lo stesso modello di router o un router muto non è casa: serve proprio il suo segno.
  assert.match(wake, /if \(sign\.isEmpty\(\)\) return ELSEWHERE;/);
  assert.match(wake, /if \(!found\.isEmpty\(\)\) return found\.equals\(sign\) \? SAME_LAN : ELSEWHERE;/);
  assert.match(wake, /verdict = found == CHECKING && !doubt \? ELSEWHERE : found;/, 'un router che continua a tacere non è casa');
  assert.equal((wake.match(/\? SAME_LAN/g) || []).length, 1, 'nessun altro modo di dirsi a casa');
  assert.doesNotMatch(wake + read('src/remote/wake-target.js'), /node:tls|getPeerCertificate|clientHello/, 'il certificato è uguale in molte case');
  // Una ridotta a icona torna davanti con un tocco solo, dalla riga o dal suo tasto; e lo scuotimento si ascolta solo a schermo.
  assert.match(controlFile('AppRow.java'), /if \(tucked\) \{ actions\.show\(id\); return; \}/);
  assert.match(controlFile('DesktopApps.java'), /look\.front = look\.open && !look\.tucked/);
  assert.match(controlFile('ShakeSense.java'), /onVisibilityAggregated\(boolean visible\)[\s\S]*listen\(visible\)/);
  // Un'app già sulla scrivania non si riapre: tenuta premuta e portata sul segno si riduce a icona, qui e al polso.
  assert.match(controlFile('DesktopApps.java'), /lowers \? \(\) -> tuck\(id\) : \(\) -> \{/);
  assert.match(controlFile('DesktopApps.java'), /tuckable && !desktopUnavailable && !"supremo"\.equals\(id\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'android/NexusConsole/wear/src/main/java/local/nexus/console/WatchApps.java'), 'utf8'), /if \(tucks\(id\)\) actions\.add\(new WatchList\.Row\("Riduci"\)/);
  // Un PC acceso ma occupato accetta la connessione: non si propone di accenderlo.
  assert.match(controlFile('OfflineGate.java'), /canWake\(\) \{[^}]*!HomeSign\.up\(\)/);
  assert.match(controlFile('HomeDusk.java'), /SAME_LAN && HomeSign\.up\(\)\) return;/);
  const gate = controlFile('OfflineGate.java');
  assert.match(gate, /place == WakeOnLan\.SAME_LAN;\s*\}/);
  assert.doesNotMatch(gate, /Wi-Fi di casa/);
  assert.match(gate, /if \(ready\) \{\s*spec\.holdAction = this::wakePc;/, 'si accende tenendo premuto l\'emblema');
  assert.doesNotMatch(gate, /Action\("wake"/, 'nessun pulsante per accendere');
  const hold = controlFile('ui', 'HoldGesture.java');
  assert.match(hold, /ACTION_LONG_CLICK && command != null\) \{ command\.run\(\); return true; \}/, 'azione per i lettori di schermo');
  assert.match(hold, /main\.postDelayed\(complete, HOLD_MS\)/, 'il tempo non dipende dalle animazioni');
  const stage = controlFile('GateStage.java');
  assert.match(stage, /shell\.scroll\.scrollTo\(0, 0\)/);
  assert.doesNotMatch(stage, /setMinimumHeight/, 'nessuna altezza forzata: era la causa dello scorrimento a vuoto');
});

test('Control 1.66: le pause sotto il minuto non sono problemi e non accendono la campanella', () => {
  const day = controlFile('ServerDay.java');
  assert.match(day, /BRIEF_MS = 60_000L/);
  assert.match(day, /entries\.removeIf\(ServerDay::brief\);[\s\S]*?summary\(entries\)/);
  assert.match(day, /brief\(facts\.get\(facts\.size\(\) - 1\)\)\) editor\.putInt\("unseen", Math\.max\(0,/);
});

test('la conferma di revoca scade: il timer parte prima che il pulsante venga ridisegnato', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../android/NexusConsole/app/src/main/java/local/nexus/console/SystemSection.java'), 'utf8');
  assert.match(source, /armedDeviceId = id;\s*(?:\/\/[^\n]*\s*)?v\.postDelayed\([^\n]*4_000\);\s*rerenderDevices\(\);/);
});

test('un dispositivo tolto dall’elenco esce dalla pagina prima del ridisegno: mai una ricorsione senza animazioni', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../android/NexusConsole/app/src/main/java/local/nexus/console/SystemSection.java'), 'utf8');
  assert.doesNotMatch(source, /Sweep\.out\(ui, gone, this::rerenderDevices\)/);
  assert.match(source, /Sweep\.out\(ui, gone, \(\) -> \{\s*for \(android\.view\.View row : gone\) container\.removeView\(row\);\s*rerenderDevices\(\);/);
});

test('il varco fissa sempre il controllo successivo, anche se il server attivo rifiuta il rientro', () => {
  const gate = controlFile('OfflineGate.java');
  const online = gate.slice(gate.indexOf('if ("online".equals(core)) {'), gate.indexOf('gateKind = "starting".equals(core)'));
  assert.ok(online.indexOf('scheduleProbe(') >= 0 && online.indexOf('scheduleProbe(') < online.indexOf('return;'), 'prima di uscire si programma il nuovo tentativo');
  assert.match(online, /Math\.min\(15_000L, 3_000L << Math\.min\(3, refusedEntries\+\+\)\)/, 'tentativi sempre più radi');
});

test('aprire una sezione da una scorciatoia non aggiorna la Panoramica prima che esista', () => {
  const update = controlFile('OverviewSection.java').split('void update(JSONObject snapshot) {')[1];
  assert.ok(update.indexOf('if (shield == null) return;') > -1 && update.indexOf('if (shield == null) return;') < update.indexOf('board.update(snapshot)'));
});

test('Control: Indietro ripercorre i passi veri e ogni arrivo è già al suo posto', () => {
  const dashboard = controlFile('DashboardScreen.java');
  assert.match(dashboard, /if \(!trail\.isEmpty\(\)\) trail\.pop\(\);/, 'un passo per volta');
  assert.match(dashboard, /private String previous\(\) \{ return trail\.isEmpty\(\) \? HOME : trail\.peek\(\); \}/);
  assert.match(dashboard, /putString\("navigation\.trail", String\.join\("\|", trail\)\)/, 'il percorso resta anche se Android chiude l\'app');
  assert.match(dashboard, /landOn\(anchor, positionOf\(name\)\)/);
  assert.match(dashboard, /shell\.beginBack\(dashboardPanels\.get\(dashboardSection\), dashboardPanels\.get\(previous\(\)\), positionOf\(previous\(\)\)/, 'l\'anteprima del gesto mostra la schermata vera, al suo punto');
  assert.match(controlFile('InstrumentBoard.java'), /openAt\([^;]*"Motore AI", "Nucleo"\)/, 'a motore spento si va dove si accende');
});

test('i livelli dal vivo si leggono solo mentre si guardano, su telefono e orologio', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'android', file), 'utf8');
  const levels = read('shared-console/src/main/java/local/nexus/console/LiveLevels.java');
  const mixer = read('NexusConsole/app/src/main/java/local/nexus/console/MixerPanel.java');
  const watch = read('NexusConsole/wear/src/main/java/local/nexus/console/WatchActivity.java');
  assert.match(levels, /if \(watcher\.wanted\(\)\) watcher\.onLevels\(levels\); else stop\(\);/);
  assert.match(mixer, /foreground\.active\(\) && inView\(\) && ui\.motion\(\)\.enabled\(\) && !ui\.motion\(\)\.resting\(\)/);
  assert.match(mixer, /void pause\(\) \{[^}]*levels\.stop\(\);/);
  assert.match(watch, /scene\.page\(\) == WatchPages\.AUDIO && \(scene\.showing\(mixer\) \|\| !tuned\.isEmpty\(\) && !tuned\.startsWith\(MixerChannels\.PROGRAM\)\)/);
  assert.match(watch, /live\.stop\(\);\s+levels\.stop\(\);\s+main\.removeCallbacks\(clock\);/);
});

test('il segno di Control è uno solo: icona, notifiche, quadrante e avvio', () => {
  const shared = 'android/shared-console/src/main/';
  const paths = (file) => [...read(file).matchAll(/pathData="([^"]+)"/g)].map(match => match[1]);
  const mark = paths(shared + 'res/drawable/ic_control_monochrome.xml');
  assert.deepEqual(paths('android/NexusConsole/wear/src/main/res/drawable/ic_face_off.xml'), mark, 'a luce bassa resta lo stesso segno');
  assert.equal(mark[0].split('M').length - 1, 3, 'i due bracci e il nucleo');
  assert.match(read(shared + 'res/drawable/ic_control_foreground.xml'), /generato da scripts\/generate-brand\.mjs/, 'stesso marchio di web, PC e sito');
  assert.match(read(shared + 'java/local/nexus/console/ui/ControlCoreView.java'), /ARCS = 3;[\s\S]*drawBody\(canvas, cx \+ radius \* QUARTER, cy - radius \* QUARTER/, 'avvio, attese e domande hanno la figura del segno');
});

test('Control è una cosa sola: il segno vola tra centro e intestazione e non lascia il posto a un\'altra figura', () => {
  const app = 'android/NexusConsole/app/src/main/java/local/nexus/console/', wear = 'android/NexusConsole/wear/src/main/java/local/nexus/console/';
  const shell = read(app + 'ConsoleShell.java'), activity = read(app + 'NativeMainActivity.java');
  assert.match(shell, /connected != null\) settleInHeader\(connected\)/, 'dall\'avvio il segno raggiunge il nome del PC');
  assert.match(shell, /onAnimationEnd\([^)]*\) \{ mark\.setAlpha\(1f\); area\.getOverlay\(\)\.remove\(core\)/, 'anche interrotto, il volo lascia l\'intestazione completa');
  assert.match(activity, /if \(dashboardVisible\) shell\.launchFromEmblem\(\);/, 'il PC spento nasce dall\'intestazione');
  assert.match(activity, /if \(dashboardVisible && !back\) shell\.launchFromEmblem\(\);/, 'al ritorno la pagina di prima non si rivede');
  assert.match(activity, /onConnectionLost\(\) \{ if \(dashboardShowing\(\)\) doubt\(\); else showOffline\(\); \}/, 'una richiesta caduta non basta per uscire');
  assert.match(read(app + 'OfflineGate.java'), /spec\.pc = server \? ControlCoreView\.PC_LIT : waking \|\|[^\n]*\? ControlCoreView\.PC_SOUGHT : ControlCoreView\.PC_DARK/);
  assert.match(read(wear + 'WatchScene.java'), /core\.setPc\(spec\.pc\)/, 'stessa figura al polso');
});
