package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Handler;
import android.text.TextUtils;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Stato dell'agente sul PC: quando NexusNXS chiede il consenso per modificare file o eseguire un comando, la
 * Panoramica mostra la richiesta con un riassunto delle modifiche. Dal telefono si può solo FERMARLA: approvare
 * resta sul computer, davanti al diff completo. Controllo ogni 4 s solo con l'app in primo piano.
 */
final class AgentStatus {
    interface Foreground { boolean active(); }

    private static final long POLL_MS = 4_000L;
    private static final int ADD = Color.rgb(126, 224, 180);
    private static final int REMOVE = Color.rgb(240, 150, 150);

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final Foreground foreground;
    private final List<JSONObject> approvals = new ArrayList<>();
    private final List<String> denying = new ArrayList<>();
    private LinearLayout slot;
    private boolean inFlight;
    private String signature = "";

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    AgentStatus(NexusUi ui, ConsoleSession session, Handler main, Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    /** Collega lo spazio della Panoramica (ricostruita a ogni apertura) e riprende il controllo. */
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
        session.request("GET", "/api/agent/approvals", null, true, result -> {
            inFlight = false;
            approvals.clear();
            JSONArray list = result.optJSONArray("approvals");
            long now = System.currentTimeMillis();
            for (int index = 0; list != null && index < list.length() && approvals.size() < 3; index++) {
                JSONObject item = list.optJSONObject(index);
                if (item != null && item.optString("ticketId").matches("[A-Za-z0-9-]{8,128}") && item.optLong("expiresAt") > now) approvals.add(item);
            }
            render();
        }, true, () -> inFlight = false);
    }

    private void render() {
        if (slot == null) return;
        StringBuilder next = new StringBuilder();
        for (JSONObject item : approvals) next.append(item.optString("ticketId")).append(denying.contains(item.optString("ticketId")) ? "!" : "").append(';');
        if (next.toString().equals(signature)) return;
        boolean appeared = signature.isEmpty() && next.length() > 0;
        signature = next.toString();
        slot.removeAllViews();
        for (JSONObject item : approvals) slot.addView(card(item), ui.wrapBlock());
        android.view.View dot = appeared && slot.getChildCount() > 0 ? slot.getChildAt(0).findViewWithTag("agent-dot") : null;
        if (dot != null) ui.motion().breathe(dot);
    }

    private LinearLayout card(JSONObject item) {
        String ticketId = item.optString("ticketId");
        LinearLayout card = ui.card();
        card.setTag("agent-approval");
        LinearLayout head = new LinearLayout(ui.context());
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView dot = ui.text("●", 11, NexusUi.ACCENT);
        dot.setTag("agent-dot");
        dot.setPadding(0, 0, ui.dp(8), 0);
        head.addView(dot);
        head.addView(ui.eyebrow("L'AGENTE ATTENDE IL TUO CONSENSO"));
        card.addView(head);

        String label = item.optString("label", "Azione");
        int files = item.optInt("fileCount");
        String title = item.has("command") ? label : label + (files > 0 ? " · " + (files == 1 ? "1 file" : files + " file") : "");
        TextView heading = ui.bold(ui.text(title, 16, NexusUi.TEXT));
        heading.setPadding(0, ui.dp(6), 0, ui.dp(2));
        card.addView(heading);
        if (files > 0) card.addView(ui.text("+" + item.optInt("added") + "  −" + item.optInt("removed") + " righe · scade alle " + android.text.format.DateFormat.format("HH:mm", item.optLong("expiresAt")), 13, NexusUi.MUTED));

        if (item.has("command")) card.addView(codeLine("$ " + item.optString("command"), NexusUi.TEXT));
        JSONArray list = item.optJSONArray("files");
        for (int index = 0; list != null && index < list.length() && index < 3; index++) {
            JSONObject file = list.optJSONObject(index);
            if (file == null) continue;
            TextView path = ui.text(("created".equals(file.optString("status")) ? "Nuovo · " : "") + file.optString("path"), 13, NexusUi.TEXT);
            path.setSingleLine(true);
            path.setEllipsize(TextUtils.TruncateAt.MIDDLE);
            path.setPadding(0, ui.dp(10), 0, ui.dp(4));
            card.addView(path);
            JSONArray lines = file.optJSONArray("lines");
            for (int at = 0; lines != null && at < lines.length() && at < 6; at++) {
                String line = lines.optString(at, "");
                if (line.isEmpty()) continue;
                card.addView(codeLine(line.charAt(0) == '+' ? "+ " + line.substring(1) : "− " + line.substring(1), line.charAt(0) == '+' ? ADD : REMOVE));
            }
        }
        if (files > 3) card.addView(ui.text("…e altri " + (files - 3) + " file sul computer", 12, NexusUi.MUTED));

        TextView where = ui.text("Per autorizzare apri NexusNXS sul computer: lì vedi tutte le modifiche.", 13, NexusUi.MUTED);
        where.setPadding(0, ui.dp(10), 0, 0);
        card.addView(where);
        boolean busy = denying.contains(ticketId);
        Button deny = ui.action(busy ? "Rifiuto in corso…" : "Rifiuta dal telefono", "close-app", NexusUi.DANGER_TEXT, false, true);
        deny.setEnabled(!busy);
        deny.setTag("agent-deny");
        deny.setContentDescription("Rifiuta la richiesta dell'agente: " + title);
        deny.setOnClickListener(view -> deny(ticketId));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(10);
        card.addView(deny, params);
        return card;
    }

    private TextView codeLine(String value, int color) {
        TextView line = ui.text(value, 12, color);
        line.setTypeface(Typeface.MONOSPACE);
        line.setSingleLine(true);
        line.setEllipsize(TextUtils.TruncateAt.END);
        line.setPadding(ui.dp(8), ui.dp(2), ui.dp(8), ui.dp(2));
        line.setBackground(ui.rounded(Color.argb(color == NexusUi.TEXT ? 28 : 34, Color.red(color), Color.green(color), Color.blue(color)), 6, Color.TRANSPARENT));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(2);
        line.setLayoutParams(params);
        return line;
    }

    private void deny(String ticketId) {
        if (denying.contains(ticketId)) return;
        denying.add(ticketId);
        render();
        JSONObject body = new JSONObject();
        try { body.put("ticketId", ticketId); } catch (Exception ignored) { }
        session.request("POST", "/api/agent/approvals/deny", body, true, result -> {
            toast("Richiesta rifiutata: l'agente non la eseguirà.");
            main.postDelayed(() -> { denying.remove(ticketId); resume(); }, 1_500);
        }, true, () -> { denying.remove(ticketId); signature = ""; render(); toast("Non riuscito: la richiesta forse è già chiusa sul computer."); resume(); });
    }

    private void toast(String message) { Toast.makeText(ui.context(), message, Toast.LENGTH_SHORT).show(); }
}
