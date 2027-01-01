package local.nexus.console;

import local.nexus.console.ui.Motion;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusSystemBars;

import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.MotionEvent;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;

import org.json.JSONObject;

/**
 * Centro di comando privato per monitorare e controllare la workstation NexusNXS.
 *
 * L'Activity coordina soltanto: ciclo di vita, macchina a stati delle
 * schermate (connessione → dashboard ↔ conferma, varco offline), navigazione
 * Indietro, telemetria e riconnessione. Il resto vive in classi dedicate:
 * <ul>
 *   <li>{@link ConsoleSession}: token cifrato e ruotato, firme hardware, HTTPS;</li>
 *   <li>{@link LiveTelemetry}: flusso eventi autenticato in primo piano;</li>
 *   <li>{@link ConsoleShell}: finestra edge-to-edge, transizioni, dock;</li>
 *   <li>{@link DashboardScreen} con Panoramica, App ({@link DesktopApps}), Nucleo, Audio e Sistema;</li>
 *   <li>{@link PowerConfirmations} e {@link OfflineGate}: comandi sensibili e varco;</li>
 *   <li>pacchetto {@code ui}: kit visivo, viste disegnate e profilo di movimento.</li>
 * </ul>
 */
public final class NativeMainActivity extends androidx.activity.ComponentActivity implements
        ConsoleSession.Host, ConsoleShell.Host, DashboardScreen.Host, DesktopApps.Host, LiveTelemetry.Listener {
    static final int SCREEN_CONNECTING = 0, SCREEN_DASHBOARD = 1, SCREEN_POWER = 3, SCREEN_OFFLINE = 4;
    private static final long LIVE_REFRESH_MS = 750L;

    private volatile boolean destroyed;
    private volatile boolean foreground;
    private volatile int currentScreen = SCREEN_CONNECTING;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Motion motion = new Motion(() -> !destroyed && foreground);
    private NexusUi ui;
    private ConsoleSession session;
    private LiveTelemetry live;
    private ConsoleShell shell;
    private DashboardScreen dashboard;
    private DesktopApps apps;
    private OfflineGate gate;
    private ConnectingScreen connecting;
    private Opening opening;
    private PowerConfirmations power;
    private DeviceAuthenticator authenticator;
    private ControlUpdater updater;
    private AgentStatus agentStatus;
    private ResourcePanel resourcePanel;
    private OperationalAlerts alerts;
    private FrameBudgetMonitor frameBudgetMonitor;
    private OnBackPressedCallback backNavigation;
    private boolean dashboardVisible;
    private JSONObject lastSecuritySummary;
    private long lastSecurityEventAt = -1L;
    private boolean telemetryInFlight;
    private boolean coldStartShown;
    private boolean dashboardLoadInFlight;
    private boolean securityRefreshInFlight;
    private int telemetryFailures;
    private long lastTelemetryAt;
    private long lastSecurityAt;

    private final Runnable reconnect = () -> {
        if (destroyed || !foreground || session.rotationInFlight()) return;
        if (!session.signedIn()) {
            connecting.advance(Opening.LINKED);
            session.bootstrapConsole();
        } else restoreAuthenticatedScreen();
    };
    private final Runnable refresh = () -> {
        if (!destroyed && foreground && !session.rotationInFlight() && currentScreen == SCREEN_DASHBOARD && session.signedIn()) refreshDashboard();
    };
    private final Runnable securityRefresh = () -> {
        if (destroyed || !session.signedIn() || !foreground || securityRefreshInFlight) return;
        if (session.rotationInFlight()) { scheduleSecurityRefresh(); return; }
        securityRefreshInFlight = true;
        session.request("GET", "/api/security/summary", null, true, summary -> {
            securityRefreshInFlight = false;
            JSONObject counts = summary.optJSONObject("counts");
            int critical = counts == null ? 0 : counts.optInt("critical");
            // Avviso concreto (cosa è successo), solo per eventi nuovi e non causati da questo telefono;
            // la prima lettura fa da riferimento. Senza eventi critici nelle 24 ore l'avviso sparisce.
            if (lastSecurityEventAt >= 0) {
                JSONObject event = SecurityAlerts.newestCritical(summary, lastSecurityEventAt, summary.optString("currentDeviceId"));
                if (event != null) alerts.notifyUser("security", SecurityAlerts.describe(event));
            }
            if (critical == 0) alerts.cancel("security");
            lastSecurityEventAt = Math.max(lastSecurityEventAt, SecurityAlerts.newestAt(summary));
            lastSecuritySummary = summary;
            lastSecurityAt = System.currentTimeMillis();
            if (currentScreen == SCREEN_DASHBOARD) dashboard.updateSecurityOverview(summary);
            power.offerAdmission(summary.optJSONArray("admissions"));
            scheduleSecurityRefresh();
        }, true, () -> {
            securityRefreshInFlight = false;
            if (currentScreen == SCREEN_DASHBOARD && lastSecurityAt == 0) dashboard.showSecurityUnavailable();
            scheduleSecurityRefresh();
        });
    };

    private void scheduleSecurityRefresh() {
        main.removeCallbacks(securityRefresh);
        if (!destroyed && foreground) main.postDelayed(securityRefresh, 15_000);
    }

    /** Tra Wi-Fi e rete mobile il telefono resta un attimo senza collegamento: solo se dura si lascia la pagina. */
    private static final long HANDOVER_MS = 3_500L;
    private final Runnable networkGone = () -> {
        if (!destroyed && foreground && !networked()) showOffline();
    };

    boolean networked() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        Network active = manager.getActiveNetwork();
        NetworkCapabilities capabilities = active == null ? null : manager.getNetworkCapabilities(active);
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network network) {
            main.removeCallbacks(networkGone);
            main.postDelayed(() -> {
                if (destroyed || !foreground) return;
                if (session.rotationInFlight()) return;
                if (currentScreen == SCREEN_DASHBOARD && dashboardVisible) main.post(refresh);
                // Una variazione di rete non deve chiudere la conferma di un
                // comando né sovrascrivere il ritorno dall'autenticazione.
                else if (currentScreen != SCREEN_POWER) { if (gate.isRendered()) gate.nudge(); else reconnect.run(); }
            }, 180);
        }
        @Override public void onLost(Network network) {
            main.postDelayed(() -> {
                if (destroyed || !foreground || networked()) return;
                if (currentScreen == SCREEN_DASHBOARD && dashboardVisible) dim();
                main.removeCallbacks(networkGone);
                main.postDelayed(networkGone, currentScreen == SCREEN_POWER || dashboardVisible ? HANDOVER_MS : 0L);
            }, 250);
        }
    };

    // #region Ciclo di vita

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        PowerPace.open(this);
        PowerTouch.open(this);
        // onCreate costruisce gia la prima superficie visibile; onPause resta il
        // confine che arresta clock e richieste ricorrenti in background.
        foreground = true;
        // Nessuna finestra di altre app può coprire un comando, e l'elenco delle app recenti non mostra lo stato del PC.
        if (android.os.Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        NexusSystemBars.applyFrosted(getWindow());
        configureMotionProfile();
        frameBudgetMonitor = new FrameBudgetMonitor(this, (constrained, slowRatio) -> {
            boolean changed = motion.setFrameConstrained(constrained) | motion.setMinimal(frameBudgetMonitor.isMinimal());
            if (changed && shell != null) shell.invalidateMotion();
        });
        SharedPreferences preferences = getPreferences(MODE_PRIVATE);
        retireAppIcons(preferences);
        ui = new NexusUi(this, motion);
        alerts = new OperationalAlerts(this);
        alerts.prepareNotifications();
        session = new ConsoleSession(this, preferences, this);
        live = new LiveTelemetry(session, this, this);
        authenticator = new DeviceAuthenticator(this);
        preferences.edit().remove("safeActionHistoryV1").apply();
        power = new PowerConfirmations(this, ui, session, authenticator, alerts);
        shell = new ConsoleShell(this, ui, power.powerActions(), this);
        power.attach(shell);
        connecting = new ConnectingScreen(shell);
        opening = new Opening(this);
        apps = new DesktopApps(ui, session, main, this);
        updater = new ControlUpdater(this, ui, session, main);
        agentStatus = new AgentStatus(ui, session, main, () -> foreground && !destroyed && currentScreen == SCREEN_DASHBOARD);
        resourcePanel = new ResourcePanel(ui, session, main, () -> foreground && !destroyed && currentScreen == SCREEN_DASHBOARD);
        resourcePanel.care().setRestore(power);
        dashboard = new DashboardScreen(shell, ui, preferences, apps, power, updater, agentStatus, resourcePanel, this);
        captureSectionLink(getIntent());
        dashboard.restoreNavigation(saved != null);
        preselectPending();
        dusk = new HomeDusk(this, main, this::nightfall);
        gate = new OfflineGate(this, shell, ui, session, authenticator, main);
        setContentView(shell.root);
        // Il primo fotogramma è già la scena d'avvio: la finestra d'avvio di Android sparisce sotto, senza un suo congedo.
        if (android.os.Build.VERSION.SDK_INT >= 31) getSplashScreen().setOnExitAnimationListener(android.window.SplashScreenView::remove);
        registerSystemBackNavigation();
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(networkCallback);
        motion.onRest(resting -> live.pace(resting ? 3_000 : 1_000));
        showConnecting();
        main.postDelayed(securityRefresh, 3_000);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        motion.stir();
        if (updater != null) updater.backOnScreen();
        ConsoleNotifications.appInForeground = true;
        NotificationWatchJob.cancel(this);
        consumeNotificationLink(getIntent());
        if (frameBudgetMonitor != null) frameBudgetMonitor.start();
        if (session.rotateSessionIfDue(this::resumeForegroundRefreshes)) return;
        resumeForegroundRefreshes();
    }

    private long pausedAt;

    private void resumeForegroundRefreshes() {
        if (destroyed || !foreground || session.rotationInFlight()) return;
        // Il dialog credenziali mette in pausa l'Activity: al ritorno la conferma resta com'era. Dopo un'assenza vera è
        // lei a mostrare l'esito arrivato nel frattempo o a rientrare: non resta mai ferma.
        long away = pausedAt == 0L ? 0L : android.os.SystemClock.elapsedRealtime() - pausedAt;
        pausedAt = 0L;
        // Dopo un'assenza lunga la pagina di prima non dice più nulla di certo: si rientra dall'avvio, nello stesso punto.
        if (currentScreen == SCREEN_DASHBOARD && dashboardVisible && session.signedIn() && Opening.stale(away)) showConnecting(true);
        if (currentScreen == SCREEN_OFFLINE) gate.returned(away);
        if (currentScreen == SCREEN_POWER) power.resumed(away);
        else if (!session.signedIn()) main.post(reconnect);
        else if (currentScreen == SCREEN_DASHBOARD && dashboardVisible) {
            relayoutDashboard();
            main.post(this::openPendingSection);
            main.removeCallbacks(refresh);
            startLiveTelemetry();
            main.post(refresh);
        }
        else main.post(reconnect);
        if (session.signedIn()) main.post(securityRefresh);
        if (session.signedIn()) syncNotificationCursor();
        if (agentStatus != null) agentStatus.resume();
        if (resourcePanel != null) resourcePanel.resume();
    }

    /**
     * Allinea il cursore eventi al ritorno in primo piano: una risposta pronta
     * non va più notificata, un consenso ancora aperto sì.
     */
    private void syncNotificationCursor() {
        long cursor = ConsoleNotifications.cursor(this);
        String instance = ConsoleNotifications.instance(this);
        String path = cursor >= 0 && !instance.isEmpty()
            ? "/api/notifications/events?since=" + cursor + "&instance=" + Uri.encode(instance)
            : "/api/notifications/events";
        session.request("GET", path, null, true, result -> ConsoleNotifications.deliver(this, result, true), true);
    }

    private void consumeNotificationLink(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (!ConsoleNotifications.isKnownLink(data)) return;
        intent.setData(null);
        boolean consent = ConsoleNotifications.LINK_CONSENT.equals(data.toString());
        if (!consent) ConsoleNotifications.cancelResponse(this);
        if (consent) return;
        Notice.show(this, "Risposta pronta: la trovi nella conversazione NexusNXS.");
    }

    @Override protected void onStart() { super.onStart(); SelfUpdate.opened(); }

    @Override protected void onStop() {
        super.onStop();
        if (session.signedIn()) SelfUpdate.left(this);
        if (updater != null && !isChangingConfigurations()) updater.leftScreen(screen() == SCREEN_DASHBOARD);
    }

    @Override protected void onPause() {
        dashboard.persistNavigation();
        foreground = false;
        pausedAt = android.os.SystemClock.elapsedRealtime();
        if (agentStatus != null) agentStatus.pause();
        if (resourcePanel != null) resourcePanel.pause();
        ConsoleNotifications.appInForeground = false;
        // Ascolto in background a bassa frequenza: solo con sessione e permesso.
        if (session.signedIn() && !isChangingConfigurations()) NotificationWatchJob.start(this, dashboard.awaiting());
        if (frameBudgetMonitor != null) frameBudgetMonitor.stop();
        stopLiveTelemetry();
        main.removeCallbacks(refresh);
        main.removeCallbacks(securityRefresh);
        // Un passaggio tra pagine a metà non deve restare disegnato sopra quella vera al ritorno.
        shell.dropBack();
        shell.mark().drop();
        gate.rest();
        dusk.stop();
        shell.settleContent();
        super.onPause();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureSectionLink(intent);
        if (!pendingSection.isEmpty()) {
            // Pannello già a schermo: lo cambia openPendingSection, che riparte dall'alto e anima il passaggio.
            if (currentScreen == SCREEN_DASHBOARD && dashboardVisible) { main.post(this::openPendingSection); return; }
            preselectPending();
        }
        reconnect.run();
    }

    /** Le app del PC non stanno più sulla Home del telefono: una volta sola spegne le icone messe dalle versioni precedenti. */
    private void retireAppIcons(SharedPreferences preferences) {
        if (preferences.getBoolean("retired.app-icons", false)) return;
        android.content.pm.ShortcutManager manager = getSystemService(android.content.pm.ShortcutManager.class);
        new Thread(() -> {
            try {
                java.util.List<String> placed = new java.util.ArrayList<>();
                for (android.content.pm.ShortcutInfo icon : manager.getPinnedShortcuts()) if (icon.getId().startsWith("pc-app:")) placed.add(icon.getId());
                manager.removeAllDynamicShortcuts();
                if (!placed.isEmpty()) manager.disableShortcuts(placed);
                preferences.edit().putBoolean("retired.app-icons", true).remove("retired.images").apply();
            } catch (RuntimeException locked) { /* telefono appena acceso: si riprova al prossimo avvio */ }
        }, "nexus-retire-icons").start();
    }

    // #region Notifiche che aprono una sezione

    private String pendingSection = "";

    private void preselectPending() {
        if (!pendingSection.isEmpty()) dashboard.preselect(pendingSection);
    }

    private void openPendingSection() {
        // Una scorciatoia agisce sullo stato vero: aspetta che il PC abbia risposto.
        if (destroyed || !dashboardVisible || currentScreen != SCREEN_DASHBOARD) return;
        // L’assistente aperto senza passare da qui ha lasciato una domanda da fare.
        String owed = AssistantStage.takeOwed();
        if (!owed.isEmpty()) { power.ask(owed); return; }
        if (pendingSection.isEmpty()) return;
        if (ConsoleNotifications.SHORTCUT_ASSISTANT.equals(pendingSection)) {
            pendingSection = "";
            openAssistant();
            return;
        }
        if (ConsoleNotifications.SHORTCUT_WAKE.equals(pendingSection)) {
            pendingSection = "";
            Notice.show(this, "Il PC è già acceso.");
            return;
        }
        if (ConsoleNotifications.SHORTCUT_AI.equals(pendingSection)) {
            // Riquadro del telefono: spento si accende dopo lo sblocco, acceso passa dalla solita conferma.
            if (AiPower.canStart(AiPower.state(dashboard.snapshot()))) {
                pendingSection = "";
                dashboard.openSection("Nucleo");
                confirmThen(power::startAi);
                return;
            }
            pendingSection = ConsoleNotifications.SHORTCUT_AI_STOP;
        }
        if (ConsoleNotifications.SHORTCUT_AI_STOP.equals(pendingSection)) {
            // Motore acceso: la solita conferma con sblocco. Già spento: il Nucleo, dove lo si vede e si riaccende.
            boolean canStop = AiPower.canStop(AiPower.state(dashboard.snapshot()));
            pendingSection = canStop ? "" : "Nucleo";
            if (canStop) { power.planAi("ai-stop"); return; }
        }
        if (dashboard.openSection(pendingSection)) pendingSection = "";
        else main.postDelayed(this::openPendingSection, 250);
    }

    private void captureSectionLink(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        // Scorciatoia dell'icona (pressione lunga): apre la sezione scelta, nient'altro.
        String shortcut = ConsoleNotifications.sectionForLink(data);
        if (!shortcut.isEmpty()) {
            intent.setData(null);
            pendingSection = shortcut;
            return;
        }
        // Notifica "Nuovo dispositivo collegato": la sezione Sistema con i dispositivi autorizzati.
        if (data != null && ConsoleNotifications.LINK_DEVICES.equals(data.toString())) {
            intent.setData(null);
            ConsoleNotifications.cancelDevicePaired(this);
            pendingSection = DashboardScreen.SYSTEM;
            // Una richiesta in attesa si mostra subito, non al prossimo giro.
            main.removeCallbacks(securityRefresh);
            main.postDelayed(securityRefresh, 600);
            return;
        }
        // Notifica "Server sotto carico": la sezione Sistema, con risorsa e processo più pesante in cima.
        if (data != null && ConsoleNotifications.LINK_LOAD.equals(data.toString())) {
            intent.setData(null);
            ConsoleNotifications.cancelHighLoad(this);
            pendingSection = DashboardScreen.SYSTEM;
            return;
        }
        // Notifica "Consenso richiesto": la Panoramica, dove la scheda dell'agente mostra le modifiche e «Rifiuta dal telefono».
        if (data != null && ConsoleNotifications.LINK_CONSENT.equals(data.toString())) {
            intent.setData(null);
            pendingSection = DashboardScreen.HOME;
            if (agentStatus != null) agentStatus.resume();
            return;
        }
        // «Aggiorna ora» dalla notifica: la Panoramica, con l'installazione verificata avviata subito.
        if (data != null && ConsoleNotifications.LINK_UPDATE_INSTALL.equals(data.toString())) {
            intent.setData(null);
            ConsoleNotifications.cancelControlUpdate(this);
            if (updater != null) updater.checkAndInstall();
            pendingSection = DashboardScreen.HOME;
            return;
        }
        // Notifica "Aggiornamento di Control pronto": la Panoramica, con la scheda Aggiornamento ricontrollata subito.
        if (data != null && ConsoleNotifications.LINK_UPDATE.equals(data.toString())) {
            intent.setData(null);
            ConsoleNotifications.cancelControlUpdate(this);
            if (updater != null) updater.check(true);
            pendingSection = DashboardScreen.HOME;
            return;
        }
        // Notifica "Runtime AI da aggiornare": la sezione Sistema, dove la riga Runtime AI spiega la scadenza.
        if (data != null && ConsoleNotifications.LINK_SYSTEM.equals(data.toString())) {
            intent.setData(null);
            ConsoleNotifications.cancelRuntimeSecurity(this);
            pendingSection = DashboardScreen.SYSTEM;
        }
    }

    // #endregion

    @Override public void onConfigurationChanged(android.content.res.Configuration configuration) {
        dashboard.rememberDashboardPosition();
        super.onConfigurationChanged(configuration);
        configureMotionProfile();
        if (frameBudgetMonitor != null) frameBudgetMonitor.refreshBudget();
        if (!destroyed && foreground) relayoutDashboard();
        // Il varco offline cambia impaginazione tra verticale e orizzontale: lo ridisegna senza nuovi controlli.
        if (!destroyed && foreground && gate != null) gate.relayout();
    }

    @SuppressWarnings("deprecation")
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        // Era una finestra aperta da Control (sblocco, scelta di un file): non è un'assenza.
        pausedAt = 0L;
        if (requestCode == ASSISTANT) {
            String then = AssistantStage.takeOwed();
            if (!then.isEmpty()) main.postDelayed(() -> { if (foreground && dashboardShowing()) power.ask(then); }, 160L);
            return;
        }
        if (resourcePanel != null && resourcePanel.files().onPicked(requestCode, resultCode, data)) return;
        authenticator.handleResult(requestCode, resultCode);
    }

    @Override protected void onDestroy() {
        destroyed = true;
        ServerDay.stopVoice();
        if (frameBudgetMonitor != null) frameBudgetMonitor.stop();
        stopLiveTelemetry();
        authenticator.cancelPending();
        main.removeCallbacksAndMessages(null);
        try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(networkCallback); } catch (Exception ignored) { }
        session.shutdown();
        live.shutdown();
        super.onDestroy();
    }

    /** RAM ridotta, risparmio energetico e frequenza dello schermo scelgono il profilo di movimento. */
    private void configureMotionProfile() {
        motion.configure(this, frameBudgetMonitor != null && frameBudgetMonitor.isConstrained());
    }

    // #endregion

    // #region Navigazione Indietro

    private void registerSystemBackNavigation() {
        backNavigation = new OnBackPressedCallback(false) {
            private float startY;
            @Override public void handleOnBackStarted(BackEventCompat event) {
                if (shell.mark().out()) return;
                shell.content.animate().cancel();
                startY = event.getTouchY();
                if (currentScreen == SCREEN_DASHBOARD) dashboard.beginBack();
            }
            @Override public void handleOnBackProgressed(BackEventCompat event) {
                float progress = Math.max(0f, Math.min(1f, event.getProgress()));
                if (shell.mark().out()) { shell.mark().follow(1f - .22f * progress); return; }
                boolean left = event.getSwipeEdge() == BackEventCompat.EDGE_LEFT;
                // Con la ricerca aperta si torna all'elenco delle app, non alla Panoramica: cedono solo i risultati.
                if (currentScreen == SCREEN_DASHBOARD && apps.searching()) { apps.leanSearch(progress); return; }
                if (shell.backShowing()) shell.backDrag(progress, left, (event.getTouchY() - startY) / Math.max(1f, shell.scroll.getHeight()));
                else shell.backProgress(progress, left);
                if (currentScreen == SCREEN_DASHBOARD) dashboard.previewBack(progress);
            }
            @Override public void handleOnBackCancelled() {
                if (shell.mark().out()) { shell.mark().settle(true); return; }
                apps.settleSearch();
                shell.backCancelled();
                dashboard.resetBackPreview();
            }
            @Override public void handleOnBackPressed() {
                if (shell.mark().out()) { shell.mark().settle(false); return; }
                if (currentScreen == SCREEN_DASHBOARD && apps.leaveSearch()) return;
                shell.settleContent();
                dashboard.resetBackPreview();
                navigateBack();
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backNavigation);
        updateBackNavigation();
    }

    private void updateBackNavigation() {
        if (backNavigation != null) backNavigation.setEnabled(currentScreen == SCREEN_POWER
            || (currentScreen == SCREEN_DASHBOARD && (!dashboard.atHome() || shell.mark().out())));
    }

    @Override public boolean lift(LiftedMark.Cargo cargo) { return shell.liftApp(cargo); }

    @Override public void onMarkLifted(boolean out) {
        updateBackNavigation();
        // L'ultima ora si chiede solo quando si guarda chi pesa.
        if (out && !shell.mark().carrying()) session.request("GET", "/api/system/programs/hour", null, true, shell.mark()::remember, true);
    }

    private void navigateBack() {
        if (currentScreen == SCREEN_POWER) {
            cancelPowerConfirmation();
            return;
        }
        if (currentScreen == SCREEN_DASHBOARD && !dashboard.atHome()) {
            dashboard.goBack();
            return;
        }
        // Dalla Panoramica il ritorno alla Home resta gestito da Android.
        backNavigation.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
    }

    @Override public void onUserInteraction() { super.onUserInteraction(); motion.stir(); }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (shell != null && shell.routePageDrag(event, currentScreen == SCREEN_DASHBOARD, super::dispatchTouchEvent)) return true;
        return super.dispatchTouchEvent(event);
    }

    // #endregion

    // #region Schermate

    private static final float LATE_ALPHA = .55f;

    /** Dati in ritardo: la pagina si abbassa di luce, i comandi del PC aspettano e tutto torna alla prima lettura. */
    private void dim() {
        dimmed = true;
        refreshDock(true);
        glow(LATE_ALPHA);
    }

    private boolean dimmed;

    private void glow(float alpha) {
        shell.content.animate().alpha(alpha).setDuration(motion.duration(local.nexus.motion.NexusMotion.CONTENT_SWAP)).setInterpolator(motion.standard()).start();
    }

    /** Il PC è spento e si è in casa: lo si sa prima che le strade più lente si arrendano. */
    private HomeDusk dusk;

    void nightfall() {
        if (destroyed || !foreground || dashboardVisible || currentScreen != SCREEN_DASHBOARD || !session.signedIn() || opening.ready()) return;
        gate.darken();
        main.postDelayed(() -> { if (foreground && !dashboardVisible && currentScreen == SCREEN_DASHBOARD && !opening.ready()) showOffline(); }, opening.left());
    }

    private void showConnecting() { showConnecting(false); }

    /** {@code back}: si torna dopo un'assenza, e la pagina di prima non deve vedersi nemmeno mentre se ne va. */
    private void showConnecting(boolean back) {
        dashboard.rememberDashboardPosition();
        if (dashboardVisible && !back) shell.launchFromEmblem();
        currentScreen = SCREEN_CONNECTING;
        dashboardVisible = false;
        main.removeCallbacks(refresh);
        main.removeCallbacks(enter);
        stopLiveTelemetry();
        undim();
        opening.begin(coldStartShown);
        connecting.show(!networked() ? 0 : session.signedIn() ? Opening.PAIRED : Opening.LINKED, coldStartShown);
        coldStartShown = true;
        refreshDock(false);
    }

    /** Ripristina una superficie consultiva dopo bootstrap o cambio rete. */
    private void restoreAuthenticatedScreen() {
        if (destroyed || !foreground) return;
        loadDashboard();
    }

    /** Con il PC acceso la risposta arriva prima, e non si chiede nulla a nessuno. */
    private static final long EAR_MS = 700L;
    private final Runnable ear = () -> { if (foreground && !destroyed && !dashboardVisible && currentScreen == SCREEN_DASHBOARD && session.signedIn()) gate.listen(); };

    private void loadDashboard() {
        currentScreen = SCREEN_DASHBOARD;
        if (dashboardLoadInFlight || telemetryInFlight) return;
        dashboardLoadInFlight = true;
        int mine = ++load;
        if (networked()) connecting.advance(Opening.PAIRED);
        refreshDock(false);
        // Tutte le strade insieme: entra la prima che risponde, non la prima dell'elenco.
        dusk.begin();
        main.removeCallbacks(ear);
        main.postDelayed(ear, EAR_MS);
        session.reach("/api/system/telemetry", snapshot -> {
            if (mine == load) dashboardLoadInFlight = false;
            dusk.stop();
            main.removeCallbacks(ear);
            if (!foreground || dashboardVisible || currentScreen != SCREEN_DASHBOARD && currentScreen != SCREEN_OFFLINE) return;
            currentScreen = SCREEN_DASHBOARD;
            arrive(snapshot);
        }, () -> {
            if (mine != load) return;
            dashboardLoadInFlight = false;
            dusk.stop();
            // Dopo: con la credenziale rifiutata la sessione è già chiusa e si sta riaprendo da sola.
            main.postDelayed(() -> { if (foreground && session.signedIn() && currentScreen == SCREEN_DASHBOARD && !dashboardVisible) showOffline(); }, opening.left());
        });
    }

    /** Risposta che aspetta solo la chiusura dell'orbita. */
    private JSONObject answer;
    private final Runnable enter = () -> {
        if (!foreground || dashboardVisible || currentScreen != SCREEN_DASHBOARD) return;
        if (opening.ready()) arrive(answer); else loadDashboard();
    };

    /** L'unica porta della dashboard: il PC ha risposto, l'orbita dell'avvio si chiude e si entra. */
    private void arrive(JSONObject snapshot) {
        long wait = dashboardVisible ? 0L : opening.hold(snapshot);
        if (wait == 0L) { showDashboard(snapshot); return; }
        answer = snapshot;
        if (gate.isRendered()) gate.answered(opening.done()); else connecting.advance(opening.done());
        if (!opening.ready()) session.request("GET", "/api/presence/status", null, true, opening::desktop, true, () -> { });
        main.removeCallbacks(enter);
        main.postDelayed(enter, wait);
    }

    private void showDashboard(JSONObject snapshot) {
        if (currentScreen != SCREEN_DASHBOARD) return;
        boolean firstVisibleDashboard = !dashboardVisible;
        if (!firstVisibleDashboard) {
            // Rete rinnovata mentre si legge: la pagina resta dov'è. Durante lo scorrimento si aggiornano solo i valori.
            dashboard.rememberDashboardPosition();
            if (dashboard.snapshot() != null && (shell.scrolling() || windowShape().equals(drawnFor))) {
                // Collegamento rinnovato: la pagina è già quella giusta, cambiano solo i dati. Ridisegnarla faceva sembrare che Control ripartisse da capo.
                updateDashboard(snapshot);
                if (!pendingSection.isEmpty()) main.post(this::openPendingSection);
                apps.refreshDesktopControlStatus(true);
                startLiveTelemetry();
                return;
            }
        }
        main.removeCallbacks(refresh);
        dashboardVisible = true;
        gate.arrived();
        gate.rest();
        doubtedAt = 0L;
        telemetryFailures = 0;
        lastTelemetryAt = System.currentTimeMillis();
        // Connesso con Control aperto: il ritorno del PC si vede qui, l'avviso in background non serve più.
        NotificationWatchJob.markReachable(this);
        ConsoleNotifications.cancelPcOnline(this);
        refreshDock(false);
        if (firstVisibleDashboard) shell.enterNext();
        reflectServerLoad(snapshot);
        shell.swapContent(() -> renderDashboard(snapshot));
        apps.refreshDesktopControlStatus(true);
        startLiveTelemetry();
        if (!live.isActive()) main.postDelayed(refresh, LIVE_REFRESH_MS);
        if (firstVisibleDashboard) main.postDelayed(() -> AssistantStage.warm(this), 1_200L);
    }

    /** La finestra per cui la pagina è stata disegnata: verso, larghezza, densità e grandezza del testo. */
    private String drawnFor = "";

    private String windowShape() {
        android.content.res.Configuration now = getResources().getConfiguration();
        return now.orientation + "|" + now.screenWidthDp + "|" + now.densityDpi + "|" + now.fontScale;
    }

    /** Ridisegna la pagina se la finestra è cambiata, anche mentre Control era in secondo piano. */
    private void relayoutDashboard() {
        JSONObject lastDashboardSnapshot = dashboard.snapshot();
        if (!dashboardVisible || currentScreen != SCREEN_DASHBOARD || lastDashboardSnapshot == null || windowShape().equals(drawnFor)) return;
        shell.swapContent(() -> renderDashboard(lastDashboardSnapshot));
        apps.refreshDesktopControlStatus(true);
    }

    private void renderDashboard(JSONObject snapshot) {
        drawnFor = windowShape();
        dashboard.render(snapshot, lastSecuritySummary);
        if (!pendingSection.isEmpty()) main.post(this::openPendingSection);
    }

    /** Ritorno istantaneo da una conferma: la dashboard in cache, poi i dati freschi. */
    private void returnToDashboard() {
        currentScreen = SCREEN_DASHBOARD;
        securityRefreshInFlight = false;
        JSONObject lastDashboardSnapshot = dashboard.snapshot();
        if (lastDashboardSnapshot == null) { loadDashboard(); return; }
        dashboardVisible = true;
        refreshDock(false);
        shell.enterNext();
        shell.swapContent(() -> renderDashboard(lastDashboardSnapshot));
        apps.refreshDesktopControlStatus(true);
        startLiveTelemetry();
        main.removeCallbacks(refresh);
        main.post(refresh);
        // La conferma l'aveva fermato: senza, Sicurezza restava ai dati di prima fino al rientro successivo.
        main.post(securityRefresh);
    }

    /** Annulla una conferma (pulsante Annulla o Indietro): stesso ritorno immediato. */
    void cancelPowerConfirmation() {
        shell.landOnOrigin();
        shell.reverseNext();
        shell.enterNext();
        authenticator.cancelPending();
        main.removeCallbacks(securityRefresh);
        main.removeCallbacks(refresh);
        returnToDashboard();
    }

    /** Da qui in poi una conferma è in preparazione: telemetria e dock in pausa. */
    void enterCommandScreen() {
        dashboard.rememberDashboardPosition();
        currentScreen = SCREEN_POWER;
        dashboardVisible = false;
        main.removeCallbacks(refresh);
        refreshDock(false);
    }

    /**
     * Varco offline: con server o PC persi la dashboard (e con essa ogni
     * comando) lascia il posto al varco, che distingue i due casi.
     */
    void showOffline() {
        dashboard.rememberDashboardPosition();
        if (destroyed || !foreground) return;
        stopLiveTelemetry();
        main.removeCallbacks(refresh);
        undim();
        main.removeCallbacks(enter);
        if (dashboardVisible) shell.launchFromEmblem();
        dashboardVisible = false;
        telemetryInFlight = false;
        currentScreen = SCREEN_OFFLINE;
        ControlWidget.recordOffline(this);
        shell.setServerLoad(0f);
        main.removeCallbacks(reconnect);
        refreshDock(true);
        // Dal collegamento il varco prende la stessa scena sul posto; solo dalla dashboard è un vero cambio di schermo.
        // Da qui i nuovi tentativi li scandisce soltanto il varco, con il conto alla rovescia che mostra.
        gate.show();
        if (ConsoleNotifications.SHORTCUT_WAKE.equals(pendingSection)) {
            pendingSection = "";
            gate.requestWake();
        }
    }

    void showOfflineAfter(long delayMs) {
        main.postDelayed(this::showOffline, delayMs);
    }

    // #endregion

    // #region Telemetria e riconnessione

    private void refreshDashboard() {
        if (telemetryInFlight || dashboardLoadInFlight || currentScreen != SCREEN_DASHBOARD || !foreground) return;
        telemetryInFlight = true;
        session.request("GET", "/api/system/telemetry", null, true, snapshot -> {
            telemetryInFlight = false;
            if (!foreground || currentScreen != SCREEN_DASHBOARD) return;
            if (dashboardVisible) updateDashboard(snapshot); else arrive(snapshot);
        }, true, this::handleTelemetryFailure);
    }

    private void handleTelemetryFailure() {
        telemetryInFlight = false;
        // Senza rete non è il PC a mancare: decide networkGone, che aspetta il passaggio da una rete all'altra.
        if (networked()) telemetryFailures++;
        // Server o PC persi: dopo pochi tentativi la dashboard (e con essa ogni
        // comando) lascia il posto al varco, che distingue i due casi.
        boolean lost = telemetryFailures >= 3 || telemetryFailures >= 2 && doubtedAt > 0L && android.os.SystemClock.elapsedRealtime() - doubtedAt > LOST_MS;
        if (lost && currentScreen == SCREEN_DASHBOARD && foreground) {
            showOffline();
            return;
        }
        if (telemetryFailures >= 2 && currentScreen == SCREEN_DASHBOARD && foreground) {
            dim();
        }
        if (currentScreen == SCREEN_DASHBOARD && foreground) main.postDelayed(refresh, doubtedAt > 0L ? LATE_MS : 1_500L);
    }

    /** Luce piena, subito: sta per arrivare un'altra schermata. */
    private void undim() {
        if (!dimmed) return;
        dimmed = false;
        shell.content.animate().cancel();
        shell.content.setAlpha(1f);
    }

    private void updateDashboard(JSONObject snapshot) {
        if (dimmed) glow(1f);
        dimmed = false;
        reflectServerLoad(snapshot);
        doubtedAt = 0L;
        main.removeCallbacks(late);
        telemetryFailures = 0;
        lastTelemetryAt = System.currentTimeMillis();
        dashboard.update(snapshot);
        apps.refreshDesktopControlStatus(false);
        refreshDock(false);
        main.removeCallbacks(refresh);
        if (!live.isActive()) main.postDelayed(refresh, LIVE_REFRESH_MS);
    }

    /** Fondale e widget seguono il carico: la GPU pesa di più (modelli AI), la CPU fa da base. */
    private void reflectServerLoad(JSONObject snapshot) {
        JSONObject cpu = snapshot.optJSONObject("cpu"), activity = snapshot.optJSONObject("activity");
        double cpuLoad = cpu == null ? 0 : cpu.optDouble("percent", 0) / 100.0;
        double gpuLoad = activity == null ? 0 : activity.optDouble("gpuPercent", 0) / 100.0;
        shell.setServerLoad((float) Math.max(gpuLoad, cpuLoad * .7));
        ControlWidget.recordSnapshot(this, snapshot);
        // Scheda cablata del PC: serve al varco per riaccenderlo dalla sua stessa rete quando è spento.
        WakeOnLan.remember(this, snapshot);
        HomeLink.remember(this, snapshot);
    }

    private void startLiveTelemetry() { live.start(); }

    private void stopLiveTelemetry() { if (live != null) live.stop(); }

    /** Ricerca in corso: conta solo la caduta dell'ultima, una risposta buona vale sempre. */
    private int load;

    /** Il PC o la rete sono appena cambiati: la ricerca di prima guardava un mondo che non c'è più. */
    void reloadNow() { dashboardLoadInFlight = false; }

    /** Tentativo immediato: lo chiede il varco a ogni suo controllo, l'unico ritmo dei tentativi offline. */
    void reconnectNow() {
        main.removeCallbacks(reconnect);
        reconnect.run();
    }

    void reconnectAfter(long delayMs) {
        main.postDelayed(reconnect, delayMs);
    }

    // #endregion

    private static final int ASSISTANT = 73;

    @SuppressWarnings("deprecation")
    void openAssistant() {
        if (!foreground || !session.signedIn()) return;
        startActivityForResult(new Intent(this, AssistantActivity.class), ASSISTANT);
        overridePendingTransition(0, 0);
    }

    // #region Stato condiviso con le schermate

    int screen() { return currentScreen; }

    /** Ultima telemetria mostrata (può essere null prima del primo collegamento). */
    org.json.JSONObject dashboardSnapshot() { return dashboard == null ? null : dashboard.snapshot(); }

    /** Ora (wall clock) dell'ultima telemetria ricevuta; 0 se mai in questa sessione. */
    long lastContactAt() { return lastTelemetryAt; }

    boolean isForegroundActive() { return foreground && !destroyed; }

    /** Dock e tasto Indietro seguono la schermata; senza il PC il dock non prende comandi. */
    void refreshDock(boolean offline) {
        updateBackNavigation();
        boolean showDock = currentScreen == SCREEN_DASHBOARD && dashboardVisible;
        if (!showDock) shell.hideNavigation();
        shell.setDock(showDock, !offline && session.signedIn());
    }

    @Override public boolean isForeground() { return foreground; }

    @Override public boolean isClosed() { return destroyed; }

    @Override public void runOnUi(Runnable action) {
        if (destroyed) return;
        runOnUiThread(() -> { if (!destroyed) action.run(); });
    }

    private final java.util.ArrayDeque<Runnable> arrived = new java.util.ArrayDeque<>();
    private long arrivedAt;
    private final Runnable deliver = this::deliver;
    private static final long FRAME_MS = 16L, PATIENCE_MS = 1_500L;

    /** Le letture non si disegnano sotto il dito o mentre una pagina entra, e mai più d'una per fotogramma. */
    @Override public void whenCalm(Runnable action) {
        runOnUi(() -> {
            if (arrived.isEmpty()) arrivedAt = android.os.SystemClock.uptimeMillis();
            arrived.add(action);
            if (arrived.size() == 1) deliver();
        });
    }

    private void deliver() {
        if (destroyed || arrived.isEmpty()) return;
        long now = android.os.SystemClock.uptimeMillis();
        if (dashboardVisible && dashboard.moving() && now - arrivedAt < PATIENCE_MS) { main.postDelayed(deliver, FRAME_MS * 4); return; }
        // Resta in fila finché non ha finito: una risposta arrivata nel frattempo si accoda.
        arrived.peek().run();
        arrived.poll();
        if (!arrived.isEmpty()) main.postDelayed(deliver, FRAME_MS);
    }

    /** Una sola richiesta caduta non basta per lasciare la pagina: si verifica subito, e decide la verifica. */
    @Override public void onConnectionLost() { if (dashboardShowing()) doubt(); else showOffline(); }

    private long doubtedAt;
    private static final long LATE_MS = 900L, LOST_MS = 6_000L;
    private final Runnable late = () -> { if (foreground && dashboardShowing() && telemetryFailures > 0) dim(); };

    private void doubt() {
        if (telemetryFailures == 0) { telemetryFailures = 1; doubtedAt = android.os.SystemClock.elapsedRealtime(); main.postDelayed(late, LATE_MS); }
        main.removeCallbacks(refresh);
        main.post(refresh);
    }

    /** Un comando rifiutato mentre si guarda il cruscotto non ha nulla da ricaricare; una conferma aperta invece va chiusa. */
    @Override public void onRefused(boolean command) {
        // Una lettura rifiutata si ripete da sola al giro dopo: si dice solo di un comando.
        if (currentScreen != SCREEN_DASHBOARD) showOffline();
        else if (command) Notice.show(this, "Il PC non ha eseguito: riprova");
    }

    @Override public void onSignedIn() {
        restoreAuthenticatedScreen();
        // Nuovo accesso: Sicurezza si legge subito, senza aspettare il giro dei 15 s.
        main.removeCallbacks(securityRefresh);
        main.postDelayed(securityRefresh, 1_000);
    }

    @Override public void onApprovalNeeded(String code) {
        if (destroyed || !foreground || power.disconnectedShowing()) return;
        currentScreen = SCREEN_CONNECTING;
        undim();
        main.removeCallbacks(enter);
        dashboardVisible = false;
        main.removeCallbacks(reconnect);
        refreshDock(false);
        connecting.approval(code);
    }

    /** Dopo «Scollega»: schermata ferma con «Collega di nuovo», nessun tentativo automatico in sottofondo. */
    @Override public void onUserDisconnected() {
        if (destroyed || !foreground || power.disconnectedShowing()) return;
        stopLiveTelemetry();
        undim();
        main.removeCallbacks(enter);
        main.removeCallbacks(refresh);
        main.removeCallbacks(reconnect);
        enterCommandScreen();
        refreshDock(true);
        power.showDisconnected(session.revoked(), session.refused(), () -> {
            refreshDock(false);
            showConnecting();
            session.reconnectByUser();
        });
    }

    @Override public boolean dashboardShowing() { return currentScreen == SCREEN_DASHBOARD && dashboardVisible; }


    @Override public void onSectionChanged() {
        updateBackNavigation();
        // La sezione mostra subito ciò che sa già; le letture nuove partono a pagina ferma e cambiano i valori sul posto.
        main.removeCallbacks(readSection);
        main.postDelayed(readSection, SECTION_READ_MS);
    }

    private static final long SECTION_READ_MS = 420L;
    private final Runnable readSection = () -> { if (resourcePanel != null && foreground && dashboardShowing()) resourcePanel.resume(); };

    @Override public boolean onDashboard() { return foreground && currentScreen == SCREEN_DASHBOARD; }

    @Override public void onSearching(boolean searching) { shell.setSearching(searching); }

    @Override public void confirmThen(Runnable action) { authenticator.authenticateThen(action); }

    /** Revoca da Sistema › Sicurezza: sblocco del telefono e firma del dispositivo, come per Spegni PC. */
    @Override public void revokeDevice(String deviceId, boolean self, String name, Runnable onFailure) {
        session.prefetchProof("device-revoke");
        authenticator.authenticateThen(() -> session.requestWithProof("device-revoke", "/api/security/devices/revoke",
            ConsoleSession.json("deviceId", deviceId), result -> {
                if (self || result.optBoolean("self")) {
                    // Lo stato di sicurezza era di questo accesso: al prossimo collegamento si rilegge da zero.
                    lastSecuritySummary = null;
                    lastSecurityAt = 0;
                    session.forget();
                    return;
                }
                Notice.show(this, name + " non può più collegarsi al server.");
                lastSecuritySummary = result;
                if (dashboard != null) dashboard.deviceRevoked(result);
            }, false, onFailure), onFailure);
    }

    @Override public boolean wantsLive() { return foreground && dashboardShowing(); }

    @Override public void onSnapshot(JSONObject snapshot) {
        main.removeCallbacks(refresh);
        if (dashboardVisible) updateDashboard(snapshot); else arrive(snapshot);
    }

    @Override public void onNotifications(JSONObject batch) { ConsoleNotifications.deliver(this, batch, true); }

    @Override public void onStreamEnded() {
        if (foreground && currentScreen == SCREEN_DASHBOARD) {
            main.removeCallbacks(refresh);
            main.post(refresh);
            main.postDelayed(this::startLiveTelemetry, 2_500);
        }
    }

    /**
     * Congedo del server o silenzio del flusso: due verifiche ravvicinate, poi il varco. Un server che riparte o un Wi-Fi
     * che cambia banda rispondono alla seconda, e la pagina resta dov'è.
     */
    @Override public void onServerGone() {
        if (!foreground || currentScreen != SCREEN_DASHBOARD) return;
        doubt();
        main.postDelayed(this::startLiveTelemetry, 2_500);
    }

    // #endregion
}
