package local.nexus.console;

import local.nexus.console.ui.ChoiceRow;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.HistoryBarsView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.os.Handler;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;
import java.util.function.Consumer;

/**
 * Corrente del PC in Servizi: quanto costa oggi e questo mese, divisa tra AI, giochi e resto. Dice se i watt sono
 * misurati o stimati. «Quando consuma» mostra ore, giorni e mesi, anche le accensioni prima del registro, e prepara
 * il riepilogo da stampare. I valori cambiano sul posto; si rilegge ogni minuto con la scheda a schermo.
 */
final class EnergyPanel {
    private static final long POLL_MS = 60_000L;
    private static final String[] RANGES = { "hours", "days", "months" };

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private LinearLayout slot, card;
    private TextView price, source;
    private Button less, more;
    private JSONObject last;
    private boolean inFlight, open, pricing;
    private int cents;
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

    private final Runnable sendPrice = this::savePrice;

    private void savePrice() { session.request("POST", "/api/system/energy", ConsoleSession.json("cents", cents), true, result -> { pricing = false; received(result); }, false, () -> { pricing = false; render(); }); }

    void attach(LinearLayout target) { slot = target; card = null; render(); resume(); }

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
        last = result.optBoolean("available") ? result : null;
        render();
    }

    // #region Scheda

    private void render() {
        if (slot == null) return;
        if (last == null) { slot.removeAllViews(); card = null; return; }
        if (card == null) build();
        // Un tocco sul prezzo non ancora inviato vale più dell'ultima lettura.
        if (!pricing) cents = last.optInt("cents");
        JSONObject today = last.optJSONObject("today"), month = last.optJSONObject("month");
        put("Adesso", last.optInt("watts") <= 0 ? "Leggo…" : (last.optBoolean("measured") ? "" : "circa ") + last.optInt("watts") + " W");
        put("Oggi", spent(today));
        put("Questo mese", spent(month));
        put("Acceso oggi", today.optInt("onMin") > 0 ? span(today.optInt("onMin")) + ", dalle " + Formats.clock(today.optLong("from")) : "da poco");
        put("AI", cost(month.optDouble("ai")));
        put("Giochi e grafica", cost(month.optDouble("graphics")));
        put("Tutto il resto", cost(month.optDouble("rest")));
        price.setText(String.format(Locale.ITALIAN, "%.2f € al kWh", cents / 100d));
        less.setEnabled(cents > last.optInt("minCents"));
        more.setEnabled(cents < last.optInt("maxCents"));
        String since = last.optLong("since") > 0 ? " Conteggio iniziato il " + Formats.day(last.optLong("since")) + " alle " + Formats.clock(last.optLong("since"))
            + ": per le ore accese prima vedi il minimo e il massimo possibili." : "";
        source.setText((month.optBoolean("measured") ? "Processore e scheda grafica misurati." : "Stima dal carico: con HWiNFO aperto diventa una misura.") + " Schermo escluso." + since);
    }

    private void build() {
        slot.removeAllViews();
        card = ui.group(slot, "Corrente");
        card.setTag("energy:card");
        for (String label : new String[] { "Adesso", "Oggi", "Acceso oggi", "Questo mese" }) card.addView(ui.infoRow(label, ""));
        FoldView fold = new FoldView(ui, open);
        LinearLayout body = fold.body();
        for (String label : new String[] { "AI", "Giochi e grafica", "Tutto il resto" }) body.addView(ui.infoRow(label, ""));
        LinearLayout tariff = new LinearLayout(ui.context());
        tariff.setGravity(Gravity.CENTER_VERTICAL);
        tariff.setPadding(0, ui.dp(8), 0, ui.dp(8));
        less = step("−", "Abbassa il prezzo della corrente", -1);
        more = step("+", "Alza il prezzo della corrente", 1);
        price = ui.medium(ui.text("", 14, NexusUi.TEXT));
        price.setGravity(Gravity.CENTER);
        tariff.addView(less, new LinearLayout.LayoutParams(ui.dp(56), -2));
        tariff.addView(price, new LinearLayout.LayoutParams(0, -2, 1));
        tariff.addView(more, new LinearLayout.LayoutParams(ui.dp(56), -2));
        body.addView(tariff, new LinearLayout.LayoutParams(-1, -2));
        source = ui.text("", 12, NexusUi.MUTED);
        source.setLineSpacing(ui.dp(2), 1f);
        source.setPadding(0, 0, 0, ui.dp(8));
        body.addView(source);
        buildPast();
        Button toggle = ui.fold("Divisione e prezzo", fold);
        toggle.setTag("energy:more");
        toggle.setOnClickListener(view -> { open = !fold.isOpen(); fold.setOpen(open, true); });
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
    }

    // #endregion

    // #region Quando consuma

    private void buildPast() {
        FoldView fold = new FoldView(ui, pastOpen);
        LinearLayout body = fold.body();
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
        body.setPadding(0, ui.dp(4), 0, ui.dp(14));
        Button toggle = ui.fold("Quando consuma", fold);
        toggle.setTag("energy:past");
        toggle.setOnClickListener(view -> { pastOpen = !fold.isOpen(); if (pastOpen) readPast(); fold.setOpen(pastOpen, true); });
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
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
        amount.setText(range > 0 ? spent(row) : row.optDouble("wh", 0) >= 1d ? cost(row.optDouble("wh")) : minutes > 0 ? "Consumo non registrato" : "Nessun consumo");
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

    // #region Prezzo e testi

    private static String span(int minutes) { return minutes < 60 ? minutes + " min" : minutes / 60 + " h " + minutes % 60 + " min"; }

    private Button step(String sign, String description, int change) {
        Button button = ui.button(sign, false, false);
        button.setContentDescription(description);
        button.setPadding(0, ui.dp(8), 0, ui.dp(8));
        button.setOnClickListener(view -> {
            cents = Math.max(last.optInt("minCents"), Math.min(last.optInt("maxCents"), cents + change));
            pricing = true;
            main.removeCallbacks(sendPrice);
            main.postDelayed(sendPrice, 600L);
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
        if (row.optInt("missMin") <= 0) return cost(row.optDouble("wh", 0));
        return String.format(Locale.ITALIAN, "da %.2f a %.2f €", row.optDouble("lowWh") / 1000d * cents / 100d, row.optDouble("highWh") / 1000d * cents / 100d);
    }

    /** «0,42 €, 1,4 kWh»; i valori piccoli non diventano uno zero. */
    private String cost(double wh) {
        if (wh < 1d) return "niente";
        double euro = wh / 1000d * cents / 100d;
        String energy = wh < 1000d ? Math.round(wh) + " Wh" : String.format(Locale.ITALIAN, "%.1f kWh", wh / 1000d);
        return (euro < .01d ? "meno di 0,01 €" : String.format(Locale.ITALIAN, "%.2f €", euro)) + ", " + energy;
    }

    // #endregion
}
