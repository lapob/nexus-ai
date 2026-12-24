package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Scudo AI nella Panoramica: a colpo d'occhio se il motore AI del server è protetto, attivo con
 * un'eccezione a scadenza o fermo per il controllo di sicurezza. Solo stato, giorni, versione e
 * conteggi: mai identificativi delle vulnerabilità, impronte o percorsi. Si ridisegna solo quando lo stato cambia.
 */
final class AiShield {
    static final int WARN = Color.rgb(242, 196, 110);
    private final NexusUi ui;
    private final LinearLayout slot;
    private String signature = "";

    AiShield(NexusUi ui) {
        this.ui = ui;
        slot = new LinearLayout(ui.context());
        slot.setOrientation(LinearLayout.VERTICAL);
        slot.setTag("ai-shield");
        slot.setVisibility(View.GONE);
    }

    View view() { return slot; }

    /** Testo e livello dello scudo; level: 0 protetto, 1 attenzione, 2 fermo. Null se il server non lo riporta. */
    static String[] describe(JSONObject runtime) {
        JSONObject exceptions = runtime == null ? null : runtime.optJSONObject("securityExceptions");
        if (exceptions == null) return null;
        JSONObject admission = exceptions.optJSONObject("runtime");
        String state = exceptions.optString("state");
        int days = exceptions.isNull("daysLeft") ? -1 : Math.max(0, exceptions.optInt("daysLeft"));
        String when = days == 0 ? "oggi" : days == 1 ? "domani" : "tra " + days + " giorni";
        String headline, detail, level;
        if (admission != null && "blocked".equals(admission.optString("state"))) {
            headline = "AI ferma per sicurezza"; detail = "Il server attende un motore Ollama verificato"; level = "2";
        } else switch (state) {
            case "none": headline = "AI protetta"; detail = "Nessuna deroga di sicurezza"; level = "0"; break;
            case "ok": headline = "AI attiva con eccezione"; detail = "Deroga approvata, scade " + when; level = "0"; break;
            case "expiring": headline = "Eccezione in scadenza"; detail = "Scade " + when + ": serve un Ollama aggiornato"; level = "1"; break;
            case "expired": headline = "Eccezione scaduta"; detail = "Il controllo bloccherà l'AI finché Ollama non viene aggiornato"; level = "2"; break;
            default: headline = "Regole di sicurezza illeggibili"; detail = "Il controllo rifiuta il motore AI"; level = "2"; break;
        }
        StringBuilder engine = new StringBuilder();
        if (admission != null && !admission.optString("version").isEmpty()) engine.append("Ollama ").append(admission.optString("version"));
        if (admission != null && admission.optBoolean("loopbackOnly")) engine.append(engine.length() > 0 ? " · " : "").append("solo connessioni dal server");
        int waived = admission == null ? 0 : Math.max(0, admission.optInt("waived"));
        if (waived > 0) engine.append(engine.length() > 0 ? " · " : "").append(waived).append(waived == 1 ? " avviso in deroga" : " avvisi in deroga");
        int percent = exceptions.optInt("active") > 0 && days >= 0 ? Math.min(100, Math.round(days * 100f / 30f)) : -1;
        return new String[] { headline, detail, engine.toString(), level, String.valueOf(percent) };
    }

    void render(JSONObject snapshot) {
        String[] status = describe(snapshot == null ? null : snapshot.optJSONObject("runtime"));
        // Protetta e senza deroghe è la normalità: lo scudo compare solo quando c'è qualcosa da sapere.
        if (status != null && "AI protetta".equals(status[0])) status = null;
        String next = status == null ? "" : String.join("|", status);
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (status == null) { slot.setVisibility(View.GONE); return; }
        slot.setVisibility(View.VISIBLE);
        int level = Integer.parseInt(status[3]);
        int tone = level == 2 ? NexusUi.DANGER_TEXT : level == 1 ? WARN : NexusUi.ACCENT;
        LinearLayout card = ui.group(slot, "Scudo AI");
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        android.view.View dot = ui.dot(9, tone);
        ((LinearLayout.LayoutParams) dot.getLayoutParams()).rightMargin = ui.dp(9);
        row.addView(dot);
        row.addView(ui.bold(ui.text(status[0], 16, level == 0 ? NexusUi.TEXT : tone)));
        card.addView(row);
        TextView detail = ui.text(status[1], 13, NexusUi.MUTED);
        detail.setPadding(0, ui.dp(5), 0, ui.dp(status[2].isEmpty() ? 4 : 0));
        card.addView(detail);
        if (!status[2].isEmpty()) {
            TextView engine = ui.text(status[2], 12, Color.rgb(113, 143, 144));
            engine.setPadding(0, ui.dp(4), 0, ui.dp(6));
            card.addView(engine);
        }
        int percent = Integer.parseInt(status[4]);
        if (percent >= 0) card.addView(ui.progress(percent));
        card.setContentDescription("Scudo AI: " + status[0] + ". " + status[1] + (status[2].isEmpty() ? "" : ". " + status[2]));
        card.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        for (int index = 0; index < card.getChildCount(); index++) card.getChildAt(index).setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        if (level == 0) ui.motion().breathe(dot);
    }
}
