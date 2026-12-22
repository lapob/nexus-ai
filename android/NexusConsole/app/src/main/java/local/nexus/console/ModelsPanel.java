package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.os.Handler;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Modelli in Servizi: quali usa NexusNXS su questo PC, per cosa e quanto pesano. Sola lettura: scelta e
 * sostituzione dei modelli si fanno sul PC. Si rilegge ogni cinque minuti con la sezione visibile.
 */
final class ModelsPanel {
    private static final long POLL_MS = 5 * 60_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "";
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
        session.request("GET", "/api/system/models", null, true, result -> {
            inFlight = false;
            last = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> inFlight = false);
    }

    private void render() {
        if (slot == null) return;
        JSONArray models = last == null ? null : last.optJSONArray("models");
        String next = models == null ? "" : models.toString();
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (models == null) return;
        LinearLayout card = ui.card();
        card.setTag("models");
        LinearLayout head = new LinearLayout(ui.context());
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(0, 0, 0, ui.dp(6));
        head.addView(ui.bold(ui.text("Modelli", 16, NexusUi.TEXT)), new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(ui.text(gb(last.optDouble("totalBytes")), 12, NexusUi.MUTED));
        card.addView(head);
        boolean first = true;
        for (int index = 0; index < models.length(); index++) {
            JSONObject model = models.optJSONObject(index);
            // Un server non ancora aggiornato elenca anche i modelli di prova: qui contano solo quelli in uso.
            if (model == null || !model.optBoolean("inUse")) continue;
            if (!first) card.addView(ui.divider());
            first = false;
            card.addView(row(model));
        }
        slot.addView(card, ui.wrapBlock());
    }

    private LinearLayout row(JSONObject model) {
        String name = model.optString("name");
        String friendly = model.isNull("label") ? "" : model.optString("label");
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(10), 0, ui.dp(10));
        LinearLayout text = new LinearLayout(ui.context());
        text.setOrientation(LinearLayout.VERTICAL);
        text.addView(ui.bold(ui.text(friendly.isEmpty() ? name : friendly, 14, NexusUi.TEXT)));
        String role = role(model.optString("role"));
        String detail = friendly.isEmpty() ? role : role.isEmpty() ? name : role + " · " + name;
        if (!detail.isEmpty()) {
            TextView note = ui.text(detail, 12, NexusUi.MUTED);
            note.setPadding(0, ui.dp(3), ui.dp(12), 0);
            text.addView(note);
        }
        row.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(ui.text(gb(model.optDouble("bytes")), 13, NexusUi.MUTED));
        return row;
    }

    private static String role(String role) {
        switch (role) {
            case "chat": return "Conversazione e agente";
            case "memory": return "Memoria e ricerca";
            case "vision": return "Legge le immagini";
            case "image": return "Crea immagini";
            case "voice": return "Voce";
            case "hearing": return "Ascolto";
            default: return "";
        }
    }

    private static String gb(double bytes) {
        return String.format(Locale.ITALY, "%.1f GB", Math.max(0, bytes) / 1e9);
    }
}
