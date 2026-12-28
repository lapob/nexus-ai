package local.nexus.console;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.QuickKeyView;
import local.nexus.console.ui.Notice;

import android.os.Handler;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;


/**
 * Memoria e GPU nel Nucleo: andamento delle ultime ore, modalità gioco e risparmio VRAM (i valori di adesso stanno in Panoramica). Porta anche i
 * comandi del generatore di immagini per la scheda Accensione. Aggiorna ogni 6 s solo con la sezione visibile.
 */
final class ResourcePanel {
    interface Foreground { boolean active(); }

    private static final long POLL_MS = 6_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final Foreground foreground;
    private TopicBoard.Topic topic;
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "";
    private String acting = "";
    private boolean inFlight;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            // Prima lettura anche a sezione nascosta: aprendo il Nucleo i dati sono già pronti.
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, ui.motion().pace(POLL_MS));
        }
    };

    ResourcePanel(NexusUi ui, ConsoleSession session, Handler main, Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
        this.models = new ModelsPanel(ui, session, main, foreground);
        this.care = new CarePanel(ui, session, main, foreground);
        this.blackBox = new BlackBoxPanel(ui, session, main, foreground);
        this.exam = new ExamPanel(ui, session, main, foreground);
        this.audio = new AudioSection(ui, session, main, foreground);
        this.files = new FilesPanel(ui, session);
        this.energy = new EnergyPanel(ui, session, main, foreground, files::download);
    }

    private final ModelsPanel models;
    private final CarePanel care;
    private final BlackBoxPanel blackBox;
    private final ExamPanel exam;
    private final AudioSection audio;
    private final FilesPanel files;
    private final EnergyPanel energy;

    /** Scambi con il PC in Panoramica: i tasti di testo copiato e file finiscono in `keys`. */
    void attachEveryday(LinearLayout incoming, java.util.function.Consumer<QuickKeyView> keys) {
        ClipboardExchange clipboard = new ClipboardExchange(ui, session);
        keys.accept(clipboard.take);
        keys.accept(clipboard.give);
        keys.accept(files.attach(incoming));
    }

    FilesPanel files() { return files; }

    void attachAudio(LinearLayout target) { audio.attach(target); }

    /** La sezione Audio si è aperta: i valori veri arrivano subito, senza aspettare la lettura dopo. */

    void attachEnergy(TopicBoard.Topic target) { energy.attach(target); }

    void attachExam(TopicBoard.Topic target) { exam.attach(target); }

    /** Scatola nera: vive nel centro notifiche, con lo stesso ritmo di lettura delle schede sorelle. */
    void attachBlackBox(LinearLayout target) { blackBox.attach(target); }

    /** Accensioni dell'AI nel Nucleo e backup cifrato in Sistema: si leggono di rado. */
    CarePanel care() { return care; }

    void attachStarts(TopicBoard.Topic target) { care.attachStarts(target); }
    void attachBackup(TopicBoard.Topic target) { care.attachBackup(target); }

    /** Modelli in uso: scheda sorella nel Nucleo. */
    void attachModels(TopicBoard.Topic target) { models.attach(target); }

    /** Il motore si è acceso o spento: ciò che ne dipende si rilegge subito, senza un giro fitto di letture. */
    void engineChanged() { main.removeCallbacks(poll); refresh(); main.postDelayed(poll, POLL_MS); exam.look(); care.refreshNow(); }
    void attach(TopicBoard.Topic target) {
        topic = target;
        slot = ui.slot(target.card());
        target.whenOpened(() -> { main.removeCallbacks(poll); main.post(poll); });
        signature = "";
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); models.resume(); care.resume(); blackBox.resume(); exam.resume(); audio.resume(); energy.resume(); files.refresh(); }

    void pause() { main.removeCallbacks(poll); models.pause(); care.pause(); blackBox.pause(); exam.pause(); audio.pause(); energy.pause(); }

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/resources", null, true, result -> {
            inFlight = false;
            last = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> { inFlight = false; render(); });
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        String next = signatureOf(last) + "|" + acting;
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (last != null) card(last);
        topic.present(slot.getChildCount() > 0);
    }

    /** Che cosa contiene la scheda: si ridisegna solo se cambia. */
    private static String signatureOf(JSONObject value) {
        if (value == null) return "";
        return ""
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
        JSONObject game = value.optJSONObject("gameMode");
        // A motore spento la GPU è già libera: modalità gioco e risparmio VRAM non servono.
        boolean aiOff = game != null && game.optBoolean("aiOff");
        JSONArray history = value.optJSONArray("history");
        boolean charted = history != null && history.length() >= 2;
        if (!charted && aiOff) return;
        LinearLayout card = slot;
        card.setTag("resources");
        if (charted) {
            JSONObject latest = history.optJSONObject(history.length() - 1);
            // Con l'AI accesa la memoria video è piena apposta: non è un allarme.
            topic.level(latest.optInt("vram"), 101);
            topic.say(latest.optInt("vram") + "%", "");
            int hours = Math.max(1, Math.round(history.length() * 5 / 60f));
            TextView caption = ui.text((hours == 1 ? "Ultima ora" : "Ultime " + hours + " ore") + " · memoria e VRAM", 12, NexusUi.MUTED);
            legend(caption, "memoria", "VRAM");
            caption.setPadding(0, 0, 0, ui.dp(4));
            card.addView(caption);
            HistoryChart chart = new HistoryChart(ui.context(), history, ui.dp(1), "ram", "vram", 0, 100);
            chart.setContentDescription("Andamento di memoria e VRAM nelle ultime ore");
            card.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(56)));
            temperatureHistory(card, history);
        }

        if (aiOff) return;
        if (game != null && game.optBoolean("available")) {
            boolean active = game.optBoolean("active");
            String until = Formats.clock(game.optLong("until"));
            String reason = game.optString("reason").replaceAll("[^\\p{L}\\p{N} ._-]", "");
            TextView note = ui.text(active && game.optBoolean("auto")
                ? "Modalità gioco attivata da sola fino alle " + until + (reason.isEmpty() ? "" : ": " + reason + " usa la GPU") + ". Il modello si ricarica a un nuovo messaggio."
                : active
                ? "Modalità gioco fino alle " + until + ": GPU libera, il modello si ricarica solo a un nuovo messaggio."
                : "", 12, NexusUi.MUTED);
            note.setPadding(0, ui.dp(10), 0, ui.dp(6));
            if (active) card.addView(note); else card.addView(new android.widget.Space(ui.context()), new LinearLayout.LayoutParams(1, ui.dp(12)));
            Button gameButton = actionButton(active ? "Riattiva l'AI" : "Libera la GPU per 2 ore", active ? "restart" : "game",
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
        TextView note = ui.text("Libera la VRAM dopo", 12, NexusUi.MUTED);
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
            choice.setEnabled(acting.isEmpty());
            choice.setContentDescription(option == 0 ? "Tieni il modello sempre pronto" : "Libera la VRAM dopo " + durationLabel(option) + " senza richieste");
            if (android.os.Build.VERSION.SDK_INT >= 30) choice.setStateDescription(selected ? "Selezionato" : "");
            choice.setOnClickListener(view -> { if (!selected) act(action, option == 0
                ? "Modello sempre pronto"
                : "La VRAM si libera dopo " + durationLabel(option) + " senza richieste."); });
            row.addView(choice);
        }
        card.addView(row, new LinearLayout.LayoutParams(-1, -2));
    }

    private static String durationLabel(int minutes) {
        return minutes < 60 ? minutes + " min" : (minutes / 60) + " h";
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

    /** Generatore di immagini, dall'interruttore in Accensione; `failed` rimette l'interruttore com'era. */
    void switchImages(boolean on, Runnable failed) {
        if (!acting.isEmpty()) { failed.run(); return; }
        // Riuscito lo dice la luce del modulo.
        act(on ? "images-start" : "images-stop", "", failed);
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

    private void toast(String message) { if (!message.isEmpty()) Notice.show(ui.context(), message); }
}
