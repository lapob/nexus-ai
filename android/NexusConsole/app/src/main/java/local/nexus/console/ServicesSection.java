package local.nexus.console;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Nucleo, in ordine d'uso: accensione (motore AI, ricerca web, immagini e tutto insieme, vedi {@link PowerPanel}),
 * memoria video, modelli ed esame, accensioni e uso dell'AI. In fondo pausa, riavvio e arresto.
 * Ciò che dipende dal motore si vede solo a motore acceso.
 */
final class ServicesSection {
    /** Voce della telemetria e nome mostrato, nell'ordine della web app. */
    private static final String[][] CHOICES = {
        { "fast", "Sirio 3.0" }, { "deep", "Zenit 3.0" }, { "peak", "Orione 3.0" }, { "low", "Ragionamento Basso" }, { "medium", "Ragionamento Medio" },
        { "high", "Ragionamento Alto" }, { "extra", "Ragionamento Extra" }, { "max", "Ragionamento Max" }
    };

    private final NexusUi ui;
    private final ServiceControls controls;
    private final ResourcePanel resources;
    private final PowerPanel power;
    private TopicBoard.Topic usage;
    private int engine = AiPower.UNKNOWN;
    private TextView requests, sessions, streams;
    private LinearLayout choices;
    private String chosen = "";

    ServicesSection(NexusUi ui, ServiceControls controls, ResourcePanel resources) {
        this.ui = ui;
        this.controls = controls;
        this.resources = resources;
        power = new PowerPanel(ui, controls, resources);
    }

    void build(LinearLayout panel, JSONObject snapshot, java.util.List<Runnable> steps) {
        panel.addView(power.build(snapshot), ui.wrapBlock());
        // Prima ciò che gira adesso, poi ciò che si controlla ogni tanto: ogni scheda si aggiorna da sola.
        TopicBoard board = new TopicBoard(ui, "nucleus");
        LinearLayout.LayoutParams under = new LinearLayout.LayoutParams(-1, -2);
        under.topMargin = ui.dp(8);
        panel.addView(board, under);
        // Un riquadro compare quando il suo pannello ha qualcosa da mostrare.
        steps.add(() -> {
            resources.attach(quiet(board.add("Memoria e GPU", "Memoria video", "load")));
            resources.attachModels(quiet(board.add("Modelli", "Modelli", "services")));
            resources.attachExam(quiet(board.add("Esame dei modelli", "Esame", "ok")));
            resources.attachStarts(quiet(board.add("Accensioni dell'AI", "Avvio", "timer")));
        });
        steps.add(() -> {
            // Ciò che si tocca di rado sta insieme, a un tocco di distanza.
            LinearLayout commands = board.add("Altri comandi", "Comandi", "tune").card();
            commands.addView(power.engineCommands(), new LinearLayout.LayoutParams(-1, -2));
            commands.addView(serverActions(), new LinearLayout.LayoutParams(-1, -2));
            // Compare solo ad AI accesa: in fondo, così accendendo non si sposta niente.
            usage(board, snapshot);
        });
    }

    private static TopicBoard.Topic quiet(TopicBoard.Topic topic) { topic.present(false); return topic; }
    /** Uso dell'AI dal vivo: richieste, sessioni e flussi aperti. A motore spento sarebbero solo zeri. */
    private void usage(TopicBoard board, JSONObject snapshot) {
        usage = board.add("Uso dell'AI", "Uso", "chat");
        LinearLayout card = usage.card();
        LinearLayout metrics = new LinearLayout(ui.context());
        boolean stacked = ui.context().getResources().getConfiguration().fontScale >= 1.3f;
        metrics.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        metrics.setPadding(0, ui.dp(4), 0, ui.dp(4));
        requests = serviceMetric(metrics, "Richieste", stacked);
        sessions = serviceMetric(metrics, "Sessioni", stacked);
        streams = serviceMetric(metrics, "Connessi", stacked);
        card.addView(metrics);
        choices = new LinearLayout(ui.context());
        choices.setOrientation(LinearLayout.VERTICAL);
        card.addView(choices, new LinearLayout.LayoutParams(-1, -2));
        count(snapshot);
    }

    private void count(JSONObject snapshot) {
        JSONObject service = snapshot.optJSONObject("nexusService");
        boolean on = service != null && AiPower.state(snapshot) != AiPower.PAUSED;
        usage.present(on);
        if (!on) return;
        usage.say(String.valueOf(Math.max(0, Formats.requestCount(service.optJSONObject("requests")))), "");
        set(requests, Formats.requestCount(service.optJSONObject("requests")));
        set(sessions, service.optInt("anonymousSessions"));
        set(streams, service.optInt("connectedStreams"));
        choose(service.optJSONObject("choices"));
    }

    /** Quale modello e quanto ragionamento si scelgono, da quando il server è acceso: solo ciò che è stato usato. */
    private void choose(JSONObject counts) {
        String next = counts == null ? "" : counts.toString();
        if (next.equals(chosen)) return;
        chosen = next;
        choices.removeAllViews();
        for (String[] pair : CHOICES) {
            int times = counts == null ? 0 : counts.optInt(pair[0]);
            if (times == 0) continue;
            LinearLayout row = new LinearLayout(ui.context());
            row.setPadding(ui.dp(4), ui.dp(9), ui.dp(4), 0);
            row.addView(ui.text(pair[1], 13, NexusUi.MUTED), new LinearLayout.LayoutParams(0, -2, 1));
            row.addView(ui.bold(ui.text(String.valueOf(times), 13, NexusUi.TEXT)));
            choices.addView(row);
        }
    }

    private static void set(TextView view, int value) {
        String text = String.valueOf(Math.max(0, value));
        if (!text.contentEquals(view.getText())) view.setText(text);
    }

    /** Arresto completo: ferma anche il collegamento di Control, per questo resta separato e sempre con conferma. */
    private Button serverActions() {
        Button stop = ui.action("Arresta server", "stop", NexusUi.DANGER_TEXT, false, false);
        stop.setContentDescription("Arresta tutto il server NexusNXS, collegamento di Control compreso, dopo la conferma");
        stop.setOnClickListener(v -> controls.planServerStop());
        stop.setMinHeight(ui.dp(56));
        stop.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12));
        return stop;
    }

    private TextView serviceMetric(LinearLayout row, String label, boolean stacked) {
        LinearLayout metric = new LinearLayout(ui.context());
        metric.setOrientation(LinearLayout.VERTICAL);
        metric.setGravity(Gravity.CENTER);
        metric.setPadding(ui.dp(4), ui.dp(7), ui.dp(4), ui.dp(6));
        metric.setBackground(ui.rounded(Color.rgb(7, 24, 25), 14, Color.argb(22, 101, 220, 216)));
        TextView number = ui.bold(ui.text("0", 19, NexusUi.TEXT));
        number.setGravity(Gravity.CENTER);
        TextView name = ui.text(label, 12, NexusUi.MUTED);
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(2);
        name.setLineSpacing(0, .92f);
        metric.addView(number);
        metric.addView(name);
        row.addView(metric, serviceMetricParams(stacked, row.getChildCount() == 0));
        return number;
    }

    private LinearLayout.LayoutParams serviceMetricParams(boolean stacked, boolean first) {
        LinearLayout.LayoutParams params = stacked
            ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
        if (!first) params.setMargins(stacked ? 0 : ui.dp(7), stacked ? ui.dp(7) : 0, 0, 0);
        return params;
    }

    void update(JSONObject snapshot) {
        // Conto alla rovescia partito dopo l'attesa dell'AI: il varco «PC spento» lo saprà anche senza la schermata.
        PcPower.sync(ui.context(), snapshot);
        if (usage == null) return;
        power.update(snapshot);
        count(snapshot);
        int state = AiPower.state(snapshot);
        if (engine != AiPower.UNKNOWN && state != engine && (state == AiPower.READY || state == AiPower.PAUSED)) resources.engineChanged();
        engine = state;
    }
}
