package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.os.Handler;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Risorse del server in Servizi: memoria, VRAM, modello linguistico caricato e generatore di immagini, che il
 * server accende e spegne da solo. Dal telefono solo due azioni sicure sulle immagini (liberare la memoria o
 * spegnerlo: si riaccende alla prossima immagine). Aggiorna ogni 6 s solo con la sezione visibile.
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
            if (slot.isShown()) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    ResourcePanel(NexusUi ui, ConsoleSession session, Handler main, Foreground foreground) {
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
        session.request("GET", "/api/resources", null, true, result -> {
            inFlight = false;
            last = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> inFlight = false);
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        String next = signatureOf(last) + "|" + acting;
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (last != null) slot.addView(card(last), ui.wrapBlock());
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
            + (images == null ? "" : images.optString("state") + images.optLong("stopsAt") / 60_000);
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
        }
        return card;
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
            toast("done".equals(status) ? done : "busy".equals(status) ? "Sta disegnando: riprova tra poco." : "Generatore di immagini non disponibile.");
            signature = "";
            refresh();
        }, true, () -> { acting = ""; signature = ""; render(); toast("Non riuscito: riprova tra poco."); });
    }

    private static String gib(double bytes) { return String.format(Locale.ITALY, "%.1f", bytes / GIB); }

    private void toast(String message) { Toast.makeText(ui.context(), message, Toast.LENGTH_SHORT).show(); }
}
