package local.nexus.console;

import static local.nexus.console.Formats.percent;

import local.nexus.console.ui.MetricGaugeView;
import local.nexus.console.ui.MetricHistory;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.SparklineView;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Panoramica: presenza del PC che respira col nucleo, anelli di carico CPU e
 * GPU, memoria RAM e grafici sfumati dell'ultimo minuto. In cima, i comandi
 * rapidi: un tocco, sblocco del telefono, comando firmato verso il PC.
 */
final class OverviewSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final DesktopApps apps;
    private final ServiceControls controls;
    private int aiState = -1;
    private final ControlUpdater updater;
    private final AgentStatus agentStatus;
    private AiShield shield;
    private JSONObject lastSnapshot;

    OverviewSection(DashboardScreen dashboard, NexusUi ui, DesktopApps apps, ServiceControls controls, ControlUpdater updater, AgentStatus agentStatus) {
        this.updater = updater;
        this.agentStatus = agentStatus;
        this.dashboard = dashboard;
        this.ui = ui;
        this.apps = apps;
        this.controls = controls;
    }

    void build(LinearLayout overview, JSONObject snapshot, String corePulseSummary) {
        shield = new AiShield(ui);
        lastSnapshot = snapshot;
        aiState = AiPower.state(snapshot);
        // In cima lo stato del PC: è la prima cosa da sapere. Poi ciò che aspetta te (consenso dell'agente,
        // aggiornamento), le novità una volta sola, i comandi rapidi e i numeri.
        LinearLayout presence = ui.card();
        LinearLayout presenceRow = new LinearLayout(ui.context());
        presenceRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView dot = ui.text("●", 17, NexusUi.ACCENT);
        TextView online = ui.bold(ui.text("  PC connesso", 16, NexusUi.TEXT));
        online.setTag("health-summary");
        presenceRow.addView(dot);
        presenceRow.addView(online);
        TextView updated = ui.text("Dati in tempo reale · aggiornato ora", 13, NexusUi.MUTED);
        updated.setTag("live-updated");
        updated.setPadding(0, ui.dp(7), 0, 0);
        TextView corePulse = ui.text(corePulseSummary, 12, Color.rgb(113, 143, 144));
        corePulse.setTag("core-pulse-detail");
        corePulse.setPadding(0, ui.dp(5), 0, 0);
        presence.addView(presenceRow);
        presence.addView(updated);
        presence.addView(corePulse);
        overview.addView(presence, ui.wrapBlock());
        ui.motion().breathe(dot);
        // Consenso chiesto dall'agente sul PC: subito sotto lo stato, perché è l'unica cosa che aspetta te.
        LinearLayout agentSlot = new LinearLayout(ui.context());
        agentSlot.setOrientation(LinearLayout.VERTICAL);
        overview.addView(agentSlot, new LinearLayout.LayoutParams(-1, -2));
        if (agentStatus != null) agentStatus.attach(agentSlot);
        // Aggiornamento di Control dal server: la scheda compare solo quando c'è davvero una versione nuova.
        LinearLayout updateSlot = new LinearLayout(ui.context());
        updateSlot.setOrientation(LinearLayout.VERTICAL);
        overview.addView(updateSlot, new LinearLayout.LayoutParams(-1, -2));
        if (WhatsNewCard.pending(dashboard.preferences())) overview.addView(WhatsNewCard.build(ui, dashboard.preferences()), ui.wrapBlock());
        overview.addView(quickActions(), ui.wrapBlock());
        // Scudo AI: protezione del motore AI, eventuale eccezione e giorni rimasti.
        overview.addView(shield.view(), new LinearLayout.LayoutParams(-1, -2));
        shield.render(snapshot);
        // La giornata del server: linea del tempo degli eventi di oggi e lettura ad alta voce.
        LinearLayout daySlot = new LinearLayout(ui.context());
        daySlot.setOrientation(LinearLayout.VERTICAL);
        overview.addView(daySlot, new LinearLayout.LayoutParams(-1, -2));
        ServerDay.attach(daySlot, ui);

        LinearLayout liveMetrics = new LinearLayout(ui.context());
        liveMetrics.setOrientation(LinearLayout.HORIZONTAL);
        liveMetrics.addView(metricCard("CPU", percent(snapshot, "cpu", "percent")), new LinearLayout.LayoutParams(0, -2, 1));
        liveMetrics.addView(metricCard("GPU", percent(snapshot, "activity", "gpuPercent")), ui.spaced(0, -2, 1, 7));
        overview.addView(liveMetrics, ui.wrapBlock());

        LinearLayout memoryCard = ui.card();
        memoryCard.setBackground(ui.withEdgeLight(ui.rounded(Color.rgb(20, 38, 40), 24, Color.rgb(45, 69, 71)), 24, true));
        int ram = percent(snapshot, "memory", "percent");
        TextView memoryValue = ui.bold(ui.text(ram + "%", 40, NexusUi.TEXT));
        memoryValue.setTag("metric:RAM");
        memoryCard.addView(ui.eyebrow("MEMORIA RAM"));
        memoryCard.addView(memoryValue);
        memoryCard.addView(ui.chartRow("RAM", ram));
        overview.addView(memoryCard, ui.wrapBlock());

        TextView trends = ui.eyebrow("ULTIMO MINUTO");
        trends.setPadding(0, ui.dp(18), 0, ui.dp(8));
        overview.addView(trends);
        LinearLayout charts = ui.card();
        charts.addView(ui.chartRow("CPU", percent(snapshot, "cpu", "percent")));
        charts.addView(ui.chartRow("GPU", percent(snapshot, "activity", "gpuPercent")));
        charts.addView(ui.chartRow("DISCO", percent(snapshot, "activity", "diskPercent")));
        long rate = networkRate(snapshot);
        charts.addView(ui.chartRow("RETE", kilobytes(rate), true, Formats.formatRate(rate)));
        overview.addView(charts);
        // Versioni in una riga, in fondo: un dettaglio, non una notizia.
        LinearLayout versionSlot = new LinearLayout(ui.context());
        versionSlot.setOrientation(LinearLayout.VERTICAL);
        versionSlot.setPadding(0, ui.dp(12), 0, 0);
        overview.addView(versionSlot, new LinearLayout.LayoutParams(-1, -2));
        updater.attach(updateSlot, versionSlot);
    }

    /** Griglia 2×2 dei comandi più usati. Spegni AI passa dalla stessa conferma della sezione Servizi; il collegamento resta. */
    private LinearLayout quickActions() {
        LinearLayout grid = new LinearLayout(ui.context());
        grid.setOrientation(LinearLayout.VERTICAL);
        grid.setTag("quick-actions");
        TextView heading = ui.eyebrow("COMANDI RAPIDI");
        heading.setPadding(0, ui.dp(10), 0, ui.dp(8));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        grid.addView(heading);
        grid.addView(quickRow(
            quickAction("Apri chat", "chat", "Apri la chat NexusNXS sul PC", apps::quickOpenChat),
            quickAction("Terminale", "terminal", "Apri il Terminale sul PC", apps::quickOpenTerminal)));
        LinearLayout.LayoutParams second = new LinearLayout.LayoutParams(-1, -2);
        second.topMargin = ui.dp(8);
        grid.addView(quickRow(
            quickAction("Chiudi app", "close-app", "Chiudi sul PC l'app autorizzata in primo piano", apps::quickCloseForeground),
            aiToggle()), second);
        // Chiedi dalla tendina: la notifica resta lì, scrivi e la risposta torna nella notifica stessa.
        android.widget.Button ask = quickAction("Chiedi a NexusNXS dalla notifica", "chat", "Metti nella tendina un campo per scrivere all'AI senza aprire l'app", this::openAskNotification);
        LinearLayout.LayoutParams third = new LinearLayout.LayoutParams(-1, -2);
        third.topMargin = ui.dp(8);
        grid.addView(ask, third);
        return grid;
    }

    /** Il quarto comando segue lo stato del motore: Accendi se è spento, Spegni se è acceso, spento mentre cambia. */
    private android.widget.Button aiToggle() {
        android.widget.Button button = quickAction(aiToggleLabel(), "power", aiToggleDescription(), this::toggleAi);
        button.setEnabled(aiToggleEnabled());
        return button;
    }

    /** Il motore AI si spegne e si riaccende da qui senza toccare il collegamento al PC. */
    private void toggleAi() {
        if (AiPower.canStart(aiState)) { controls.startAi(); updateAiToggle(AiPower.BUSY); }
        else if (AiPower.canStop(aiState)) controls.planAi("ai-stop");
    }

    private boolean aiToggleEnabled() {
        return AiPower.canStart(aiState) || AiPower.canStop(aiState);
    }

    private String aiToggleLabel() {
        return aiState == AiPower.PAUSED ? "Accendi AI" : "Spegni AI";
    }

    private String aiToggleDescription() {
        if (aiState == AiPower.PAUSED) return "Riaccendi il motore AI sul PC";
        if (aiToggleEnabled()) return "Spegni solo il motore AI dopo la conferma: Control resta collegato";
        return "Comando non disponibile finché il motore AI non cambia stato";
    }

    private void openAskNotification() {
        android.content.Context context = ui.context();
        boolean shown = ControlAsk.showPrompt(context);
        android.widget.Toast.makeText(context, shown ? "Apri la tendina e scrivi la domanda nella notifica." : "Attiva le notifiche di Control per chiedere dalla tendina.", android.widget.Toast.LENGTH_LONG).show();
    }

    private LinearLayout quickRow(android.widget.Button left, android.widget.Button right) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setBaselineAligned(false);
        row.addView(left, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(right, ui.spaced(0, -2, 1, 8));
        return row;
    }

    private android.widget.Button quickAction(String label, String glyph, String description, Runnable action) {
        android.widget.Button button = ui.action(label, glyph, Color.rgb(151, 190, 191), false, false);
        button.setTag("quick:" + glyph);
        button.setContentDescription(description);
        button.setMaxLines(1);
        button.setEllipsize(android.text.TextUtils.TruncateAt.END);
        button.setOnClickListener(view -> action.run());
        return button;
    }

    private LinearLayout metricCard(String label, int value) {
        LinearLayout metric = ui.card();
        metric.setGravity(Gravity.CENTER);
        TextView name = ui.text(label, 10, NexusUi.MUTED);
        name.setLetterSpacing(.12f);
        name.setGravity(Gravity.CENTER);
        TextView number = ui.bold(ui.text(value + "%", 19, value >= 90 ? NexusUi.DANGER : NexusUi.TEXT));
        number.setTag("metric:" + label);
        number.setGravity(Gravity.CENTER);
        // Anello di carico attorno al valore: si aggiorna da solo con la telemetria.
        FrameLayout dial = new FrameLayout(ui.context());
        MetricGaugeView gauge = new MetricGaugeView(ui.context(), ui.motion(), value);
        gauge.setTag("gauge:" + label);
        dial.addView(gauge, new FrameLayout.LayoutParams(ui.dp(96), ui.dp(96), Gravity.CENTER));
        dial.addView(number, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        metric.addView(name);
        LinearLayout.LayoutParams dialParams = new LinearLayout.LayoutParams(-1, ui.dp(100));
        dialParams.topMargin = ui.dp(4);
        metric.addView(dial, dialParams);
        // Temperatura sotto l'anello, solo se il PC la espone (vuota altrimenti, mai uno zero finto).
        TextView note = ui.text(temperatureText(temperature(lastSnapshot, label)), 11, NexusUi.MUTED);
        note.setTag("metric-note:" + label);
        note.setGravity(Gravity.CENTER);
        note.setContentDescription("Temperatura " + label);
        metric.addView(note, new LinearLayout.LayoutParams(-1, -2));
        return metric;
    }

    void update(JSONObject snapshot) {
        int cpu = percent(snapshot, "cpu", "percent");
        int gpu = percent(snapshot, "activity", "gpuPercent");
        int ram = percent(snapshot, "memory", "percent");
        JSONObject activity = snapshot.optJSONObject("activity");
        Integer gpuHeat = temperature(snapshot, "GPU");
        Integer cpuHeat = temperature(snapshot, "CPU");
        if (activity != null) {
            addChartValue("GPU", gpu);
            addChartValue("DISCO", activity.optInt("diskPercent"));
            long rate = networkRate(snapshot);
            View chart = dashboard.findTagged("chart:RETE");
            if (MetricHistory.record("RETE", kilobytes(rate)) && chart instanceof SparklineView) ((SparklineView) chart).add(kilobytes(rate));
            dashboard.setTaggedText("chart-value:RETE", Formats.formatRate(rate));
        }
        setTemperature("GPU", gpuHeat);
        setTemperature("CPU", cpuHeat);
        addChartValue("CPU", cpu);
        addChartValue("RAM", ram);
        updateHealthSummary(cpu, ram, gpu, cpuHeat, gpuHeat, Formats.hostBusyProcess(snapshot));
        updateAiToggle(AiPower.state(snapshot));
        if (shield != null) shield.render(snapshot);
        dashboard.setTaggedText("live-updated", "Dati in tempo reale · " + Formats.formatUpdated(snapshot.optLong("updatedAt")));
        count("metric:CPU", cpu);
        count("metric:GPU", gpu);
        setGauge("CPU", cpu);
        setGauge("GPU", gpu);
        count("metric:RAM", ram);
    }

    /** I valori scorrono come un contatore insieme a anelli e grafici. */
    private void count(String tag, int value) {
        View target = dashboard.findTagged(tag);
        if (target instanceof TextView) ui.motion().countTo((TextView) target, value, "%");
        else dashboard.setTaggedText(tag, value + "%");
    }

    private void setGauge(String label, int value) {
        View target = dashboard.findTagged("gauge:" + label);
        if (target instanceof MetricGaugeView) ((MetricGaugeView) target).setValue(value);
        View number = dashboard.findTagged("metric:" + label);
        if (number instanceof TextView) ((TextView) number).setTextColor(value >= 90 ? NexusUi.DANGER : NexusUi.TEXT);
    }

    private void addChartValue(String label, int value) {
        View target = dashboard.findTagged("chart:" + label);
        // Un punto al secondo: due flussi insieme o una ricostruzione non accorciano il minuto.
        if (MetricHistory.record(label, value) && target instanceof SparklineView) ((SparklineView) target).add(value);
        count("chart-value:" + label, value);
    }

    /**
     * Soglie di "molto calda": le GPU moderne rallentano verso i 90–100 °C; i Ryzen recenti hanno il limite a 95 °C
     * (la CPU arriva da HWiNFO, se è aperto con la memoria condivisa attiva).
     */
    private static final int HOT_GPU_C = 88;
    private static final int HOT_CPU_C = 90;

    private static Integer temperature(JSONObject snapshot, String label) {
        JSONObject activity = snapshot == null ? null : snapshot.optJSONObject("activity");
        String key = "CPU".equals(label) ? "cpuTemperatureC" : "gpuTemperatureC";
        if (activity == null || !activity.has(key) || activity.isNull(key)) return null;
        int value = activity.optInt(key, -1);
        return value > 0 ? value : null;
    }

    private static boolean hot(String label, Integer celsius) {
        return celsius != null && celsius >= ("CPU".equals(label) ? HOT_CPU_C : HOT_GPU_C);
    }

    private void setTemperature(String label, Integer celsius) {
        dashboard.setTaggedText("metric-note:" + label, temperatureText(celsius));
        View note = dashboard.findTagged("metric-note:" + label);
        if (note instanceof TextView) ((TextView) note).setTextColor(hot(label, celsius) ? NexusUi.DANGER : NexusUi.MUTED);
    }

    private static String temperatureText(Integer celsius) {
        return celsius == null ? "" : celsius + " °C";
    }

    private static long networkRate(JSONObject snapshot) {
        JSONObject activity = snapshot == null ? null : snapshot.optJSONObject("activity");
        return activity == null ? 0 : Math.max(0, activity.optLong("networkBytesPerSecond"));
    }

    private static int kilobytes(long bytesPerSecond) {
        return (int) Math.min(Integer.MAX_VALUE, bytesPerSecond / 1024L);
    }

    private void updateAiToggle(int state) {
        if (state == aiState) return;
        aiState = state;
        View target = dashboard.findTagged("quick:power");
        if (!(target instanceof android.widget.Button)) return;
        android.widget.Button button = (android.widget.Button) target;
        button.setText(aiToggleLabel());
        button.setContentDescription(aiToggleDescription());
        button.setEnabled(aiToggleEnabled());
    }

    private void updateHealthSummary(int cpu, int ram, int gpu, Integer cpuHeat, Integer gpuHeat, String busyProcess) {
        boolean cpuHot = hot("CPU", cpuHeat), gpuHot = hot("GPU", gpuHeat);
        boolean critical = cpu >= 90 || ram >= 90 || gpu >= 95 || cpuHot || gpuHot;
        // Un PC occupato da un tuo programma non è un allarme: lo si dice in chiaro, senza rosso.
        String busy = busyProcess == null ? null : busyProcess.isEmpty() ? "  PC occupato" : "  PC occupato · " + busyProcess;
        View target = dashboard.findTagged("health-summary");
        if (target instanceof TextView) {
            ((TextView) target).setText(cpuHot ? "  CPU molto calda" : gpuHot ? "  GPU molto calda" : busy != null ? busy : critical ? "  Carico elevato" : "  PC connesso");
            ((TextView) target).setTextColor(critical ? NexusUi.DANGER : NexusUi.TEXT);
        }
    }
}
