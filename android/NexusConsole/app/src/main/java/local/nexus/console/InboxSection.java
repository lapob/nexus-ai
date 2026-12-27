package local.nexus.console;

import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Centro notifiche, aperto dalla campanella: cosa richiede attenzione adesso, la giornata del server e gli eventi di
 * sicurezza delle ultime 24 ore. Stesse icone e stesse parole delle notifiche nella tendina di Android.
 */
final class InboxSection {
    static final int WARM = Color.rgb(246, 205, 160);
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private LinearLayout now, security, securityPlace;
    private String nowSignature = "", securitySignature = "";

    InboxSection(DashboardScreen dashboard, NexusUi ui) {
        this.dashboard = dashboard;
        this.ui = ui;
    }

    /** `blackBox` riempie il proprio spazio quando il server risponde. */
    void build(LinearLayout panel, Diagnosis diagnosis, JSONObject summary, java.util.function.Consumer<LinearLayout> blackBox) {
        nowSignature = securitySignature = "";
        now = ui.group(panel, "Adesso");
        now.setTag("inbox-now");
        ui.settleTop(panel);
        ServerDay.attach(ui.slot(panel), ui);
        LinearLayout box = new LinearLayout(ui.context());
        box.setOrientation(LinearLayout.VERTICAL);
        panel.addView(box, new LinearLayout.LayoutParams(-1, -2));
        blackBox.accept(box);
        // Una scheda che non ha niente da dire non c'è: quando va tutto bene resta una riga sola.
        securityPlace = ui.slot(panel);
        securityPlace.setVisibility(View.GONE);
        security = ui.group(securityPlace, "Sicurezza, ultime 24 ore");
        security.setTag("inbox-security");
        update(diagnosis);
        updateSecurity(summary);
    }

    /** Si ridisegna solo se cambia qualcosa: lo scorrimento non salta e TalkBack non riparte. */
    void update(Diagnosis diagnosis) {
        if (now == null) return;
        StringBuilder signature = new StringBuilder().append(diagnosis.checks);
        for (Diagnosis.Finding finding : diagnosis.findings) signature.append('|').append(finding.title).append(':').append(finding.why);
        if (signature.toString().equals(nowSignature)) return;
        nowSignature = signature.toString();
        now.removeAllViews();
        if (diagnosis.findings.isEmpty()) {
            now.addView(row("ok", NexusUi.ACCENT, "Tutto regolare", diagnosis.checks + " controlli superati su PC, dischi, Windows, motore AI e sicurezza", null));
            return;
        }
        for (Diagnosis.Finding finding : diagnosis.findings) now.addView(row(finding.glyph,
            finding.level == Diagnosis.CRITICAL ? NexusUi.DANGER_TEXT : WARM, finding.title, finding.why, () -> dashboard.openAt(finding.section, finding.group)));
    }

    void updateSecurity(JSONObject summary) {
        if (security == null) return;
        JSONArray review = summary == null ? null : summary.optJSONArray("review");
        String signature = summary == null ? "attesa" : review == null ? "vecchio" + summary.optJSONObject("counts") : review.toString();
        if (signature.equals(securitySignature)) return;
        securitySignature = signature;
        security.removeAllViews();
        // Un server più vecchio manda solo quanti sono.
        JSONObject counts = summary == null || review != null ? null : summary.optJSONObject("counts");
        int warnings = counts == null ? 0 : counts.optInt("warnings");
        securityPlace.setVisibility(warnings > 0 || review != null && review.length() > 0 ? View.VISIBLE : View.GONE);
        if (review == null || review.length() == 0) {
            if (warnings > 0) security.addView(row("shield", WARM, warnings == 1 ? "Un avviso" : warnings + " avvisi", "Nel registro del server", null));
            return;
        }
        for (int index = 0; index < review.length(); index++) {
            JSONObject entry = review.optJSONObject(index);
            if (entry == null) continue;
            boolean critical = "critical".equals(entry.optString("severity")) && !entry.optBoolean("expected");
            security.addView(row("shield", critical ? NexusUi.DANGER_TEXT : NexusUi.ACCENT, SystemSection.securityEventLabel(entry.optString("type")),
                times(entry), null));
        }
    }

    /** «3 volte, l'ultima oggi alle 10:52». */
    static String times(JSONObject entry) {
        int count = entry.optInt("count");
        return (count == 1 ? "Una volta, " : count + " volte, l'ultima ") + when(entry.optLong("lastAt"));
    }

    private static String when(long at) { return (DateUtils.isToday(at) ? "oggi alle " : "ieri alle ") + Formats.clock(at); }

    /** Riga unica del centro notifiche: icona, titolo, spiegazione. Se si può fare qualcosa, è un pulsante. */
    private View row(String glyph, int color, String title, String why, Runnable open) { return row(ui, glyph, color, title, why, open, ""); }

    static View row(NexusUi ui, String glyph, int color, String title, String why, Runnable open, String hint) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        edgeToEdge(ui, row, 9);
        row.addView(icon(ui, glyph, color));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(ui.bold(ui.text(title, 14, NexusUi.TEXT)));
        if (!why.isEmpty()) {
            TextView reason = ui.text(why, 12, NexusUi.MUTED);
            reason.setPadding(0, ui.dp(2), 0, 0);
            words.addView(reason);
        }
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        if (android.os.Build.VERSION.SDK_INT >= 28) row.setScreenReaderFocusable(true);
        if (open == null) return row;
        row.setMinimumHeight(ui.dp(48));
        row.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 14, Color.TRANSPARENT), Color.rgb(9, 30, 32), 14, false));
        row.setClickable(true);
        row.setFocusable(true);
        row.setContentDescription(title + ". " + why + (why.endsWith(".") ? " " : ". ") + hint);
        row.setOnClickListener(view -> open.run());
        return row;
    }

    /** Testo in linea con il bordo delle altre schede; la superficie del tocco esce di 8 dp per lato. */
    static void edgeToEdge(NexusUi ui, View row, int vertical) {
        row.setPadding(ui.dp(8), ui.dp(vertical), ui.dp(8), ui.dp(vertical));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(-ui.dp(8), 0, -ui.dp(8), 0);
        row.setLayoutParams(params);
    }

    /** Icona da 20 dp con lo stesso rientro in tutte le righe del centro notifiche. */
    static ImageView icon(NexusUi ui, String glyph, int color) {
        ImageView icon = new ImageView(ui.context());
        icon.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, color, ui.dp(20)));
        icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(20), ui.dp(20));
        params.rightMargin = ui.dp(12);
        icon.setLayoutParams(params);
        return icon;
    }
}