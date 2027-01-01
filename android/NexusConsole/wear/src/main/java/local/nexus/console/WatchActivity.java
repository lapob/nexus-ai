package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;

import android.app.Activity;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.util.List;

/**
 * Control da polso. Stessa sessione, stessa chiave hardware e stessi comandi firmati del telefono: l'orologio è un
 * dispositivo a sé, con un accesso che si revoca da solo. Qui vivono solo il collegamento e le conferme; la grafica
 * sta in {@link WatchScene}.
 */
public final class WatchActivity extends Activity implements ConsoleSession.Host, LiveTelemetry.Listener, WatchPages.Commands, WatchScene.Listener, WatchUpdater.Host, AudioCommands.Listener {
    /** Il nome che Android dava alle preferenze di questa schermata: chi è già associato lo resta. */
    static final String PREFERENCES = "local.nexus.console.WatchActivity";
    private static final long FIRST_RETRY_MS = 4_000L, LAST_RETRY_MS = 15_000L, WAKING_RETRY_MS = 1_200L, DOUBT_RETRY_MS = 600L, MEDIA_MS = 2_000L, OUTCOME_MS = 1_300L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Motion motion = new Motion(() -> this.foreground && !this.destroyed);
    private boolean foreground, destroyed, online, loading;
    private NexusUi ui;
    private ConsoleSession session;
    private LiveTelemetry live;
    private LiveLevels levels;
    private DeviceAuthenticator authenticator;
    private FrameBudgetMonitor frames;
    private WatchScene scene;
    private JSONObject snapshot;
    private long retryMs = FIRST_RETRY_MS;
    private WatchWake wake;
    private WatchUpdater updater;
    /** La schermata del PC che non risponde è aperta: solo allora si ridisegna quando cambia la rete. */
    private boolean lost;
    /** Il PC ha già risposto una volta da quando l'app è aperta. */
    private boolean met;
    private Opening opening;
    private JSONObject arrived;
    private final Runnable enter = () -> { if (isForeground() && !online) onSnapshot(arrived); };

    // #region Ciclo di vita

    /** Diametro del progetto grafico, in dp: ogni orologio mostra la stessa pagina, in proporzione. */
    private static final float DESIGN_DP = 227f;
    /** Oltre questo ingrandimento i testi non entrerebbero nel cerchio. */
    private static final float MAX_FONT = 1.1f;

    @Override protected void attachBaseContext(android.content.Context base) {
        super.attachBaseContext(base);
        applyOverrideConfiguration(fitted(base));
    }

    static android.content.res.Configuration fitted(android.content.Context base) {
        android.util.DisplayMetrics screen = base.getResources().getDisplayMetrics();
        android.content.res.Configuration fitted = new android.content.res.Configuration();
        fitted.densityDpi = Math.round(Math.min(screen.widthPixels, screen.heightPixels) / DESIGN_DP * 160f);
        fitted.fontScale = Math.min(MAX_FONT, base.getResources().getConfiguration().fontScale);
        return fitted;
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        foreground = true;
        motion.configure(this, false);
        frames = new FrameBudgetMonitor(this, (constrained, slowRatio) -> motion.setFrameConstrained(constrained));
        WatchTouch.open(this);
        PowerPace.open(this);
        PowerTouch.open(this);
        ui = new NexusUi(this, motion);
        session = new ConsoleSession(this, getSharedPreferences(PREFERENCES, MODE_PRIVATE), this);
        live = new LiveTelemetry(session, this, this);
        // Al polso i dati arrivano ogni due secondi, e ogni cinque quando nessuno lo tocca: la radio costa più dello schermo.
        live.pace(2_000);
        motion.onRest(resting -> { live.pace(resting ? 5_000 : 2_000); levels.follow(); });
        // Il suono dal vivo costa radio: solo mentre si guardano i canali o se ne regola uno.
        levels = new LiveLevels(session, main, new LiveLevels.Watcher() {
            @Override public boolean wanted() {
                return online && foreground && scene.page() == WatchPages.AUDIO && (scene.showing(mixer) || !tuned.isEmpty() && !tuned.startsWith(MixerChannels.PROGRAM)) && motion.enabled() && !motion.resting();
            }
            @Override public void onLevels(JSONObject now) {
                if (scene.showing(mixer)) mixer.live(now);
                // L'anello arriva a 0 dB, i livelli fino a +12: stessa misura per tutti e due.
                else scene.dial().setLive(Math.min(100, Math.round(now.optInt(tuned) * 1.2f)));
            }
        });
        authenticator = new DeviceAuthenticator(this);
        updater = new WatchUpdater(this, session, this);
        opening = new Opening(this);
        wake = new WatchWake(this, main, this::wakeChanged, () -> { if (!online && isForeground() && session.signedIn()) seek(); });
        android.util.DisplayMetrics screen = getResources().getDisplayMetrics();
        int size = Math.min(screen.widthPixels, screen.heightPixels);
        scene = new WatchScene(ui, size, this, this);
        apps = new WatchApps(ui, session, main, scene.pages.pages[WatchPages.APPS], size);
        scene.setList(apps.list());
        apps.setSheets(new WatchApps.Sheets() {
            @Override public void open(WatchSheet sheet, float x, float y) { scene.openSheet(sheet, x, y); if (sheet instanceof WatchList) ((WatchList) sheet).rewind(); }
            @Override public void close() { scene.closeSheet(); }
            @Override public void menu() { onMenu(scene.getWidth() / 2f, scene.getHeight() / 2f); }
        });
        apps.follow((distance, place, tone) -> {
            scene.sky().setScroll(distance);
            scene.sky().setGlow(WatchPages.APPS, tone, .8f);
            scene.dial().setScroll(place, tone);
        });
        switcher = new WatchSwitch(ui, apps, size, () -> { if (!destroyed) apps.setActive(appsWanted()); });
        strain = new WatchStrain(ui, size, apps);
        apps.watch(() -> { if (switcher.shown()) switcher.refresh(); if (scene.showing(strain)) strain.draw(); if (menu != null && scene.showing(menu)) menu.refresh(); });
        metrics = new WatchMetrics(ui, size, scene.dial()::setChosen);
        outputs = new WatchOutputs(ui, size, id -> media("output", id));
        mixer = new WatchMixer(ui, size, id -> { tune(id); scene.closeSheet(); });
        audio = new AudioCommands(session, main, this);
        equalizer = new WatchEqualizer(ui, size, new WatchEqualizer.Commands() {
            @Override public void change(JSONObject value) { audio.send("channel", value); }
            @Override public void channels(View from) { WatchActivity.this.outputs(from); }
        });
        start = new WatchStart(ui, size, this::showSettings);
        settings = new WatchSettings(ui, size, updater::look, () -> { scene.openSheet(start, settings.view()); start.open(); });
        timer = new WatchTimer(ui, size, new WatchTimer.Choice() {
            @Override public void after(int minutes) { powerIn(true, minutes); }
            @Override public void cancel() { keepOn(); }
        });
        menu = new WatchMenu(ui, size, new WatchMenu.Choice() {
            @Override public void page(int page) { scene.jump(page); }
            @Override public void settings(View from) { showSettings(); }
            @Override public void app(String id) { scene.jump(WatchPages.APPS); apps.launch(id); }
            @Override public boolean canSwitch() { return online && !apps.opened().isEmpty(); }
            @Override public void switcher() { onSwitch(); }
            @Override public void assistant() { scene.closeSheet(); openAssistant(); }
            @Override public int level(int page) {
                if (!online) return -1;
                if (page == WatchPages.CORE) return scene.pages.lit();
                return page == WatchPages.PC ? WatchMetrics.percents(snapshot)[0] : page == WatchPages.AUDIO ? scene.pages.volume() : -1;
            }
            @Override public String now(int page) {
                int level = page == WatchPages.CORE ? -1 : level(page);
                return level >= 0 ? level + "%" : online && page == WatchPages.APPS ? apps.count() : "";
            }
            @Override public List<WatchList.Row> favourites() { return online ? apps.shortcuts(2, this::app) : List.of(); }
        });
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(NexusUi.BG);
        root.addView(scene, new FrameLayout.LayoutParams(size, size, android.view.Gravity.CENTER));
        setContentView(root);
        // Una finestra sola: il primo fotogramma è già il nucleo che si forma.
        if (android.os.Build.VERSION.SDK_INT >= 31) getSplashScreen().setOnExitAnimationListener(android.window.SplashScreenView::remove);
        scene.setCore(NexusUi.ACCENT, ControlCoreView.ENERGY_THINKING, 1f, false);
        look(false);
        scene.awaken();
    }

    /** L'avvio, a ogni ricerca del PC: solo il nucleo, con l'orbita che si chiude. Finché il PC non risponde non c'è altro da toccare. */
    private void look(boolean again) {
        main.removeCallbacks(enter);
        opening.begin(again);
        steps(getSystemService(ConnectivityManager.class).getActiveNetwork() == null ? 0 : session.signedIn() ? Opening.PAIRED : Opening.LINKED);
    }

    private void steps(int done) { steps(done, done < Opening.ANSWERED ? "Cerco il PC" : "Il PC risponde"); }

    private void steps(int done, String said) {
        WatchStage.Spec spec = new WatchStage.Spec();
        spec.energy = done < Opening.ANSWERED ? ControlCoreView.ENERGY_THINKING : ControlCoreView.ENERGY_SPEAKING;
        spec.done = done;
        spec.steps = Opening.STEPS;
        spec.said = said;
        scene.setRing(0L, 0L);
        scene.ask(spec);
    }

    private void draw(JSONObject value) {
        scene.pages.update(value);
        scene.pages.access(value);
        metrics.update(value);
        effort(value);
        int[] now = WatchMetrics.percents(value);
        scene.dial().setMetrics(now[0], now[1], now[2], now[3]);
        scene.dial().setYesterday(WatchMetrics.yesterday(value));
        if (menu != null && scene.showing(menu)) menu.refresh();
        if (!scene.asking()) coreMood();
    }

    private void effort(JSONObject value) {
        load += (LoadTone.of(value) - load) * .4f;
        scene.setLoad(load);
        if (relief.eased(load)) scene.calm();
        if (scene.showing(strain)) strain.update(value);
        else if (strainShown) { strainShown = false; apps.setActive(appsWanted()); }
        // Sotto sforzo da minuti: si sente una volta sola. Ad app chiusa ci pensa la notifica del telefono.
        JSONObject alert = value.optJSONObject("loadAlert");
        long at = alert == null ? 0L : alert.optLong("at");
        if (at <= strainedAt) return;
        strainedAt = at;
        if (foreground) WatchTouch.feel(WatchTouch.REFUSED);
    }

    @Override public void strain(View from) {
        if (!online || snapshot == null || scene.asking()) return;
        strain.open(snapshot);
        scene.openSheet(strain, from);
        strainShown = scene.showing(strain);
        apps.setActive(appsWanted());
    }

    private void showSettings() { scene.openSheet(settings, settings.view()); settings.open(session); }

    /** Il tasto dell'orologio, o l'icona, riporta alla pagina scelta; una domanda aperta resta dov'è. */
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (online && question == null && !foreground) scene.jump(WatchStart.page(this));
    }

    private static final long TICKET_MS = 60_000L, RECHECK_MS = 5_000L;
    private long pausedAt;
    private WatchApps apps;
    private WatchMetrics metrics;
    private WatchStrain strain;
    private boolean strainShown;
    private float load;
    private final Relief relief = new Relief();
    /** Ultimo carico prolungato già fatto sentire al polso. */
    private long strainedAt;
    private WatchOutputs outputs;
    private WatchMixer mixer;
    private WatchSettings settings;
    private WatchMenu menu;
    private WatchSwitch switcher;
    private WatchTimer timer;
    private WatchStart start;
    /** Oltre questa pausa il minuto dei grafici ricomincia. */
    private static final long HISTORY_GAP_MS = 5_000L;

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        motion.stir();
        long away = pausedAt == 0L ? 0L : SystemClock.elapsedRealtime() - pausedAt;
        pausedAt = 0L;
        // Il biglietto di una domanda vale un minuto: al polso, dopo una pausa più lunga, si riparte dalle pagine.
        if (question != null && away > TICKET_MS) { if (online) leaveStage(); else question = null; }
        if (away > HISTORY_GAP_MS) local.nexus.console.ui.MetricHistory.forget();
        // Dopo un'assenza lunga la pagina di prima non dice più nulla di certo: si rientra dall'avvio, nello stesso punto.
        if (online && question == null && Opening.stale(away)) { leaveLine(); look(true); scene.awaken(); }
        // Ciò che si diceva del PC prima di abbassare il polso va verificato: si riparte dalla ricerca.
        if (!online && lost && away > RECHECK_MS && !wake.waking()) { lost = false; wake.forget(); look(true); }
        scene.settle();
        apps.setActive(appsWanted());
        if (updater.justAllowed()) installUpdate();
        frames.start();
        main.post(clock);
        // Una ricerca rimasta a metà nella pausa non deve far aspettare quella nuova.
        loading = false;
        // Lo stesso vale per l'audio: ciò che suonava prima della pausa può essere cambiato.
        mediaInFlight = false;
        main.post(media);
        connect();
        wake.follow();
        main.post(this::settleOwed);
    }

    @Override protected void onStart() { super.onStart(); SelfUpdate.opened(); }

    @Override protected void onStop() {
        super.onStop();
        if (session.signedIn()) SelfUpdate.left(this);
    }

    @Override protected void onPause() {
        foreground = false;
        wake.pause();
        dusk.stop();
        main.removeCallbacks(widen);
        main.removeCallbacks(ear);
        main.removeCallbacks(chase);
        main.removeCallbacks(enter);
        frames.stop();
        live.stop();
        levels.stop();
        main.removeCallbacks(clock);
        main.removeCallbacks(retry);
        main.removeCallbacks(media);
        apps.setActive(false);
        pausedAt = SystemClock.elapsedRealtime();
        super.onPause();
    }

    @Override protected void onDestroy() {
        destroyed = true;
        updater.close();
        authenticator.cancelPending();
        main.removeCallbacksAndMessages(null);
        session.shutdown();
        live.shutdown();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == ASSISTANT) { settleOwed(); return; }
        authenticator.handleResult(request, result);
    }

    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { scene.back(); }

    @Override public void onUserInteraction() { super.onUserInteraction(); motion.stir(); }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent event) {
        motion.stir();
        if (event.getAction() == MotionEvent.ACTION_SCROLL && event.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER))
            return scene.rotate(event.getAxisValue(MotionEvent.AXIS_SCROLL));
        return super.dispatchGenericMotionEvent(event);
    }

    private final Runnable clock = new Runnable() {
        @Override public void run() {
            long now = System.currentTimeMillis();
            scene.pages.setClock(Formats.clock(now));
            if (foreground) main.postDelayed(this, 60_000L - now % 60_000L + 20L);
        }
    };

    // #endregion

    // #region Collegamento

    private final Runnable retry = this::connect;

    private void connect() {
        main.removeCallbacks(retry);
        if (destroyed || !foreground || session.rotationInFlight()) return;
        if (!session.signedIn()) { session.bootstrapConsole(); return; }
        if (online) live.start();
        if (!loading) seek();
    }

    /** Dopo tanto silenzio si chiede anche il Wi-Fi, senza aspettare che le altre strade si arrendano. */
    private static final long WIDEN_MS = 3_000L;
    private final Runnable widen = () -> { if (!online && isForeground()) wake.look(); };
    private int search;
    /** Chi apre dopo chiede subito se il PC si sta già accendendo; con il PC acceso la risposta arriva prima e non si chiede nulla. */
    private static final long EAR_MS = 700L;
    private final Runnable ear = () -> { if (!online && isForeground() && session.signedIn()) wake.hear(); };
    /** Durante l'accensione non si aspetta che una ricerca partita a PC spento si arrenda: ne parte un'altra. */
    private static final long CHASE_MS = 4_000L;
    private final Runnable chase = () -> { if (!online && isForeground() && wake.waking() && !opening.ready()) seek(); };

    /** L'accensione è cominciata altrove, o è cambiato ciò che si può fare da qui. */
    private void wakeChanged() {
        if (online || !isForeground() || !session.signedIn()) return;
        if (lost) showLost();
        else if (wake.waking()) dusk.begin();
    }

    /** Cerca il PC su tutte le strade insieme. Se intanto cambia la rete ne parte un'altra, e conta solo l'ultima caduta. */
    private void seek() {
        int mine = ++search;
        loading = true;
        main.removeCallbacks(retry);
        main.removeCallbacks(widen);
        main.removeCallbacks(ear);
        main.removeCallbacks(chase);
        if (!online) {
            main.postDelayed(widen, WIDEN_MS);
            if (!lost) { dusk.begin(); main.postDelayed(ear, EAR_MS); }
            if (wake.waking()) main.postDelayed(chase, CHASE_MS);
        }
        session.reach("/api/system/telemetry", value -> {
            search++;
            loading = false;
            dusk.stop();
            main.removeCallbacks(widen);
            main.removeCallbacks(ear);
            main.removeCallbacks(chase);
            if (foreground) { onSnapshot(value); if (online) live.start(); }
        }, () -> {
            if (mine != search) return;
            loading = false;
            dusk.stop();
            main.postDelayed(() -> { if (mine == search && !loading && foreground && session.signedIn()) onConnectionLost(); }, online ? 0L : opening.left());
        });
    }

    /** In casa il PC tace e il router è il suo: è spento, senza aspettare le strade più lente. */
    private final HomeDusk dusk = new HomeDusk(this, main, () -> {
        if (online || lost || !isForeground() || !session.signedIn() || opening.ready()) return;
        main.postDelayed(() -> { if (!online && !lost && isForeground() && !opening.ready()) onConnectionLost(); }, opening.left());
    });

    @Override public boolean isForeground() { return foreground && !destroyed; }
    @Override public boolean isClosed() { return destroyed; }
    @Override public void runOnUi(Runnable action) { main.post(() -> { if (!destroyed) action.run(); }); }
    @Override public void onSignedIn() { look(true); connect(); }
    @Override public boolean wantsLive() { return foreground && !destroyed && online; }
    @Override public void onNotifications(JSONObject batch) { }
    @Override public void onStreamEnded() { if (foreground) main.postDelayed(retry, 1_000L); }
    @Override public void onServerGone() { onConnectionLost(); }

    @Override public void onSnapshot(JSONObject value) {
        long wait = online ? 0L : opening.hold(value);
        if (wait > 0L) { arrive(value, wait); return; }
        snapshot = value;
        slips = 0;
        metAt = SystemClock.elapsedRealtime();
        PcPower.sync(this, value);
        WakeOnLan.remember(this, value);
        HomeLink.remember(this, value);
        FaceStatusService.seen(this, value);
        if (!online) {
            online = true;
            lost = false;
            wake.answered(session.atHome() && HomeLink.direct(this));
            scene.setRing(0L, 0L);
            retryMs = FIRST_RETRY_MS;
            // Il PC risponde: un comando di spegnimento già scaduto è acqua passata.
            if (PcPower.downAt(this) > 0 && PcPower.downAt(this) < System.currentTimeMillis()) PcPower.clear(this);
            question = null;
            scene.closeStage();
            if (!met) { met = true; scene.jump(WatchStart.page(this)); main.postDelayed(() -> AssistantStage.warm(this), 1_500L); }
            live.start();
            listen(false);
            apps.setActive(appsWanted());
            apps.prepare();
            session.rotateSessionIfDue(this::connect);
            main.post(this::settleOwed);
        }
        draw(value);
        updater.check();
        if (counting && PcPower.downAt(this) <= 0) outcome("Annullato", "Il PC resta acceso");
    }

    /** Il PC ha risposto: l'orbita si chiude e si entra. Se è appena acceso si aspetta anche ciò che si sta ancora preparando. */
    private void arrive(JSONObject value, long wait) {
        arrived = value;
        steps(opening.done());
        main.removeCallbacks(retry);
        main.removeCallbacks(enter);
        if (!opening.ready()) session.request("GET", "/api/presence/status", null, true, opening::desktop, true, () -> { });
        main.postDelayed(opening.ready() ? enter : retry, wait);
    }

    /** Il nucleo dice con colore ed energia ciò che è acceso; a riposo la tinta segue il carico del PC come l'emblema di Control. */
    private void coreMood() {
        int ai = AiPower.state(snapshot), overall = AllPower.overall(ai, AllPower.research(snapshot), AllPower.images(snapshot));
        boolean off = overall == AllPower.ALL_OFF || overall == AllPower.UNKNOWN, moving = AllPower.inProgress() || ai == AiPower.STARTING || ai == AiPower.BUSY;
        // Sulla faccia degli altri il nucleo è vivo solo se è aperta.
        if (PublicAccess.viewing && scene.page() == WatchPages.CORE) {
            moving = PublicAccess.moving(snapshot) || PublicAccess.shown(snapshot) && moving;
            off = !PublicAccess.live(snapshot, ai);
        }
        scene.setCore(moving ? WatchStage.WARM : ai == AiPower.DOWN ? NexusUi.DANGER : off ? WatchStage.GREY : LoadTone.color(LoadTone.of(snapshot)),
            moving ? ControlCoreView.ENERGY_RESPONDING : off ? ControlCoreView.ENERGY_IDLE : PcPower.aiBusy(snapshot) ? ControlCoreView.ENERGY_THINKING : ControlCoreView.ENERGY_LISTENING,
            off && !moving ? .55f : 1f, true);
    }

    /** Letture mancate di fila mentre si era collegati. */
    private int slips;
    private static final long SLIP_MS = 900L;

    @Override public void onConnectionLost() {
        if (destroyed || !foreground) return;
        // Tra Bluetooth e Wi-Fi il collegamento salta un attimo: si riprova una volta prima di lasciare la pagina.
        if (online && slips++ == 0) {
            live.stop();
            main.removeCallbacks(retry);
            main.postDelayed(retry, SLIP_MS);
            return;
        }
        leaveLine();
        scene.dial().setMetrics(0, 0, 0, 0);
        scene.dial().setVolume(-1, false);
        lost = true;
        wake.silence();
        wake.look();
        showLost();
        main.removeCallbacks(retry);
        main.postDelayed(retry, wake.waking() ? WAKING_RETRY_MS : wake.doubtful() ? DOUBT_RETRY_MS : retryMs);
        retryMs = Math.min(LAST_RETRY_MS, retryMs * 3 / 2);
    }

    /** Il PC non è più sicuro: niente comandi, letture o attese finché non risponde di nuovo. */
    private void leaveLine() {
        online = counting = false;
        question = null;
        // Finito il conto alla rovescia, a PC spento, lo schermo deve potersi spegnere.
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        live.stop();
        levels.stop();
        main.removeCallbacks(media);
        main.removeCallbacks(enter);
        apps.setActive(false);
    }

    /** Ultima volta che il PC ha risposto. */
    private long metAt;
    /** Subito dopo un silenzio il server può essere solo in riavvio: prima di dire «spento» si aspetta. */
    private static final long PATIENCE_MS = 45_000L;

    /** PC che non risponde: sulla sua stessa rete si accende da qui, altrove si dice che cosa serve. */
    private void showLost() {
        wake.hear();
        WatchStage.Spec spec = new WatchStage.Spec();
        if (wake.waking()) {
            spec.energy = ControlCoreView.ENERGY_THINKING;
            spec.said = "Il PC si accende";
            spec.pc = ControlCoreView.PC_SOUGHT;
            long start = SystemClock.uptimeMillis() - (SystemClock.elapsedRealtime() - wake.sentAt());
            scene.setRing(start, start + WakeMemory.EXPECTED_MS);
            scene.ask(spec);
            return;
        }
        scene.setRing(0L, 0L);
        spec.pc = ControlCoreView.PC_DARK;
        boolean asked = PcPower.recent(this), off = asked && PcPower.shutdown(this);
        boolean network = getSystemService(ConnectivityManager.class).getActiveNetwork() != null;
        boolean restarting = !asked && (session.stirring() || metAt > 0L && SystemClock.elapsedRealtime() - metAt < PATIENCE_MS);
        boolean starts = (off || !asked) && !restarting && wake.ready();
        // In casa il PC acceso risponde sempre: se il router c'è e lui tace, è spento. Fuori lo dice la strada privata.
        boolean unsure = !asked && wake.unsure(), dark = !starts && network && (off && !wake.atHome() || !asked && wake.dark());
        boolean down = off || dark || starts && HomeLink.known(this);
        if (restarting || unsure) {
            // Finché non è certo è la stessa scena dell'avvio: nulla che poi debba cambiare.
            steps(network ? Opening.PAIRED : 0, session.stirring() ? "PC acceso, il servizio si riavvia" : !restarting ? "Cerco il PC" : "Il PC ha smesso di rispondere, riprovo");
            return;
        }
        FaceStatusService.gone(this, down);
        // Senza la sua strada non si può sapere se è spento: si continua a cercarlo.
        if (network && !dark && !asked && !starts && !wake.unanswered()) spec.pc = ControlCoreView.PC_SOUGHT;
        spec.tone = asked && !off ? WatchStage.WARM : WatchStage.GREY;
        spec.energy = ControlCoreView.ENERGY_IDLE;
        spec.life = asked && !off ? .8f : .45f;
        // Solo segni, gli stessi del telefono; le parole restano ai lettori di schermo.
        spec.badge = starts ? "power" : asked && !off ? "restart" : !network ? "no-network" : dark ? "pc-off" : wake.blocked() ? "vpn"
            : wake.alone() ? "phone-far" : wake.atHome() ? null : "away";
        spec.said = starts && wake.unanswered() ? "Il PC non ha risposto" : down ? "PC spento" : asked ? "Il PC si riavvia" : !network ? "Orologio senza rete"
            : "vpn".equals(spec.badge) ? "La VPN chiude la rete di casa" : "away".equals(spec.badge) ? "Fuori dalla rete di casa" : "phone-far".equals(spec.badge) ? "Telefono lontano" : "PC non raggiungibile";
        if (starts) {
            spec.tone = WatchStage.CALM;
            spec.energy = ControlCoreView.ENERGY_LISTENING;
            spec.hold = () -> { retryMs = FIRST_RETRY_MS; wake.send(); main.removeCallbacks(retry); main.postDelayed(retry, WAKING_RETRY_MS); };
            spec.holdLabel = "accendere il PC";
        }
        scene.ask(spec);
    }

    /** Dopo un nuovo tentativo respinto la schermata lo dice, altrimenti il tocco sembrerebbe perso. */
    private boolean retried;

    @Override public void onApprovalNeeded(String code) {
        main.removeCallbacks(retry);
        WatchStage.Spec spec = new WatchStage.Spec();
        spec.tone = WatchStage.CALM;
        spec.counter = code;
        spec.pc = ControlCoreView.PC_SOUGHT;
        spec.title = "Approva l'orologio";
        spec.detail = "Consenti sul telefono o sul PC";
        scene.ask(spec);
    }

    @Override public void onUserDisconnected() {
        leaveLine();
        lost = false;
        wake.release();
        WatchStage.Spec spec = new WatchStage.Spec();
        spec.tone = WatchStage.GREY;
        spec.life = .45f;
        spec.pc = ControlCoreView.PC_DARK;
        spec.title = session.revoked() ? "Accesso revocato" : session.refused() ? "Accesso rifiutato" : "Orologio scollegato";
        spec.detail = session.revoked() ? retried ? "Il PC lo rifiuta ancora" : "Tolto da un altro tuo dispositivo" : session.refused() ? "Non è stato autorizzato" : "Il PC non riconosce più questo orologio";
        spec.single = "Collega";
        spec.singleGlyph = "restart";
        spec.singleAction = () -> { retried = true; session.reconnectByUser(); };
        scene.ask(spec);
    }

    // #endregion

    // #region Pagine e audio

    @Override public void onPage(int page) {
        main.removeCallbacks(media);
        // Lasciata la pagina audio si torna al volume generale.
        if (page != WatchPages.AUDIO) tune("");
        if (page == WatchPages.AUDIO) main.post(media);
        else if (page == WatchPages.PC && online) listen(false);
        if (page == WatchPages.APPS) apps.enter();
        if (PublicAccess.viewing && snapshot != null && !scene.asking()) coreMood();
        apps.setActive(appsWanted());
        levels.follow();
    }

    private static final int ASSISTANT = 73;

    @SuppressWarnings("deprecation")
    @Override public void openAssistant() {
        if (!foreground || !session.signedIn()) return;
        startActivityForResult(new Intent(this, AssistantActivity.class), ASSISTANT);
        overridePendingTransition(0, 0);
    }

    /** Spegnere si chiede qui, con la solita conferma: l’assistente lascia solo la domanda. */
    private void settleOwed() {
        if (!online || destroyed) return;
        String action = AssistantStage.takeOwed();
        if (action.isEmpty()) return;
        main.postDelayed(() -> {
            if (!isForeground() || !online || question != null) return;
            if (action.startsWith("public-open")) { if (!PublicAccess.open(snapshot)) openPublic(Integer.parseInt(action.substring(action.indexOf(':') + 1))); }
            else if (action.startsWith("shutdown:") || action.startsWith("restart:")) powerIn(action.startsWith("shutdown"), Integer.parseInt(action.substring(action.indexOf(':') + 1)));
            else if ("shutdown".equals(action) || "restart".equals(action)) power("shutdown".equals(action));
            else if (AiPower.canStop(AiPower.state(snapshot))) toggleAi();
        }, 160L);
    }

    @Override public boolean onLeaveStage() { return online; }

    @Override public void onStageLeft() { leaveStage(); }

    /** Lo stato delle app si legge solo mentre si vedono: nella loro pagina o nella scelta con la corona. */
    private boolean appsWanted() { return online && foreground && (scene.page() == WatchPages.APPS || switcher.shown() || strainShown); }

    @Override public void onSwitch() {
        if (!online || scene.asking() || switcher.shown()) return;
        WatchTouch.feel(WatchTouch.STEP);
        switcher.open();
        scene.openSheet(switcher, scene.getWidth() / 2f, scene.getHeight() / 2f);
    }

    @Override public void onMenu(float x, float y) { scene.openSheet(menu, x, y); menu.open(scene.page()); }

    private AudioCommands audio;
    private WatchEqualizer equalizer;
    private boolean mediaInFlight;

    /** Impronta dell'ultimo stato mostrato: rimandandola, il PC risponde appena qualcosa cambia. */
    private String heard = "";
    private int listening;
    private boolean lessBefore;
    private static final long HEARD_MS = 200L, HUSH_MS = 600L;

    private final Runnable media = () -> { if (foreground && online && scene.page() == WatchPages.AUDIO) listen(true); };

    /** Una lettura sola prima di arrivare alla pagina (che si apre già giusta), poi un'attesa che dura quanto lo stato. */
    private void listen(boolean wait) {
        if (mediaInFlight) return;
        mediaInFlight = true;
        int mine = ++listening;
        session.request("GET", "/api/media" + (wait && !heard.isEmpty() ? "?wait=8000&seen=" + heard : ""), null, true, value -> {
            if (mine != listening) return;
            mediaInFlight = false;
            // Una lettura partita prima dell'ultimo gesto riporterebbe indietro il volume per un istante.
            if (!audio.busy()) showMedia(value);
            main.removeCallbacks(media);
            main.postDelayed(media, value.optString("stamp").isEmpty() ? motion.pace(MEDIA_MS) : lessBefore ? HUSH_MS : HEARD_MS);
        }, true, () -> { if (mine != listening) return; mediaInFlight = false; main.postDelayed(media, MEDIA_MS); });
    }

    private boolean songless = true;

    private void showMedia(JSONObject value) {
        if (!online) return;
        JSONObject known = value.optBoolean("available") ? value : null;
        // Tra un brano e l'altro il PC per un attimo non dice nulla: si cambia aspetto solo se resta così.
        boolean less = known == null || known.optJSONObject("playing") == null;
        if (less && !songless && !lessBefore) { lessBefore = true; return; }
        lessBefore = false;
        songless = less;
        heard = value.optString("stamp");
        heardState = known;
        JSONObject mixing = MixerChannels.master(known);
        mixer.set(mixing, known, value.optInt("volume"), value.optBoolean("muted"));
        JSONObject channel = tuned.isEmpty() ? null : MixerChannels.find(mixing, tuned), program = tuned.isEmpty() ? null : MixerChannels.program(known, tuned);
        if (channel == null && program == null) tuned = "";
        else known = focus(known, channel, program);
        scene.pages.setChannel(channel != null ? MixerChannels.name(channel) : program != null ? program.optString("name") : "");
        if (scene.showing(equalizer)) equalizer.show(MixerChannels.find(mixing, equalizer.channel()));
        scene.pages.updateMedia(known);
        outputs.set(known == null ? null : known.optJSONArray("outputs"));
        followCover(known == null ? null : known.optJSONObject("playing"));
        scene.dial().setVolume(known == null ? -1 : known.optInt("volume"), scene.pages.muted());
        scene.glowVolume(known == null ? 0 : known.optInt("volume"), scene.pages.muted());
        levels.follow();
    }

    /** Canale di Voicemeeter che corona, anello e muto stanno regolando; vuoto per il volume generale. */
    private String tuned = "";
    private JSONObject heardState;

    private void tune(String id) {
        if (tuned.equals(id)) return;
        tuned = id;
        scene.dial().setLive(0);
        if (heardState != null) showMedia(heardState);
    }

    /** La pagina audio vista da un canale o da un programma solo: il suo livello e il suo muto, tutto il resto uguale. */
    private static JSONObject focus(JSONObject media, JSONObject channel, JSONObject program) {
        return json("available", true, "volume", channel == null ? program.optInt("volume") : MixerChannels.percent(channel.optDouble("gain")),
            "muted", (channel == null ? program : channel).optBoolean("muted"),
            "sounding", media.optBoolean("sounding"), "playing", media.optJSONObject("playing"), "outputs", media.optJSONArray("outputs"), "mixer", media.optJSONObject("mixer"));
    }

    /** Brano di cui si ha, o si sta cercando, la copertina. */
    private String coverSong = "";
    private int coverTries;
    private boolean coverInFlight;

    /** La copertina si chiede una volta per brano; Windows a volte la dà un attimo dopo il titolo, quindi si riprova poco. */
    private void followCover(JSONObject song) {
        String name = song == null ? "" : song.optString("title") + "\n" + song.optString("artist");
        if (!name.equals(coverSong)) {
            coverSong = name;
            coverTries = 0;
            if (name.isEmpty()) showCover(null);
        }
        if (name.isEmpty() || coverTries >= 4 || coverInFlight) return;
        coverTries++;
        coverInFlight = true;
        session.request("POST", "/api/media", json("op", "cover"), true, value -> {
            coverInFlight = false;
            if (!name.equals(coverSong) || !name.equals(value.optString("title") + "\n" + value.optString("artist"))) return;
            // Leggere l'immagine e i suoi colori costa più di un fotogramma: lo fa un altro filo.
            new Thread(() -> {
                WatchSky.Cover cover = WatchSky.Cover.read(value.optString("jpeg"));
                runOnUi(() -> {
                    if (!name.equals(coverSong)) return;
                    if (cover != null) coverTries = Integer.MAX_VALUE;
                    if (cover != null || coverTries >= 4) showCover(cover);
                });
            }, "nexus-cover").start();
        }, true, () -> coverInFlight = false);
    }

    private void showCover(WatchSky.Cover cover) {
        scene.sky().setCover(cover);
        scene.pages.onCover(cover != null);
        scene.setTone(scene.sky().coverTone());
        scene.glowVolume(scene.pages.volume(), scene.pages.muted());
    }

    @Override public void media(String op, Object value) {
        boolean level = "volume".equals(op);
        // Un canale o un programma scelto prende il posto del volume generale.
        if (tuned.isEmpty() || !level && !"mute".equals(op)) audio.send(op, value);
        else if (tuned.startsWith(MixerChannels.PROGRAM)) audio.send("program", json("id", tuned.substring(MixerChannels.PROGRAM.length()), level ? "volume" : "muted", value));
        else audio.send("channel", json("id", tuned, level ? "gain" : "muted", level ? MixerChannels.fromPercent((int) value) : value));
    }

    @Override public void onAudio(JSONObject state) { if (!destroyed) showMedia(state); }

    /** Il PC non ha eseguito: un colpetto, e la pagina torna ai valori veri. */
    @Override public void onAudioRefused(boolean lost) {
        if (destroyed || !foreground) return;
        WatchTouch.feel(WatchTouch.EDGE);
        heard = "";
        if (heardState != null) showMedia(heardState);
        main.removeCallbacks(media);
        main.post(media);
    }

    @Override public void onVolume(int percent, boolean settled) { media("volume", percent); }

    // #endregion

    // #region Aggiornamento

    /** Si propone solo a riposo sulla prima pagina: mai sopra una domanda o mentre si comanda altro. */
    @Override public void onUpdateReady(String version, boolean asked) {
        if (!foreground || !online || question != null || scene.asking() || !asked && scene.page() != WatchPages.CORE && scene.page() != WatchStart.page(this)) return;
        WatchStage.Spec spec = new WatchStage.Spec();
        question = spec;
        spec.badge = "restart";
        spec.title = "Control " + version;
        spec.detail = "Nuova versione, già verificata";
        spec.yesGlyph = "restart";
        spec.yesDescription = "Installa la versione " + version;
        spec.ready = true;
        spec.no = () -> { updater.later(); leaveStage(); };
        spec.yes = () -> { if (question == spec && updater.allowed()) installUpdate(); };
        scene.ask(spec);
    }

    private void installUpdate() {
        WatchStage.Spec working = new WatchStage.Spec();
        question = working;
        working.energy = ControlCoreView.ENERGY_THINKING;
        working.badge = "restart";
        working.title = "Installo";
        working.detail = "";
        scene.ask(working);
        updater.install();
    }

    @Override public void lean(float x, float y) { scene.lean(x, y); }

    @Override public void metric(int index, View from) {
        if (!online || snapshot == null) return;
        scene.openSheet(metrics, from);
        if (scene.showing(metrics)) metrics.open(index);
    }

    @Override public void outputs(View from) {
        if (MixerChannels.master(heardState) != null) { scene.openSheet(mixer, from); mixer.open(tuned); levels.follow(); }
        else { scene.openSheet(outputs, from); outputs.open(); }
    }

    @Override public void equalizer(View from) {
        JSONObject target = WatchEqualizer.target(MixerChannels.master(heardState), tuned);
        if (target == null) return;
        equalizer.show(target);
        scene.openSheet(equalizer, from);
    }

    /** Su un'app la pressione lunga apre ciò che si può fare con lei; ovunque altrove il menu. */
    @Override public void onHeld(float x, float y) { if (scene.page() == WatchPages.APPS && apps.held(x, y)) return; onMenu(x, y); }

    private final Runnable quietVersion = () -> settings.setNote("");

    @Override public void onUpdateNote(String note) {
        settings.setNote(note);
        main.removeCallbacks(quietVersion);
        if (note.startsWith("È la") || note.startsWith("Il PC") || note.startsWith("Riprova")) main.postDelayed(quietVersion, OUTCOME_MS + 1_000L);
    }

    @Override public void onUpdateStopped(String reason) {
        question = null;
        if (reason.isEmpty()) { updater.later(); if (online) leaveStage(); }
        else outcome("Non aggiornata", reason);
    }

    // #endregion

    // #region Comandi con conferma

    /** La domanda aperta; cambia oggetto a ogni domanda, così una risposta in ritardo non tocca quella dopo. */
    private WatchStage.Spec question;
    private boolean counting;
    private String lastSecond = "";

    private void leaveStage() {
        question = null;
        counting = false;
        authenticator.cancelPending();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        scene.closeStage();
        if (snapshot != null) coreMood();
    }

    private interface Approved { void with(String ticket); }

    /** Domanda subito, piano firmato intanto: il tasto del sì si accende solo quando il PC ha dato il suo biglietto. */
    private void ask(WatchStage.Spec spec, String proof, String executeProof, String path, JSONObject body, Approved approved) {
        // Senza PIN sull'orologio il comando non potrebbe mai partire: lo si dice subito, invece di chiedere una conferma inutile.
        if (!getSystemService(android.app.KeyguardManager.class).isDeviceSecure()) { outcome("Serve un PIN", "Imposta il blocco schermo dell’orologio"); return; }
        question = spec;
        spec.no = this::leaveStage;
        scene.ask(spec);
        session.requestWithProof(proof, path, body, result -> {
            if (question != spec) return;
            JSONObject proposal = result.optJSONObject("proposal");
            String ticket = proposal == null ? "" : proposal.optString("id");
            if (ticket.isEmpty()) { failed(spec); return; }
            session.prefetchProof(executeProof);
            spec.ready = true;
            spec.yes = () -> authenticator.authenticateThen(() -> {
                if (question != spec) return;
                spec.ready = false;
                spec.no = null;
                spec.energy = ControlCoreView.ENERGY_THINKING;
                scene.ask(spec);
                approved.with(ticket);
            });
            scene.ask(spec);
        }, true, () -> failed(spec));
    }

    private void failed(WatchStage.Spec spec) {
        if (question != spec) return;
        outcome("Non riuscito", "Nulla è cambiato");
    }

    /** L'esito lo racconta il nucleo, nella stessa scena: nessun messaggio copre le pagine. Poi si torna da soli. */
    private void outcome(String title, String detail) {
        if (!online) return;
        counting = false;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        scene.setRing(0L, 0L);
        WatchStage.Spec spec = new WatchStage.Spec();
        question = spec;
        spec.title = title;
        spec.detail = detail;
        scene.ask(spec);
        main.postDelayed(() -> { if (question == spec) leaveStage(); }, OUTCOME_MS + detail.length() * 28L);
    }

    private WatchStage.Spec stop(String title, String detail, String yes) {
        WatchStage.Spec spec = new WatchStage.Spec();
        spec.tone = NexusUi.DANGER;
        spec.badge = "power";
        spec.title = title;
        spec.detail = detail;
        spec.yesGlyph = "power";
        spec.yesDescription = yes;
        spec.danger = true;
        return spec;
    }

    @Override public void toggleAi() {
        int ai = AiPower.state(snapshot);
        if (AiPower.canStart(ai)) { PowerPace.begin(PowerPace.AI); start("ai-start"); return; }
        if (!AiPower.canStop(ai)) return;
        WatchStage.Spec spec = stop("Spegnere l’AI?", "Il PC resta acceso", "Spegni l’AI");
        ask(spec, "service-plan", "service-execute", "/api/system/service/plan", json("action", "ai-stop"), ticket -> service(ticket, spec, null));
    }

    @Override public void turned() { if (snapshot != null) coreMood(); }

    @Override public void share(String part, boolean on) {
        Runnable refused = () -> accessDone(WatchTouch.REFUSED);
        Runnable send = () -> PublicAccess.share(session, part, on, () -> accessDone(WatchTouch.DONE), refused);
        if (on) authenticator.unlockedThen(send, refused); else send.run();
    }

    /** Aprire agli altri accende anche ciò che serve, come sul telefono. */
    @Override public void openTo(String... parts) {
        WatchTouch.feel(WatchTouch.PRESS);
        Runnable refused = () -> accessDone(WatchTouch.REFUSED);
        authenticator.unlockedThen(() -> PublicAccess.choose(session, true, parts, this::opened, refused), refused);
        accessShown();
    }

    @Override public void closePublic() {
        WatchTouch.feel(WatchTouch.PRESS);
        PublicAccess.close(session, () -> accessDone(WatchTouch.DONE), () -> accessDone(WatchTouch.REFUSED));
        accessShown();
    }

    private void opened() {
        accessDone(WatchTouch.DONE);
        if (!PublicAccess.open(snapshot)) return;
        boolean whole = PublicAccess.shares(snapshot, PublicAccess.SEARCH) && PublicAccess.shares(snapshot, PublicAccess.IMAGES);
        if (AiPower.canStart(AiPower.state(snapshot))) {
            if (whole) { AllPower.begin(AllPower.ALL_ON); start("all-start"); return; }
            PowerPace.begin(PowerPace.AI);
            start("ai-start");
        }
        scene.pages.wakeShared();
    }

    private void accessDone(int touch) { WatchTouch.feel(touch); accessShown(); }

    private void accessShown() {
        if (snapshot == null) return;
        scene.pages.update(snapshot);
        scene.pages.access(snapshot);
        if (!scene.asking()) coreMood();
    }

    /** Chiesto a voce: la durata l'ha detta chi parla e si conferma nella scena. */
    private void openPublic(int minutes) {
        WatchStage.Spec spec = new WatchStage.Spec();
        spec.tone = WatchStage.WARM;
        spec.badge = spec.yesGlyph = "people";
        spec.title = "Aprire l’AI a tutti?";
        spec.detail = minutes > 0 ? "Fino alle " + Formats.clock(System.currentTimeMillis() + minutes * 60_000L) : "Senza scadenza";
        spec.yesDescription = "Apri a tutti";
        ask(spec, "service-plan", "service-execute", "/api/system/service/plan", json("action", "public-open", "minutes", minutes), ticket ->
            session.requestWithProof("service-execute", "/api/system/service/execute", json("ticketId", ticket, "approved", true), result -> {
                PublicAccess.settled(true);
                if (question == spec) leaveStage();
                if (snapshot != null) opened();
            }, true, () -> failed(spec)));
    }

    @Override public void toggleAll() {
        if (AllPower.overall(AiPower.state(snapshot), AllPower.research(snapshot), AllPower.images(snapshot)) != AllPower.ALL_ON) {
            AllPower.begin(AllPower.ALL_ON);
            start("all-start");
            return;
        }
        WatchStage.Spec spec = stop("Spegnere tutto?", PublicAccess.open(snapshot) ? "AI, web, immagini e pubblico" : "AI, ricerca web e immagini", "Spegni tutto");
        ask(spec, "service-plan", "service-execute", "/api/system/service/plan", json("action", "all-stop"),
            ticket -> { AllPower.begin(AllPower.ALL_OFF); PublicAccess.withAll(snapshot); service(ticket, spec, () -> { AllPower.cancel(); PublicAccess.forget(); }); });
    }

    /** Ricerca e immagini si riaccendono in un attimo e non fermano nulla: nessuna domanda, come sul telefono. */
    @Override public void toggleSearch(boolean on) {
        scene.pages.update(snapshot);
        signed(on ? "search-start" : "search-stop", () -> partFailed("Ricerca web"));
    }

    @Override public void toggleImages(boolean on) {
        scene.pages.update(snapshot);
        session.request("POST", "/api/resources/action", json("action", on ? "images-start" : "images-stop"), true, result -> { }, true, () -> partFailed("Immagini"));
    }

    private void partFailed(String part) {
        scene.pages.forget();
        if (snapshot != null) scene.pages.update(snapshot);
        outcome("Non riuscito", part + ": nulla è cambiato");
    }

    /** Accendere non toglie nulla: parte subito, sempre con la firma della chiave dell'orologio. */
    private void start(String action) {
        AiPower.markPending(AiPower.READY);
        scene.pages.update(snapshot);
        coreMood();
        signed(action, () -> { AllPower.cancel(); outcome("Non riuscito", "L’AI è rimasta spenta"); });
    }

    private void signed(String action, Runnable undo) {
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", action), result -> {
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) { undo.run(); return; }
            session.requestWithProof("service-execute", "/api/system/service/execute",
                json("ticketId", proposal.optString("id"), "approved", true), done -> { }, true, undo);
        }, true, undo);
    }

    private void service(String ticket, WatchStage.Spec spec, Runnable undo) {
        session.requestWithProof("service-execute", "/api/system/service/execute", json("ticketId", ticket, "approved", true), result -> {
            PowerPace.end(PowerPace.AI);
            AiPower.markPending(AiPower.PAUSED);
            if (question == spec) leaveStage();
        }, true, () -> { if (undo != null) undo.run(); failed(spec); });
    }

    @Override public void power(boolean shutdown) {
        String busy = PcPower.aiBusy(snapshot) ? "L’AI sta ancora rispondendo" : "";
        WatchStage.Spec spec = stop(shutdown ? "Spegnere il PC?" : "Riavviare il PC?", busy, shutdown ? "Spegni il computer" : "Riavvia il computer");
        if (!shutdown) {
            spec.tone = WatchStage.WARM;
            spec.badge = spec.yesGlyph = "restart";
            spec.danger = false;
        }
        ask(spec, "power-plan", "power-execute", "/api/system/power/plan", json("action", shutdown ? "shutdown" : "restart"), ticket ->
            execute(ticket, spec, result -> {
                PcPower.record(this, shutdown, Math.max(0, result.optInt("delaySeconds", 5)));
                session.prefetchProof("power-abort");
                if (question == spec) countdown(shutdown);
            }));
    }

    private void execute(String ticket, WatchStage.Spec spec, ConsoleSession.ObjectCallback done) {
        session.requestWithProof("power-execute", "/api/system/power/execute", json("ticketId", ticket, "approved", true), done, true, () -> failed(spec));
    }

    @Override public void timer(View from) { if (online) { scene.openSheet(timer, from); timer.open(snapshot); } }

    /** Stessa conferma dello spegnimento; la durata è dentro il piano firmato, non si cambia dopo il sì. */
    private void powerIn(boolean shutdown, int minutes) {
        String at = Formats.clock(System.currentTimeMillis() + minutes * 60_000L);
        WatchStage.Spec spec = stop((shutdown ? "Spegnere alle " : "Riavviare alle ") + at + "?", "", (shutdown ? "Spegni" : "Riavvia") + " il computer alle " + at);
        spec.tone = WatchStage.WARM;
        spec.badge = spec.yesGlyph = "timer";
        spec.danger = false;
        ask(spec, "power-plan", "power-execute", "/api/system/power/plan", json("action", shutdown ? "shutdown" : "restart", "afterMinutes", minutes), ticket ->
            execute(ticket, spec, result -> { if (question == spec) outcome("Timer attivo", (shutdown ? "Il PC si spegne alle " : "Il PC si riavvia alle ") + at); }));
    }

    private void keepOn() {
        scene.closeSheet();
        session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), result -> { PcPower.clear(this); outcome("Timer fermato", "Il PC resta acceso"); },
            true, () -> outcome("Non riuscito", "Il timer è ancora attivo"));
    }

    private void countdown(boolean shutdown) {
        counting = true;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WatchStage.Spec spec = new WatchStage.Spec();
        question = spec;
        spec.tone = shutdown ? NexusUi.DANGER : WatchStage.WARM;
        spec.energy = ControlCoreView.ENERGY_THINKING;
        spec.counter = secondsLeft();
        spec.title = shutdown ? "Il PC si spegne" : "Il PC si riavvia";
        spec.detail = "Puoi ancora fermarlo";
        spec.single = "Annulla";
        spec.singleGlyph = "stop";
        spec.singleAction = () -> abort(spec);
        scene.ask(spec);
        long now = SystemClock.uptimeMillis();
        scene.setRing(now, now + Math.max(0L, PcPower.downAt(this) - System.currentTimeMillis()));
        tick(spec, shutdown);
    }

    private String secondsLeft() { return String.valueOf(Math.max(0L, (PcPower.downAt(this) - System.currentTimeMillis() + 999) / 1000)); }

    private void tick(WatchStage.Spec spec, boolean shutdown) {
        if (question != spec || !counting) return;
        String seconds = secondsLeft();
        if (!seconds.equals(lastSecond)) WatchTouch.feel(WatchTouch.FINE);
        lastSecond = seconds;
        scene.setCounter(seconds);
        if (!"0".equals(seconds)) { main.postDelayed(() -> tick(spec, shutdown), 200L); return; }
        counting = false;
        spec.counter = null;
        spec.badge = shutdown ? "power" : "restart";
        spec.detail = "Tempo scaduto";
        spec.pc = ControlCoreView.PC_DARK;
        spec.singleAction = null;
        scene.ask(spec);
    }

    private void abort(WatchStage.Spec spec) {
        spec.singleAction = null;
        spec.detail = "Annullo…";
        scene.ask(spec);
        session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), result -> {
            PcPower.clear(this);
            if (question != spec) return;
            outcome("Annullato", "Il PC resta acceso");
        }, true, () -> {
            if (question != spec || !counting) return;
            spec.detail = "Non riuscito, riprova";
            spec.singleAction = () -> abort(spec);
            scene.ask(spec);
        });
    }

    // #endregion
}