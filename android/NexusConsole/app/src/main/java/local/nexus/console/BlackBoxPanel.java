package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.Handler;
import android.text.format.DateUtils;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Scatola nera nel centro notifiche: ogni volta che il PC o il server si fermano da soli, la causa che Windows
 * conosce e i cinque minuti prima. Sola lettura; si rilegge ogni cinque minuti con il pannello visibile.
 */
final class BlackBoxPanel {
    private static final long POLL_MS = 5 * 60_000L;
    private static final int VISIBLE = 3;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "", open = "";
    private boolean all, inFlight;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    BlackBoxPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    void attach(LinearLayout target) {
        slot = target;
        signature = "";
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/system/black-box", null, true, result -> {
            inFlight = false;
            boolean first = last == null;
            last = result.optBoolean("available") ? result : null;
            // L'ultimo blocco con i minuti registrati si apre da solo: è quello che si viene a cercare.
            JSONObject latest = incidents() == null ? null : incidents().optJSONObject(0);
            if (first && latest != null && points(latest) > 1) open = latest.optString("id");
            render();
        }, true, () -> inFlight = false);
    }

    private JSONArray incidents() { return last == null ? null : last.optJSONArray("incidents"); }

    private static int points(JSONObject incident) {
        JSONArray points = incident.optJSONArray("points");
        return points == null ? 0 : points.length();
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        JSONArray incidents = incidents();
        StringBuilder next = new StringBuilder(incidents == null ? "" : "n").append(open).append(all);
        if (incidents != null) for (int index = 0; index < incidents.length(); index++) next.append('|').append(incidents.optJSONObject(index).optString("id"));
        if (next.toString().equals(signature)) return;
        signature = next.toString();
        slot.removeAllViews();
        if (incidents == null) return;
        LinearLayout card = ui.group(slot, "Scatola nera");
        card.setTag("black-box");
        int minutes = Math.max(1, last.optInt("minutes", 5));
        if (incidents.length() == 0) {
            card.addView(InboxSection.row(ui, "ok", NexusUi.ACCENT, "Nessun blocco", "Se il PC o il server si fermano da soli, qui trovi i " + minutes + " minuti prima.", null, null));
            return;
        }
        int shown = all ? incidents.length() : Math.min(VISIBLE, incidents.length());
        for (int index = 0; index < shown; index++) incident(card, incidents.optJSONObject(index), minutes);
        if (incidents.length() > VISIBLE) {
            TextView more = ui.text(all ? "Mostra meno" : "Mostra tutti (" + incidents.length() + ")", 13, NexusUi.ACCENT);
            more.setMinHeight(ui.dp(48));
            more.setGravity(android.view.Gravity.CENTER_VERTICAL);
            more.setPadding(ui.dp(6), 0, ui.dp(6), 0);
            more.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 14, Color.TRANSPARENT), Color.rgb(9, 30, 32), 14, false));
            more.setFocusable(true);
            more.setOnClickListener(view -> { all = !all; render(); });
            card.addView(more, new LinearLayout.LayoutParams(-1, -2));
        }
    }

    private void incident(LinearLayout card, JSONObject incident, int minutes) {
        if (incident == null) return;
        String id = incident.optString("id");
        boolean pc = "pc".equals(incident.optString("kind")), recorded = points(incident) > 1, expanded = recorded && id.equals(open);
        long at = incident.optLong("at"), back = incident.optLong("backAt");
        String why = when(at) + (back > at + 1000L ? ", fermo " + PcPower.span(back - at) : "") + ".\n" + incident.optString("detail");
        View row = InboxSection.row(ui, pc ? "warning" : "restart", pc ? InboxSection.WARM : NexusUi.ACCENT, incident.optString("title"), why,
            recorded ? () -> { open = expanded ? "" : id; render(); } : null, expanded ? "Tocca per chiudere il grafico." : "Tocca per vedere i minuti prima.");
        card.addView(row);
        if (!expanded) return;
        LinearLayout graph = new LinearLayout(ui.context());
        graph.setOrientation(LinearLayout.VERTICAL);
        graph.setPadding(ui.dp(38), 0, ui.dp(6), ui.dp(10));
        JSONArray points = incident.optJSONArray("points");
        chart(graph, points, "CPU", "cpu", "%", "RAM", "ram", "%", minutes);
        chart(graph, points, "GPU", "gpu", "%", "Temperatura GPU", "gpuC", " °C", minutes);
        card.addView(graph);
    }

    /** Due serie con il loro nome e l'ultimo valore, dello stesso colore della linea. Senza dati non compare. */
    private void chart(LinearLayout parent, JSONArray points, String first, String firstKey, String firstUnit, String second, String secondKey, String secondUnit, int minutes) {
        int a = latest(points, firstKey), b = latest(points, secondKey);
        if (a < 0 && b < 0) return;
        LinearLayout legend = new LinearLayout(ui.context());
        legend.setPadding(0, ui.dp(8), 0, ui.dp(4));
        TextView left = ui.text(a < 0 ? "" : first + " " + a + firstUnit, 12, NexusUi.ACCENT);
        TextView right = ui.text(b < 0 ? "" : second + " " + b + secondUnit, 12, Color.rgb(214, 250, 249));
        legend.addView(left, new LinearLayout.LayoutParams(0, -2, 1));
        legend.addView(right);
        parent.addView(legend);
        HistoryChart chart = new HistoryChart(ui.context(), points, ui.dp(1), firstKey, secondKey, 0, 100);
        chart.setContentDescription("Ultimi " + minutes + " minuti prima del blocco. Alla fine: " + left.getText() + (a < 0 || b < 0 ? "" : ", ") + right.getText());
        parent.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(52)));
    }

    private static int latest(JSONArray points, String key) {
        for (int index = points.length() - 1; index >= 0; index--) {
            JSONObject point = points.optJSONObject(index);
            if (point != null && !point.isNull(key)) return point.optInt(key, -1);
        }
        return -1;
    }

    private static String when(long at) {
        return DateUtils.isToday(at) ? "Oggi alle " + Formats.clock(at)
            : new SimpleDateFormat("d MMMM", Locale.ITALIAN).format(new Date(at)) + " alle " + Formats.clock(at);
    }

    // #endregion
}
