package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Servizi, in ordine d'uso: accensione (motore AI, ricerca web, immagini e tutto insieme, vedi {@link PowerPanel}),
 * attività, automazioni, memoria e GPU, modelli, accensioni e backup, ultime operazioni. In fondo l'arresto del server intero.
 */
final class ServicesSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final SafeActionHistory history;
    private final ServiceControls controls;
    private final ResourcePanel resources;
    private final PowerPanel power;

    ServicesSection(DashboardScreen dashboard, NexusUi ui, SafeActionHistory history, ServiceControls controls, ResourcePanel resources) {
        this.dashboard = dashboard;
        this.ui = ui;
        this.history = history;
        this.controls = controls;
        this.resources = resources;
        power = new PowerPanel(ui, controls, resources);
    }

    void build(LinearLayout panel, JSONObject snapshot) {
        panel.addView(power.build(snapshot), ui.wrapBlock());
        panel.addView(activityCard(snapshot.optJSONObject("nexusService")), ui.wrapBlock());
        resources.attachAutomations(slot(panel));
        // Memoria e GPU, modelli in uso, accensioni dell'AI e backup: ogni scheda si aggiorna da sola.
        resources.attach(slot(panel));
        resources.attachModels(slot(panel));
        resources.attachExam(slot(panel));
        resources.attachCare(slot(panel));

        LinearLayout recent = ui.card();
        TextView historyTitle = ui.eyebrow("Ultime operazioni");
        historyTitle.setPadding(0, 0, 0, ui.dp(7));
        TextView recentActions = ui.text("", 12, NexusUi.MUTED);
        recentActions.setLineSpacing(ui.dp(2), 1f);
        recent.addView(historyTitle);
        recent.addView(recentActions);
        history.bind(recentActions);
        panel.addView(recent, ui.wrapBlock());
        panel.addView(serverActions(), ui.wrapBlock());
    }

    private LinearLayout slot(LinearLayout panel) {
        LinearLayout slot = new LinearLayout(ui.context());
        slot.setOrientation(LinearLayout.VERTICAL);
        panel.addView(slot, new LinearLayout.LayoutParams(-1, -2));
        return slot;
    }

    /** Uso dell'AI pubblica dal vivo: disponibilità, richieste, sessioni e flussi aperti. */
    private LinearLayout activityCard(JSONObject nexusService) {
        LinearLayout card = ui.card();
        TextView title = ui.bold(ui.text("Attività", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        card.addView(ui.infoRow("AI pubblica", Formats.aiAvailability(nexusService)));
        JSONObject requests = nexusService == null ? null : nexusService.optJSONObject("requests");
        LinearLayout metrics = new LinearLayout(ui.context());
        boolean stacked = ui.context().getResources().getConfiguration().fontScale >= 1.3f;
        metrics.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        metrics.setPadding(0, ui.dp(6), 0, ui.dp(4));
        metrics.addView(serviceMetric("Richieste", Formats.requestCount(requests), "requests"), serviceMetricParams(stacked, true));
        metrics.addView(serviceMetric("Sessioni", nexusService == null ? 0 : nexusService.optInt("anonymousSessions"), "sessions"), serviceMetricParams(stacked, false));
        metrics.addView(serviceMetric("Stream live", nexusService == null ? 0 : nexusService.optInt("connectedStreams"), "streams"), serviceMetricParams(stacked, false));
        card.addView(metrics);
        return card;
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
        TextView note = ui.text("Ferma anche il collegamento di Control. Per l'AI bastano gli interruttori in alto.", 12, NexusUi.MUTED);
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
        TextView name = ui.text(label, 12, NexusUi.MUTED);
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(2);
        name.setLineSpacing(0, .92f);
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
        power.update(snapshot);
        // Conto alla rovescia partito dopo l'attesa dell'AI: il varco «PC spento» lo saprà anche senza la schermata.
        PcPower.sync(ui.context(), snapshot);
        dashboard.setTaggedText("service:requests", String.valueOf(Formats.requestCount(nexusService == null ? null : nexusService.optJSONObject("requests"))));
        dashboard.setTaggedText("service:sessions", nexusService == null ? "0" : String.valueOf(nexusService.optInt("anonymousSessions")));
        dashboard.setTaggedText("service:streams", nexusService == null ? "0" : String.valueOf(nexusService.optInt("connectedStreams")));
    }
}
