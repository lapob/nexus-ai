package local.nexus.console;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PowerToggleView;

import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Esame dei modelli nel Nucleo: il voto di ogni modello di chat sui compiti chiesti davvero. I comandi compaiono
 * solo a motore AI acceso; l'interruttore lo lascia girare di notte. Un modello nuovo viene solo proposto, mai messo in uso da qui.
 */
final class ExamPanel {
    private static final long POLL_MS = 2 * 60_000L, RUNNING_MS = 4_000L, SHOWN_MS = 8_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private TopicBoard.Topic topic;
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "";
    private boolean inFlight, sending;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
    
            main.postDelayed(this, !slot.isShown() ? POLL_MS : last != null && !last.isNull("running") ? RUNNING_MS : SHOWN_MS);
        }
    };

    ExamPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    private PowerToggleView night;

    void attach(TopicBoard.Topic target) {
        topic = target;
        slot = ui.slot(target.card());
        target.whenOpened(this::resume);
        night = null;
        signature = "";
        render();
        resume();
    }

    void look() { refresh(); }
    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/system/model-exam", null, true, this::received, true, () -> inFlight = false);
    }

    private void received(JSONObject result) {
        inFlight = false;
        sending = false;
        last = result.optBoolean("available") ? result : null;
        render();
    }

    private void send(String key, boolean value) {
        if (sending) return;
        sending = true;
        signature = "";
        render();
        JSONObject body = new JSONObject();
        try { body.put(key, value); } catch (Exception ignored) { }
        session.request("POST", "/api/system/model-exam", body, true, result -> { received(result); main.postDelayed(poll, 1_500L); }, false, () -> { sending = false; signature = ""; render(); });
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        String next = last == null ? "" : last.toString() + sending;
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (last == null) { night = null; topic.present(false); return; }
        JSONObject running = last.optJSONObject("running");
        JSONArray models = last.optJSONArray("models");
        boolean measured = models != null && models.length() > 0, aiOn = last.optBoolean("aiOn");
        // A motore spento restano i voti validi; senza voti la scheda compare solo se quelli vecchi vanno rifatti.
        if (!aiOn && !measured && running == null && !last.optBoolean("outdated")) { night = null; topic.present(false); return; }
        topic.present(true);
        summarize(models, running);
        LinearLayout card = slot;
        card.setTag("model-exam");
        TextView intro = note(intro(running, measured));
        intro.setPadding(0, 0, 0, ui.dp(8));
        intro.setVisibility(intro.length() == 0 ? View.GONE : View.VISIBLE);
        card.addView(intro);
        String winner = last.isNull("winner") ? "" : last.optString("winner");
        if (!winner.isEmpty()) {
            TextView proposal = ui.bold(ui.text(winner + " ha vinto: conviene passare a questo modello. La scelta resta tua, sul PC.", 13, NexusUi.ACCENT));
            proposal.setPadding(0, ui.dp(8), 0, 0);
            card.addView(proposal);
        }
        for (int index = 0; measured && index < models.length(); index++) {
            JSONObject model = models.optJSONObject(index);
            if (model == null) continue;
            if (index > 0 || intro.length() > 0) card.addView(ui.divider());
            card.addView(row(model));
        }
        String weakest = weakest(last.optJSONArray("weakest"));
        if (!weakest.isEmpty()) card.addView(ui.infoRow("Da migliorare", weakest));
        if (!aiOn && running == null) return;
        card.addView(ui.divider());
        card.addView(nightRow());
        Button action = running != null ? ui.button("Ferma l'esame", false, false) : ui.button(sending ? "Avvio…" : "Esamina ora", true, false);
        action.setTag("model-exam:run");
        action.setEnabled(!sending);
        action.setContentDescription(running != null ? "Ferma l'esame; le prove già fatte restano" : "Esamina ora i modelli installati");
        action.setOnClickListener(view -> send("run", running == null));
        LinearLayout actions = ui.buttons(action);
        actions.setPadding(0, ui.dp(8), 0, 0);
        card.addView(actions, new LinearLayout.LayoutParams(-1, -2));
    }

    /** Sul riquadro il voto del modello in uso; durante l'esame, quanta strada è fatta. */
    private void summarize(JSONArray models, JSONObject running) {
        if (running != null) {
            int total = Math.max(1, running.optInt("total")), done = running.optInt("done");
            topic.level(Math.round(done * 100f / total), 101);
            topic.say(done + " di " + total, "");
            return;
        }
        JSONObject best = null;
        for (int index = 0; models != null && index < models.length(); index++) {
            JSONObject model = models.optJSONObject(index);
            if (model != null && (best == null || model.optBoolean("current"))) best = model;
        }
        int score = best == null ? -1 : (int) Math.round(best.optDouble("score"));
        topic.level(score, 101);
        topic.say(score < 0 ? "" : String.valueOf(score), score < 0 ? "" : "su 100");
    }
    private String intro(JSONObject running, boolean measured) {
        if (running != null) return "In corso: " + running.optString("model") + ", prova " + Math.min(running.optInt("total"), running.optInt("done") + 1) + " di " + running.optInt("total") + ". Se scrivi all'AI, si ferma e riprende dopo.";
        String usage = usage(last.optJSONArray("usage"));
        if (measured) return usage.isEmpty() ? "" : "Pesato su " + usage;
        return last.optBoolean("aiOn") ? "Il voto arriva da solo appena il PC è a riposo." : "Voto da rifare: riparte da solo quando accendi l'AI.";
    }

    private View row(JSONObject model) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(8), 0, ui.dp(8));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(ui.bold(ui.text(model.optString("label", model.optString("name")), 14, NexusUi.TEXT)));
        TextView detail = note((model.optBoolean("current") ? "In uso, " : "") + model.optInt("passed") + " prove su " + model.optInt("total")
            + String.format(Locale.ITALY, ", %.1f s a risposta", model.optLong("medianMs") / 1000d));
        detail.setPadding(0, ui.dp(3), ui.dp(12), 0);
        words.addView(detail);
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        TextView score = ui.bold(ui.text(String.format(Locale.ITALY, "%.0f", model.optDouble("score")), 22, model.optBoolean("current") ? NexusUi.TEXT : NexusUi.ACCENT));
        score.setContentDescription("Voto " + Math.round(model.optDouble("score")) + " su 100");
        row.addView(score);
        return row;
    }

    private View nightRow() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(6), 0, 0);
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(ui.bold(ui.text("Di notte, da solo", 15, NexusUi.TEXT)));
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        boolean nightly = last.optBoolean("nightly");
        // Lo stesso interruttore passa da una scheda all'altra: il cursore finisce la sua corsa.
        if (night == null) night = new PowerToggleView(ui.context(), ui.motion());
        PowerToggleView toggle = night;
        if (toggle.getParent() != null) ((android.view.ViewGroup) toggle.getParent()).removeView(toggle);
        toggle.setTag("model-exam:nightly");
        toggle.setContentDescription("Esame di notte, tra l'una e le sette, solo con il motore AI già acceso e il PC a riposo");
        toggle.setState(sending ? PowerToggleView.MOVING : nightly ? PowerToggleView.ON : PowerToggleView.OFF);
        toggle.setEnabled(!sending);
        toggle.setOnClickListener(view -> send("nightly", !nightly));
        row.addView(toggle, new LinearLayout.LayoutParams(-2, -2));
        return row;
    }

    private TextView note(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setLineSpacing(ui.dp(2), 1f);
        return view;
    }

    private static String usage(JSONArray usage) {
        StringBuilder text = new StringBuilder();
        for (int index = 0; usage != null && index < Math.min(3, usage.length()); index++) {
            JSONObject item = usage.optJSONObject(index);
            if (item == null) continue;
            if (text.length() > 0) text.append(", ");
            text.append(item.optString("label").toLowerCase(Locale.ITALIAN)).append(' ').append(item.optInt("share")).append('%');
        }
        return text.toString();
    }

    private static String weakest(JSONArray list) {
        StringBuilder text = new StringBuilder();
        for (int index = 0; list != null && index < list.length(); index++) {
            JSONObject item = list.optJSONObject(index);
            if (item == null) continue;
            if (text.length() > 0) text.append(", ");
            text.append(item.optString("label")).append(' ').append(item.optInt("passed")).append('/').append(item.optInt("total"));
        }
        return text.toString();
    }

    // #endregion
}
