package local.nexus.console;

import local.nexus.console.ui.LoadBarsView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.os.Handler;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Memoria e GPU in Servizi: RAM, VRAM, modello linguistico caricato, modalità gioco e risparmio VRAM. Porta anche i
 * comandi del generatore di immagini per la scheda Accensione. Aggiorna ogni 6 s solo con la sezione visibile.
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
    // Memoria e memoria video cambiano sempre: si aggiornano sul posto, la scheda si ridisegna solo se cambia struttura.
    private TextView memoryText, videoText;
    private LoadBarsView memoryBar, videoBar;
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

    /** {@code unlock}: sblocco del telefono prima di dare un accesso a qualcun altro. */
    ResourcePanel(NexusUi ui, ConsoleSession session, Handler main, Foreground foreground, java.util.function.Consumer<Runnable> unlock) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
        this.models = new ModelsPanel(ui, session, main, foreground);
        this.care = new CarePanel(ui, session, main, foreground);
        this.blackBox = new BlackBoxPanel(ui, session, main, foreground);
        this.exam = new ExamPanel(ui, session, main, foreground);
        this.rules = new RulesPanel(ui, session, main, foreground);
        this.media = new MediaPanel(ui, session, main, foreground, unlock);
        this.files = new FilesPanel(ui, session);
        this.energy = new EnergyPanel(ui, session, main, foreground, files::download);
    }

    private final ModelsPanel models;
    private final CarePanel care;
    private final BlackBoxPanel blackBox;
    private final ExamPanel exam;
    private final RulesPanel rules;
    private final MediaPanel media;
    private final FilesPanel files;
    private final EnergyPanel energy;

    /** Audio e file del PC: schede di Panoramica. */
    void attachEveryday(LinearLayout audio, LinearLayout exchange) { media.attach(audio); files.attach(exchange); }

    FilesPanel files() { return files; }

    /** Regole «se succede, allora»: scheda sorella in Servizi. */
    void attachRules(LinearLayout target) { rules.attach(target); }

    void attachEnergy(LinearLayout target) { energy.attach(target); }

    void attachExam(LinearLayout target) { exam.attach(target); }

    /** Scatola nera: vive nel centro notifiche, con lo stesso ritmo di lettura delle schede sorelle. */
    void attachBlackBox(LinearLayout target) { blackBox.attach(target); }

    /** Accensioni dell'AI e backup cifrato: schede sorelle in Servizi, lette di rado. */
    CarePanel care() { return care; }

    void attachCare(LinearLayout target) { care.attach(target); }

    /** Modelli in uso: scheda sorella in Servizi. */
    void attachModels(LinearLayout target) { models.attach(target); }

    void attach(LinearLayout target) {
        slot = target;
        signature = "";
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); models.resume(); care.resume(); blackBox.resume(); exam.resume(); rules.resume(); media.resume(); energy.resume(); files.refresh(); }

    void pause() { main.removeCallbacks(poll); models.pause(); care.pause(); blackBox.pause(); exam.pause(); rules.pause(); media.pause(); energy.pause(); }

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
        if (next.equals(signature)) { meters(last); return; }
        signature = next;
        slot.removeAllViews();
        memoryText = videoText = null;
        memoryBar = videoBar = null;
        if (last != null) card(last);
        else if (inFlight) placeholder();
    }

    /** Segnaposto durante la prima lettura: la scheda occupa subito il suo posto, niente salti. */
    private void placeholder() {
        LinearLayout card = ui.group(slot, "Memoria e GPU");
        card.setTag("resources");
        card.addView(ui.text("Lettura di memoria e VRAM…", 12, NexusUi.MUTED));
    }

    /** Che cosa contiene la scheda, senza i valori che scorrono da soli. */
    private static String signatureOf(JSONObject value) {
        if (value == null) return "";
        JSONObject memory = value.optJSONObject("memory");
        JSONObject gpu = value.optJSONObject("gpu");
        JSONObject model = value.optJSONObject("model");
        return (memory == null) + ";"
            + (gpu == null) + ";"
            + (model == null ? "" : model.optString("name") + Math.round(model.optDouble("vramBytes") / GIB * 10)) + ";"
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

    private void card(JSONObject value) {
        LinearLayout card = ui.group(slot, "Memoria e GPU");
        card.setTag("resources");

        JSONObject memory = value.optJSONObject("memory");
        if (memory != null && memory.optDouble("totalBytes") > 0) {
            memoryText = meter(card, "Memoria");
            memoryBar = bar(card);
        }
        JSONObject gpu = value.optJSONObject("gpu");
        if (gpu != null && gpu.optDouble("totalBytes") > 0) {
            videoText = meter(card, "Memoria video");
            videoBar = bar(card).calm();
        }
        meters(value);

        JSONArray history = value.optJSONArray("history");
        if (history != null && history.length() >= 2) {
            int hours = Math.max(1, Math.round(history.length() * 5 / 60f));
            TextView caption = ui.text((hours == 1 ? "Ultima ora" : "Ultime " + hours + " ore") + " · memoria e VRAM", 12, NexusUi.MUTED);
            legend(caption, "memoria", "VRAM");
            caption.setPadding(0, ui.dp(6), 0, ui.dp(4));
            card.addView(caption);
            HistoryChart chart = new HistoryChart(ui.context(), history, ui.dp(1), "ram", "vram", 0, 100);
            chart.setContentDescription("Andamento di memoria e VRAM nelle ultime ore");
            card.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(56)));
            temperatureHistory(card, history);
        }

        card.addView(ui.divider());
        JSONObject model = value.optJSONObject("model");
        card.addView(ui.infoRow("Modello caricato", model == null || model.optString("name").isEmpty()
            ? "Nessuno"
            : model.optString("name") + " · " + gib(model.optDouble("vramBytes")) + " GB"));
        JSONObject game = value.optJSONObject("gameMode");
        // A motore spento la GPU è già libera: modalità gioco e risparmio VRAM non servono.
        boolean aiOff = game != null && game.optBoolean("aiOff");
        if (aiOff) return;
        if (game != null && game.optBoolean("available")) {
            boolean active = game.optBoolean("active");
            String until = Formats.clock(game.optLong("until"));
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
        LinearLayout row = ui.buttons();
        int[] options = { 0, 30, 60, 180 };
        for (int index = 0; index < options.length; index++) {
            int option = options[index];
            String action = "idle-" + option;
            boolean selected = option == minutes;
            Button choice = ui.button(action.equals(acting) ? "…" : option == 0 ? "Mai" : durationLabel(option), selected, false);
            choice.setTag("resources:" + action);
            choice.setEnabled(acting.isEmpty() && !selected);
            choice.setContentDescription(option == 0 ? "Tieni il modello sempre pronto" : "Libera la VRAM dopo " + durationLabel(option) + " senza richieste");
            if (android.os.Build.VERSION.SDK_INT >= 30) choice.setStateDescription(selected ? "Selezionato" : "");
            choice.setOnClickListener(view -> act(action, option == 0
                ? "Risparmio VRAM spento: modello sempre pronto."
                : "La VRAM si libera dopo " + durationLabel(option) + " senza richieste."));
            row.addView(choice);
        }
        card.addView(row, new LinearLayout.LayoutParams(-1, -2));
    }

    private static String durationLabel(int minutes) {
        return minutes < 60 ? minutes + " min" : (minutes / 60) + " h";
    }

    private TextView meter(LinearLayout card, String label) {
        LinearLayout row = ui.infoRow(label, "");
        card.addView(row);
        return row.findViewWithTag("value:" + label);
    }

    private LoadBarsView bar(LinearLayout card) {
        LoadBarsView bar = new LoadBarsView(ui.context(), ui.motion(), false);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, ui.dp(4));
        params.bottomMargin = ui.dp(8);
        card.addView(bar, params);
        return bar;
    }

    private void meters(JSONObject value) {
        JSONObject memory = value == null ? null : value.optJSONObject("memory"), gpu = value == null ? null : value.optJSONObject("gpu");
        if (memory != null && memoryBar != null) {
            double total = memory.optDouble("totalBytes");
            set(memoryText, gib(total - memory.optDouble("freeBytes")) + " di " + gib(total) + " GB · " + memory.optInt("percent") + "%");
            memoryBar.setValues(memory.optInt("percent"));
        }
        if (gpu != null && videoBar != null) {
            double total = gpu.optDouble("totalBytes"), used = gpu.optDouble("usedBytes"), shared = gpu.optDouble("sharedBytes");
            set(videoText, gib(used) + " di " + gib(total) + " GB" + (shared >= .5 * GIB ? " · +" + gib(shared) + " in RAM" : ""));
            videoBar.setValues((int) Math.round(used * 100 / total));
        }
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    private Button actionButton(String label, String glyph, String action, String done) {
        boolean busy = action.equals(acting);
        Button button = ui.action(busy ? "Attendi…" : label, glyph, NexusUi.ACCENT, false, false);
        button.setEnabled(acting.isEmpty());
        button.setTag("resources:" + action);
        button.setOnClickListener(view -> act(action, done));
        return button;
    }

    // #endregion

    /** Generatore di immagini, dall'interruttore in Accensione; `failed` rimette l'interruttore com'era. */
    void switchImages(boolean on, Runnable failed) {
        if (!acting.isEmpty()) { failed.run(); return; }
        act(on ? "images-start" : "images-stop", on ? "Immagini in accensione: si spengono da sole dopo 10 minuti senza lavoro."
            : "Immagini spente: ripartono da sole quando servono.", failed);
    }

    private void act(String action, String done) { act(action, done, () -> { }); }

    private void act(String action, String done, Runnable failed) {
        if (!acting.isEmpty()) return;
        acting = action;
        render();
        JSONObject body = new JSONObject();
        try { body.put("action", action); } catch (Exception ignored) { }
        session.request("POST", "/api/resources/action", body, true, result -> {
            acting = "";
            String status = result.optString("status");
            if (!"done".equals(status)) failed.run();
            boolean gpu = action.startsWith("gpu-") || action.startsWith("idle-");
            toast("done".equals(status) ? done : "busy".equals(status)
                ? (gpu ? "L'AI sta rispondendo: la GPU si libera alla fine." : "Sta disegnando: riprova tra poco.")
                : (gpu ? "Gestione della GPU non disponibile su questo server." : "Generatore di immagini non disponibile."));
            signature = "";
            refresh();
        }, true, () -> { acting = ""; signature = ""; render(); failed.run(); toast("Non riuscito: riprova tra poco."); });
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
        TextView caption = ui.text(text.toString(), 12, cpuPeak >= 90 || gpuPeak >= 88 ? NexusUi.DANGER : NexusUi.MUTED);
        caption.setTag("resources:temperature-caption");
        if (cpuPeak < 90 && gpuPeak < 88) legend(caption, "CPU", "GPU");
        caption.setPadding(0, ui.dp(10), 0, ui.dp(4));
        card.addView(caption);
        HistoryChart chart = new HistoryChart(ui.context(), history, ui.dp(1), "cpuC", "gpuC", 20, 100);
        chart.fit(24);
        chart.setTag("resources:temperature-chart");
        chart.setContentDescription(text + " nelle ultime ore");
        card.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(56)));
    }

    /** La didascalia fa da legenda: ogni nome ha il colore della sua curva. */
    static void legend(TextView caption, String first, String second) {
        String text = caption.getText().toString();
        android.text.SpannableString styled = new android.text.SpannableString(text);
        int one = text.lastIndexOf(first), two = text.lastIndexOf(second);
        if (one >= 0) styled.setSpan(new android.text.style.ForegroundColorSpan(NexusUi.ACCENT), one, one + first.length(), 0);
        if (two >= 0) styled.setSpan(new android.text.style.ForegroundColorSpan(HistoryChart.SECOND), two, two + second.length(), 0);
        caption.setText(styled);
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

    private static String gib(double bytes) { return String.format(Locale.ITALY, "%.1f", bytes / GIB); }

    private void toast(String message) { Notice.show(ui.context(), message); }
}
