package local.nexus.console;

import local.nexus.console.ui.BellView;
import local.nexus.console.ui.LoadEmblemView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Cruscotto della workstation: titolo e tab a pillola nella barra sovrapposta,
 * cinque sezioni (Panoramica, App, Nucleo, Audio, Sistema) costruite ciascuna dalla
 * propria classe. La telemetria aggiorna i valori sul posto per tag, senza
 * ricostruire le viste; la posizione di scorrimento è ricordata per sezione.
 */
final class DashboardScreen {
    interface Host {
        boolean isClosed();
        /** Dashboard visibile e schermata corrente. */
        boolean dashboardShowing();
        /** Sezione cambiata: dalla Panoramica Indietro esce, dalle altre ripercorre il percorso. */
        void onSectionChanged();
        /** Revoca firmata di un dispositivo (o scollega questo); onFailure se annullata o rifiutata. */
        void revokeDevice(String deviceId, boolean self, String name, Runnable onFailure);
    }

    void revokeDevice(String deviceId, boolean self, String name, Runnable onFailure) { host.revokeDevice(deviceId, self, name, onFailure); }

    void deviceRevoked(JSONObject summary) { system.deviceRevoked(summary); }

    static final String HOME = "Panoramica";
    /** Centro notifiche: una sezione senza scheda, aperta dalla campanella sempre in vista. */
    static final String INBOX = "Notifiche";
    private static final String[] SECTIONS = { "Panoramica", "App", "Nucleo", "Audio", "Sistema" };

    private final ConsoleShell shell;
    private final NexusUi ui;
    private final Motion motion;
    private final SharedPreferences preferences;

    SharedPreferences preferences() { return preferences; }

    /** Testo dell'identità della build: versione, commit del codice e tag Git corrispondente. */
    static String buildIdentity(String versionName, String commit) {
        String version = versionName.replaceFirst("-nexus-control$", "");
        if (commit == null || commit.isEmpty()) return "Control " + version + " · commit non registrato";
        if (commit.endsWith("+")) return "Control " + version + " · " + commit.substring(0, commit.length() - 1) + " + modifiche";
        return "Control " + version + " · " + commit + " · tag control-" + version;
    }

    private TextView buildIdentityChip;

    /** Tocco lungo sul nome del server: per qualche secondo mostra quale codice gira sul telefono. */
    private void showBuildIdentity(LinearLayout navigation, View title) {
        title.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS);
        if (buildIdentityChip != null && buildIdentityChip.getParent() != null) return;
        TextView chip = ui.chip(buildIdentity(BuildConfig.VERSION_NAME, BuildConfig.GIT_COMMIT), Color.rgb(150, 220, 218),
            Color.rgb(7, 30, 31), Color.argb(60, 101, 221, 218));
        // Testo tecnico: una riga sola e compatta.
        chip.setMaxLines(1);
        chip.setEllipsize(TextUtils.TruncateAt.END);
        chip.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-2, -2);
        params.bottomMargin = ui.dp(12);
        navigation.addView(chip, navigation.indexOfChild(title) + 1, params);
        buildIdentityChip = chip;
        boolean animate = ui.motion().enabled();
        if (animate) { chip.setAlpha(0f); chip.setTranslationY(-ui.dp(6)); chip.animate().alpha(1f).translationY(0f).setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start(); }
        chip.postDelayed(() -> {
            if (chip.getParent() == null) return;
            if (!animate) { navigation.removeView(chip); return; }
            chip.animate().alpha(0f).setDuration(motion.duration(NexusMotion.EXIT)).setInterpolator(motion.standard()).withEndAction(() -> navigation.removeView(chip)).start();
        }, 5000);
    }
    private final DesktopApps apps;
    private final Host host;
    private final OverviewSection overview;
    private final SystemSection system;
    private final ServicesSection services;
    private final InboxSection inbox;
    private final ResourcePanel resources;
    // Tenuto qui: ServerDay lo vede con un riferimento debole e non trattiene l'Activity.
    private final Runnable dayChanged = this::refreshBell;
    private BellView bell;
    private LoadEmblemView emblem;
    private JSONObject security;
    private Diagnosis diagnosis = Diagnosis.of(null, null, 0L);
    private final Map<String, LinearLayout> dashboardPanels = new LinkedHashMap<>();
    private final Map<String, Button> dashboardTabs = new LinkedHashMap<>();
    private TabStrip strip;
    private final Map<String, Integer> dashboardPositions = new HashMap<>();
    private String dashboardSection = HOME;
    private boolean restoringDashboardPosition;
    private int navigationGeneration;
    private JSONObject lastDashboardSnapshot;

    DashboardScreen(ConsoleShell shell, NexusUi ui, SharedPreferences preferences, DesktopApps apps,
                    ServiceControls serviceControls, ControlUpdater updater, AgentStatus agentStatus, ResourcePanel resources, Host host) {
        this.shell = shell;
        this.ui = ui;
        this.motion = ui.motion();
        this.preferences = preferences;
        this.apps = apps;
        this.host = host;
        overview = new OverviewSection(this, ui, apps, updater, agentStatus);
        system = new SystemSection(this, ui, resources);
        services = new ServicesSection(ui, serviceControls, resources);
        inbox = new InboxSection(this, ui);
        this.resources = resources;
        ServerDay.onChange(dayChanged);
        shell.setNeighbours(new ConsoleShell.Neighbours() {
            @Override public void approach(int step) { DashboardScreen.this.approach(step); }
            @Override public void carry(float share) { DashboardScreen.this.carry(share); }
            @Override public void release(boolean go) { DashboardScreen.this.release(go); }
            @Override public boolean grows() { return atHome() && lastDashboardSnapshot != null; }
            @Override public JSONObject snapshot() { return lastDashboardSnapshot; }
            @Override public void explain() { openAt(SYSTEM, "Che cosa lavora adesso"); }
        });
    }

    static final String SYSTEM = "Sistema", AUDIO = "Audio";

    /** Notifiche di sicurezza (nuovo dispositivo, runtime AI da aggiornare): aprono la sezione Sistema. */
    boolean openSection(String name) {
        if (dashboardPanels.isEmpty() || !dashboardPanels.containsKey(name)) return false;
        go(name);
        return true;
    }

    void preselect(String name) { if (INBOX.equals(name) || Arrays.asList(SECTIONS).contains(name)) dashboardSection = name; }

    /** Apre una sezione e porta in vista il gruppo indicato: dal riquadro o dall'avviso alla scheda che lo spiega. */
    void openAt(String section, String group) { openAt(section, group, section); }

    /** @param otherwise sezione da aprire se in questo momento il gruppo non c'è: con l'AI spenta la sua salute non si mostra. */
    void openAt(String section, String group, String otherwise) {
        if (!dashboardPanels.isEmpty()) ready(section);
        // Prima i valori, poi il posto: un gruppo che compare o sparisce con i dati nuovi sposterebbe l'arrivo.
        if (SYSTEM.equals(section) && lastDashboardSnapshot != null && !dashboardPanels.isEmpty()) system.update(lastDashboardSnapshot);
        LinearLayout panel = dashboardPanels.get(section);
        View heading = panel == null ? null : panel.findViewWithTag("group:" + group);
        // Un gruppo nascosto non ha un posto: puntarlo faceva arrivare la pagina in un punto e poi saltare in un altro.
        if (heading == null || heading.getVisibility() != View.VISIBLE) { openSection(otherwise); return; }
        if (heading instanceof local.nexus.console.ui.TopicBoard.Topic) ((local.nexus.console.ui.TopicBoard.Topic) heading).open();
        if (section.equals(dashboardSection)) { shell.scroll.smoothScrollTo(0, topOf(heading)); return; }
        anchor = heading;
        openSection(section);
        anchor = null;
    }

    /** Gruppo da avere in cima già mentre la sezione entra. */
    private View anchor;

    private int topOf(View heading) {
        android.graphics.Rect area = new android.graphics.Rect();
        shell.content.offsetDescendantRectToMyCoords(heading, area);
        return Math.max(0, area.top);
    }

    /** Quanto a lungo l'arrivo resta fermo mentre le schede sopra finiscono di caricarsi. */
    private static final long HOLD_MS = 2_500L;

    /**
     * Dopo la misura e prima del disegno: nessun fotogramma mostra la sezione in un altro punto. Il posto è quello di
     * {@code heading}, oppure quello dove la pagina era stata lasciata, e resta fermo finché non lo muove il dito.
     */
    private void landOn(View heading, int at) {
        restoringDashboardPosition = true;
        int generation = ++navigationGeneration;
        long until = android.os.SystemClock.uptimeMillis() + HOLD_MS;
        shell.scroll.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            private boolean landed;
            @Override public boolean onPreDraw() {
                boolean over = generation != navigationGeneration || landed && (shell.touched() || android.os.SystemClock.uptimeMillis() > until);
                if (!over && (heading == null || heading.isShown())) shell.scroll.scrollTo(0, heading == null ? at : topOf(heading));
                if (generation == navigationGeneration) restoringDashboardPosition = false;
                landed = true;
                if (over) shell.scroll.getViewTreeObserver().removeOnPreDrawListener(this);
                return true;
            }
        });
    }

    // #region Percorso

    /** Le sezioni attraversate per arrivare qui: Indietro le ripercorre, ognuna nel punto in cui era stata lasciata. */
    private final java.util.ArrayDeque<String> trail = new java.util.ArrayDeque<>();

    private String previous() { return trail.isEmpty() ? HOME : trail.peek(); }

    /** Apre una sezione da dentro la pagina (riquadro, avviso, campanella): Indietro riporta qui. */
    private void go(String name) {
        if (!name.equals(dashboardSection)) {
            // Una sezione già attraversata non si ripete: il percorso torna a quel punto.
            if (trail.contains(name)) while (!name.equals(trail.pop())) { /* si scartano i passi successivi */ }
            else trail.push(dashboardSection);
        }
        show(name, false);
    }

    /** Le schede in alto cominciano un percorso nuovo; toccare quella aperta riporta in cima. */
    private void tab(String name) {
        if (name.equals(dashboardSection)) {
            shell.scroll.rise(motion);
            return;
        }
        trail.clear();
        show(name, false);
    }

    // #endregion

    Diagnosis diagnosis() { return diagnosis; }

    private Diagnosis examine(JSONObject snapshot) { return Diagnosis.of(snapshot, security, ServerDay.securitySeenAt(ui.context())); }

    /** Lasciando il centro notifiche l'evento di sicurezza è visto: non resta un allarme per 24 ore, ne serve uno nuovo. */
    private void acknowledge() {
        JSONObject event = SystemSection.alarm(security, ServerDay.securitySeenAt(ui.context()));
        if (event == null || lastDashboardSnapshot == null) return;
        ServerDay.sawSecurity(ui.context(), event.optLong("lastAt"));
        diagnosis = examine(lastDashboardSnapshot);
        system.updateSecurityOverview(security);
        overview.update(lastDashboardSnapshot);
        refreshBell();
    }

    /** La campanella conta i problemi aperti e gli eventi arrivati dall'ultima apertura del centro notifiche. */
    private void refreshBell() {
        if (host.isClosed()) return;
        if (INBOX.equals(dashboardSection) && host.dashboardShowing()) ServerDay.markSeen(ui.context());
        if (bell != null) bell.setState(diagnosis.findings.size() + ServerDay.unseen(ui.context()), !diagnosis.findings.isEmpty());
    }

    NexusUi ui() { return ui; }
    void attachEveryday(LinearLayout incoming, java.util.function.Consumer<local.nexus.console.ui.QuickKeyView> keys) { if (resources != null) resources.attachEveryday(incoming, keys); }
    JSONObject snapshot() { return lastDashboardSnapshot; }
    String section() { return dashboardSection; }
    boolean atHome() { return HOME.equals(dashboardSection); }

    // #region Posizione di navigazione

    void rememberDashboardPosition() {
        if (host.dashboardShowing() && !restoringDashboardPosition)
            dashboardPositions.put(dashboardSection, Math.max(0, shell.scroll.getScrollY()));
    }

    private int positionOf(String section) { return dashboardPositions.getOrDefault(section, 0); }

    /**
     * Avvio nuovo (app chiusa, anche tolta dai recenti): sempre Panoramica dall'alto. Solo quando Android
     * ricrea l'app che aveva sospeso in background si torna alla sezione e alla posizione lasciate.
     */
    void restoreNavigation(boolean resumed) {
        if (!resumed) {
            dashboardSection = HOME;
            dashboardPositions.clear();
            trail.clear();
            return;
        }
        String section = preferences.getString("navigation.section", HOME);
        if (Arrays.asList(SECTIONS).contains(section)) dashboardSection = section;
        for (String key : SECTIONS)
            dashboardPositions.put(key, ui.dp(Math.max(0, Math.min(100000, preferences.getInt("navigation.scroll." + key, 0)))));
        trail.clear();
        for (String step : preferences.getString("navigation.trail", "").split("\\|"))
            if (Arrays.asList(SECTIONS).contains(step) && !step.equals(dashboardSection) && !trail.contains(step)) trail.add(step);
    }

    void persistNavigation() {
        rememberDashboardPosition();
        SharedPreferences.Editor editor = preferences.edit()
            .putString("navigation.section", dashboardSection).putString("navigation.trail", String.join("|", trail));
        for (Map.Entry<String, Integer> entry : dashboardPositions.entrySet())
            editor.putInt("navigation.scroll." + entry.getKey(), Math.round(entry.getValue() / ui.context().getResources().getDisplayMetrics().density));
        editor.apply();
    }

    // #endregion

    // #region Costruzione

    void render(JSONObject snapshot, JSONObject securitySummary) {
        LinearLayout navigation = shell.navigation;
        LinearLayout content = shell.content;
        navigation.removeAllViews();
        shell.showNavigation();
        content.setGravity(Gravity.TOP);
        lastDashboardSnapshot = snapshot;
        security = securitySummary;
        diagnosis = examine(snapshot);

        String host = Formats.workstationDisplayName(snapshot);
        boolean compactHeader = ui.context().getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        TextView title = ui.bold(ui.text(host, compactHeader ? 20 : 24, NexusUi.TEXT));
        title.setTag("value:host");
        title.setMaxLines(1);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setContentDescription(host);
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.setIncludeFontPadding(false);
        // Nome del PC e campanella sulla stessa riga: gli avvisi restano in vista in ogni sezione.
        LinearLayout header = new LinearLayout(ui.context());
        header.setGravity(Gravity.TOP);
        // Caratteri molto grandi: il nome si ferma a una misura che lascia posto a emblema e campanella.
        float grow = Math.min(1.25f, ui.context().getResources().getConfiguration().fontScale);
        // Un nome lungo si rimpicciolisce prima di troncarsi.
        title.setAutoSizeTextTypeUniformWithConfiguration(15, Math.round((compactHeader ? 20 : 24) * grow), 1, android.util.TypedValue.COMPLEX_UNIT_DIP);
        int headerHeight = ui.dp(compactHeader ? ConsoleShell.HEADER_DOCK_HEIGHT : 48);
        emblem = new LoadEmblemView(ui.context(), ui);
        emblem.setTag("emblem");
        emblem.setOnClickListener(view -> openAt(SYSTEM, "Che cosa lavora adesso"));
        LinearLayout.LayoutParams emblemParams = new LinearLayout.LayoutParams(ui.dp(44), headerHeight);
        // L'orbita comincia in linea con le schede sotto; l'area di tocco sporge.
        emblemParams.setMargins(-ui.dp(6), 0, ui.dp(5), 0);
        header.addView(emblem, emblemParams);
        reflectLoad(snapshot);
        header.addView(title, new LinearLayout.LayoutParams(0, headerHeight, 1));
        bell = new BellView(ui.context(), ui);
        bell.setTag("bell");
        bell.setOnClickListener(view -> { if (INBOX.equals(dashboardSection)) goBack(); else go(INBOX); });
        LinearLayout.LayoutParams bellParams = new LinearLayout.LayoutParams(ui.dp(48), headerHeight);
        bellParams.leftMargin = ui.dp(12);
        bellParams.bottomMargin = compactHeader ? 0 : ui.dp(10);
        header.addView(bell, bellParams);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(-1, -2);
        if (compactHeader) {
            // Accanto al titolo stanno Riavvia PC e Spegni PC (ConsoleShell.arrangeDock).
            titleParams.setMargins(0, 0, ui.dp(ConsoleShell.HEADER_DOCK_WIDTH + 12), ui.dp(6));
        }
        navigation.addView(header, titleParams);
        title.setLongClickable(true);
        title.setOnLongClickListener(view -> { showBuildIdentity(navigation, header); return true; });

        dashboardPanels.clear();
        dashboardTabs.clear();
        // Cinque schede uguali, sempre tutte in vista: il simbolo sopra il nome, di lato quando lo schermo è basso.
        strip = new TabStrip(ui);
        for (String name : SECTIONS) {
            LinearLayout panel = new LinearLayout(ui.context());
            panel.setOrientation(LinearLayout.VERTICAL);
            dashboardPanels.put(name, panel);
            Button tab = ui.button(name, false, false);
            tab.setPadding(ui.dp(2), ui.dp(compactHeader ? 6 : 9), ui.dp(2), ui.dp(compactHeader ? 6 : 8));
            tab.setMaxLines(1);
            // In dp: con caratteri di sistema molto grandi il nome si adatta alla scheda invece di tagliarsi.
            float large = Math.min(1.3f, ui.context().getResources().getConfiguration().fontScale);
            tab.setAutoSizeTextTypeUniformWithConfiguration(8, Math.round((compactHeader ? 14 : 13) * large), 1, android.util.TypedValue.COMPLEX_UNIT_DIP);
            if (!compactHeader) tab.setMinHeight(ui.dp(58));
            tab.setOnClickListener(v -> tab(name));
            dashboardTabs.put(name, tab);
            strip.add(tab, dashboardGlyph(name), ui.dp(compactHeader ? 48 : 58));
        }
        LinearLayout inboxPanel = new LinearLayout(ui.context());
        inboxPanel.setOrientation(LinearLayout.VERTICAL);
        dashboardPanels.put(INBOX, inboxPanel);
        // L'emblema sporge appena dal bordo.
        navigation.setClipChildren(false);
        navigation.setClipToPadding(false);
        navigation.addView(strip, new LinearLayout.LayoutParams(-1, -2));
        for (LinearLayout panel : dashboardPanels.values()) content.addView(panel, new LinearLayout.LayoutParams(-1, -2));

        JSONObject nexusService = snapshot.optJSONObject("nexusService");
        // Si costruisce subito solo la sezione che si vede; le altre a piccoli passi, a pagina ferma, o appena si aprono.
        unbuilt.clear();
        steps.clear();
        building = "";
        unbuilt.put(HOME, steps -> overview.build(dashboardPanels.get(HOME), lastDashboardSnapshot));
        unbuilt.put("App", steps -> apps.renderApplicationsPanel(dashboardPanels.get("App"), lastDashboardSnapshot, steps));
        unbuilt.put(AUDIO, steps -> resources.attachAudio(dashboardPanels.get(AUDIO)));
        unbuilt.put(SYSTEM, steps -> system.build(dashboardPanels.get(SYSTEM), lastDashboardSnapshot, () -> security, steps));
        unbuilt.put("Nucleo", steps -> services.build(dashboardPanels.get("Nucleo"), lastDashboardSnapshot, steps));
        unbuilt.put(INBOX, steps -> inbox.build(inboxPanel, diagnosis, security, resources::attachBlackBox));

        show(dashboardSection, true);
        apps.applyDesktopControlState();
        landOn(null, positionOf(dashboardSection));
        shell.scroll.removeCallbacks(buildNext);
        shell.scroll.postDelayed(buildNext, ARRIVAL_MS);
    }

    /** Una sezione si costruisce subito o aggiunge qui i suoi passi, da fare in ordine: ognuno sta dentro un fotogramma. */
    private interface Build { void plan(java.util.List<Runnable> steps); }

    /** L'ingresso della pagina finisce prima che si costruisca altro. */
    private static final long ARRIVAL_MS = 900L, STEP_MS = 24L;
    private final Map<String, Build> unbuilt = new LinkedHashMap<>();
    private final java.util.LinkedList<Runnable> steps = new java.util.LinkedList<>();
    private String building = "";
    private final Runnable buildNext = this::buildNext;

    private void ready(String name) {
        Build build = unbuilt.get(name);
        if (build == null && !name.equals(building)) return;
        if (build != null) start(name, build);
        while (!steps.isEmpty()) steps.removeFirst().run();
    }

    private void start(String name, Build build) {
        // Quella cominciata prima si finisce: i passi in coda sono sempre di una sezione sola.
        while (!steps.isEmpty()) steps.removeFirst().run();
        unbuilt.remove(name);
        building = name;
        build.plan(steps);
    }

    private void buildNext() {
        if (host.isClosed() || steps.isEmpty() && unbuilt.isEmpty()) return;
        if (!moving()) {
            if (!steps.isEmpty()) steps.removeFirst().run();
            else { String name = unbuilt.keySet().iterator().next(); start(name, unbuilt.get(name)); }
        }
        shell.scroll.postDelayed(buildNext, STEP_MS);
    }

    private String dashboardGlyph(String section) {
        switch (section) {
            case "Panoramica": return "dashboard";
            case "Sistema": return "system";
            case "Audio": return "volume";
            case "Nucleo": return "nexus";
            default: return "apps";
        }
    }

    // #endregion

    // #region Sezioni

    /** @param returning si torna dove si era già stati: la pagina riprende dal punto lasciato, non dall'inizio. */
    private void show(String name, boolean returning) {
        ready(name);
        boolean changed = !dashboardSection.equals(name);
        boolean turned = !quietEntry && changed && anchor == null && shell.turnBack(dashboardPanels.get(name));
        if (!quietEntry && !turned) shell.dropBack();
        List<String> order = new ArrayList<>(dashboardPanels.keySet());
        int direction = swiped != 0 ? swiped : returning ? -1 : Integer.compare(order.indexOf(name), order.indexOf(dashboardSection));
        if (changed) { rememberDashboardPosition(); apps.leaveSearch(); enteredAt = android.os.SystemClock.uptimeMillis(); }
        String leaving = dashboardSection;
        dashboardSection = name;
        if (changed && INBOX.equals(leaving)) acknowledge();
        // La scena del passaggio mostra già la sezione al suo posto: nessuna seconda entrata.
        boolean moved = quietEntry || turned;
        if (changed && SYSTEM.equals(name) && lastDashboardSnapshot != null) system.update(lastDashboardSnapshot);
        if (changed) {
            if (!returning && !turned) dashboardPositions.put(name, 0);
            shell.easeBars();
            // Una nuova sequenza touch interrompe lo scroller nativo; uno
            // smoothScrollBy(0, 0) puo invece ripristinare il vecchio offset.
            long now = android.os.SystemClock.uptimeMillis();
            MotionEvent stop = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, 0, 0, 0);
            shell.scroll.onTouchEvent(stop);
            stop.setAction(MotionEvent.ACTION_CANCEL);
            shell.scroll.onTouchEvent(stop);
            stop.recycle();
            if (!moved) moved = shell.slide(dashboardPanels.get(leaving), dashboardPanels.get(name), direction > 0, anchor, positionOf(name));
            landOn(anchor, positionOf(name));
        }
        for (String key : dashboardPanels.keySet()) {
            boolean selected = key.equals(name);
            LinearLayout panel = dashboardPanels.get(key);
            // Stessa sezione chiesta di nuovo mentre entra: fermarla a metà la lasciava spostata di lato.
            if (changed || !selected) {
                panel.animate().cancel();
                panel.setAlpha(1f);
                panel.setTranslationX(0f);
                panel.setTranslationY(0f);
            }
            panel.setVisibility(selected ? View.VISIBLE : View.GONE);
            if (selected && changed && !moved) animateSectionEntry(panel, direction);
            Button tab = dashboardTabs.get(key);
            if (tab == null) continue; // il centro notifiche ha la campanella, non una scheda
            tab.setSelected(selected);
            // TalkBack: "Sezione Sistema, 5 di 5, selezionata".
            tab.setContentDescription("Sezione " + key + ", " + (order.indexOf(key) + 1) + " di " + SECTIONS.length);
            if (android.os.Build.VERSION.SDK_INT >= 30) tab.setStateDescription(selected ? "selezionata" : null);
        }
        strip.open(Arrays.asList(SECTIONS).indexOf(name), !changed);
        if (bell != null) {
            boolean open = INBOX.equals(name);
            bell.setOpen(open);
            bell.setBackground(ui.pressable(open ? TabStrip.light(ui)
                : ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, 16, Color.argb(26, 132, 190, 192)), 16, false),
                open ? Color.rgb(206, 246, 244) : NexusUi.lighten(NexusUi.SURFACE, 6), 16, false));
        }
        refreshBell();
        host.onSectionChanged();
    }

    // Di lato, col dito: la vicina entra mentre quella aperta esce, ognuna nel punto in cui era stata lasciata.

    private String beside;
    private int swiped;
    private boolean carried;
    /** In fondo alla fila la pagina cede appena sotto il dito. */
    private static final float NO_NEIGHBOUR = .16f;

    private void approach(int step) {
        int index = Arrays.asList(SECTIONS).indexOf(dashboardSection), next = index + step;
        beside = index < 0 || next < 0 || next >= SECTIONS.length ? null : SECTIONS[next];
        swiped = step;
        if (beside != null) {
            ready(beside);
            if (SYSTEM.equals(beside) && lastDashboardSnapshot != null) system.update(lastDashboardSnapshot);
        }
        carried = shell.beside(dashboardPanels.get(dashboardSection), beside == null ? null : dashboardPanels.get(beside), step, beside == null ? 0 : positionOf(beside));
    }

    private void carry(float share) {
        shell.carry(beside == null ? share * NO_NEIGHBOUR : share);
        if (beside != null) strip.lean(Arrays.asList(SECTIONS).indexOf(beside), Math.abs(share));
    }

    private void release(boolean go) {
        if (go && beside != null) {
            shell.root.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
            // Come toccando una scheda: comincia un percorso nuovo.
            trail.clear();
            quietEntry = carried && shell.backShowing();
            show(beside, true);
            quietEntry = false;
            shell.commitBack();
        } else {
            if (carried) shell.backCancelled();
            if (strip != null) strip.settle();
        }
        swiped = 0;
        beside = null;
    }

    /**
     * Indietro predittivo: mentre il dito scorre, la sezione corrente si ritira e la luce delle schede si sposta
     * verso quella dove porterà il gesto. progress = 0 riporta tutto com'era.
     */
    void previewBack(float progress) {
        if (atHome() || !motion.enabled()) return;
        boolean scene = shell.backShowing();
        LinearLayout panel = dashboardPanels.get(dashboardSection);
        if (panel != null && !scene) panel.setTranslationX(ui.dp(NexusMotion.SECTION_TRAVEL_DP) * progress);
        strip.lean(Arrays.asList(SECTIONS).indexOf(previous()), .4f * progress);
    }

    /** Mostra sotto la sezione aperta quella vera a cui si torna, nel punto lasciato; con la ricerca aperta si torna solo all'elenco. */
    void beginBack() {
        if (atHome() || apps.searching()) return;
        ready(previous());
        shell.beginBack(dashboardPanels.get(dashboardSection), dashboardPanels.get(previous()), positionOf(previous()));
    }

    /** Indietro, con il gesto o con il tasto: stessa uscita, la sezione di prima è già al suo posto sotto la scena. */
    void goBack() {
        String target = previous();
        // Un passaggio ancora in corso fra queste due pagine si volta da dove si trova; uno sotto il dito si compie.
        boolean turned = shell.turnBack(dashboardPanels.get(target)), held = !turned && shell.backHeld();
        if (!turned && !held) { shell.dropBack(); beginBack(); held = shell.backHeld(); }
        quietEntry = turned || held;
        if (!trail.isEmpty()) trail.pop();
        show(target, true);
        quietEntry = false;
        if (held) shell.commitBack();
    }

    private boolean quietEntry;

    void resetBackPreview() {
        LinearLayout panel = dashboardPanels.get(dashboardSection);
        if (panel != null) panel.animate().translationX(0f).setDuration(motion.duration(NexusMotion.EXIT)).start();
        if (strip != null) strip.settle();
    }

    /** Dove la scena del passaggio non si può disegnare la sezione è subito al suo posto, piena, con un breve slancio dal suo lato. */
    private void animateSectionEntry(View panel, int direction) {
        panel.animate().cancel();
        if (panel instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) panel).getChildCount(); index++) Motion.settle(((ViewGroup) panel).getChildAt(index));
        if (!motion.enabled()) return;
        panel.setTranslationX(direction * ui.dp(NexusMotion.SECTION_TRAVEL_DP));
        panel.animate().translationX(0f).setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.standard()).start();
    }

    // #endregion

    // #region Aggiornamenti dal vivo

    /** Nuova telemetria: aggiorna i valori sul posto, senza ricostruire le viste. */
    void update(JSONObject snapshot) {
        waiting = snapshot;
        // Mentre la pagina scorre o una sezione entra i numeri si fermano al massimo due secondi, poi arrivano insieme.
        long now = android.os.SystemClock.uptimeMillis();
        if (!moving() || now - appliedAt >= 2_000) { apply(); return; }
        shell.scroll.removeCallbacks(settle);
        shell.scroll.postDelayed(settle, 150);
    }

    /** Il dito o la pagina sono in movimento, o una sezione sta entrando. */
    boolean moving() { return shell.backShowing() || shell.scroll.isMoving() || android.os.SystemClock.uptimeMillis() - enteredAt < 450; }

    private JSONObject waiting;
    private long appliedAt, enteredAt;
    private final Runnable settle = this::settle;

    private void settle() { if (waiting != null && !host.isClosed()) update(waiting); }

    private void apply() {
        JSONObject snapshot = waiting;
        waiting = null;
        appliedAt = android.os.SystemClock.uptimeMillis();
        shell.scroll.removeCallbacks(settle);
        if (dashboardPanels.isEmpty()) return;
        lastDashboardSnapshot = snapshot;
        setTaggedText("value:host", Formats.workstationDisplayName(snapshot));
        diagnosis = examine(snapshot);
        overview.update(snapshot);
        inbox.update(diagnosis);
        refreshBell();
        // Le schede di Sistema sono molte: si aggiornano solo se si vedono, e subito prima di entrare.
        if (SYSTEM.equals(dashboardSection)) system.update(snapshot);
        services.update(snapshot);
        reflectLoad(snapshot);
        if (shell.mark().out()) shell.mark().feed(snapshot);
    }

    private float shownLoad;
    private final Relief relief = new Relief();

    /** L'emblema segue il carico: i picchi si vedono subito, la calma torna in pochi secondi invece di sfarfallare. */
    private void reflectLoad(JSONObject snapshot) {
        if (emblem == null) return;
        float load = LoadTone.of(snapshot);
        shownLoad = load > shownLoad ? load : shownLoad + (load - shownLoad) * .5f;
        if (relief.eased(shownLoad)) shell.relax();
        emblem.setLoad(shownLoad, diagnosis.critical() ? NexusUi.DANGER : LoadTone.color(shownLoad));
        String spoken = "Carico del PC " + (diagnosis.critical() ? "con un problema da vedere" : LoadTone.words(shownLoad));
        if (!spoken.contentEquals(emblem.getContentDescription() == null ? "" : emblem.getContentDescription())) emblem.setContentDescription(spoken);
    }

    void updateSecurityOverview(JSONObject summary) {
        security = summary;
        system.updateSecurityOverview(summary);
        inbox.updateSecurity(summary);
        if (lastDashboardSnapshot == null) return;
        diagnosis = examine(lastDashboardSnapshot);
        inbox.update(diagnosis);
        refreshBell();
    }

    void showSecurityUnavailable() { setTaggedText("value:Protezione", "Verifica non disponibile"); }

    /** C'è qualcosa in corso sul PC di cui vale la pena sapere subito la fine: una risposta dell'AI o un arrivo. */
    boolean awaiting() {
        JSONObject service = lastDashboardSnapshot == null ? null : lastDashboardSnapshot.optJSONObject("nexusService");
        JSONObject arrivals = lastDashboardSnapshot == null ? null : lastDashboardSnapshot.optJSONObject("arrivals");
        org.json.JSONArray coming = arrivals == null ? null : arrivals.optJSONArray("active");
        return service != null && Formats.requestCount(service.optJSONObject("requests")) > 0 || coming != null && coming.length() > 0;
    }

    /** Viste già trovate: cercarle a ogni telemetria percorreva tutta la pagina. */
    private final Map<String, View> tagged = new HashMap<>();

    View findTagged(String tag) {
        View known = tagged.get(tag);
        if (known != null && known.isAttachedToWindow() && tag.equals(known.getTag())) return known;
        View target = shell.content.findViewWithTag(tag);
        if (target == null) target = shell.navigation.findViewWithTag(tag);
        if (target == null) tagged.remove(tag); else tagged.put(tag, target);
        return target;
    }

    void setTaggedText(String tag, String value) {
        View target = findTagged(tag);
        if (target instanceof TextView && !value.contentEquals(((TextView) target).getText())) {
            ((TextView) target).setText(value);
            if ("value:host".equals(tag)) target.setContentDescription(value);
            shell.backdrop.postInvalidateOnAnimation();
        }
    }

    // #endregion
}
