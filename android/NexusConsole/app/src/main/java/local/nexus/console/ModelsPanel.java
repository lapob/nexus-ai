package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.Handler;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Spazio modelli in Servizi: quanto pesa ogni modello AI sul PC, quale usa NexusNXS e quali sono solo di prova.
 * «Tieni» esclude un modello dalla pulizia automatica (7 giorni senza uso → avviso → dopo 24 ore si elimina);
 * «Elimina» passa dalla conferma con l'emblema e dallo sblocco del telefono. I modelli in uso non si toccano.
 * Legge al massimo ogni minuto, solo con la sezione visibile: l'elenco cambia di rado.
 */
final class ModelsPanel {
    interface Removal { void planModelRemoval(String model, long freeableBytes, int copies); }

    private static final long POLL_MS = 60_000L;
    private static final double GB = 1e9;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private Removal removal;
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "";
    private String busy = "";
    private boolean inFlight;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    ModelsPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    void setRemoval(Removal removal) { this.removal = removal; }

    void attach(LinearLayout target) {
        slot = target;
        signature = "";
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    /** Dopo un'eliminazione o un «Tieni»: rilegge subito. */
    void refreshNow() {
        inFlight = false;
        refresh();
    }

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/system/models", null, true, result -> {
            inFlight = false;
            last = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> { inFlight = false; render(); });
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        String next = (last == null ? "" : last.optJSONArray("models") == null ? "" : last.optJSONArray("models").toString()) + "|" + busy;
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (last != null) slot.addView(card(last), ui.wrapBlock());
    }

    private LinearLayout card(JSONObject value) {
        LinearLayout card = ui.card();
        card.setTag("models");
        TextView title = ui.bold(ui.text("Spazio modelli", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        JSONArray models = value.optJSONArray("models");
        TextView subtitle = ui.text(gb(value.optDouble("totalBytes")) + " sul PC. I modelli di prova non usati da 7 giorni si eliminano da soli, con un avviso il giorno prima.", 12, NexusUi.MUTED);
        subtitle.setLineSpacing(ui.dp(2), 1f);
        subtitle.setPadding(0, 0, 0, ui.dp(6));
        card.addView(subtitle);
        for (int index = 0; models != null && index < models.length(); index++) {
            JSONObject model = models.optJSONObject(index);
            if (model == null) continue;
            card.addView(ui.divider());
            card.addView(row(model));
        }
        return card;
    }

    private LinearLayout row(JSONObject model) {
        String name = model.optString("name");
        boolean inUse = model.optBoolean("inUse");
        boolean keep = model.optBoolean("keep");
        long deleteAt = model.optLong("deleteAt", 0L);
        int copies = Math.max(1, model.optInt("copies", 1));
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(0, ui.dp(10), 0, ui.dp(10));
        row.setTag("model:" + name);

        LinearLayout head = new LinearLayout(ui.context());
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView label = ui.bold(ui.text(name, 14, NexusUi.TEXT));
        label.setMaxLines(2);
        head.addView(label, new LinearLayout.LayoutParams(0, -2, 1));
        if (inUse) head.addView(ui.chip("IN USO", Color.rgb(150, 220, 218), Color.rgb(7, 30, 31), Color.argb(60, 101, 221, 218)));
        else if (keep) head.addView(ui.chip("TENUTO", Color.rgb(211, 242, 241), Color.rgb(10, 26, 30), Color.argb(50, 211, 242, 241)));
        else if (deleteAt > 0) head.addView(ui.chip("IN SCADENZA", NexusUi.DANGER_TEXT, Color.rgb(33, 15, 13), Color.argb(70, 232, 153, 132)));
        row.addView(head);

        StringBuilder detail = new StringBuilder(gb(model.optDouble("bytes")));
        if (copies > 1) detail.append(" · ").append(copies).append(" copie");
        if (inUse) detail.append(" · usato da NexusNXS, non si elimina");
        else if (keep) detail.append(" · escluso dalla pulizia automatica");
        else if (deleteAt > 0) detail.append(" · si elimina ").append(when(deleteAt)).append(" se non lo usi");
        else detail.append(" · modello di prova");
        TextView note = ui.text(detail.toString(), 12, NexusUi.MUTED);
        note.setPadding(0, ui.dp(3), 0, 0);
        row.addView(note);
        if (inUse) return row;

        LinearLayout actions = new LinearLayout(ui.context());
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setPadding(0, ui.dp(9), 0, 0);
        boolean working = name.equals(busy);
        Button keepButton = ui.button(keep ? "Non tenere" : "Tieni", false, false);
        keepButton.setTag("model-keep:" + name);
        keepButton.setContentDescription(keep ? "Riporta " + name + " nella pulizia automatica" : "Tieni " + name + ": non si elimina da solo");
        keepButton.setEnabled(!working);
        keepButton.setOnClickListener(v -> toggleKeep(name, !keep));
        Button remove = ui.button("Elimina", false, true);
        remove.setTag("model-remove:" + name);
        remove.setContentDescription("Elimina definitivamente " + name + ", dopo la conferma");
        remove.setEnabled(!working && removal != null);
        long freeable = Math.round(model.optDouble("freeableBytes"));
        remove.setOnClickListener(v -> { if (removal != null) removal.planModelRemoval(name, freeable, copies); });
        actions.addView(keepButton, new LinearLayout.LayoutParams(0, -2, 1));
        LinearLayout.LayoutParams removeParams = new LinearLayout.LayoutParams(0, -2, 1);
        removeParams.leftMargin = ui.dp(8);
        actions.addView(remove, removeParams);
        row.addView(actions);
        return row;
    }

    private void toggleKeep(String name, boolean keep) {
        busy = name;
        render();
        session.request("POST", "/api/system/models/keep", ConsoleSession.json("model", name, "keep", keep), true, result -> {
            busy = "";
            if (foreground.active()) Toast.makeText(ui.context(), keep ? name + " resta sul PC." : name + " torna nella pulizia automatica.", Toast.LENGTH_SHORT).show();
            refreshNow();
        }, false, () -> { busy = ""; signature = ""; render(); });
    }

    // #endregion

    static String gb(double bytes) {
        return String.format(Locale.ITALY, "%.1f GB", Math.max(0, bytes) / GB);
    }

    private static String when(long at) {
        long hours = Math.max(1, Math.round((at - System.currentTimeMillis()) / 3_600_000d));
        return hours <= 1 ? "entro un'ora" : "tra " + hours + " ore";
    }

}
