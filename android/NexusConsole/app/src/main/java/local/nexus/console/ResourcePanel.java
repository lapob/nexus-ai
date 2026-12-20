package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.os.Handler;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Risorse del server in Servizi: memoria, VRAM, modello linguistico caricato e generatore di immagini, che il
 * server accende solo quando serve e spegne dopo 10 minuti. Dal telefono solo azioni sicure sulle immagini
 * (accenderlo in anticipo, liberare la memoria o spegnerlo). Aggiorna ogni 6 s solo con la sezione visibile.
 */
final class ResourcePanel {
    interface Foreground { boolean active(); }

    private static final long POLL_MS = 6_000L;
    private static final double GIB = 1024d * 1024d * 1024d;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final Foreground foreground;
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "";
    private String acting = "";
    private boolean inFlight;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            // Prima lettura anche a sezione nascosta: aprendo Servizi i dati sono già pronti.
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    ResourcePanel(NexusUi ui, ConsoleSession session, Handler main, Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
        this.models = new ModelsPanel(ui, session, main, foreground);
        this.care = new CarePanel(ui, session, main, foreground);
    }

    private final ModelsPanel models;
    private final CarePanel care;

    /** Accensioni dell'AI e backup cifrato: schede sorelle in Servizi, lette di rado. */
    CarePanel care() { return care; }

    void attachCare(LinearLayout target) { care.attach(target); }

    /** Spazio modelli: scheda sorella in Servizi, stesso ritmo di lettura legato alla sezione visibile. */
    ModelsPanel models() { return models; }

    void attachModels(LinearLayout target) { models.attach(target); }

    void attach(LinearLayout target) {
        slot = target;
        signature = "";
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); models.resume(); care.resume(); }

    void pause() { main.removeCallbacks(poll); models.pause(); care.pause(); }

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        if (last == null) render();
        session.request("GET", "/api/resources", null, true, result -> {
            inFlight = false;
            last = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> { inFlight = false; render(); });
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        String next = signatureOf(last) + "|" + acting + "|" + (last == null && inFlight);
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (last != null) slot.addView(card(last), ui.wrapBlock());
        else if (inFlight) slot.addView(placeholder(), ui.wrapBlock());
    }

    /** Segnaposto durante la prima lettura: la scheda occupa subito il suo posto, niente salti. */
    private LinearLayout placeholder() {
        LinearLayout card = ui.card();
        card.setTag("resources");
        card.addView(ui.bold(ui.text("Risorse del server", 16, NexusUi.TEXT)));
        TextView note = ui.text("Lettura di memoria e VRAM…", 12, NexusUi.MUTED);
        note.setPadding(0, ui.dp(4), 0, 0);
        card.addView(note);
        return card;
    }

    /** Ridisegna solo quando un valore visibile cambia: le barre non ripartono a ogni lettura. */
    private static String signatureOf(JSONObject value) {
        if (value == null) return "";
        JSONObject memory = value.optJSONObject("memory");
        JSONObject gpu = value.optJSONObject("gpu");
        JSONObject model = value.optJSONObject("model");
        JSONObject images = value.optJSONObject("images");
        return (memory == null ? "" : memory.optInt("percent")) + ";"
            + (gpu == null ? "" : Math.round(gpu.optDouble("usedBytes") / GIB * 10) + "/" + Math.round(gpu.optDouble("sharedBytes") / GIB * 10)) + ";"
            + (model == null ? "" : model.optString("name") + Math.round(model.optDouble("vramBytes") / GIB * 10)) + ";"
            + (images == null ? "" : images.optString("state") + images.optLong("stopsAt") / 60_000) + ";"
            + (value.optJSONObject("gameMode") == null ? "" : value.optJSONObject("gameMode").optLong("until") / 60_000 + value.optJSONObject("gameMode").optString("reason")
                + value.optJSONObject("gameMode").optBoolean("aiOff")) + ";"
            + (value.optJSONObject("idleRelease") == null ? "" : value.optJSONObject("idleRelease").optInt("minutes") + "" + value.optJSONObject("idleRelease").optBoolean("released")) + ";"
            + historyMark(value.optJSONArray("history"));
    }

    /** Lunghezza e ultimo istante: a 24 ore piene la lunghezza resta 288, ma il grafico deve scorrere. */
    private static String historyMark(JSONArray history) {
        if (history == null || history.length() == 0) return "0";
        JSONObject last = history.optJSONObject(history.length() - 1);
        return history.length() + "@" + (last == null ? 0 : last.optLong("at"));
    }

    private LinearLayout card(JSONObject value) {
        LinearLayout card = ui.card();
        card.setTag("resources");
        TextView title = ui.bold(ui.text("Risorse del server", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        TextView subtitle = ui.text("Il server carica i modelli solo quando servono e li libera da solo.", 12, NexusUi.MUTED);
        subtitle.setPadding(0, 0, 0, ui.dp(8));
        card.addView(subtitle);

        JSONObject memory = value.optJSONObject("memory");
        if (memory != null && memory.optDouble("totalBytes") > 0) {
            double total = memory.optDouble("totalBytes");
            double used = total - memory.optDouble("freeBytes");
            meter(card, "Memoria", gib(used) + " di " + gib(total) + " GiB · " + memory.optInt("percent") + "%", memory.optInt("percent"));
        }
        JSONObject gpu = value.optJSONObject("gpu");
        if (gpu != null && gpu.optDouble("totalBytes") > 0) {
            double total = gpu.optDouble("totalBytes");
            double used = gpu.optDouble("usedBytes");
            double shared = gpu.optDouble("sharedBytes");
            String detail = gib(used) + " di " + gib(total) + " GiB" + (shared >= .5 * GIB ? " · +" + gib(shared) + " in RAM" : "");
            meter(card, "Memoria video", detail, (int) Math.round(used * 100 / total));
        }

        JSONArray history = value.optJSONArray("history");
        if (history != null && history.length() >= 2) {
            TextView caption = ui.text("Ultime " + Math.max(1, Math.round(history.length() * 5 / 60f)) + " ore · memoria e VRAM", 11, NexusUi.MUTED);
            caption.setPadding(0, ui.dp(2), 0, ui.dp(4));
            card.addView(caption);
            HistoryChart chart = new HistoryChart(ui.context(), history, ui.dp(1), "ram", "vram", 0, 100);
            chart.setContentDescription("Andamento di memoria e VRAM nelle ultime ore");
            card.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(56)));
            temperatureHistory(card, history);
        }

        card.addView(ui.divider());
        JSONObject model = value.optJSONObject("model");
        card.addView(ui.infoRow("Modello caricato", model == null || model.optString("name").isEmpty()
            ? "Nessuno: si carica al primo messaggio"
            : model.optString("name") + " · " + gib(model.optDouble("vramBytes")) + " GiB in VRAM"));
        JSONObject images = value.optJSONObject("images");
        boolean imagesConfigured = images != null && images.optBoolean("configured");
        String state = imagesConfigured ? images.optString("state") : "absent";
        card.addView(ui.infoRow("Generatore di immagini", imageLabel(state, images)));

        if ("on".equals(state)) {
            LinearLayout row = new LinearLayout(ui.context());
            boolean stacked = ui.context().getResources().getConfiguration().screenWidthDp < 420
                || ui.context().getResources().getConfiguration().fontScale >= 1.3f;
            row.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
            row.setPadding(0, ui.dp(8), 0, 0);
            Button free = actionButton("Libera memoria", "pulse", "images-free", "Memoria delle immagini liberata.");
            Button stop = actionButton("Spegni immagini", "stop", "images-stop", "Generatore spento: si riaccende alla prossima immagine.");
            LinearLayout.LayoutParams first = stacked ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
            LinearLayout.LayoutParams second = stacked ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
            if (stacked) second.topMargin = ui.dp(8); else second.leftMargin = ui.dp(8);
            row.addView(free, first);
            row.addView(stop, second);
            card.addView(row);
        } else if ("off".equals(state) && images.optBoolean("onDemand", true)) {
            // Spento per risparmiare RAM e VRAM: si può preparare in anticipo, poi si rispegne da solo dopo 10 minuti.
            Button start = actionButton("Accendi immagini", "power", "images-start", "Generatore in accensione: si spegne da solo dopo 10 minuti senza lavoro.");
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.topMargin = ui.dp(8);
            card.addView(start, params);
        }

        JSONObject game = value.optJSONObject("gameMode");
        if (game != null && game.optBoolean("available") && game.optBoolean("aiOff")) {
            // Motore AI spento: la GPU è già libera, niente modalità gioco né «Riattiva l'AI» (si accende dai Servizi).
            TextView note = ui.text("Motore AI spento: la GPU è già tutta libera per giochi e altri programmi. Lo riaccendi da Servizi.", 12, NexusUi.MUTED);
            note.setPadding(0, ui.dp(10), 0, ui.dp(6));
            card.addView(note);
        } else if (game != null && game.optBoolean("available")) {
            boolean active = game.optBoolean("active");
            String until = android.text.format.DateFormat.format("HH:mm", game.optLong("until")).toString();
            String reason = game.optString("reason").replaceAll("[^\\p{L}\\p{N} ._-]", "");
            TextView note = ui.text(active && game.optBoolean("auto")
                ? "Modalità gioco attivata da sola fino alle " + until + (reason.isEmpty() ? "" : ": " + reason + " usa la GPU") + ". Il modello si ricarica a un nuovo messaggio."
                : active
                ? "Modalità gioco fino alle " + until + ": GPU libera, il modello si ricarica solo a un nuovo messaggio."
                : "Modalità gioco: libera la GPU per 2 ore (modello e immagini fuori dalla memoria).", 12, NexusUi.MUTED);
            note.setPadding(0, ui.dp(10), 0, ui.dp(6));
            card.addView(note);
            Button gameButton = actionButton(active ? "Riattiva l'AI" : "Modalità gioco", active ? "restart" : "game",
                active ? "gpu-resume" : "gpu-free", active ? "AI riattivata: il modello torna in memoria." : "GPU liberata per 2 ore.");
            card.addView(gameButton, new LinearLayout.LayoutParams(-1, -2));
        }
        idleRelease(card, value.optJSONObject("idleRelease"));
        return card;
    }

    /**
     * Risparmio automatico: dopo quanto tempo senza richieste il server smette di tenere il modello in VRAM.
     * La scelta vive sul server e sopravvive ai riavvii; il primo messaggio dopo ricarica il modello.
     */
    private void idleRelease(LinearLayout card, JSONObject idle) {
        if (idle == null || !idle.optBoolean("available")) return;
        int minutes = idle.optInt("minutes");
        boolean released = idle.optBoolean("released");
        TextView note = ui.text(minutes == 0
            ? "Risparmio VRAM: spento, il modello resta sempre pronto."
            : released
                ? "Risparmio VRAM: modello fuori dalla memoria dopo " + durationLabel(minutes) + " senza richieste. Si ricarica al prossimo messaggio."
                : "Risparmio VRAM: libera la memoria dopo " + durationLabel(minutes) + " senza richieste.", 12, NexusUi.MUTED);
        note.setPadding(0, ui.dp(14), 0, ui.dp(6));
        card.addView(note);
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setBaselineAligned(false);
        int[] options = { 0, 30, 60, 180 };
        for (int index = 0; index < options.length; index++) {
            int option = options[index];
            String action = "idle-" + option;
            boolean selected = option == minutes;
            Button choice = ui.button(action.equals(acting) ? "…" : option == 0 ? "Mai" : durationLabel(option), selected, false);
            choice.setTag("resources:" + action);
            choice.setMaxLines(1);
            choice.setEnabled(acting.isEmpty() && !selected);
            choice.setContentDescription(option == 0 ? "Tieni il modello sempre pronto" : "Libera la VRAM dopo " + durationLabel(option) + " senza richieste");
            if (android.os.Build.VERSION.SDK_INT >= 30) choice.setStateDescription(selected ? "Selezionato" : "");
            choice.setOnClickListener(view -> act(action, option == 0
                ? "Risparmio VRAM spento: modello sempre pronto."
                : "La VRAM si libera dopo " + durationLabel(option) + " senza richieste."));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
            if (index > 0) params.leftMargin = ui.dp(6);
            row.addView(choice, params);
        }
        card.addView(row, new LinearLayout.LayoutParams(-1, -2));
    }

    private static String durationLabel(int minutes) {
        return minutes < 60 ? minutes + " min" : (minutes / 60) + " h";
    }

    private void meter(LinearLayout card, String label, String detail, int percent) {
        card.addView(ui.infoRow(label, detail));
        card.addView(ui.progress(percent));
    }

    private static String imageLabel(String state, JSONObject images) {
        switch (state) {
            case "busy": return "Al lavoro";
            case "starting": return "In accensione…";
            case "off": return "Spento: si accende quando chiedi un'immagine";
            case "on": {
                long stopsAt = images == null ? 0 : images.optLong("stopsAt");
                return stopsAt > 0 ? "Acceso · si spegne alle " + android.text.format.DateFormat.format("HH:mm", stopsAt) : "Acceso";
            }
            default: return "Non configurato";
        }
    }

    private Button actionButton(String label, String glyph, String action, String done) {
        boolean busy = action.equals(acting);
        Button button = ui.action(busy ? "Attendi…" : label, glyph, NexusUi.ACCENT, false, false);
        button.setEnabled(acting.isEmpty());
        button.setTag("resources:" + action);
        button.setOnClickListener(view -> act(action, done));
        return button;
    }

    // #endregion

    private void act(String action, String done) {
        if (!acting.isEmpty()) return;
        acting = action;
        render();
        JSONObject body = new JSONObject();
        try { body.put("action", action); } catch (Exception ignored) { }
        session.request("POST", "/api/resources/action", body, true, result -> {
            acting = "";
            String status = result.optString("status");
            boolean gpu = action.startsWith("gpu-") || action.startsWith("idle-");
            toast("done".equals(status) ? done : "busy".equals(status)
                ? (gpu ? "L'AI sta rispondendo: la GPU si libera alla fine." : "Sta disegnando: riprova tra poco.")
                : (gpu ? "Gestione della GPU non disponibile su questo server." : "Generatore di immagini non disponibile."));
            signature = "";
            refresh();
        }, true, () -> { acting = ""; signature = ""; render(); toast("Non riuscito: riprova tra poco."); });
    }

    /**
     * Temperature delle 24 ore (CPU in ciano, GPU in ghiaccio, asse 20–100 °C) con i picchi nella didascalia:
     * si vede quanto scaldano rendering e giochi. Compare solo se il server ha letto almeno due valori.
     */
    private void temperatureHistory(LinearLayout card, JSONArray history) {
        if (count(history, "cpuC") < 2 && count(history, "gpuC") < 2) return;
        int cpuPeak = peak(history, "cpuC"), gpuPeak = peak(history, "gpuC");
        StringBuilder text = new StringBuilder("Temperature · picco");
        if (cpuPeak > 0) text.append(" CPU ").append(cpuPeak).append(" °C");
        if (cpuPeak > 0 && gpuPeak > 0) text.append(",");
        if (gpuPeak > 0) text.append(" GPU ").append(gpuPeak).append(" °C");
        TextView caption = ui.text(text.toString(), 11, cpuPeak >= 90 || gpuPeak >= 88 ? NexusUi.DANGER : NexusUi.MUTED);
        caption.setTag("resources:temperature-caption");
        caption.setPadding(0, ui.dp(8), 0, ui.dp(4));
        card.addView(caption);
        HistoryChart chart = new HistoryChart(ui.context(), history, ui.dp(1), "cpuC", "gpuC", 20, 100);
        chart.setTag("resources:temperature-chart");
        chart.setContentDescription(text + " nelle ultime ore");
        card.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(56)));
    }

    private static int peak(JSONArray history, String key) {
        int best = 0;
        for (int index = 0; index < history.length(); index++) {
            JSONObject point = history.optJSONObject(index);
            if (point != null && !point.isNull(key)) best = Math.max(best, point.optInt(key, 0));
        }
        return best;
    }

    private static int count(JSONArray history, String key) {
        int total = 0;
        for (int index = 0; index < history.length(); index++) {
            JSONObject point = history.optJSONObject(index);
            if (point != null && !point.isNull(key) && point.optInt(key, 0) > 0) total++;
        }
        return total;
    }

    /** Grafico minimo delle 24 ore: prima serie in ciano, seconda in ghiaccio; asse fisso, nessuna griglia. */
    private static final class HistoryChart extends View {
        private final float[] ram;
        private final float[] vram;
        private final float min;
        private final float max;
        private final Paint ramPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint vramPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        HistoryChart(Context context, JSONArray history, int stroke, String firstKey, String secondKey, float min, float max) {
            super(context);
            this.min = min;
            this.max = max;
            int count = history.length();
            ram = new float[count];
            vram = new float[count];
            for (int index = 0; index < count; index++) {
                JSONObject point = history.optJSONObject(index);
                ram[index] = point == null || point.isNull(firstKey) ? -1 : (float) point.optDouble(firstKey, -1);
                vram[index] = point == null || point.isNull(secondKey) ? -1 : (float) point.optDouble(secondKey, -1);
            }
            ramPaint.setStyle(Paint.Style.STROKE);
            ramPaint.setStrokeWidth(stroke * 1.6f);
            ramPaint.setColor(NexusUi.ACCENT);
            vramPaint.setStyle(Paint.Style.STROKE);
            vramPaint.setStrokeWidth(stroke * 1.2f);
            vramPaint.setColor(Color.argb(170, 214, 250, 249));
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        }

        @Override protected void onDraw(Canvas canvas) {
            draw(canvas, vram, vramPaint);
            draw(canvas, ram, ramPaint);
        }

        private void draw(Canvas canvas, float[] values, Paint paint) {
            path.reset();
            float width = getWidth() - getPaddingLeft() - getPaddingRight();
            float height = getHeight() - paint.getStrokeWidth() * 2;
            boolean started = false;
            for (int index = 0; index < values.length; index++) {
                if (values[index] < 0) { started = false; continue; }
                float x = getPaddingLeft() + (values.length == 1 ? 0 : width * index / (values.length - 1));
                float share = (Math.max(min, Math.min(max, values[index])) - min) / (max - min);
                float y = paint.getStrokeWidth() + height * (1 - share);
                if (started) path.lineTo(x, y); else { path.moveTo(x, y); started = true; }
            }
            canvas.drawPath(path, paint);
        }
    }

    private static String gib(double bytes) { return String.format(Locale.ITALY, "%.1f", bytes / GIB); }

    private void toast(String message) { Toast.makeText(ui.context(), message, Toast.LENGTH_SHORT).show(); }
}
