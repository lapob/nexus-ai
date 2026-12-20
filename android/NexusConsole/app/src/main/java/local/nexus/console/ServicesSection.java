package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Servizi in tre gruppi: «Sempre attivi» (server, collegamento di Control, accesso pubblico, ricerca: leggeri),
 * «Puoi spegnere» (motore AI anche a tempo, generatore di immagini, GPU per i giochi: Control resta collegato) e
 * «Arresto completo» (il server intero). In fondo le ultime operazioni.
 */
final class ServicesSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final SafeActionHistory history;
    private final ServiceControls controls;
    private TextView aiHint;
    private Button aiStart;
    private Button aiStop;
    private Button aiRestart;
    private Button[] aiTimed;
    private Integer renderedState;
    private long renderedUntil = -1;
    private boolean renderedQuick;
    private final ResourcePanel resources;
    private TextView allTitle;
    private TextView allDetail;
    private TextView[] allAi;
    private TextView[] allResearch;
    private TextView[] allImages;
    private Button allStart;
    private Button allStop;
    private JSONObject allSnapshot;
    private TextView allPc;
    private Button allPcAbort;
    private static final String PC_NOTE = "Il PC resta acceso e Control collegato. Il computer ha il suo comando: Spegni PC, in basso.";
    private final Runnable allTicker = this::renderAll;

    ServicesSection(DashboardScreen dashboard, NexusUi ui, SafeActionHistory history, ServiceControls controls, ResourcePanel resources) {
        this.resources = resources;
        this.dashboard = dashboard;
        this.ui = ui;
        this.history = history;
        this.controls = controls;
    }

    void build(LinearLayout panel, JSONObject snapshot) {
        JSONObject nexusService = snapshot.optJSONObject("nexusService");
        LinearLayout services = ui.card();
        TextView servicesTitle = ui.bold(ui.text("Servizi NexusNXS", 16, NexusUi.TEXT));
        servicesTitle.setPadding(0, 0, 0, ui.dp(9));
        services.addView(servicesTitle);
        services.addView(ui.infoRow("AI pubblica", Formats.aiAvailability(nexusService)));
        JSONObject requests = nexusService == null ? null : nexusService.optJSONObject("requests");
        services.addView(ui.divider());
        LinearLayout activityMetrics = new LinearLayout(ui.context());
        boolean stackedMetrics = ui.context().getResources().getConfiguration().fontScale >= 1.3f;
        activityMetrics.setOrientation(stackedMetrics ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        activityMetrics.setPadding(0, ui.dp(12), 0, 0);
        activityMetrics.addView(serviceMetric("RICHIESTE", Formats.requestCount(requests), "requests"), serviceMetricParams(stackedMetrics, true));
        activityMetrics.addView(serviceMetric("SESSIONI", nexusService == null ? 0 : nexusService.optInt("anonymousSessions"), "sessions"), serviceMetricParams(stackedMetrics, false));
        activityMetrics.addView(serviceMetric("STREAM LIVE", nexusService == null ? 0 : nexusService.optInt("connectedStreams"), "streams"), serviceMetricParams(stackedMetrics, false));
        services.addView(activityMetrics);
        // Cosa resta sempre acceso: leggero, serve a raggiungere il PC e non si spegne da qui.
        TextView always = ui.text("Sempre attivi: server, collegamento di Control e accesso pubblico. Pesano poco e restano accesi.", 12, NexusUi.MUTED);
        always.setTag("services:always-on");
        always.setLineSpacing(ui.dp(2), 1f);
        always.setPadding(0, ui.dp(12), 0, 0);
        services.addView(always);
        // Service values can wrap when the device uses a larger font scale.
        // Let the card measure its content instead of clipping the final rows.
        panel.addView(services, ui.wrapBlock());

        // Tutto insieme con un tocco: motore AI, ricerca locale e immagini. Il PC e il server restano separati.
        panel.addView(groupLabel("TUTTO INSIEME", null));
        panel.addView(allCard(snapshot), ui.wrapBlock());

        // Cosa si può spegnere senza perdere Control: motore AI, generatore di immagini, GPU per i giochi.
        panel.addView(groupLabel("PUOI SPEGNERE", "Liberano RAM e memoria video. Control resta collegato."));
        panel.addView(aiEngineCard(snapshot), ui.wrapBlock());

        // Risorse: memoria, VRAM, modello e immagini, con le sole azioni sicure (vedi ResourcePanel).
        LinearLayout resourceSlot = new LinearLayout(ui.context());
        resourceSlot.setOrientation(LinearLayout.VERTICAL);
        panel.addView(resourceSlot, new LinearLayout.LayoutParams(-1, -2));
        if (resources != null) resources.attach(resourceSlot);
        // Spazio modelli: quanto pesa ogni modello e quali sono solo di prova (pulizia automatica con avviso).
        LinearLayout modelsSlot = new LinearLayout(ui.context());
        modelsSlot.setOrientation(LinearLayout.VERTICAL);
        panel.addView(modelsSlot, new LinearLayout.LayoutParams(-1, -2));
        if (resources != null) resources.attachModels(modelsSlot);
        // Accensioni dell'AI (tempi) e backup cifrato settimanale con ripristino confermato.
        LinearLayout careSlot = new LinearLayout(ui.context());
        careSlot.setOrientation(LinearLayout.VERTICAL);
        panel.addView(careSlot, new LinearLayout.LayoutParams(-1, -2));
        if (resources != null) resources.attachCare(careSlot);

        panel.addView(groupLabel("ARRESTO COMPLETO", null));
        panel.addView(serverActions(), ui.wrapBlock());

        LinearLayout recent = ui.card();
        TextView historyTitle = ui.eyebrow("ULTIME OPERAZIONI");
        historyTitle.setPadding(0, 0, 0, ui.dp(7));
        TextView recentActions = ui.text("", 12, NexusUi.MUTED);
        recentActions.setLineSpacing(ui.dp(2), 1f);
        recent.addView(historyTitle);
        recent.addView(recentActions);
        history.bind(recentActions);
        panel.addView(recent, ui.wrapBlock());
    }

    /**
     * Motore AI: flusso separato dal collegamento. I tre comandi restano sempre al loro posto e si accendono
     * solo quando hanno senso (vedi {@link AiPower}): acceso → Spegni e Riavvia; spento → Accendi.
     */
    private LinearLayout aiEngineCard(JSONObject snapshot) {
        LinearLayout card = ui.card();
        TextView title = ui.bold(ui.text("Motore AI", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        TextView hint = ui.text("", 13, NexusUi.MUTED);
        aiHint = hint;
        hint.setLineSpacing(ui.dp(2), 1f);
        hint.setPadding(0, 0, 0, ui.dp(12));
        card.addView(title);
        card.addView(hint);
        boolean stacked = ui.context().getResources().getConfiguration().screenWidthDp < 360
            || ui.context().getResources().getConfiguration().fontScale >= 1.3f;
        LinearLayout pair = new LinearLayout(ui.context());
        pair.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        aiStop = ui.action("Spegni AI", "power", NexusUi.DANGER_TEXT, false, true);
        aiStop.setTag("ai:stop");
        aiStop.setContentDescription("Spegni solo il motore AI, dopo la conferma");
        aiStop.setOnClickListener(v -> controls.planAi("ai-stop"));
        aiRestart = ui.action("Riavvia AI", "restart", Color.rgb(142, 211, 211), false, false);
        aiRestart.setTag("ai:restart");
        aiRestart.setContentDescription("Riavvia solo il motore AI, dopo la conferma");
        aiRestart.setOnClickListener(v -> controls.planAi("ai-restart"));
        aiStart = ui.action("Accendi AI", "power", Color.rgb(211, 242, 241), true, false);
        aiStart.setTag("ai:start");
        aiStart.setContentDescription("Riaccendi il motore AI sul PC");
        aiStart.setOnClickListener(v -> {
            controls.startAi();
            renderAiControls(AiPower.BUSY, 0, false);
        });
        addAiButton(pair, aiStop, stacked, true);
        addAiButton(pair, aiRestart, stacked, false);
        card.addView(pair, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout.LayoutParams startParams = new LinearLayout.LayoutParams(-1, -2);
        startParams.topMargin = ui.dp(8);
        aiStart.setMinHeight(ui.dp(54));
        card.addView(aiStart, startParams);

        // Pausa a tempo: il motore si riaccende da solo, così non resta spento per dimenticanza.
        TextView timedLabel = ui.text("Spegni per un po’", 12, NexusUi.MUTED);
        timedLabel.setPadding(0, ui.dp(14), 0, ui.dp(6));
        card.addView(timedLabel);
        LinearLayout timed = new LinearLayout(ui.context());
        timed.setOrientation(LinearLayout.HORIZONTAL);
        timed.setBaselineAligned(false);
        int[] spans = { 60, 120, 240 };
        aiTimed = new Button[spans.length];
        for (int index = 0; index < spans.length; index++) {
            int minutes = spans[index];
            Button choice = ui.button((minutes / 60) + " h", false, false);
            choice.setTag("ai:pause-" + minutes);
            choice.setMaxLines(1);
            choice.setContentDescription("Spegni il motore AI per " + (minutes == 60 ? "1 ora" : (minutes / 60) + " ore") + ", poi si riaccende da solo");
            choice.setOnClickListener(v -> controls.planAiPause(minutes));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
            if (index > 0) params.leftMargin = ui.dp(6);
            timed.addView(choice, params);
            aiTimed[index] = choice;
        }
        card.addView(timed, new LinearLayout.LayoutParams(-1, -2));
        renderedState = null;
        renderedUntil = -1;
        renderAiControls(AiPower.state(snapshot), pausedUntil(snapshot), quickStart(snapshot));
        return card;
    }

    /** Il server ha già verificato il runtime a motore spento: «Accendi» richiede pochi secondi. */
    private static boolean quickStart(JSONObject snapshot) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        return service != null && service.optBoolean("aiQuickStart");
    }

    private static long pausedUntil(JSONObject snapshot) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        if (service == null) return 0;
        if ("boot".equals(service.optString("aiPauseReason"))) return AiPower.PAUSED_AT_BOOT;
        return Math.max(0, service.optLong("aiPausedUntil"));
    }

    /** Etichetta di gruppo: separa ciò che resta sempre acceso da ciò che si può spegnere. */
    private LinearLayout groupLabel(String title, String note) {
        LinearLayout group = new LinearLayout(ui.context());
        group.setOrientation(LinearLayout.VERTICAL);
        group.setPadding(ui.dp(4), ui.dp(18), ui.dp(4), ui.dp(8));
        TextView label = ui.eyebrow(title);
        group.addView(label);
        if (note != null) {
            TextView detail = ui.text(note, 12, NexusUi.MUTED);
            detail.setPadding(0, ui.dp(3), 0, 0);
            group.addView(detail);
        }
        return group;
    }

    private void renderAiControls(int state, long until, boolean quick) {
        if (aiHint == null || (renderedState != null && renderedState == state && renderedUntil == until && renderedQuick == quick)) return;
        boolean animate = renderedState != null && ui.motion().enabled();
        renderedState = state;
        renderedUntil = until;
        renderedQuick = quick;
        aiStart.setEnabled(AiPower.canStart(state));
        aiStop.setEnabled(AiPower.canStop(state));
        aiRestart.setEnabled(AiPower.canRestart(state));
        if (aiTimed != null) for (Button choice : aiTimed) choice.setEnabled(AiPower.canStop(state));
        String text = AiPower.hint(state, until, quick);
        if (!animate) { aiHint.setText(text); return; }
        // Il cambio di stato si legge: la spiegazione sfuma e riemerge, i pulsanti si accendono o si spengono.
        aiHint.animate().cancel();
        aiHint.animate().alpha(0f).setDuration(ui.motion().duration(140)).withEndAction(() -> {
            aiHint.setText(text);
            aiHint.animate().alpha(1f).setDuration(ui.motion().duration(260)).setInterpolator(ui.motion().emphasized()).start();
        }).start();
    }

    private void addAiButton(LinearLayout row, Button button, boolean stacked, boolean first) {
        button.setMinHeight(ui.dp(54));
        LinearLayout.LayoutParams params = stacked ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
        if (!first) params.setMargins(stacked ? 0 : ui.dp(8), stacked ? ui.dp(8) : 0, 0, 0);
        row.addView(button, params);
    }

    /**
     * Centro di comando di «Tutto insieme»: in cima lo stato d'insieme (con il cronometro mentre cambia), poi una
     * riga per parte con il suo stato dal vivo e un solo pulsante che segue lo stato: tutto spento → Accendi tutto,
     * tutto acceso → Spegni tutto, a metà → entrambi. Il PC resta fuori: ha il suo comando in basso.
     */
    private LinearLayout allCard(JSONObject snapshot) {
        LinearLayout card = ui.card();
        card.setTag("services:all");
        allTitle = ui.bold(ui.text("", 20, NexusUi.TEXT));
        allTitle.setTag("all:title");
        allTitle.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        allDetail = ui.text("", 12, NexusUi.MUTED);
        allDetail.setPadding(0, ui.dp(3), 0, ui.dp(10));
        card.addView(allTitle);
        card.addView(allDetail);
        allAi = partRow(card, "Motore AI");
        allResearch = partRow(card, "Ricerca web");
        allImages = partRow(card, "Immagini");
        boolean stacked = ui.context().getResources().getConfiguration().screenWidthDp < 360
            || ui.context().getResources().getConfiguration().fontScale >= 1.3f;
        LinearLayout pair = new LinearLayout(ui.context());
        pair.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        pair.setPadding(0, ui.dp(12), 0, 0);
        allStart = ui.action("Accendi tutto", "power", Color.rgb(211, 242, 241), true, false);
        allStart.setTag("all:start");
        allStart.setContentDescription("Accende motore AI e ricerca web locale sul PC");
        allStart.setOnClickListener(v -> { AllPower.begin(AllPower.ALL_ON); controls.planAll("all-start"); renderAll(); });
        allStop = ui.action("Spegni tutto", "power", NexusUi.DANGER_TEXT, false, true);
        allStop.setTag("all:stop");
        allStop.setContentDescription("Spegne motore AI, ricerca locale e immagini, dopo la conferma. Il PC resta acceso");
        allStop.setOnClickListener(v -> controls.planAll("all-stop"));
        addAiButton(pair, allStart, stacked, true);
        addAiButton(pair, allStop, stacked, false);
        card.addView(pair, new LinearLayout.LayoutParams(-1, -2));
        allPc = ui.text(PC_NOTE, 12, NexusUi.MUTED);
        allPc.setTag("all:pc");
        allPc.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        allPc.setPadding(0, ui.dp(10), 0, 0);
        card.addView(allPc);
        // Spegnimento del PC in attesa dell'AI: si ferma da qui, senza passare dal dock.
        allPcAbort = ui.button("Non spegnere il PC", false, false);
        allPcAbort.setTag("all:pc-abort");
        allPcAbort.setVisibility(android.view.View.GONE);
        allPcAbort.setOnClickListener(v -> controls.abortPcPower());
        LinearLayout.LayoutParams abortParams = new LinearLayout.LayoutParams(-1, -2);
        abortParams.topMargin = ui.dp(8);
        card.addView(allPcAbort, abortParams);
        allSnapshot = snapshot;
        renderAll();
        return card;
    }

    /** Riga «● Motore AI ........ Acceso»: il punto prende il colore dello stato. */
    private TextView[] partRow(LinearLayout card, String label) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(7), 0, ui.dp(7));
        TextView dot = ui.text("●", 12, NexusUi.MUTED);
        TextView name = ui.text("  " + label, 14, NexusUi.TEXT);
        TextView value = ui.bold(ui.text("—", 13, NexusUi.MUTED));
        value.setGravity(Gravity.END);
        row.addView(dot);
        row.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(value, new LinearLayout.LayoutParams(-2, -2));
        card.addView(ui.divider());
        card.addView(row, new LinearLayout.LayoutParams(-1, -2));
        return new TextView[] { dot, value };
    }

    private void setPart(TextView[] part, String text, int color) {
        if (part == null) return;
        part[0].setTextColor(color);
        part[1].setText(text);
        part[1].setTextColor(color == NexusUi.MUTED ? NexusUi.MUTED : NexusUi.TEXT);
        ((android.view.View) part[0].getParent()).setVisibility(text == null ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    /** Disegna lo stato d'insieme; mentre cambia si ridisegna ogni secondo per il contatore. */
    private void renderAll() {
        if (allTitle == null) return;
        JSONObject snapshot = allSnapshot;
        int ai = AiPower.state(snapshot);
        String research = AllPower.research(snapshot), images = AllPower.images(snapshot);
        int overall = AllPower.overall(ai, research, images);
        AllPower.observe(overall);
        int on = NexusUi.ACCENT, off = NexusUi.MUTED, warn = Color.rgb(246, 205, 160);
        // Durante «Accendi tutto» il motore resta qualche secondo non pronto mentre parte la ricerca:
        // è attesa, non un guasto, quindi niente rosso.
        boolean waiting = ai == AiPower.DOWN && AllPower.inProgress() && AllPower.target() == AllPower.ALL_ON;
        setPart(allAi, ai == AiPower.READY ? "Acceso" : ai == AiPower.PAUSED ? "Spento" : ai == AiPower.STARTING ? "In accensione"
            : waiting ? "In coda" : ai == AiPower.DOWN ? "Non pronto" : ai == AiPower.BUSY ? "Sta cambiando" : "—",
            ai == AiPower.READY ? on : waiting ? warn : ai == AiPower.DOWN ? NexusUi.DANGER : ai == AiPower.STARTING || ai == AiPower.BUSY ? warn : off);
        setPart(allResearch, "on".equals(research) ? "Accesa" : "fallback".equals(research) ? "Solo enciclopedia" : "off".equals(research) ? "Spenta" : "—",
            "on".equals(research) ? on : "fallback".equals(research) ? warn : off);
        long stopAt = AllPower.imagesStopAt(snapshot);
        setPart(allImages, "none".equals(images) ? null : "on".equals(images) ? (stopAt > 0 ? "Accese fino alle " + Formats.clock(stopAt) : "Accese")
            : "busy".equals(images) ? "Al lavoro" : "starting".equals(images) ? "In accensione" : "off".equals(images) ? "Spente · su richiesta" : "—",
            "on".equals(images) || "busy".equals(images) ? on : "starting".equals(images) ? warn : off);

        boolean moving = AllPower.inProgress();
        int result = AllPower.recentResult();
        String title, detail;
        if (moving) {
            boolean stopping = AllPower.target() == AllPower.ALL_OFF;
            title = (stopping ? "Spegnimento in corso · " : "Accensione in corso · ") + PcPower.span(AllPower.elapsedMs());
            detail = stopping ? "Si fermano AI, ricerca e immagini, una alla volta." : "Prima la ricerca, poi il modello AI nella memoria video.";
        } else if (overall == AllPower.ALL_OFF) {
            title = "Tutto spento";
            detail = result == AllPower.ALL_OFF ? "Spento in " + PcPower.span(AllPower.resultMs()) + ". RAM e memoria video libere." : "RAM e memoria video libere. La chat è ferma.";
        } else if (overall == AllPower.ALL_ON) {
            title = "Tutto acceso";
            detail = result == AllPower.ALL_ON ? "Pronto in " + PcPower.span(AllPower.resultMs()) + ". Chat, ricerca e immagini disponibili." : "Chat, ricerca e immagini disponibili.";
        } else if (overall == AllPower.MIXED) {
            title = "In parte acceso";
            detail = "Accendi o spegni tutto insieme, oppure le singole parti qui sotto.";
        } else {
            title = "Verifico lo stato…";
            detail = "";
        }
        allTitle.setText(title);
        allTitle.setTextColor(moving ? warn : NexusUi.TEXT);
        allDetail.setText(detail);
        // Un solo pulsante quando lo stato è netto; tutti e due quando è a metà. Mentre cambia, nessuno.
        boolean showStart = !moving && overall != AllPower.ALL_ON;
        boolean showStop = !moving && overall != AllPower.ALL_OFF;
        allStart.setVisibility(showStart ? android.view.View.VISIBLE : android.view.View.GONE);
        allStop.setVisibility(showStop || moving ? android.view.View.VISIBLE : android.view.View.GONE);
        allStop.setEnabled(!moving && overall != AllPower.UNKNOWN);
        allStop.setText(moving ? "Attendi…" : "Spegni tutto");
        allStart.setEnabled(overall != AllPower.UNKNOWN && ai != AiPower.BUSY);
        // Il PC: spegnimento in attesa dell'AI o già nel conto alla rovescia, altrimenti la nota fissa.
        JSONObject pcPending = PcPower.pending(snapshot);
        boolean pcWaiting = pcPending != null && "idle".equals(pcPending.optString("mode"));
        boolean pcRestart = pcPending != null && "restart".equals(pcPending.optString("action"));
        if (allPc != null) {
            allPc.setText(pcWaiting ? (pcRestart ? "Il PC si riavvia appena l'AI ha finito di rispondere." : "Il PC si spegne appena l'AI ha finito di rispondere.")
                : pcPending != null ? (pcRestart ? "Il PC si riavvia tra pochi secondi." : "Il PC si spegne tra pochi secondi.") : PC_NOTE);
            allPc.setTextColor(pcPending != null ? warn : NexusUi.MUTED);
            allPcAbort.setVisibility(pcWaiting ? android.view.View.VISIBLE : android.view.View.GONE);
            allPcAbort.setText(pcRestart ? "Non riavviare il PC" : "Non spegnere il PC");
        }
        android.view.View card = (android.view.View) allTitle.getParent();
        card.removeCallbacks(allTicker);
        if (moving || result != AllPower.UNKNOWN) card.postDelayed(allTicker, 1_000L);
    }

    /** Arresto completo: ferma anche il collegamento di Control, per questo resta separato e sempre con conferma. */
    private LinearLayout serverActions() {
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        Button stop = ui.action("Arresta server", "stop", NexusUi.DANGER_TEXT, false, true);
        stop.setContentDescription("Arresta tutto il server NexusNXS, collegamento di Control compreso, dopo la conferma");
        stop.setOnClickListener(v -> controls.planServerStop());
        stop.setMinHeight(ui.dp(56));
        stop.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12));
        column.addView(stop, new LinearLayout.LayoutParams(-1, -2));
        TextView note = ui.text("Ferma tutto, anche il collegamento di Control. Per la sola AI usa Motore AI.", 12, NexusUi.MUTED);
        note.setGravity(Gravity.CENTER);
        note.setPadding(ui.dp(12), ui.dp(8), ui.dp(12), 0);
        column.addView(note, new LinearLayout.LayoutParams(-1, -2));
        return column;
    }

    private LinearLayout serviceMetric(String label, int value, String tag) {
        LinearLayout metric = new LinearLayout(ui.context());
        metric.setOrientation(LinearLayout.VERTICAL);
        metric.setGravity(Gravity.CENTER);
        metric.setPadding(ui.dp(4), ui.dp(7), ui.dp(4), ui.dp(6));
        metric.setBackground(ui.rounded(Color.rgb(7, 24, 25), 14, Color.argb(22, 101, 220, 216)));
        TextView number = ui.bold(ui.text(String.valueOf(Math.max(0, value)), 19, NexusUi.TEXT));
        number.setTag("service:" + tag);
        number.setGravity(Gravity.CENTER);
        TextView name = ui.text(label, 9, NexusUi.MUTED);
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(2);
        name.setLineSpacing(0, .92f);
        name.setLetterSpacing(.07f);
        metric.addView(number);
        metric.addView(name);
        return metric;
    }

    private LinearLayout.LayoutParams serviceMetricParams(boolean stacked, boolean first) {
        LinearLayout.LayoutParams params = stacked
            ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
        if (!first) params.setMargins(stacked ? 0 : ui.dp(7), stacked ? ui.dp(7) : 0, 0, 0);
        return params;
    }

    void update(JSONObject snapshot) {
        JSONObject nexusService = snapshot.optJSONObject("nexusService");
        dashboard.setTaggedText("value:AI pubblica", Formats.aiAvailability(nexusService));
        renderAiControls(AiPower.state(snapshot), pausedUntil(snapshot), quickStart(snapshot));
        allSnapshot = snapshot;
        renderAll();
        // Conto alla rovescia partito dopo l'attesa dell'AI: il varco «PC spento» lo saprà anche senza la schermata.
        PcPower.sync(ui.context(), snapshot);
        dashboard.setTaggedText("service:requests", String.valueOf(Formats.requestCount(nexusService == null ? null : nexusService.optJSONObject("requests"))));
        dashboard.setTaggedText("service:sessions", nexusService == null ? "0" : String.valueOf(nexusService.optInt("anonymousSessions")));
        dashboard.setTaggedText("service:streams", nexusService == null ? "0" : String.valueOf(nexusService.optInt("connectedStreams")));
    }
}
