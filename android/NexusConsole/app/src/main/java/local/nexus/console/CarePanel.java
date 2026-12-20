package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Handler;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Cura del PC in Servizi: due schede che cambiano di rado.
 * «Accensioni dell'AI»: quanto ci mette il motore a essere pronto ogni volta (verifica e avvio in ghiaccio, modello
 * in memoria video in ciano, fallite in rosso), per accorgersi subito se qualcosa rallenta.
 * «Backup cifrato»: copia settimanale di chat, memoria, progetti e impostazioni su un altro disco; «Backup ora» e
 * «Ripristina», che passa dalla conferma con l'emblema e dallo sblocco del telefono e si applica al riavvio del server.
 * Legge ogni 2 minuti, solo con la sezione visibile.
 */
final class CarePanel {
    interface Restore { void planBackupRestore(String id, long createdAt); }

    private static final long POLL_MS = 120_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private Restore restore;
    private LinearLayout slot;
    private JSONObject starts;
    private JSONObject backups;
    private JSONObject research;
    private String signature = "";
    private boolean backingUp;
    private boolean testing;
    /** Accensione o spegnimento della ricerca locale chiesto da qui: «start»/«stop» fino al nuovo stato, al massimo 3 minuti. */
    private String searchPending = "";
    private long searchPendingAt;
    private int inFlight;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || starts == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    CarePanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    void setRestore(Restore restore) { this.restore = restore; }

    void attach(LinearLayout target) {
        slot = target;
        signature = "";
        render();
        resume();
    }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    /** Dopo un'accensione o un backup: rilegge subito. */
    void refreshNow() {
        inFlight = 0;
        refresh();
    }

    private void refresh() {
        if (inFlight > 0 || !session.signedIn()) return;
        inFlight = 3;
        session.request("GET", "/api/system/ai-starts", null, true, result -> {
            inFlight--;
            starts = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> { inFlight--; render(); });
        session.request("GET", "/api/system/service", null, true, result -> {
            inFlight--;
            research = result.optJSONObject("research");
            render();
        }, true, () -> { inFlight--; render(); });
        session.request("GET", "/api/system/backups", null, true, result -> {
            inFlight--;
            backups = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> { inFlight--; render(); });
    }

    // #region Disegno

    private void render() {
        if (slot == null) return;
        String next = (starts == null ? "" : starts.optJSONArray("starts") == null ? "" : starts.optJSONArray("starts").toString())
            + "|" + (backups == null ? "" : backups.toString()) + "|" + backingUp + "|" + testing + "|" + (research == null ? "" : research.toString()) + "|" + searchPending;
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (starts != null) slot.addView(startsCard(starts), ui.wrapBlock());
        if (backups != null) slot.addView(backupCard(backups), ui.wrapBlock());
        if (research != null) slot.addView(researchCard(research), ui.wrapBlock());
    }

    private LinearLayout startsCard(JSONObject value) {
        LinearLayout card = ui.card();
        card.setTag("ai-starts");
        TextView title = ui.bold(ui.text("Accensioni dell'AI", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        JSONArray list = value.optJSONArray("starts");
        if (list == null || list.length() == 0) {
            TextView empty = ui.text("Ancora nessuna accensione misurata: la prima volta che accendi l'AI da qui compare il tempo.", 12, NexusUi.MUTED);
            empty.setLineSpacing(ui.dp(2), 1f);
            card.addView(empty);
            return card;
        }
        JSONObject latest = list.optJSONObject(0);
        String summary = "Ultima: " + seconds(latest.optLong("totalMs")) + (latest.optBoolean("ok") ? "" : ", non riuscita")
            + (latest.optBoolean("quick") ? " · accensione rapida" : "")
            + (value.optLong("medianMs") > 0 ? " · di solito " + seconds(value.optLong("medianMs")) : "");
        TextView note = ui.text(summary, 12, NexusUi.MUTED);
        note.setPadding(0, 0, 0, ui.dp(8));
        card.addView(note);
        StartsChart chart = new StartsChart(ui.context(), list, ui.dp(1));
        chart.setTag("ai-starts:chart");
        chart.setContentDescription("Ultime " + list.length() + " accensioni. " + summary);
        card.addView(chart, new LinearLayout.LayoutParams(-1, ui.dp(64)));
        TextView legend = ui.text("Ghiaccio: verifica e avvio · ciano: modello in memoria video · rosso: non riuscita", 11, NexusUi.MUTED);
        legend.setPadding(0, ui.dp(6), 0, 0);
        card.addView(legend);
        if (latest.optBoolean("ok")) {
            card.addView(ui.infoRow("Ultima, in dettaglio", seconds(latest.optLong("runtimeMs")) + " avvio + " + seconds(latest.optLong("warmupMs")) + " modello"));
        }
        return card;
    }

    private LinearLayout backupCard(JSONObject value) {
        LinearLayout card = ui.card();
        card.setTag("backups");
        TextView title = ui.bold(ui.text("Backup cifrato", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        long last = value.optLong("lastBackupAt");
        String pending = value.optString("pendingRestore");
        String intro = !pending.isEmpty()
            ? "Ripristino pronto: si applica al riavvio del server."
            : last > 0
                ? "Chat, memoria, progetti e impostazioni, su un altro disco. Ultimo: " + date(last) + ". Prossimo: " + date(value.optLong("nextBackupAt")) + "."
                : "Chat, memoria, progetti e impostazioni, ogni settimana su un altro disco. Il primo parte a breve.";
        TextView note = ui.text(intro, 12, NexusUi.MUTED);
        note.setLineSpacing(ui.dp(2), 1f);
        note.setPadding(0, 0, 0, ui.dp(6));
        card.addView(note);
        JSONArray list = value.optJSONArray("backups");
        for (int index = 0; list != null && index < list.length(); index++) {
            JSONObject entry = list.optJSONObject(index);
            if (entry == null) continue;
            card.addView(ui.divider());
            LinearLayout row = new LinearLayout(ui.context());
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(android.view.Gravity.CENTER_VERTICAL);
            row.setPadding(0, ui.dp(8), 0, ui.dp(8));
            LinearLayout text = new LinearLayout(ui.context());
            text.setOrientation(LinearLayout.VERTICAL);
            boolean ok = entry.optBoolean("ok");
            text.addView(ui.bold(ui.text(date(entry.optLong("createdAt")), 14, NexusUi.TEXT)));
            text.addView(ui.text(ok ? entry.optInt("files") + " file · " + kb(entry.optLong("bytes")) : "Non integro: non si può ripristinare", 12, ok ? NexusUi.MUTED : NexusUi.DANGER_TEXT));
            row.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
            if (ok && restore != null && pending.isEmpty()) {
                String id = entry.optString("id");
                long createdAt = entry.optLong("createdAt");
                Button button = ui.button("Ripristina", false, true);
                button.setTag("backup-restore:" + id);
                button.setContentDescription("Ripristina il backup del " + date(createdAt) + ", dopo la conferma");
                button.setOnClickListener(v -> restore.planBackupRestore(id, createdAt));
                row.addView(button, new LinearLayout.LayoutParams(-2, -2));
            }
            card.addView(row);
        }
        // Prova di ripristino mensile: l'ultimo backup ripristinato per intero in una cartella separata e controllato.
        JSONObject test = value.optJSONObject("restoreTest");
        if (test != null) {
            card.addView(ui.divider());
            boolean passed = test.optBoolean("ok");
            card.addView(ui.infoRow("Prova di ripristino", (passed ? "Riuscita, " : "Non riuscita, ") + date(test.optLong("at"))));
        }
        if (list != null && list.length() > 0 && pending.isEmpty()) {
            Button check = ui.button(testing ? "Prova in corso…" : "Prova il ripristino", false, true);
            check.setTag("backup-test");
            check.setEnabled(!testing && !backingUp);
            check.setContentDescription("Ripristina l'ultimo backup in una cartella separata e controlla che sia integro. I dati attuali non cambiano.");
            check.setOnClickListener(v -> runTest());
            LinearLayout.LayoutParams checkParams = new LinearLayout.LayoutParams(-1, -2);
            checkParams.topMargin = ui.dp(8);
            card.addView(check, checkParams);
        }
        Button now = ui.action(backingUp ? "Backup in corso…" : "Backup ora", "restart", NexusUi.ACCENT, false, false);
        now.setTag("backup-run");
        now.setEnabled(!backingUp && pending.isEmpty());
        now.setOnClickListener(v -> runBackup());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(10);
        card.addView(now, params);
        return card;
    }

    /** Ricerca web del server: dal vivo con il motore locale, oppure di riserva su Wikipedia (niente notizie del giorno). */
    private LinearLayout researchCard(JSONObject value) {
        LinearLayout card = ui.card();
        card.setTag("research");
        String state = value.optString("state");
        String mode = value.optString("mode");
        boolean live = "available".equals(state);
        boolean fallback = "reference-only".equals(mode) || "live-retrying".equals(mode);
        TextView title = ui.bold(ui.text("Ricerca web", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        // Il comando chiesto da qui resta «in corso» finché lo stato misurato non cambia (o per 3 minuti al massimo).
        if (!searchPending.isEmpty() && (("start".equals(searchPending) && live) || ("stop".equals(searchPending) && !live)
            || System.currentTimeMillis() - searchPendingAt > 180_000L)) searchPending = "";
        boolean starting = "start".equals(searchPending);
        boolean stopping = "stop".equals(searchPending);
        String status = starting ? "In accensione…" : stopping ? "In spegnimento…" : live ? "Dal vivo" : fallback ? "Di riserva" : "Spenta";
        card.addView(ui.infoRow("Stato", status));
        TextView note = ui.text(starting
            ? "Docker Desktop e il motore di ricerca partono sul PC: di solito servono uno o due minuti."
            : live
                ? "Le risposte con «Cerca sul web» leggono i siti in tempo reale, con le fonti. Spegnila quando non serve: libera la RAM del PC."
                : fallback
                    ? "Il motore di ricerca locale è spento: si usa Wikipedia, senza notizie del giorno. Accendilo da qui quando ti serve."
                    : "La ricerca web è disattivata: le risposte usano solo ciò che il modello sa.", 12, live || starting ? NexusUi.MUTED : NexusUi.DANGER_TEXT);
        note.setLineSpacing(ui.dp(2), 1f);
        note.setPadding(0, ui.dp(6), 0, 0);
        card.addView(note);
        if (live || fallback) {
            boolean busy = starting || stopping;
            Button toggle = ui.action(busy ? status : live ? "Spegni ricerca locale" : "Accendi ricerca locale",
                live ? "power" : "restart", live ? NexusUi.DANGER_TEXT : NexusUi.ACCENT, false, false);
            toggle.setTag("search-toggle");
            toggle.setEnabled(!busy);
            toggle.setContentDescription(live ? "Spegne la ricerca locale e chiude Docker Desktop sul PC" : "Accende Docker Desktop e la ricerca locale sul PC");
            toggle.setOnClickListener(v -> toggleSearch(live ? "stop" : "start"));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.topMargin = ui.dp(10);
            card.addView(toggle, params);
        }
        card.setContentDescription("Ricerca web: " + status);
        return card;
    }

    // #endregion

    private void runBackup() {
        if (backingUp) return;
        backingUp = true;
        render();
        session.request("POST", "/api/system/backups/run", new JSONObject(), true, result -> {
            backingUp = false;
            if (foreground.active()) Toast.makeText(ui.context(), result.optString("message", "Backup completato."), Toast.LENGTH_SHORT).show();
            refreshNow();
        }, false, () -> { backingUp = false; signature = ""; render(); });
    }

    /** Accende o spegne la ricerca locale: comando firmato come quelli del motore AI, senza schermata di conferma (rischio basso). */
    private void toggleSearch(String action) {
        if (!searchPending.isEmpty()) return;
        searchPending = action;
        searchPendingAt = System.currentTimeMillis();
        render();
        String service = "start".equals(action) ? "search-start" : "search-stop";
        Runnable failed = () -> { searchPending = ""; signature = ""; render(); };
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", service), plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { failed.run(); return; }
            JSONObject body = new JSONObject();
            try { body.put("ticketId", proposal.optString("id")).put("approved", true); } catch (Exception ignored) { }
            session.requestWithProof("service-execute", "/api/system/service/execute", body, result -> {
                if (foreground.active()) Toast.makeText(ui.context(), result.optString("message", "Comando inviato."), Toast.LENGTH_LONG).show();
                followSearch(0);
            }, false, failed);
        }, false, failed);
    }

    /** Segue l'accensione: rilegge lo stato ogni 15 s finché cambia, poi torna al ritmo normale. */
    private void followSearch(int round) {
        if (searchPending.isEmpty() || round >= 12) return;
        main.postDelayed(() -> { refreshNow(); followSearch(round + 1); }, 15_000L);
    }

    private static JSONObject json(String key, String value) {
        JSONObject object = new JSONObject();
        try { object.put(key, value); } catch (Exception ignored) { }
        return object;
    }

    private void runTest() {
        if (testing) return;
        testing = true;
        render();
        session.request("POST", "/api/system/backups/test", new JSONObject(), true, result -> {
            testing = false;
            if (foreground.active()) Toast.makeText(ui.context(), result.optString("message", "Prova completata."), Toast.LENGTH_SHORT).show();
            refreshNow();
        }, false, () -> { testing = false; signature = ""; render(); });
    }

    static String date(long at) {
        return at <= 0 ? "—" : android.text.format.DateFormat.format("d MMM, HH:mm", at).toString();
    }

    private static String seconds(long ms) {
        return ms < 10_000 ? String.format(Locale.ITALY, "%.1f s", ms / 1000d) : Math.round(ms / 1000d) + " s";
    }

    private static String kb(long bytes) {
        return bytes >= 1_000_000 ? String.format(Locale.ITALY, "%.1f MB", bytes / 1e6) : Math.max(1, Math.round(bytes / 1e3)) + " kB";
    }

    /** Barre delle accensioni, dalla più vecchia a sinistra: verifica e avvio sotto, modello in VRAM sopra. */
    private static final class StartsChart extends View {
        private final long[] runtime;
        private final long[] warmup;
        private final boolean[] ok;
        private final long max;
        private final float radius;
        private final Paint runtimePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint warmupPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint failedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF bar = new RectF();

        StartsChart(Context context, JSONArray list, int unit) {
            super(context);
            int count = list.length();
            runtime = new long[count];
            warmup = new long[count];
            ok = new boolean[count];
            long top = 1;
            for (int index = 0; index < count; index++) {
                JSONObject entry = list.optJSONObject(count - 1 - index);
                if (entry == null) continue;
                ok[index] = entry.optBoolean("ok");
                runtime[index] = ok[index] ? entry.optLong("runtimeMs") : entry.optLong("totalMs");
                warmup[index] = ok[index] ? entry.optLong("warmupMs") : 0;
                top = Math.max(top, runtime[index] + warmup[index]);
            }
            max = top;
            radius = unit * 2f;
            runtimePaint.setColor(Color.argb(190, 214, 250, 249));
            warmupPaint.setColor(NexusUi.ACCENT);
            failedPaint.setColor(NexusUi.DANGER_TEXT);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        }

        @Override protected void onDraw(Canvas canvas) {
            int count = runtime.length;
            if (count == 0) return;
            float slot = (float) getWidth() / Math.max(count, 8);
            float width = Math.max(radius * 2, slot * 0.62f);
            float height = getHeight();
            for (int index = 0; index < count; index++) {
                float left = index * slot + (slot - width) / 2f;
                float base = height;
                float runtimeHeight = Math.max(radius * 2, height * runtime[index] / max);
                bar.set(left, base - runtimeHeight, left + width, base);
                canvas.drawRoundRect(bar, radius, radius, ok[index] ? runtimePaint : failedPaint);
                if (warmup[index] > 0) {
                    float warmHeight = height * warmup[index] / max;
                    bar.set(left, base - runtimeHeight - warmHeight, left + width, base - runtimeHeight - radius / 2f);
                    canvas.drawRoundRect(bar, radius, radius, warmupPaint);
                }
            }
        }
    }
}
