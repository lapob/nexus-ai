package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PowerToggleView;

import android.graphics.Color;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Accensione: l'unico posto da cui si accende e si spegne l'AI. In cima lo stato d'insieme, poi motore AI, ricerca web
 * e immagini ognuno col suo interruttore, sotto Accendi tutto / Spegni tutto. Riavvio e pausa a tempo del motore
 * compaiono solo a motore acceso. Il PC resta fuori: ha il suo comando.
 */
final class PowerPanel {
    /** Attesa massima del cambio di stato di ricerca e immagini, poi l'interruttore torna disponibile. */
    private static final long PENDING_MS = 180_000L;
    private static final int WARM = Color.rgb(246, 205, 160);

    private final NexusUi ui;
    private final ServiceControls controls;
    private final ResourcePanel resources;
    private final Runnable ticker = this::render;
    private final Part ai = new Part(), research = new Part(), images = new Part();
    private JSONObject snapshot;
    private LinearLayout card;
    private TextView title, detail, pc;
    private Button start, stop, pcAbort;
    private LinearLayout engine;

    /** Una riga: nome, stato in parole e interruttore; `wanted` è lo stato chiesto da qui e non ancora misurato. */
    private static final class Part {
        LinearLayout row;
        TextView status;
        PowerToggleView toggle;
        Boolean wanted;
        long askedAt;

        void ask(boolean on) { wanted = on; askedAt = SystemClock.elapsedRealtime(); }

        boolean waiting(boolean on) {
            if (wanted != null && (wanted == on || SystemClock.elapsedRealtime() - askedAt > PENDING_MS)) wanted = null;
            return wanted != null;
        }
    }

    PowerPanel(NexusUi ui, ServiceControls controls, ResourcePanel resources) {
        this.ui = ui;
        this.controls = controls;
        this.resources = resources;
    }

    // #region Costruzione

    LinearLayout build(JSONObject value) {
        card = ui.card();
        card.setTag("services:power");
        title = ui.bold(ui.text("", 20, NexusUi.TEXT));
        title.setTag("all:title");
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        detail = ui.text("", 12, NexusUi.MUTED);
        detail.setPadding(0, ui.dp(3), 0, ui.dp(8));
        card.addView(title);
        card.addView(detail);

        addPart(ai, "Motore AI", "power:ai", this::toggleAi);
        addPart(research, "Ricerca web", "power:research", () -> toggleResearch(!"on".equals(AllPower.research(snapshot))));
        addPart(images, "Immagini", "power:images", () -> toggleImages("off".equals(AllPower.images(snapshot))));

        boolean stacked = ui.context().getResources().getConfiguration().screenWidthDp < 360
            || ui.context().getResources().getConfiguration().fontScale >= 1.3f;
        LinearLayout pair = new LinearLayout(ui.context());
        pair.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        pair.setPadding(0, ui.dp(10), 0, 0);
        start = ui.action("Accendi tutto", "power", Color.rgb(211, 242, 241), true, false);
        start.setTag("all:start");
        start.setContentDescription("Accende motore AI e ricerca web sul PC. Le immagini partono da sole quando servono");
        start.setOnClickListener(v -> { AllPower.begin(AllPower.ALL_ON); controls.planAll("all-start"); render(); });
        stop = ui.action("Spegni tutto", "power", NexusUi.DANGER_TEXT, false, true);
        stop.setTag("all:stop");
        stop.setContentDescription("Spegne motore AI, ricerca web e immagini, dopo la conferma. Il PC resta acceso");
        stop.setOnClickListener(v -> controls.planAll("all-stop"));
        addButton(pair, start, stacked, true);
        addButton(pair, stop, stacked, false);
        card.addView(pair, new LinearLayout.LayoutParams(-1, -2));

        engine = engineTools();
        card.addView(engine, new LinearLayout.LayoutParams(-1, -2));

        // Spegnimento del PC in attesa dell'AI: si ferma da qui, senza passare dal dock.
        pc = ui.text("", 12, WARM);
        pc.setTag("all:pc");
        pc.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        pc.setPadding(0, ui.dp(10), 0, 0);
        card.addView(pc);
        pcAbort = ui.button("Non spegnere il PC", false, false);
        pcAbort.setTag("all:pc-abort");
        pcAbort.setOnClickListener(v -> controls.abortPcPower());
        LinearLayout.LayoutParams abortParams = new LinearLayout.LayoutParams(-1, -2);
        abortParams.topMargin = ui.dp(8);
        card.addView(pcAbort, abortParams);
        update(value);
        return card;
    }

    private void addPart(Part part, String label, String tag, Runnable action) {
        LinearLayout block = new LinearLayout(ui.context());
        block.setOrientation(LinearLayout.VERTICAL);
        block.addView(ui.divider());
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(6), 0, ui.dp(6));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(ui.bold(ui.text(label, 15, NexusUi.TEXT)));
        part.status = ui.text("", 12, NexusUi.MUTED);
        part.status.setPadding(0, ui.dp(2), ui.dp(12), 0);
        words.addView(part.status);
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        part.toggle = new PowerToggleView(ui.context(), ui.motion());
        part.toggle.setTag(tag);
        part.toggle.setContentDescription(label);
        part.toggle.setOnClickListener(v -> { action.run(); render(); });
        row.addView(part.toggle, new LinearLayout.LayoutParams(-2, -2));
        block.addView(row, new LinearLayout.LayoutParams(-1, -2));
        part.row = block;
        part.wanted = null;
        card.addView(block, new LinearLayout.LayoutParams(-1, -2));
    }

    /** Solo a motore acceso: riavvio, oppure una pausa a tempo che finisce da sola. */
    private LinearLayout engineTools() {
        LinearLayout tools = new LinearLayout(ui.context());
        tools.setOrientation(LinearLayout.VERTICAL);
        TextView label = ui.text("Metti in pausa il motore AI: si riaccende da solo", 12, NexusUi.MUTED);
        label.setPadding(0, ui.dp(14), 0, ui.dp(6));
        tools.addView(label);
        LinearLayout row = new LinearLayout(ui.context());
        row.setBaselineAligned(false);
        for (int minutes : new int[] { 60, 120, 240 }) {
            Button choice = ui.button((minutes / 60) + " h", false, false);
            choice.setTag("ai:pause-" + minutes);
            choice.setMaxLines(1);
            choice.setContentDescription("Spegni il motore AI per " + (minutes == 60 ? "1 ora" : (minutes / 60) + " ore") + ", poi si riaccende da solo");
            choice.setOnClickListener(v -> controls.planAiPause(minutes));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
            if (row.getChildCount() > 0) params.leftMargin = ui.dp(6);
            row.addView(choice, params);
        }
        tools.addView(row, new LinearLayout.LayoutParams(-1, -2));
        Button restart = ui.action("Riavvia motore AI", "restart", Color.rgb(142, 211, 211), false, false);
        restart.setTag("ai:restart");
        restart.setContentDescription("Riavvia solo il motore AI, dopo la conferma");
        restart.setOnClickListener(v -> controls.planAi("ai-restart"));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(8);
        tools.addView(restart, params);
        return tools;
    }

    private void addButton(LinearLayout row, Button button, boolean stacked, boolean first) {
        button.setMinHeight(ui.dp(54));
        LinearLayout.LayoutParams params = stacked ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
        if (!first) params.setMargins(stacked ? 0 : ui.dp(8), stacked ? ui.dp(8) : 0, 0, 0);
        row.addView(button, params);
    }

    // #endregion

    // #region Comandi delle singole parti

    /** Accendere non toglie nulla e parte subito; spegnere passa dalla conferma con lo sblocco del telefono. */
    private void toggleAi() {
        int state = AiPower.state(snapshot);
        if (AiPower.canStart(state)) controls.startAi();
        else if (AiPower.canStop(state)) controls.planAi("ai-stop");
    }

    private void toggleResearch(boolean on) {
        research.ask(on);
        resources.care().switchSearch(on, () -> { research.wanted = null; render(); });
    }

    private void toggleImages(boolean on) {
        images.ask(on);
        resources.switchImages(on, () -> { images.wanted = null; render(); });
    }

    // #endregion

    // #region Stato dal vivo

    void update(JSONObject value) {
        snapshot = value;
        render();
    }

    /** Disegna lo stato misurato; durante un cambio d'insieme si ridisegna ogni secondo per il contatore. */
    private void render() {
        if (card == null) return;
        int aiState = AiPower.state(snapshot);
        String searchState = AllPower.research(snapshot), imageState = AllPower.images(snapshot);
        int overall = AllPower.overall(aiState, searchState, imageState);
        AllPower.observe(overall);
        boolean moving = AllPower.inProgress();
        boolean allOn = moving && AllPower.target() == AllPower.ALL_ON;

        renderAi(aiState, moving, allOn);
        renderResearch(searchState, moving, allOn);
        renderImages(imageState, moving);
        renderSummary(aiState, overall, moving);
        engine.setVisibility(!moving && AiPower.canRestart(aiState) ? View.VISIBLE : View.GONE);
        renderPc();

        card.removeCallbacks(ticker);
        if (moving || AllPower.recentResult() != AllPower.UNKNOWN || research.wanted != null || images.wanted != null) card.postDelayed(ticker, 1_000L);
    }

    private void renderAi(int state, boolean moving, boolean allOn) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        // Durante «Accendi tutto» il motore resta qualche secondo non pronto mentre parte la ricerca: è attesa, non un guasto.
        boolean queued = state == AiPower.DOWN && allOn;
        boolean changing = queued || state == AiPower.STARTING || state == AiPower.BUSY;
        String text = queued ? "In coda, dopo la ricerca" : AiPower.hint(state, pausedUntil(service), service != null && service.optBoolean("aiQuickStart"));
        show(ai, text, changing ? WARM : state == AiPower.DOWN ? NexusUi.DANGER_TEXT : NexusUi.MUTED,
            changing ? PowerToggleView.MOVING : state == AiPower.READY || state == AiPower.DOWN ? PowerToggleView.ON : PowerToggleView.OFF,
            !moving && (AiPower.canStart(state) || AiPower.canStop(state)));
    }

    private void renderResearch(String state, boolean moving, boolean allOn) {
        boolean on = "on".equals(state);
        boolean waiting = research.waiting(on) || (moving && on != allOn);
        boolean turningOn = research.wanted != null ? research.wanted : allOn;
        show(research, waiting ? (turningOn ? "In accensione, uno o due minuti" : "In spegnimento…")
            : on ? "Accesa: legge i siti dal vivo, con le fonti" : "unknown".equals(state) ? "Verifico lo stato…"
            : "fallback".equals(state) ? "Spenta: usa solo Wikipedia" : "Spenta", waiting ? WARM : NexusUi.MUTED,
            waiting ? PowerToggleView.MOVING : on ? PowerToggleView.ON : PowerToggleView.OFF, !moving && !waiting && (on || "fallback".equals(state)));
    }

    private void renderImages(String state, boolean moving) {
        images.row.setVisibility("none".equals(state) ? View.GONE : View.VISIBLE);
        boolean on = "on".equals(state) || "busy".equals(state);
        boolean waiting = images.waiting(on) || "starting".equals(state);
        long until = AllPower.imagesStopAt(snapshot);
        show(images, waiting ? (Boolean.FALSE.equals(images.wanted) ? "In spegnimento…" : "In accensione…")
            : "busy".equals(state) ? "Sta disegnando" : on ? (until > 0 ? "Accese fino alle " + Formats.clock(until) : "Accese")
            : "unknown".equals(state) ? "Verifico lo stato…" : "Spente: partono da sole quando servono", waiting ? WARM : NexusUi.MUTED,
            waiting ? PowerToggleView.MOVING : on ? PowerToggleView.ON : PowerToggleView.OFF,
            !moving && !waiting && ("on".equals(state) || "off".equals(state)));
    }

    private void show(Part part, String text, int color, int toggle, boolean enabled) {
        if (!text.contentEquals(part.status.getText())) part.status.setText(text);
        part.status.setTextColor(color);
        part.toggle.setState(toggle);
        part.toggle.setEnabled(enabled);
    }

    private void renderSummary(int aiState, int overall, boolean moving) {
        int result = AllPower.recentResult();
        String heading, text;
        if (moving) {
            boolean stopping = AllPower.target() == AllPower.ALL_OFF;
            heading = (stopping ? "Spegnimento in corso, " : "Accensione in corso, ") + PcPower.span(AllPower.elapsedMs());
            text = stopping ? "Si fermano AI, ricerca e immagini, una alla volta." : "Prima la ricerca, poi il modello AI nella memoria video.";
        } else if (overall == AllPower.ALL_OFF) {
            heading = "Tutto spento";
            text = (result == AllPower.ALL_OFF ? "Spento in " + PcPower.span(AllPower.resultMs()) + ". " : "") + "RAM e memoria video sono libere.";
        } else if (overall == AllPower.ALL_ON) {
            heading = "Tutto acceso";
            text = (result == AllPower.ALL_ON ? "Pronto in " + PcPower.span(AllPower.resultMs()) + ". " : "") + "Chat, ricerca e immagini disponibili.";
        } else if (overall == AllPower.MIXED) {
            heading = "In parte acceso";
            text = "Scegli le singole parti o cambia tutto insieme.";
        } else {
            heading = "Verifico lo stato…";
            text = "";
        }
        if (!heading.contentEquals(title.getText())) title.setText(heading);
        title.setTextColor(moving ? WARM : NexusUi.TEXT);
        detail.setText(text);
        // Un solo pulsante quando lo stato è netto; tutti e due quando è a metà. Mentre cambia, nessuno.
        start.setVisibility(!moving && overall != AllPower.ALL_ON ? View.VISIBLE : View.GONE);
        stop.setVisibility(moving || overall != AllPower.ALL_OFF ? View.VISIBLE : View.GONE);
        stop.setEnabled(!moving && overall != AllPower.UNKNOWN);
        stop.setText(moving ? "Attendi…" : "Spegni tutto");
        start.setEnabled(overall != AllPower.UNKNOWN && aiState != AiPower.BUSY);
    }

    private void renderPc() {
        JSONObject pending = PcPower.pending(snapshot);
        boolean waiting = pending != null && "idle".equals(pending.optString("mode"));
        boolean restart = pending != null && "restart".equals(pending.optString("action"));
        pc.setVisibility(pending == null ? View.GONE : View.VISIBLE);
        pcAbort.setVisibility(waiting ? View.VISIBLE : View.GONE);
        if (pending == null) return;
        pc.setText((restart ? "Il PC si riavvia " : "Il PC si spegne ") + (waiting ? "appena l'AI ha finito di rispondere." : "tra pochi secondi."));
        pcAbort.setText(restart ? "Non riavviare il PC" : "Non spegnere il PC");
    }

    private static long pausedUntil(JSONObject service) {
        if (service == null) return 0;
        if ("boot".equals(service.optString("aiPauseReason"))) return AiPower.PAUSED_AT_BOOT;
        return Math.max(0, service.optLong("aiPausedUntil"));
    }

    // #endregion
}
