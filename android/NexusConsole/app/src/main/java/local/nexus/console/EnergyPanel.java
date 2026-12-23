package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;

import android.os.Handler;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Corrente del PC in Servizi: quanto costa oggi e questo mese, divisa tra AI, giochi e resto. Dice se i watt sono
 * misurati o stimati. I valori cambiano sul posto; si rilegge ogni minuto con la scheda a schermo.
 */
final class EnergyPanel {
    private static final long POLL_MS = 60_000L;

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

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    EnergyPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    private final Runnable sendPrice = this::savePrice;

    private void savePrice() { session.request("POST", "/api/system/energy", ConsoleSession.json("cents", cents), true, result -> { pricing = false; received(result); }, false, () -> { pricing = false; render(); }); }

    void attach(LinearLayout target) { slot = target; card = null; render(); resume(); }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    private void refresh() {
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
        put("Adesso", (last.optBoolean("measured") ? "" : "circa ") + last.optInt("watts") + " W");
        put("Oggi", cost(today.optDouble("wh")));
        put("Questo mese", cost(month.optDouble("wh")));
        put("AI", cost(month.optDouble("ai")));
        put("Giochi e grafica", cost(month.optDouble("graphics")));
        put("Tutto il resto", cost(month.optDouble("rest")));
        price.setText(String.format(Locale.ITALIAN, "%.2f € al kWh", cents / 100d));
        less.setEnabled(cents > last.optInt("minCents"));
        more.setEnabled(cents < last.optInt("maxCents"));
        String since = last.optLong("since") > 0 ? " Conteggio iniziato il " + Formats.day(last.optLong("since")) + "." : "";
        source.setText((month.optBoolean("measured") ? "Processore e scheda grafica misurati." : "Stima dal carico: con HWiNFO aperto diventa una misura.") + " Schermo escluso." + since);
    }

    private void build() {
        slot.removeAllViews();
        card = ui.group(slot, "Corrente");
        card.setTag("energy:card");
        for (String label : new String[] { "Adesso", "Oggi", "Questo mese" }) card.addView(ui.infoRow(label, ""));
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
        Button toggle = ui.fold("Divisione e prezzo", fold);
        toggle.setTag("energy:more");
        toggle.setOnClickListener(view -> { open = !fold.isOpen(); fold.setOpen(open, true); });
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
    }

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

    /** «0,42 €, 1,4 kWh»; i valori piccoli non diventano uno zero. */
    private String cost(double wh) {
        if (wh < 1d) return "niente";
        double euro = wh / 1000d * cents / 100d;
        String energy = wh < 1000d ? Math.round(wh) + " Wh" : String.format(Locale.ITALIAN, "%.1f kWh", wh / 1000d);
        return (euro < .01d ? "meno di 0,01 €" : String.format(Locale.ITALIAN, "%.2f €", euro)) + ", " + energy;
    }

    // #endregion
}
