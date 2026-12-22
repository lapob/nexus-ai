package local.nexus.console;

import local.nexus.console.ui.BellView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.widget.Button;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;

/**
 * Cruscotto della workstation: titolo e tab a pillola nella barra sovrapposta,
 * quattro sezioni (Panoramica, Sistema, App, Servizi) costruite ciascuna dalla
 * propria classe. La telemetria aggiorna i valori sul posto per tag, senza
 * ricostruire le viste; la posizione di scorrimento è ricordata per sezione.
 */
final class DashboardScreen {
    interface Host {
        boolean isClosed();
        /** Dashboard visibile e schermata corrente. */
        boolean dashboardShowing();
        /** Schermata corrente è la dashboard, anche se non ancora disegnata. */
        boolean onDashboardScreen();
        /** Sezione cambiata: Indietro torna alla Panoramica. */
        void onSectionChanged();
        /** Revoca firmata di un dispositivo (o scollega questo); onFailure se annullata o rifiutata. */
        void revokeDevice(String deviceId, boolean self, String name, Runnable onFailure);
    }

    void revokeDevice(String deviceId, boolean self, String name, Runnable onFailure) { host.revokeDevice(deviceId, self, name, onFailure); }

    void deviceRevoked(JSONObject summary) { system.deviceRevoked(summary); }

    static final String HOME = "Panoramica";
    /** Centro notifiche: una sezione senza scheda, aperta dalla campanella sempre in vista. */
    static final String INBOX = "Notifiche";
    private static final String[] SECTIONS = { "Panoramica", "Sistema", "App", "Servizi" };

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
        if (animate) { chip.setAlpha(0f); chip.setTranslationY(-ui.dp(6)); chip.animate().alpha(1f).translationY(0f).setDuration(200).start(); }
        chip.postDelayed(() -> {
            if (chip.getParent() == null) return;
            if (!animate) { navigation.removeView(chip); return; }
            chip.animate().alpha(0f).setDuration(220).withEndAction(() -> navigation.removeView(chip)).start();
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
    private JSONObject security;
    private Diagnosis diagnosis = Diagnosis.of(null, null);
    private String beforeInbox = HOME;
    private final Map<String, LinearLayout> dashboardPanels = new LinkedHashMap<>();
    private final Map<String, Button> dashboardTabs = new LinkedHashMap<>();
    private final Map<String, Integer> dashboardPositions = new HashMap<>();
    private final Map<View, Integer> sectionEntryGenerations = new WeakHashMap<>();
    private HorizontalScrollView dashboardTabScroll;
    private String dashboardSection = HOME;
    private boolean restoringDashboardPosition;
    private int navigationGeneration;
    private int sectionEntryGeneration;
    private JSONObject lastDashboardSnapshot;

    DashboardScreen(ConsoleShell shell, NexusUi ui, SharedPreferences preferences, DesktopApps apps,
                    SafeActionHistory history, ServiceControls serviceControls, ControlUpdater updater, AgentStatus agentStatus, ResourcePanel resources, Host host) {
        this.shell = shell;
        this.ui = ui;
        this.motion = ui.motion();
        this.preferences = preferences;
        this.apps = apps;
        this.host = host;
        overview = new OverviewSection(this, ui, apps, serviceControls, updater, agentStatus);
        system = new SystemSection(this, ui);
        services = new ServicesSection(this, ui, history, serviceControls, resources);
        inbox = new InboxSection(this, ui);
        this.resources = resources;
        ServerDay.onChange(dayChanged);
    }

    static final String SYSTEM = "Sistema";

    /** Notifiche di sicurezza (nuovo dispositivo, runtime AI da aggiornare): aprono la sezione Sistema. */
    boolean openSection(String name) {
        if (dashboardPanels.isEmpty() || !dashboardPanels.containsKey(name)) return false;
        selectDashboardSection(name);
        return true;
    }

    void preselect(String name) { if (INBOX.equals(name) || Arrays.asList(SECTIONS).contains(name)) dashboardSection = name; }

    /** Apre una sezione e porta in vista il gruppo indicato: dal riquadro o dall'avviso alla scheda che lo spiega. */
    void openAt(String section, String group) {
        if (!openSection(section)) return;
        View heading = shell.content.findViewWithTag("group:" + group);
        if (heading == null) return;
        // Due passi: il primo post segue il ripristino della posizione, il secondo la misura del pannello appena mostrato.
        shell.scroll.post(() -> shell.scroll.post(() -> {
            if (host.isClosed() || !section.equals(dashboardSection) || !heading.isShown()) return;
            android.graphics.Rect area = new android.graphics.Rect();
            shell.content.offsetDescendantRectToMyCoords(heading, area);
            shell.scroll.scrollTo(0, Math.max(0, area.top));
        }));
    }

    Diagnosis diagnosis() { return diagnosis; }

    /** La campanella conta i problemi aperti e gli eventi arrivati dall'ultima apertura del centro notifiche. */
    private void refreshBell() {
        if (host.isClosed()) return;
        if (INBOX.equals(dashboardSection) && host.dashboardShowing()) ServerDay.markSeen(ui.context());
        if (bell != null) bell.setState(diagnosis.findings.size() + ServerDay.unseen(ui.context()), !diagnosis.findings.isEmpty());
    }

    NexusUi ui() { return ui; }
    JSONObject snapshot() { return lastDashboardSnapshot; }
    String section() { return dashboardSection; }
    boolean atHome() { return HOME.equals(dashboardSection); }

    // #region Posizione di navigazione

    void rememberDashboardPosition() {
        if (host.dashboardShowing() && !restoringDashboardPosition)
            dashboardPositions.put(dashboardSection, Math.max(0, Math.round(shell.scroll.getScrollY() / ui.context().getResources().getDisplayMetrics().density)));
    }

    private void restoreDashboardPosition() {
        restoringDashboardPosition = true;
        int generation = ++navigationGeneration;
        String key = dashboardSection;
        shell.scroll.post(() -> {
            if (generation != navigationGeneration) return;
            if (host.onDashboardScreen() && key.equals(dashboardSection))
                shell.scroll.scrollTo(0, ui.dp(dashboardPositions.getOrDefault(key, 0)));
            restoringDashboardPosition = false;
        });
    }

    /**
     * Avvio nuovo (app chiusa, anche tolta dai recenti): sempre Panoramica dall'alto. Solo quando Android
     * ricrea l'app che aveva sospeso in background si torna alla sezione e alla posizione lasciate.
     */
    void restoreNavigation(boolean resumed) {
        if (!resumed) {
            dashboardSection = HOME;
            dashboardPositions.clear();
            return;
        }
        String section = preferences.getString("navigation.section", HOME);
        if (Arrays.asList(SECTIONS).contains(section)) dashboardSection = section;
        for (String key : SECTIONS)
            dashboardPositions.put(key, Math.max(0, Math.min(100000, preferences.getInt("navigation.scroll." + key, 0))));
    }

    void persistNavigation() {
        rememberDashboardPosition();
        SharedPreferences.Editor editor = preferences.edit()
            .putString("navigation.section", dashboardSection).remove("navigation.folder");
        for (Map.Entry<String, Integer> entry : dashboardPositions.entrySet())
            editor.putInt("navigation.scroll." + entry.getKey(), entry.getValue());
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

        String host = Formats.workstationDisplayName(snapshot);
        boolean compactHeader = ui.context().getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        TextView title = ui.bold(ui.text(host, compactHeader ? 20 : 24, NexusUi.TEXT));
        title.setTag("value:host");
        title.setMaxLines(1);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setContentDescription(host);
        title.setPadding(0, compactHeader ? 0 : ui.dp(8), 0, compactHeader ? 0 : ui.dp(12));
        // Nome del PC e campanella sulla stessa riga: gli avvisi restano in vista in ogni sezione.
        LinearLayout header = new LinearLayout(ui.context());
        header.setGravity(Gravity.TOP);
        header.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        bell = new BellView(ui.context(), ui);
        bell.setTag("bell");
        bell.setOnClickListener(view -> selectDashboardSection(INBOX.equals(dashboardSection) ? beforeInbox : INBOX));
        LinearLayout.LayoutParams bellParams = new LinearLayout.LayoutParams(ui.dp(48), ui.dp(compactHeader ? ConsoleShell.HEADER_DOCK_HEIGHT : 48));
        bellParams.leftMargin = ui.dp(12);
        bellParams.bottomMargin = compactHeader ? 0 : ui.dp(10);
        header.addView(bell, bellParams);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(-1, -2);
        if (compactHeader) {
            // Accanto al titolo stanno Riavvia PC e Spegni PC (ConsoleShell.arrangeDock).
            title.setMinHeight(ui.dp(ConsoleShell.HEADER_DOCK_HEIGHT));
            title.setGravity(Gravity.CENTER_VERTICAL);
            titleParams.setMargins(0, 0, ui.dp(ConsoleShell.HEADER_DOCK_WIDTH + 12), ui.dp(6));
        }
        navigation.addView(header, titleParams);
        title.setLongClickable(true);
        title.setOnLongClickListener(view -> { showBuildIdentity(navigation, header); return true; });

        dashboardPanels.clear();
        dashboardTabs.clear();
        HorizontalScrollView tabs = new HorizontalScrollView(ui.context());
        dashboardTabScroll = tabs;
        tabs.setDefaultFocusHighlightEnabled(false);
        tabs.setHorizontalScrollBarEnabled(false);
        // Android modulates each transparent edge only while more tabs exist
        // beyond it. No bitmap capture or blur work in the scroll callback.
        tabs.setHorizontalFadingEdgeEnabled(true);
        tabs.setFadingEdgeLength(ui.dp(24));
        tabs.setOverScrollMode(View.OVER_SCROLL_NEVER);
        LinearLayout tabRow = new LinearLayout(ui.context());
        for (String name : SECTIONS) {
            LinearLayout panel = new LinearLayout(ui.context());
            panel.setOrientation(LinearLayout.VERTICAL);
            dashboardPanels.put(name, panel);
            Button tab = ui.action(name, dashboardGlyph(name), NexusUi.TEXT, false, false);
            tab.setOnClickListener(v -> selectDashboardSection(name));
            dashboardTabs.put(name, tab);
            LinearLayout.LayoutParams tabParams = new LinearLayout.LayoutParams(-2, -2);
            tabParams.setMargins(0, 0, ui.dp(8), 0);
            tabRow.addView(tab, tabParams);
        }
        LinearLayout inboxPanel = new LinearLayout(ui.context());
        inboxPanel.setOrientation(LinearLayout.VERTICAL);
        dashboardPanels.put(INBOX, inboxPanel);
        tabs.addView(tabRow);
        navigation.addView(tabs, new LinearLayout.LayoutParams(-1, -2));
        for (LinearLayout panel : dashboardPanels.values()) content.addView(panel, new LinearLayout.LayoutParams(-1, -2));

        security = securitySummary;
        diagnosis = Diagnosis.of(snapshot, security);
        JSONObject nexusService = snapshot.optJSONObject("nexusService");
        overview.build(dashboardPanels.get("Panoramica"), snapshot, apps.corePulseSummary(nexusService));
        system.build(dashboardPanels.get("Sistema"), snapshot, securitySummary);
        apps.renderApplicationsPanel(dashboardPanels.get("App"), snapshot);
        services.build(dashboardPanels.get("Servizi"), snapshot);
        inbox.build(inboxPanel, diagnosis, security, resources::attachBlackBox);
        apps.applyDesktopControlState();

        selectDashboardSection(dashboardSection);
        restoreDashboardPosition();
    }

    private String dashboardGlyph(String section) {
        switch (section) {
            case "Panoramica": return "dashboard";
            case "Sistema": return "system";
            case "Servizi": return "services";
            default: return "apps";
        }
    }

    /** Sezione attiva: pillola luminosa ghiaccio→ciano, come il nucleo acceso. */
    private Drawable selectedTabSurface() {
        GradientDrawable pill = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[] { Color.rgb(236, 252, 251), Color.rgb(176, 240, 238) });
        pill.setCornerRadius(ui.dp(16));
        return pill;
    }

    // #endregion

    // #region Sezioni

    void selectDashboardSection(String name) {
        boolean changed = !dashboardSection.equals(name);
        List<String> order = new ArrayList<>(dashboardPanels.keySet());
        int direction = Integer.compare(order.indexOf(name), order.indexOf(dashboardSection));
        if (changed) rememberDashboardPosition();
        if (changed && INBOX.equals(name)) beforeInbox = dashboardSection;
        dashboardSection = name;
        if (changed) {
            dashboardPositions.put(name, 0);
            // Una nuova sequenza touch interrompe lo scroller nativo; uno
            // smoothScrollBy(0, 0) puo invece ripristinare il vecchio offset.
            long now = android.os.SystemClock.uptimeMillis();
            MotionEvent stop = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, 0, 0, 0);
            shell.scroll.onTouchEvent(stop);
            stop.setAction(MotionEvent.ACTION_CANCEL);
            shell.scroll.onTouchEvent(stop);
            stop.recycle();
            shell.scroll.scrollTo(0, 0);
            restoreDashboardPosition();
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
            if (selected && changed) animateSectionEntry(panel, direction);
            Button tab = dashboardTabs.get(key);
            if (tab == null) continue; // il centro notifiche ha la campanella, non una scheda
            if (selected && changed) bloomTab(tab);
            tab.setSelected(selected);
            // TalkBack: "Sezione Sistema, 2 di 4, selezionata".
            tab.setContentDescription("Sezione " + key + ", " + (order.indexOf(key) + 1) + " di " + SECTIONS.length);
            if (android.os.Build.VERSION.SDK_INT >= 30) tab.setStateDescription(selected ? "selezionata" : null);
            tab.setTextColor(selected ? NexusUi.BG : Color.rgb(176, 202, 203));
            ui.decorateButton(tab, dashboardGlyph(key), selected ? NexusUi.BG : Color.rgb(140, 184, 186));
            // Il focus resta visibile anche sulla scheda appena ridisegnata.
            tab.setBackground(ui.pressable(selected ? selectedTabSurface()
                : ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, 16, Color.argb(26, 132, 190, 192)), 16, false),
                selected ? Color.rgb(206, 246, 244) : NexusUi.lighten(NexusUi.SURFACE, 6), 16, false));
        }
        if (bell != null) {
            boolean open = INBOX.equals(name);
            bell.setOpen(open);
            bell.setBackground(ui.pressable(open ? selectedTabSurface()
                : ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, 16, Color.argb(26, 132, 190, 192)), 16, false),
                open ? Color.rgb(206, 246, 244) : NexusUi.lighten(NexusUi.SURFACE, 6), 16, false));
        }
        refreshBell();
        revealSelectedDashboardTab();
        host.onSectionChanged();
    }

    /**
     * Transizione tra sezioni: una copia luminosa della scheda scelta si stacca, scende verso la pagina e
     * si dissolve allargandosi, come se l'icona diventasse il contenuto. Vive nell'overlay della finestra.
     */
    private void bloomTab(Button tab) {
        if (tab == null || !motion.enabled() || motion.lowBudget() || tab.getWidth() == 0 || !tab.isShown()) return;
        View rootView = tab.getRootView();
        if (!(rootView instanceof ViewGroup)) return;
        ViewGroup root = (ViewGroup) rootView;
        tab.post(() -> {
            if (tab.getWidth() == 0) return;
            android.graphics.Bitmap copy;
            try {
                copy = android.graphics.Bitmap.createBitmap(tab.getWidth(), tab.getHeight(), android.graphics.Bitmap.Config.ARGB_8888);
                tab.draw(new android.graphics.Canvas(copy));
            } catch (RuntimeException error) { return; }
            int[] origin = new int[2], at = new int[2];
            float w = tab.getWidth(), h = tab.getHeight();
            android.graphics.drawable.BitmapDrawable ghost = new android.graphics.drawable.BitmapDrawable(tab.getResources(), copy);
            ghost.setAlpha(0);
            root.getOverlay().add(ghost);
            android.animation.ValueAnimator bloom = android.animation.ValueAnimator.ofFloat(0f, 1f);
            bloom.setDuration(motion.duration(NexusMotion.WAVE_ENTER));
            bloom.setInterpolator(motion.emphasized());
            float travel = ui.dp(56);
            bloom.addUpdateListener(animation -> {
                float t = (float) animation.getAnimatedValue();
                float scale = 1f + .7f * t;
                // La barra delle sezioni scorre per centrare la scheda mentre il fantasma sboccia: la posizione
                // si rilegge a ogni fotogramma, altrimenti la copia restava indietro sfalsata (visto sul telefono).
                root.getLocationInWindow(origin);
                tab.getLocationInWindow(at);
                float cx = at[0] - origin[0] + w / 2f, cy = at[1] - origin[1] + h / 2f + travel * t;
                ghost.setBounds(Math.round(cx - w * scale / 2f), Math.round(cy - h * scale / 2f), Math.round(cx + w * scale / 2f), Math.round(cy + h * scale / 2f));
                ghost.setAlpha(Math.round(200 * (1f - t) * (1f - t)));
                root.invalidate();
            });
            bloom.addListener(new android.animation.AnimatorListenerAdapter() {
                @Override public void onAnimationEnd(android.animation.Animator animation) { root.getOverlay().remove(ghost); copy.recycle(); }
                @Override public void onAnimationCancel(android.animation.Animator animation) { onAnimationEnd(animation); }
            });
            bloom.start();
        });
    }

    /**
     * Indietro predittivo: mentre il dito scorre, la sezione corrente si ritira e la scheda Panoramica
     * (dove porterà il gesto) si accende in proporzione. progress = 0 riporta tutto com'era.
     */
    private boolean backRevealedHome;

    void previewBack(float progress) {
        if (atHome() || !motion.enabled()) return;
        LinearLayout panel = dashboardPanels.get(dashboardSection);
        Button home = dashboardTabs.get(HOME);
        // Panoramica è la prima scheda: con la barra scorsa resta fuori schermo e il suo bagliore non si vedeva.
        if (!backRevealedHome && progress > .05f && dashboardTabScroll != null && dashboardTabScroll.getScrollX() > 0) {
            backRevealedHome = true;
            dashboardTabScroll.smoothScrollTo(0, 0);
        }
        if (panel != null) panel.setAlpha(1f - .35f * progress);
        if (home != null) {
            home.setScaleX(1f + .08f * progress);
            home.setScaleY(1f + .08f * progress);
            ui.glow(home, progress > .15f);
        }
    }

    void resetBackPreview() {
        if (backRevealedHome) {
            backRevealedHome = false;
            revealSelectedDashboardTab();
        }
        LinearLayout panel = dashboardPanels.get(dashboardSection);
        Button home = dashboardTabs.get(HOME);
        if (panel != null) panel.animate().alpha(1f).setDuration(motion.duration(NexusMotion.EXIT)).start();
        if (home != null) {
            home.animate().scaleX(1f).scaleY(1f).setDuration(motion.duration(NexusMotion.EXIT)).start();
            ui.glow(home, false);
        }
    }

    private void revealSelectedDashboardTab() {
        HorizontalScrollView strip = dashboardTabScroll;
        Button selected = dashboardTabs.get(dashboardSection);
        if (strip == null || selected == null) return;
        strip.post(() -> {
            if (strip != dashboardTabScroll || !selected.isSelected() || selected.getWidth() == 0) return;
            int start = strip.getScrollX(), width = strip.getWidth();
            int available = Math.max(0, strip.getChildAt(0).getWidth() - width);
            int target = Math.min(available, Math.max(0, selected.getLeft() - (width - selected.getWidth()) / 2));
            if (target != start) {
                if (motion.enabled()) strip.smoothScrollTo(Math.max(0, target), 0);
                else strip.scrollTo(Math.max(0, target), 0);
            }
        });
    }

    /**
     * Cambio sezione: il pannello entra dal lato della scheda scelta (destra se si
     * avanza, sinistra se si torna indietro) e le sue schede arrivano a onda.
     */
    private void animateSectionEntry(View panel, int direction) {
        if (panel == null) return;
        int generation = ++sectionEntryGeneration;
        sectionEntryGenerations.put(panel, generation);
        panel.animate().cancel();
        panel.setAlpha(1f);
        panel.setTranslationX(0f);
        panel.setTranslationY(0f);
        if (!motion.enabled()) {
            if (panel instanceof ViewGroup) motion.waveChildren((ViewGroup) panel, 0, () -> true);
            return;
        }
        panel.setAlpha(0f);
        // Folder contents have a different height. Animate only after their new
        // bounds are laid out, never the stale bounds from the previous folder.
        panel.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                panel.getViewTreeObserver().removeOnPreDrawListener(this);
                if (host.isClosed() || !Integer.valueOf(generation).equals(sectionEntryGenerations.get(panel)) || !panel.isShown()) {
                    panel.setAlpha(1f); panel.setTranslationX(0f);
                    return true;
                }
                float travel = ui.dp(motion.lowBudget() ? NexusMotion.SECTION_TRAVEL_DP / 2 : NexusMotion.SECTION_TRAVEL_DP);
                panel.setTranslationX(direction * travel);
                if (panel instanceof ViewGroup) motion.waveChildren((ViewGroup) panel, 0,
                    () -> !host.isClosed() && Integer.valueOf(generation).equals(sectionEntryGenerations.get(panel)));
                panel.animate().alpha(1f).translationX(0f).setDuration(motion.duration(NexusMotion.SECTION_SWAP))
                    .setInterpolator(motion.emphasized())
                    .withEndAction(() -> { panel.setAlpha(1f); panel.setTranslationX(0f); })
                    .start();
                return true;
            }
        });
    }

    // #endregion

    // #region Aggiornamenti dal vivo

    /** Nuova telemetria: aggiorna i valori sul posto, senza ricostruire le viste. */
    void update(JSONObject snapshot) {
        lastDashboardSnapshot = snapshot;
        setTaggedText("value:host", Formats.workstationDisplayName(snapshot));
        diagnosis = Diagnosis.of(snapshot, security);
        overview.update(snapshot);
        inbox.update(diagnosis);
        refreshBell();
        system.update(snapshot);
        services.update(snapshot);
        refreshCorePulse();
    }

    void updateSecurityOverview(JSONObject summary) {
        security = summary;
        system.updateSecurityOverview(summary);
        inbox.updateSecurity(summary);
        if (lastDashboardSnapshot == null) return;
        diagnosis = Diagnosis.of(lastDashboardSnapshot, security);
        inbox.update(diagnosis);
        refreshBell();
    }

    /** Telemetria in ritardo: lo dice nel riquadro di presenza. */
    void showStale(long lastTelemetryAt) {
        setTaggedText("health-summary", "Dati non aggiornati");
        setTaggedText("live-updated", "Ultimo aggiornamento · " + Formats.formatUpdated(lastTelemetryAt));
    }

    void showSecurityUnavailable() { setTaggedText("value:Protezione", "Verifica non disponibile"); }

    void refreshCorePulse() {
        JSONObject nexusService = lastDashboardSnapshot == null ? null : lastDashboardSnapshot.optJSONObject("nexusService");
        setTaggedText("core-pulse-detail", apps.corePulseSummary(nexusService));
    }

    View findTagged(String tag) {
        View target = shell.content.findViewWithTag(tag);
        return target == null ? shell.navigation.findViewWithTag(tag) : target;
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
