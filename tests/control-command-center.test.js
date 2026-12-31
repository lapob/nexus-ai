const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { controlFile, phoneDir: base } = require('./support/android-sources');
const read = (name) => controlFile(name);

test('Panoramica offers its quick commands as symbols, each gated by phone unlock', () => {
  const overview = read('OverviewSection.java');
  const apps = read('DesktopApps.java');
  const activity = read('NativeMainActivity.java');
  for (const glyph of ['chat', 'terminal', 'close-app']) assert.match(overview, new RegExp(`quickKey\\("[^"]+", "${glyph}"`));
  assert.doesNotMatch(overview, /startAi|"ai-stop"/, 'the AI is switched from one place only');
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
  assert.match(notifications, /showHighLoad\(Context context\) \{\s+return canPost\(context\) && post\(context, NOTIFICATION_HIGH_LOAD, base\(/);
  assert.match(activity, /LINK_LOAD\.equals\(data\.toString\(\)\)[\s\S]{0,160}pendingSection = DashboardScreen\.SYSTEM/);
  assert.match(system, /optJSONObject\("loadAlert"\)[\s\S]{0,200}"Carico alto"/);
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

test('AI engine and PC link are two separate flows in Control', () => {
  const services = read('ServicesSection.java');
  const panel = read('PowerPanel.java');
  const power = read('PowerConfirmations.java');
  const controls = read('ServiceControls.java');
  for (const method of ['void planServerStop()', 'void planAi(String action)', 'void startAi()']) assert.ok(controls.includes(method), method);
  // Una sola scheda: il nucleo per tutto insieme e tre moduli che seguono lo stato misurato.
  assert.match(panel, /"Motore AI"[\s\S]*"Ricerca web"[\s\S]*"Immagini"/);
  assert.match(panel, /if \(overall == AllPower\.ALL_ON\) \{ controls\.planAll\("all-stop"\); return; \}\s+AllPower\.begin\(AllPower\.ALL_ON\);\s+controls\.planAll\("all-start"\);/, 'one core switches everything, off only after the confirmation');
  assert.match(panel, /research\.power\.read\(searchState\)[\s\S]*images\.power\.read\(imageState\)/, 'every part is seen starting');
  assert.match(panel, /if \(AiPower\.canStart\(state\)\) controls\.startAi\(\);\s+else if \(AiPower\.canStop\(state\)\) controls\.planAi\("ai-stop"\);/, 'switching off always asks for confirmation');
  assert.match(panel, /engineFold\.setOpen\(!moving && AiPower\.canRestart\(aiState\)/, 'restart and timed pause only while the engine is on');
  assert.match(panel, /controls\.planAi\("ai-restart"\)/);
  // Tenendo premuto il nucleo si accende una parte sola: mai uno spegnimento, che resta dietro la conferma.
  assert.match(panel, /part\.lamp == OFF && [^;]*part\.box\.isEnabled\(\)[^;]*\(part != ai \|\| PublicAccess\.viewing \|\| AiPower\.canStart\(/);
  assert.doesNotMatch(panel, /power:sound|MediaKeyView/, 'accendendo avvisa soltanto la vibrazione');
  for (const other of ['ResourcePanel.java', 'CarePanel.java', 'ServicesSection.java']) assert.doesNotMatch(read(other), /"(?:Accendi|Spegni) (?:immagini|ricerca locale|AI|tutto)"/, `${other} has no duplicate switch`);
  assert.match(services, /"Arresta server"[\s\S]*controls\.planServerStop\(\)/, 'the full stop stays available, separately');
  // Spegnere o riavviare l'AI chiede conferma e sblocco; dopo il comando si torna alla dashboard, senza varco offline.
  const planAi = power.slice(power.indexOf('public void planAi(String action)'), power.indexOf('public void startAi()'));
  assert.equal((planAi.match(/ask\.confirm = \(\) -> withTicket\(approved -> executeAi\(/g) || []).length, 2, 'stop, restart and timed pause all go through ticket and unlock');
  assert.match(power, /private void withTicket\([\s\S]{0,160}authenticator\.authenticateThen\(\(\) -> execute\.accept\(approved\)\)/);
  const executeAi = power.slice(power.indexOf('private void executeAi'), power.indexOf('public void planServerStop'));
  assert.match(executeAi, /finish\(result\.optString/);
  assert.match(power, /private void finish\(String message\) \{[\s\S]{0,220}host\.cancelPowerConfirmation\(\)/);
  assert.doesNotMatch(executeAi, /showOfflineAfter/, 'the AI flow never drops the PC link');
});
test('AI engine commands are enabled only when they make sense', () => {
  const power = read('AiPower.java');
  assert.match(power, /static boolean canStart\(int state\) \{ return state == PAUSED; \}/, 'Accendi only while switched off');
  assert.match(power, /static boolean canStop\(int state\) \{ return state == READY \|\| state == STARTING \|\| state == DOWN; \}/, 'Spegni never while off, unknown or busy');
  assert.match(power, /static boolean canRestart\(int state\) \{ return state == READY \|\| state == DOWN; \}/, 'Riavvia never while starting');
  assert.match(power, /"warming"\.equals\(runtime\.optString\("phase"\)\) \? STARTING : DOWN/);
  assert.match(power, /if \(raw == pendingFrom && !pendingGuessed\) return BUSY;/, 'a sent command keeps buttons off until the state changes, with a time limit');
  const confirmations = read('PowerConfirmations.java');
  assert.match(confirmations, /public void startAi\(\) \{[\s\S]{0,160}AiPower\.markPending\(AiPower\.READY\);/);
  assert.match(confirmations, /if \("ai-stop"\.equals\(action\)\) \{ PowerPace\.end\(PowerPace\.AI\); AiPower\.markPending\(AiPower\.PAUSED\); \}/);
});

test('one-tap update: the notification previews the notes and «Aggiorna ora» installs with the same checks', () => {
  const notifications = read('ConsoleNotifications.java');
  const job = read('NotificationWatchJob.java');
  const updater = read('ControlUpdater.java');
  const activity = read('NativeMainActivity.java');
  assert.match(notifications, /LINK_UPDATE_INSTALL = "nexusnxs-control:\/\/open\/update\/install"/);
  assert.match(notifications, /LINK_UPDATE_INSTALL\.equals\(value\)/, 'deep link accepted');
  assert.match(notifications, /new Notification\.Action\.Builder\(null, "Aggiorna ora"/);
  assert.match(notifications, /setStyle\(new Notification\.BigTextStyle\(\)\.bigText\(preview\)/);
  assert.match(notifications, /setPublicVersion\(publicVersion\)/, 'the lock screen keeps the generic text');
  assert.match(notifications, /updatePreviewWanted = !foreground/, 'notes are fetched only for a background notification');
  assert.match(job, /takeUpdatePreview\(\)\) showUpdatePreview\(context, candidate, token\)/);
  assert.match(job, /"\/api\/console\/control-update\?current="/);
  assert.match(activity, /LINK_UPDATE_INSTALL\.equals[\s\S]{0,200}updater\.checkAndInstall\(\)/);
  assert.match(updater, /if \(installNow\) \{[\s\S]{0,120}else install\(\);/, 'installs only after the server confirms the version');
  assert.match(updater, /expected\.equals\(sha256\(bytes\)\)/, 'same fingerprint check as the card');
});

test('batteria: a riposo si fermano disegno e dati fitti, in sottofondo si ascolta solo se c\'è qualcosa in corso', () => {
  const job = read('NotificationWatchJob.java');
  assert.match(job, /boolean listen = step == 0 && prefs\.getBoolean\("awaiting", false\);/);
  assert.match(job, /if \(!listen\) break;/);
  assert.match(job, /isPowerSaveMode\(\)\) next = BACKOFF_MS\.length - 1;/);
  assert.match(read('NativeMainActivity.java'), /motion\.onRest\(resting -> live\.pace\(resting \? 3_000 : 1_000\)\)/);
  assert.match(controlFile('ui', 'ControlCoreView.java'), /if \(settled && calm && tempo < \.015f\) \{[\s\S]{0,120}return;/);
  assert.match(controlFile('ui', 'Motion.java'), /animation\.pause\(\); sleep\(animation::resume\);/);
});

test('un motore che sta partendo non viene mai mostrato come guasto', () => {
  const power = read('AiPower.java');
  assert.match(power, /if \(raw == DOWN\) return pendingFrom == PAUSED \? STARTING : BUSY;/);
  assert.match(power, /pendingFrom < 0 && lastRaw == PAUSED && raw == DOWN\) \{ markPending\(\); pendingGuessed = true; \}/, 'anche quando riparte da solo');
  assert.match(power, /raw == pendingFrom && !pendingGuessed/, 'se risulta ancora spenta lo dice subito, senza fingere un comando in corso');
  assert.match(power, /elapsedRealtime\(\) > pendingUntil\) \{ pendingFrom = -1; return raw; \}/, 'oltre il margine il guasto vero si vede');
});

test('Control shows the busy-PC profile and the 24-hour temperature chart', () => {
  const formats = read('Formats.java');
  const overview = read('OverviewSection.java');
  const system = read('SystemSection.java');
  const resources = read('ResourcePanel.java');
  assert.match(formats, /optJSONObject\("hostBusy"\)/);
  assert.match(overview, /boolean calm = diagnosis\.findings\.isEmpty\(\) \|\| diagnosis\.onlyLoad\(\);[\s\S]{0,200}if \(calm\) return;/, 'nothing to see, nothing on screen');
  assert.match(overview, /diagnosis\.headline\(\)/);
  assert.match(read('HardwarePanel.java'), /rows\.add\(card, "Profilo PC", Formats::hostProfile\)/);
  // Una riga viva è dichiarata una volta sola: costruzione e aggiornamento passano dallo stesso posto.
  assert.match(system, /void update\(JSONObject snapshot\) \{ rows\.refresh\(snapshot\); \}/);
  assert.match(system, /rows\.clear\(\);[\s\S]*hardware\.build\([\s\S]*rows\.refresh\(snapshot\);/);
  assert.match(read('LiveRows.java'), /present \? View\.VISIBLE : View\.GONE/, 'un dato assente nasconde la riga, mai uno zero finto');
  assert.match(resources, /new HistoryChart\(ui\.context\(\), history, ui\.dp\(1\), "cpuC", "gpuC", 20, 100\)/);
  assert.match(resources, /history\.length\(\) \+ "@" \+/, 'a full 24-hour history still redraws');
});

test('security notifications say what happened, open Sistema, ignore this phone and expire', () => {
  const alerts = read('SecurityAlerts.java');
  const operational = read('OperationalAlerts.java');
  const activity = read('NativeMainActivity.java');
  assert.doesNotMatch(activity, /Nuovo evento critico da verificare/, 'no generic alert');
  assert.match(activity, /SecurityAlerts\.newestCritical\(summary, lastSecurityEventAt, summary\.optString\("currentDeviceId"\)\)/);
  assert.match(activity, /if \(critical == 0\) alerts\.cancel\("security"\)/);
  assert.match(alerts, /ownDeviceId\.equals\(event\.optString\("deviceId"\)\)\) continue;/, 'actions from this phone never alert it');
  for (const type of ['power.executed', 'pairing.revoked', 'console.bootstrap.denied', 'device.identity.denied', 'knowledge.extraction.blocked']) assert.ok(alerts.includes(`"${type}"`), type);
  assert.match(operational, /ConsoleNotifications\.LINK_SYSTEM/);
  assert.match(operational, /setTimeoutAfter\(24 \* 60 \* 60_000L\)/);
  const bootstrap = fs.readFileSync(path.join(__dirname, '../src/application/bootstrap.js'), 'utf8');
  assert.match(bootstrap, /append\('availability\.degraded', \{[\s\S]{0,40}severity: 'warning'/, 'availability is not a critical security event');
});

test('an AI engine paused by the owner is a started server, and warm-up does not retry every minute', () => {
  const script = fs.readFileSync(path.join(__dirname, '../scripts/manage-headless-server-task.ps1'), 'utf8');
  assert.match(script, /"status"\\s\*:\\s\*"paused"'\) \{ return 'paused' \}/);
  assert.match(script, /@\('ready', 'legacy', 'paused'\)/);
  const bootstrap = fs.readFileSync(path.join(__dirname, '../src/application/bootstrap.js'), 'utf8');
  assert.match(bootstrap, /if \(managedRuntime\.paused\) \{\s*logger\.info\('Warm-up AI sospeso/);
});

test('tutte le notifiche nascono da un solo modello, generico sulla schermata di blocco', () => {
  const notifications = read('ConsoleNotifications.java');
  assert.equal(notifications.split('.setPublicVersion(').length - 1, 1, 'un solo punto decide cosa si vede a telefono bloccato');
  assert.equal(notifications.split('new Notification.Builder(').length - 1, 2, 'versione privata e versione pubblica, nello stesso metodo');
  assert.doesNotMatch(read('OperationalAlerts.java'), /new Notification\.Builder\(/);
  assert.match(notifications, /\.setVisibility\(Notification\.VISIBILITY_PRIVATE\)\s+\.setPublicVersion\(publicVersion\)/);
});

test('la campanella resta in alto in ogni sezione e il centro notifiche riunisce problemi, giornata e sicurezza', () => {
  const dashboard = read('DashboardScreen.java');
  const inbox = read('InboxSection.java');
  assert.match(dashboard, /header\.addView\(bell, bellParams\);/);
  assert.match(dashboard, /bell\.setState\(diagnosis\.findings\.size\(\) \+ ServerDay\.unseen\(ui\.context\(\)\), !diagnosis\.findings\.isEmpty\(\)\)/);
  assert.match(inbox, /ServerDay\.attach\(ui\.slot\(panel\), ui\);/);
  assert.match(inbox, /"review"/);
  assert.doesNotMatch(inbox, /optString\("(?:detail|address|deviceId)"/, 'mai indirizzi o dettagli del registro');
  // Ogni problema porta a un gruppo che esiste davvero.
  const titles = ['SystemSection.java', 'HardwarePanel.java', 'InboxSection.java'].map(read).join('\n');
  for (const [, group] of read('Diagnosis.java').matchAll(/"(?:Sistema)", "([^"]+)"/g)) assert.ok(titles.includes(`"${group}"`), group);
  assert.match(read('Formats.java'), /number\(JSONObject/);
});

test('la scatola nera sta nel centro notifiche, avvisa in modo opaco e si legge solo dal server', () => {
  const panel = read('BlackBoxPanel.java');
  assert.match(panel, /"GET", "\/api\/system\/black-box"/);
  assert.match(read('InboxSection.java'), /blackBox\.accept\(box\)/);
  const notifications = read('ConsoleNotifications.java');
  assert.match(notifications, /KIND_BLACK_BOX\.equals\(kind\) && !boxShown/);
  assert.match(notifications, /static boolean showBlackBox\(Context context\)[\s\S]*?LINK_SECTION_PREFIX \+ "notifications"/);
});

test('Control 1.72: vetro senza righe, avvisi sempre nello stile dell’app, grafici interi', () => {
  const source = controlFile;
  // Una riga coperta a metà sfuggiva alla maschera e la sfocatura la ripeteva.
  assert.match(source('ControlBackdropView.java'), /end = start \+ sampledHeight \* 4;/);
  // Dopo il selettore dei file si aspetta il fuoco, invece di ripiegare sull'avviso bianco di Android.
  assert.match(source('ui', 'Notice.java'), /!activity\.hasWindowFocus\(\) && tries > 0/);
  assert.match(source('ResourcePanel.java'), /chart\.fit\(24\)/);
  assert.match(source('ui', 'SparklineView.java'), /start - dp\(4\), yOf\(0, inset, span\), guide/);
});

test('l’app desktop pubblica non mostra il collegamento del telefono né nomina Control', () => {
  const web = (name) => fs.readFileSync(path.join(__dirname, '..', 'web', 'src', name), 'utf8');
  assert.match(web('Settings.tsx'), /owner \|\| item\.id !== 'phone'/);
  assert.match(web('platform.ts'), /distributionMode === 'developer'/);
  for (const name of ['App.tsx', 'Settings.tsx', 'ControlCenter.tsx']) assert.doesNotMatch(web(name), /NexusNXS Control|NXS-CORE/);
});

test('un aggiornamento annullato torna subito riprovabile e a fine installazione Control lo dice', () => {
  const updater = read('ControlUpdater.java');
  const receiver = read('ControlUpdateReceiver.java');
  // Un ascoltatore tenuto solo in un campo mai riletto viene tolto da R8: l'esito passa da un collegamento diretto.
  assert.doesNotMatch(updater, /OnSharedPreferenceChangeListener/);
  assert.match(receiver, /else if \(!ControlUpdater\.installationStopped\(\)\)/);
  assert.match(updater, /if \(staged != null\) \{ handOver\(staged\); return; \}/, 'il pacchetto verificato non si riscarica');
  assert.match(updater, /if \(!sha\.equals\(availableSha256\)\) staged = null;/, 'una versione nuova scarta quello vecchio');
  assert.match(receiver, /if \(ControlUpdater\.finishedAlone\(context\)\) return;\s+ConsoleNotifications\.showControlUpdated\(context\);/);
});

test('la scheda Novità esce insieme al suo spazio e resta rileggibile', () => {
  const card = read('WhatsNewCard.java');
  assert.match(card, /holo\.leave\(/);
  assert.doesNotMatch(card, /\.animate\(\)/, 'nessuna dissolvenza che poi fa saltare la pagina');
  // Le immagini parlano della versione che le porta: se non sono le sue, tornano le righe scritte.
  assert.match(card, /PICTURED\.equals\(notesVersion\(\)\)/);
  assert.match(card, /pictures == null \? list\(ui, Arrays\.asList\(NOTES\), 14\) : pictures/);
  assert.match(card, /String\.join\(" ", NOTES\)/, 'chi non vede le immagini sente le novità');
  const sizes = ['prima', 'dopo'].map((name) => {
    const image = fs.readFileSync(path.join(base, '../../../../res/drawable-nodpi', `novita_${name}.webp`));
    assert.ok(image.length < 90_000, `novita_${name} pesa troppo per ogni aggiornamento`);
    assert.equal(image.toString('latin1', 8, 16), 'WEBPVP8X');
    return [image.readUIntLE(24, 3), image.readUIntLE(27, 3)];
  });
  assert.deepEqual(sizes[0], sizes[1], 'le due immagini combaciano');
  assert.match(read('ControlUpdater.java'), /WhatsNewCard\.list\(ui, Arrays\.asList\(WhatsNewCard\.NOTES\)/);
});

test('la pagina resta ferma sotto il dito mentre i dati arrivano', () => {
  const page = read('ui/PageScrollView.java');
  assert.match(page, /watch\(\);\s+super\.onLayout\(changed, left, top, right, bottom\);/, 'il posto si legge prima, si corregge nello stesso fotogramma');
  assert.match(page, /scrollTo\(getScrollX\(\), before \+ shift\);\s+risenTo = getScrollY\(\);\s+if \(coasting\) fling\(/, 'la corsa prosegue dopo la correzione');
  const activity = read('NativeMainActivity.java');
  assert.match(activity, /dashboard\.moving\(\) && now - arrivedAt < PATIENCE_MS/, 'le letture aspettano la pagina ferma, ma mai per sempre');
  assert.match(read('ConsoleSession.java'), /if \(silentFailure && "GET"\.equals\(method\)\) host\.whenCalm/, 'solo le letture: un comando risponde subito');
  assert.match(read('LiveRows.java'), /missing\[0\] < ABSENT_AFTER\) return;/);
  assert.match(read('AudioSection.java'), /if \(less && !lessBefore\) \{ lessBefore = true; return; \}/);
  assert.doesNotMatch(read('DesktopApps.java'), /scrollBy\(/, 'un solo posto tiene ferma la pagina');
  const dashboard = read('DashboardScreen.java');
  assert.match(dashboard, /private void show\(String name, boolean returning\) \{\s+ready\(name\);/, 'una sezione aperta presto è già costruita');
});

test('due tocchi su una app aperta la portano sull\'altro monitor, uno solo mostra la finestra', () => {
  const row = read('AppRow.java');
  const apps = read('DesktopApps.java');
  assert.match(row, /if \(!movable\) \{ actions\.look\(id\); return; \}/, 'con un monitor solo il tocco non aspetta');
  assert.match(row, /AccessibilityAction\(R\.id\.move_app, "Sposta sull'altro monitor"\)/);
  assert.match(apps, /if \(monitors < 2 \|\| from < 0 \|\| pending\(id\)\) return;/);
  assert.match(apps, /if \(!moved && !done\.isEmpty\(\)\) \{\s+\/\/ Le righe/, 'spostare non cambia ciò che è aperto o chiuso');
});

test('le schede si cambiano col dito, senza rubare il gesto a chi lo usa', () => {
  const shell = read('ConsoleShell.java'), dashboard = read('DashboardScreen.java'), strip = read('TabStrip.java');
  assert.match(shell, /dispatchToWindow\.test\(event\);\s+if \(scroll\.claimed\(\)\)/, 'prima decide chi sta sotto il dito: barre, grafici e finestre');
  assert.match(shell, /x >= dp\(32\) && x <= root\.getWidth\(\) - dp\(32\)/, 'i bordi restano al gesto Indietro');
  assert.match(shell, /!imeVisible && !searching && !touches\(powerDock\)/, 'mai dai comandi di alimentazione o mentre si scrive');
  assert.match(shell, /if \(motion\.lowBudget\(\) && anchor == null\)/, 'con il budget ridotto la pagina non passa dal vuoto');
  assert.match(dashboard, /show\(beside, true\)/, 'ogni scheda riprende dal punto lasciato');
  assert.match(strip, /light\.setBounds\(start, tab\.getTop\(\), start \+ tab\.getWidth\(\), tab\.getBottom\(\)\);/, 'la luce ha sempre la misura di una scheda');
  assert.match(strip, /clipOutPath\(shape\)/, 'i nomi cambiano colore sul bordo della luce');
});

test('torna in cima: compare appena si scende, su telefono e orologio, e il dito lo ferma', () => {
  const page = read('ui/PageScrollView.java'), key = read('ui/ToTopView.java'), shell = read('ConsoleShell.java');
  assert.equal(page.split('smoothScrollBy(0, 0);').length, 3, 'una chiamata sola terrebbe la pagina ferma per un quarto di secondo');
  assert.match(page, /ACTION_DOWN\) \{ coast\.forceFinished\(true\); stopRise\(\); \}/);
  assert.match(key, /setContentDescription\("Torna in cima"\)/);
  assert.match(key, /if \(!motion\.enabled\(\)\) \{ rest\(\); return; \}/, 'senza animazioni compare e basta');
  assert.match(shell, /isTouchExplorationEnabled\(\)/, 'con la voce il nome del PC non si ritira');
});

test('gli aggiornamenti si trovano da soli: nessun comando per cercarli, un controllo regolare solo a Control aperta', () => {
  const updater = read('ControlUpdater.java');
  assert.doesNotMatch(updater, /control-search|Tocca per cercare|UpdatePill/);
  assert.equal(fs.existsSync(path.join(base, 'ui/UpdatePill.java')), false);
  assert.match(updater, /void backOnScreen\(\) \{[\s\S]{0,160}main\.postDelayed\(watch, CHECK_INTERVAL_MS\);/);
  assert.match(updater, /void leftScreen\(boolean idle\) \{\s+main\.removeCallbacks\(watch\);/, 'in sottofondo non resta nessun timer');
});

test('il segno esce dall\'intestazione: due dita per i programmi, un\'app portata fin lì si apre', () => {
  const mark = read('LiftedMark.java'), shell = read('ConsoleShell.java'), apps = read('DesktopApps.java'), activity = read('NativeMainActivity.java');
  assert.match(mark, /boolean opens = lifted && hot, closes = lifted && deep;/, 'solo lasciata sul segno si apre, solo in fondo si chiude, altrove torna al suo posto');
  assert.match(mark, /release\(action == MotionEvent\.ACTION_UP\)/, 'un gesto annullato non apre nulla');
  assert.match(shell, /if \(!fingerDown \|\| mark\.out\(\) \|\| !host\.dashboardShowing\(\)\) return false;/, 'il lettore di schermo tiene la pressione lunga di sempre');
  // In fondo si chiude solo ciò che è aperto, e solo dopo averlo portato giù davvero.
  assert.match(apps, /if \(open\) cargo\.close = \(\) -> close\(id, name\(id\)\);/);
  assert.match(mark, /boolean low = moved && !over && y > line;/);
  // Due app fianco a fianco: solo quando sono aperte tutte e due, e senza conferma del PC non si dà per fatto.
  assert.match(apps, /for \(String id : two\) if \(pending\(id\) \|\| starting\.contains\(id\) \|\| !Boolean\.TRUE\.equals\(knownState\(id\)\)\) return;/);
  assert.match(apps, /\|\| PAIR\.equals\(action\)\) return false;/);
  // L'ultima ora si chiede una volta, quando il segno si apre: mai a ripetizione.
  assert.equal((activity.match(/\/api\/system\/programs\/hour/g) || []).length, 1);
  assert.match(activity, /handleOnBackPressed\(\) \{\s+if \(shell\.mark\(\)\.out\(\)\) \{ shell\.mark\(\)\.settle\(false\); return; \}/);
  assert.match(activity, /shell\.mark\(\)\.drop\(\);\s+gate\.rest\(\);\s+dusk\.stop\(\);\s+shell\.settleContent\(\);\s+super\.onPause/);
});

test('multimedia: senza nulla in ascolto i tasti del brano si spengono, su telefono e orologio', () => {
  const phone = read('AudioSection.java'), wrist = fs.readFileSync(path.join(__dirname, '../android/NexusConsole/wear/src/main/java/local/nexus/console/WatchPages.java'), 'utf8');
  assert.match(phone, /play\.setEnabled\(track != null \|\| hold\.answers\(active\)\);\s+previous\.setEnabled\(track == null \? active : track\.optBoolean\("previous"\)\);/);
  assert.match(wrist, /play\.setEnabled\(known && \(song != null \|\| hold\.answers\(sounding\)\)\);\s+previous\.setEnabled\(song == null \? sounding : song\.optBoolean\("previous"\)\);/);
  // Un programma senza nome messo in pausa da qui si deve poter far ripartire.
  for (const source of [phone, wrist]) assert.match(source, /hold\.toggled\(playing\)/);
});

test('un comando rifiutato dal PC non fa ricaricare Control: lo dice e resta dov\'è', () => {
  const session = read('ConsoleSession.java'), phone = read('NativeMainActivity.java');
  const watch = fs.readFileSync(path.join(__dirname, '../android/NexusConsole/wear/src/main/java/local/nexus/console/WatchActivity.java'), 'utf8');
  assert.match(session, /host\.onRefused\(!"GET"\.equals\(method\)\)/, 'il PC ha risposto di no: il collegamento c\'è ancora');
  assert.match(session, /if \(status == 401 && !proof\)/, 'una firma scaduta non fa perdere l\'accesso');
  assert.match(phone, /void onRefused\(boolean command\) \{[\s\S]{0,260}else if \(command\) Notice\.show\(/, 'una lettura rifiutata non è un comando fallito');
  assert.match(watch, /void onAudioRefused\(boolean lost\) \{[\s\S]{0,300}showMedia\(heardState\)/);
  assert.doesNotMatch(watch, /L’audio del PC non ha risposto/, 'niente schermate sopra il volume mentre lo si gira');
});

test('audio: un comando alla volta, vale l\'ultimo valore, e tutti i cursori passano di lì', () => {
  const queue = read('AudioCommands.java'), section = read('AudioSection.java');
  const watch = fs.readFileSync(path.join(__dirname, '../android/NexusConsole/wear/src/main/java/local/nexus/console/WatchActivity.java'), 'utf8');
  assert.match(queue, /boolean busy\(\)/);
  assert.match(queue, /"ticket", ticket/, 'lo stesso biglietto a ogni nuovo tentativo: il PC esegue una volta sola');
  assert.match(queue, /PATIENCE_MS = 12_000L/, 'un attimo senza rete non si vede');
  assert.match(section, /new AudioCommands\(/);
  assert.match(watch, /if \(!audio\.busy\(\)\) showMedia\(value\);/, 'una lettura vecchia non riporta indietro il cursore');
  assert.equal((watch.match(/request\("POST", "\/api\/media"/g) || []).length, 1, 'solo la copertina si chiede a parte');
});

test('Control mostra, non insegna: nessuna scritta spiega come si usa', () => {
  const roots = ['app/src/main/java', 'wear/src/main/java'].map((part) => path.join(__dirname, '../android/NexusConsole', part));
  const taught = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      if (!entry.name.endsWith('.java')) continue;
      // Chi usa la voce sente ancora che cosa fa un tasto: quelle parole non si vedono.
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        if (/^\s*(\*|\/\/|\/\*)/.test(line) || /Description|surface\(|\.action\(|fold\.setOpen/.test(line)) continue;
        if (/"[^"]*(Tieni premuto|Tocca (per|un|ancora|di nuovo)|Prova con|Scrivi (il|qui)|Salva prima)[^"]*"/.test(line)) taught.push(`${entry.name}: ${line.trim()}`);
      }
    }
  };
  roots.forEach(walk);
  assert.deepEqual(taught, []);
});
