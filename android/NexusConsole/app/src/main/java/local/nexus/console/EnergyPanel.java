package local.nexus.console;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.ChoiceRow;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.HistoryBarsView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.PartsBarView;

import android.graphics.Color;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;
import java.util.function.Consumer;

/**
 * Corrente della postazione in Sistema. In vista: watt di adesso, dove vanno, costo di oggi e del mese. «Che cosa consuma»
 * elenca i componenti e dice quali sono misurati; «Quando consuma» mostra ore, giorni e mesi, anche le accensioni prima
 * del registro, e prepara il riepilogo da stampare; «Prezzo e watt» corregge ciò che nessun sensore vede.
 * I valori cambiano sul posto, ogni 15 secondi come le letture del server.
 */
final class EnergyPanel {
    private static final long POLL_MS = 15_000L;
    private static final String[] RANGES = { "hours", "days", "months" };
    /** Componenti nell'ordine della barra; «off» esiste solo nei totali. */
    private static final String[] PARTS = { "cpu", "gpu", "board", "loss", "monitors", "other", "off" };
    private static final String[] PART_NAMES = { "Processore", "Scheda grafica", "Scheda madre, memoria, dischi", "Perdite dell'alimentatore", "Monitor", "Altri apparecchi", "A PC spento" };
    private static final int[] PART_COLORS = { Color.rgb(75, 231, 233), Color.rgb(126, 184, 255), Color.rgb(70, 142, 150), Color.rgb(74, 92, 98), Color.rgb(186, 168, 255), Color.rgb(233, 196, 128), Color.rgb(48, 62, 66) };
    /** Valori che si correggono a mano: chiave, nome, spiegazione, passo. */
    private static final String[][] SETTINGS = {
        { "cents", "Prezzo della corrente", "" },
        { "monitorW", "Ogni monitor", "A piena luminosità, dall'etichetta sul retro" },
        { "otherW", "Altri apparecchi", "Casse, lampada, router: accesi con il PC" },
        { "offW", "A PC spento", "Metti 0 se stacchi la ciabatta" }
    };
    private static final int[] STEPS = { 1, 1, 5, 1 };

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private TopicBoard.Topic topic;
    private LinearLayout slot, card;
    private TextView watts, hourly, source;
    private PartsBarView share;
    private final View[] partRows = new View[PARTS.length];
    private final TextView[] settingValues = new TextView[SETTINGS.length];
    private final Button[] less = new Button[SETTINGS.length], more = new Button[SETTINGS.length];
    private final int[] settings = new int[SETTINGS.length];
    private JSONObject last;
    private boolean inFlight, partsOpen, settingsOpen, editing, absent;
    private double cents;
    private int view;
    private TextView priceNote;
    private Button follow;
    private JSONObject changes = new JSONObject();
    private final Consumer<JSONObject> download;
    private HistoryBarsView bars;
    private TextView moment, amount, uptime, firstLabel, lastLabel;
    private Button report;
    private JSONObject past;
    private boolean pastOpen, pastInFlight, reporting;
    private int range, metric, choice = -1;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    EnergyPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground, Consumer<JSONObject> download) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
        this.download = download;
    }

    private final Runnable sendSettings = this::saveSettings;

    private void saveSettings() {
        JSONObject body = changes;
        changes = new JSONObject();
        session.request("POST", "/api/system/energy", body, true, result -> { editing = changes.length() > 0; received(result); if (pastOpen) readPast(); }, false,
            () -> { editing = changes.length() > 0; render(); Notice.show(ui.context(), "Modifica non salvata. Riprova."); });
    }

    /** Solo ciò che è cambiato, dopo l'ultimo tocco. */
    private void change(String key, Object value) {
        try { changes.put(key, value); } catch (org.json.JSONException impossible) { return; }
        editing = true;
        main.removeCallbacks(sendSettings);
        main.postDelayed(sendSettings, 600L);
    }

    void attach(TopicBoard.Topic target) {
        topic = target;
        slot = target.body();
        card = null;
        Runnable opened = target.opened();
        target.whenOpened(() -> { opened.run(); resume(); });
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    private void refresh() {
        if (pastOpen) readPast();
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/system/energy", null, true, this::received, true, () -> inFlight = false);
    }

    private void received(JSONObject result) {
        inFlight = false;
        absent = !result.optBoolean("available");
        last = absent ? null : result;
        render();
    }

    // #region Scheda

    private void render() {
        if (slot == null) return;
        if (absent) { topic.present(false); return; }
       
        if (card == null) build();
        if (last == null) return;
        // Un tocco non ancora inviato vale più dell'ultima lettura.
        if (!editing) for (int index = 0; index < SETTINGS.length; index++) settings[index] = (int) Math.round(last.optDouble(SETTINGS[index][0]));
        cents = changes.has("cents") ? settings[0] : last.optDouble("cents");
        JSONObject today = last.optJSONObject("today"), month = last.optJSONObject("month");
        int now = last.optInt("watts");
        watts.setText(now <= 0 ? "Leggo…" : now + " W");
        hourly.setText(now <= 0 ? "" : String.format(Locale.ITALIAN, "%.2f € l'ora", now / 1000d * cents / 100d));
        put("Oggi", spent(today));
        put("Questo mese", spent(month));
        put("Acceso oggi", today.optInt("onMin") > 0 ? span(today.optInt("onMin")) + ", dalle " + Formats.clock(today.optLong("from")) : "da poco");
        put("AI", cost(month.optDouble("ai"), month));
        put("Giochi e grafica", cost(month.optDouble("graphics"), month));
        put("Tutto il resto", cost(month.optDouble("rest") + month.optDouble("off"), month));
        renderParts(month);
        JSONObject limits = last.optJSONObject("limits");
        for (int index = 0; index < SETTINGS.length; index++) {
            JSONObject limit = limits == null ? null : limits.optJSONObject(SETTINGS[index][0]);
            settingValues[index].setText(index == 0 ? String.format(Locale.ITALIAN, "%.3f € al kWh", cents / 100d) : settings[index] + " W");
            less[index].setEnabled(limit != null && settings[index] > limit.optInt("min"));
            more[index].setEnabled(limit != null && settings[index] < limit.optInt("max"));
        }
        boolean automatic = last.optBoolean("auto") && !changes.has("cents");
        JSONObject tariff = last.optJSONObject("tariff");
        priceNote.setText(!automatic ? "Scelto da te, uguale per ogni mese" : tariff == null ? "Si aggiorna da solo"
            : "market".equals(tariff.optString("source")) ? String.format(Locale.ITALIAN, "Si aggiorna da solo: borsa di questo mese %.3f €, più rete e imposte", tariff.optDouble("market") / 100d)
            : "Si aggiorna da solo: prezzo di riferimento ARERA");
        follow.setVisibility(automatic ? View.GONE : View.VISIBLE);
    }

    /** Adesso in watt, il mese in euro: stesse righe e stessa barra. */
    private void renderParts(JSONObject month) {
        JSONObject now = last.optJSONObject("parts"), sums = month.optJSONObject("parts"), displays = last.optJSONObject("displays");
        String sensed = String.valueOf(last.optJSONArray("sensed"));
        double[] live = new double[PARTS.length];
        for (int index = 0; index < PARTS.length; index++) {
            boolean off = "off".equals(PARTS[index]);
            live[index] = off ? 0 : now.optDouble(PARTS[index]);
            double wh = off ? month.optDouble("off") : sums.optDouble(PARTS[index]);
            boolean measured = sensed.contains('"' + PARTS[index] + '"');
            put(PART_NAMES[index], view == 1 ? cost(wh, month) : Math.round(live[index]) + " W " + (measured ? "misurati" : "stimati"));
            // «Altri apparecchi» a zero e il PC spento mentre è acceso non dicono nulla.
            partRows[index].setVisibility((view == 1 ? wh : live[index]) > 0 ? View.VISIBLE : View.GONE);
        }
        share.setValues(live);
        int total = displays == null ? 0 : displays.optInt("total"), on = displays == null ? 0 : displays.optInt("on");
        String screens = total == 0 ? "Monitor non rilevati." : (on == total ? total == 1 ? "Un monitor acceso" : total + " monitor accesi" : on + " monitor accesi su " + total)
            + (displays.isNull("brightness") ? "." : ", luminosità " + displays.optInt("brightness") + "%.");
        String since = last.optLong("since") > 0 ? " Conteggio dal " + Formats.day(last.optLong("since")) + " alle " + Formats.clock(last.optLong("since"))
            + ": per le ore prima vedi il minimo e il massimo possibili." : "";
        source.setText(screens + (view == 1 && month.optDouble("wh") > 0 ? " Misurato il " + month.optInt("measuredPercent") + "% del consumo registrato." : "") + since);
    }

    private void build() {
        card = topic.card();
        card.setTag("energy:card");
        LinearLayout head = new LinearLayout(ui.context());
        head.setGravity(Gravity.BOTTOM);
        head.setPadding(0, ui.dp(2), 0, ui.dp(10));
        watts = ui.bold(ui.text("Leggo…", 26, NexusUi.TEXT));
        hourly = ui.medium(ui.text("", 14, NexusUi.MUTED));
        hourly.setGravity(Gravity.END);
        hourly.setPadding(0, 0, 0, ui.dp(4));
        head.addView(watts);
        head.addView(hourly, new LinearLayout.LayoutParams(0, -2, 1));
        card.addView(head, new LinearLayout.LayoutParams(-1, -2));
        share = new PartsBarView(ui.context(), ui.motion(), PART_COLORS);
        LinearLayout.LayoutParams bar = new LinearLayout.LayoutParams(-1, ui.dp(8));
        bar.bottomMargin = ui.dp(8);
        card.addView(share, bar);
        for (String label : new String[] { "Oggi", "Questo mese", "Acceso oggi" }) card.addView(ui.infoRow(label, "…"));
        buildParts();
        buildPast();
        buildSettings();
    }

    private FoldView section(String title, String tag, boolean isOpen, Consumer<Boolean> remember) {
        FoldView fold = new FoldView(ui, isOpen);
        Button toggle = ui.fold(title, fold);
        toggle.setTag(tag);
        toggle.setOnClickListener(button -> { remember.accept(!fold.isOpen()); fold.setOpen(!fold.isOpen(), true); });
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        fold.body().setPadding(0, ui.dp(4), 0, ui.dp(12));
        return fold;
    }

    private void buildParts() {
        LinearLayout body = section("Che cosa consuma", "energy:parts", partsOpen, value -> partsOpen = value).body();
        ChoiceRow views = new ChoiceRow(ui, 2, index -> { view = index; render(); });
        views.name(0, "Adesso", "Watt di adesso, componente per componente");
        views.name(1, "Questo mese", "Costo del mese, componente per componente");
        views.select(view);
        LinearLayout.LayoutParams choice = new LinearLayout.LayoutParams(-1, -2);
        choice.bottomMargin = ui.dp(8);
        body.addView(views.view(), choice);
        for (int index = 0; index < PARTS.length; index++) {
            LinearLayout row = new LinearLayout(ui.context());
            row.setGravity(Gravity.CENTER_VERTICAL);
            View dot = ui.dot(8, PART_COLORS[index]);
            ((LinearLayout.LayoutParams) dot.getLayoutParams()).setMarginEnd(ui.dp(10));
            row.addView(dot);
            row.addView(ui.infoRow(PART_NAMES[index], ""), new LinearLayout.LayoutParams(0, -2, 1));
            body.addView(row, new LinearLayout.LayoutParams(-1, -2));
            partRows[index] = row;
        }
        TextView use = ui.eyebrow("Per uso, nelle ore registrate");
        use.setPadding(0, ui.dp(14), 0, ui.dp(4));
        body.addView(use);
        for (String label : new String[] { "AI", "Giochi e grafica", "Tutto il resto" }) body.addView(ui.infoRow(label, ""));
        source = ui.text("", 12, NexusUi.MUTED);
        source.setLineSpacing(ui.dp(2), 1f);
        source.setPadding(0, ui.dp(8), 0, 0);
        body.addView(source);
    }

    private void buildSettings() {
        LinearLayout body = section("Prezzo e watt", "energy:more", settingsOpen, value -> settingsOpen = value).body();
        for (int index = 0; index < SETTINGS.length; index++) {
            LinearLayout row = new LinearLayout(ui.context()), words = new LinearLayout(ui.context());
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, ui.dp(6), 0, ui.dp(6));
            words.setOrientation(LinearLayout.VERTICAL);
            words.addView(ui.text(SETTINGS[index][1], 13, NexusUi.MUTED));
            settingValues[index] = ui.medium(ui.text("", 15, NexusUi.TEXT));
            settingValues[index].setPadding(0, ui.dp(2), 0, ui.dp(2));
            words.addView(settingValues[index]);
            TextView note = ui.text(SETTINGS[index][2], 12, NexusUi.MUTED);
            if (index == 0) priceNote = note;
            words.addView(note);
            less[index] = step("−", "Diminuisci: " + SETTINGS[index][1], index, -STEPS[index]);
            more[index] = step("+", "Aumenta: " + SETTINGS[index][1], index, STEPS[index]);
            row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
            row.addView(less[index], ui.spaced(ui.dp(52), -2, 0, 10));
            row.addView(more[index], ui.spaced(ui.dp(52), -2, 0, 8));
            body.addView(row, new LinearLayout.LayoutParams(-1, -2));
            if (index > 0) continue;
            follow = ui.button("Segui il mercato", false, false);
            follow.setContentDescription("Torna al prezzo che si aggiorna da solo");
            follow.setVisibility(View.GONE);
            follow.setOnClickListener(button -> { follow.setEnabled(false); changes = new JSONObject(); change("auto", true); follow.postDelayed(() -> follow.setEnabled(true), 1_500L); });
            body.addView(follow, new LinearLayout.LayoutParams(-1, -2));
        }
    }

    // #endregion

    // #region Quando consuma

    private void buildPast() {
        LinearLayout body = section("Quando consuma", "energy:past", pastOpen, value -> { pastOpen = value; if (value) readPast(); }).body();
        ChoiceRow ranges = new ChoiceRow(ui, 3, index -> { range = index; choice = -1; drawPast(); });
        ranges.name(0, "Oggi", "Oggi, ora per ora");
        ranges.name(1, "Giorni", "Ultimi 31 giorni");
        ranges.name(2, "Mesi", "Ultimi 13 mesi");
        ranges.select(range);
        ChoiceRow metrics = new ChoiceRow(ui, 2, index -> { metric = index; drawPast(); });
        metrics.name(0, "Consumo", "Mostra il consumo");
        metrics.name(1, "Ore acceso", "Mostra il tempo di accensione");
        metrics.select(metric);
        body.addView(ranges.view(), new LinearLayout.LayoutParams(-1, -2));
        LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(-1, -2);
        below.topMargin = ui.dp(8);
        body.addView(metrics.view(), below);
        moment = ui.medium(ui.text("", 14, NexusUi.TEXT));
        moment.setPadding(0, ui.dp(16), 0, ui.dp(3));
        amount = ui.text("", 13, NexusUi.TEXT);
        uptime = ui.text("", 13, NexusUi.MUTED);
        uptime.setPadding(0, ui.dp(3), 0, ui.dp(14));
        body.addView(moment);
        body.addView(amount);
        body.addView(uptime);
        bars = new HistoryBarsView(ui.context(), ui.motion(), index -> { choice = index; describe(); });
        bars.setTag("energy:bars");
        body.addView(bars, new LinearLayout.LayoutParams(-1, ui.dp(112)));
        LinearLayout ends = new LinearLayout(ui.context());
        ends.setPadding(0, ui.dp(6), 0, ui.dp(14));
        firstLabel = ui.text("", 11, NexusUi.MUTED);
        lastLabel = ui.text("", 11, NexusUi.MUTED);
        lastLabel.setGravity(Gravity.END);
        ends.addView(firstLabel, new LinearLayout.LayoutParams(0, -2, 1));
        ends.addView(lastLabel, new LinearLayout.LayoutParams(0, -2, 1));
        body.addView(ends, new LinearLayout.LayoutParams(-1, -2));
        report = ui.button("Scarica il riepilogo", false, false);
        report.setContentDescription("Scarica sul telefono il riepilogo di tutti i giorni, da stampare");
        report.setEnabled(!reporting);
        report.setOnClickListener(view -> makeReport());
        body.addView(report, new LinearLayout.LayoutParams(-1, -2));
        drawPast();
    }

    private void readPast() {
        if (pastInFlight || !session.signedIn()) return;
        pastInFlight = true;
        session.request("GET", "/api/system/energy/history", null, true, result -> {
            pastInFlight = false;
            if (result.optBoolean("available")) { past = result; drawPast(); }
        }, true, () -> pastInFlight = false);
    }

    private JSONArray rows() { return past == null ? null : past.optJSONArray(RANGES[range]); }

    private void drawPast() {
        JSONArray rows = rows();
        if (bars == null) return;
        if (rows == null || rows.length() == 0) { moment.setText(past == null ? "Leggo i dati…" : "Ancora nessun dato"); return; }
        float[] values = new float[rows.length()];
        float top = 0f;
        for (int index = 0; index < values.length; index++) {
            JSONObject row = rows.optJSONObject(index);
            values[index] = (float) (metric == 0 ? row.optDouble("lowWh", row.optDouble("wh", 0)) : row.optInt("onMin"));
            top = Math.max(top, values[index]);
        }
        for (int index = 0; index < values.length; index++) values[index] = top <= 0f ? 0f : values[index] / top;
        // Senza una scelta si guarda il presente: l'ora in corso, oppure l'ultimo giorno o mese.
        if (choice < 0 || choice >= values.length) choice = range == 0 ? Calendar.getInstance().get(Calendar.HOUR_OF_DAY) : values.length - 1;
        bars.setValues(values, choice);
        firstLabel.setText(range == 0 ? "00:00" : name(rows.optJSONObject(0).optString("key"), true));
        lastLabel.setText(range == 0 ? "24:00" : name(rows.optJSONObject(values.length - 1).optString("key"), true));
        describe();
    }

    private void describe() {
        JSONArray rows = rows();
        JSONObject row = rows == null ? null : rows.optJSONObject(choice);
        if (row == null) return;
        int minutes = row.optInt("onMin");
        moment.setText(range == 0 ? "Dalle " + row.optString("key") + ":00 alle " + String.format(Locale.ITALIAN, "%02d:00", choice + 1) : name(row.optString("key"), false));
        amount.setText(range > 0 ? spent(row) : row.optDouble("wh", 0) >= 1d ? cost(row.optDouble("wh"), row) : minutes > 0 ? "Consumo non registrato" : "Nessun consumo");
        uptime.setText(minutes <= 0 ? "PC spento" : "Acceso " + span(minutes)
            + (range == 1 ? ", tra le " + Formats.clock(row.optLong("from")) + " e le " + Formats.clock(row.optLong("to")) : ""));
        bars.setContentDescription(moment.getText() + ". " + amount.getText() + ". " + uptime.getText());
    }

    /** «2026-12-23» diventa «mercoledì 23 dicembre» o «23 dic»; «2026-12» diventa «dicembre 2026» o «dic 2026». */
    private static String name(String key, boolean brief) {
        String[] parts = key.split("-");
        if (parts.length < 2) return key;
        Calendar date = Calendar.getInstance();
        date.clear();
        date.set(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]) - 1, parts.length > 2 ? Integer.parseInt(parts[2]) : 1);
        String pattern = parts.length > 2 ? brief ? "d MMM" : "EEEE d MMMM" : brief ? "MMM yyyy" : "MMMM yyyy";
        String text = new java.text.SimpleDateFormat(pattern, Locale.ITALIAN).format(date.getTime());
        return brief ? text : text.substring(0, 1).toUpperCase(Locale.ITALIAN) + text.substring(1);
    }

    private void makeReport() {
        reporting = true;
        report.setEnabled(false);
        session.request("POST", "/api/system/energy/report", new JSONObject(), true, file -> { reported(); download.accept(file); }, true,
            () -> { reported(); Notice.show(ui.context(), "Riepilogo non riuscito. Riprova."); });
    }

    private void reported() { reporting = false; report.setEnabled(true); }

    // #endregion

    // #region Correzioni e testi

    private static String span(int minutes) { return minutes < 60 ? minutes + " min" : minutes / 60 + " h " + minutes % 60 + " min"; }

    private Button step(String sign, String description, int index, int change) {
        Button button = ui.button(sign, false, false);
        button.setContentDescription(description);
        button.setPadding(0, ui.dp(8), 0, ui.dp(8));
        button.setEnabled(false);
        button.setOnClickListener(view -> {
            JSONObject limit = last.optJSONObject("limits").optJSONObject(SETTINGS[index][0]);
            settings[index] = Math.max(limit.optInt("min"), Math.min(limit.optInt("max"), settings[index] + change));
            change(SETTINGS[index][0], settings[index]);
            render();
        });
        return button;
    }

    private void put(String label, String value) {
        TextView view = card.findViewWithTag("value:" + label);
        if (view != null && !value.contentEquals(view.getText())) view.setText(value);
    }

    /** Costo di un periodo; se in parte non è stato registrato, «da 2,51 a 15,83 €»: un valore unico sarebbe falso. */
    private String spent(JSONObject row) {
        if (row.optInt("missMin") <= 0) return cost(row.optDouble("wh", 0), row);
        double euro = row.optDouble("cents", cents) / 100_000d;
        return String.format(Locale.ITALIAN, "da %.2f a %.2f €", row.optDouble("lowWh") * euro, row.optDouble("highWh") * euro);
    }

    /** «0,42 €, 1,4 kWh»; i valori piccoli non diventano uno zero. */
    private String cost(double wh, JSONObject row) {
        if (wh < 1d) return "niente";
        // Ogni mese ha il suo prezzo.
        double euro = wh * row.optDouble("cents", cents) / 100_000d;
        String energy = wh < 1000d ? Math.round(wh) + " Wh" : String.format(Locale.ITALIAN, "%.1f kWh", wh / 1000d);
        return (euro < .01d ? "meno di 0,01 €" : String.format(Locale.ITALIAN, "%.2f €", euro)) + ", " + energy;
    }

    // #endregion
}
