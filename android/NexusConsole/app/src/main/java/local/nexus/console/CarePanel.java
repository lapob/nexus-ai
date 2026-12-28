package local.nexus.console;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Handler;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Due schede che cambiano di rado.
 * «Accensioni dell'AI», nel Nucleo: quanto ci mette il motore a essere pronto ogni volta (verifica e avvio in ghiaccio, modello
 * in memoria video in ciano, fallite in rosso), per accorgersi subito se qualcosa rallenta.
 * «Backup cifrato», in Sistema: copia settimanale di chat, memoria, progetti e impostazioni su un altro disco; «Backup ora» e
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
    private TopicBoard.Topic startsTopic, backupTopic;
    private LinearLayout slot, startsSlot;
    private JSONObject starts;
    private JSONObject backups;
    private String signature = "";
    private boolean backingUp;
    private boolean all;
    private int inFlight;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null && startsSlot == null || !foreground.active()) return;
            if (shown(startsTopic) || shown(backupTopic) || starts == null) refresh();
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

    private static boolean shown(TopicBoard.Topic topic) { return topic != null && topic.isShown(); }

    void attachStarts(TopicBoard.Topic target) {
        startsTopic = target;
        startsSlot = ui.slot(target.card());
        attached();
    }

    void attachBackup(TopicBoard.Topic target) {
        backupTopic = target;
        slot = ui.slot(target.card());
        attached();
    }

    private void attached() {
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
        inFlight = 2;
        session.request("GET", "/api/system/ai-starts", null, true, result -> {
            inFlight--;
            starts = result.optBoolean("available") ? result : null;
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
        if (slot == null && startsSlot == null) return;
        String next = (starts == null ? "" : starts.optJSONArray("starts") == null ? "" : starts.optJSONArray("starts").toString())
            + "|" + (backups == null ? "" : backups.toString()) + "|" + backingUp;
        if (next.equals(signature)) return;
        signature = next;
        // Le due sezioni nascono in momenti diversi: si disegna quella che c'è.
        if (startsSlot != null) {
            startsSlot.removeAllViews();
            if (starts != null) startsCard(starts);
            startsTopic.present(startsSlot.getChildCount() > 0);
        }
        if (slot == null) return;
        slot.removeAllViews();
        if (backups != null) backupCard(backups);
        backupTopic.present(backups != null);
    }

    private void startsCard(JSONObject value) {
        JSONArray list = value.optJSONArray("starts");
        if (list == null || list.length() == 0) return;
        LinearLayout card = startsSlot;
        card.setTag("ai-starts");
        JSONObject latest = list.optJSONObject(0);
        startsTopic.say(seconds(latest.optLong("totalMs")), "");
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
        boolean failed = false;
        for (int index = 0; index < list.length(); index++) failed |= !list.optJSONObject(index).optBoolean("ok");
        TextView legend = ui.text("Tempo di avvio e di modello" + (failed ? ", in rosso le non riuscite" : ""), 12, NexusUi.MUTED);
        ResourcePanel.legend(legend, "modello", "avvio");
        legend.setPadding(0, ui.dp(6), 0, 0);
        card.addView(legend);
    }

    private void backupCard(JSONObject value) {
        LinearLayout card = slot;
        card.setTag("backups");
        long last = value.optLong("lastBackupAt");
        backupTopic.say(last > 0 ? Formats.day(last) : "", "");
        String pending = value.optString("pendingRestore");
        String intro = !pending.isEmpty()
            ? "Ripristino al riavvio del server"
            : last > 0
                ? "Prossimo: " + date(value.optLong("nextBackupAt"))
                : "Primo backup a breve";
        TextView note = ui.text(intro, 12, NexusUi.MUTED);
        note.setLineSpacing(ui.dp(2), 1f);
        note.setPadding(0, 0, 0, ui.dp(6));
        card.addView(note);
        JSONArray list = value.optJSONArray("backups");
        // In vista l'ultimo; i precedenti si aprono sul posto.
        FoldView older = new FoldView(ui, all);
        int shown = 0;
        for (int index = 0; list != null && index < list.length(); index++) {
            JSONObject entry = list.optJSONObject(index);
            if (entry == null) continue;
            LinearLayout place = shown++ == 0 ? card : older.body();
            place.addView(ui.divider());
            place.addView(backupRow(entry, pending.isEmpty()));
        }
        if (shown > 1) {
            card.addView(older, new LinearLayout.LayoutParams(-1, -2));
            card.addView(ui.moreRow(older, shown, open -> all = open), ui.foldRow());
        }
        // Prova di ripristino mensile: l'ultimo backup ripristinato per intero in una cartella separata e controllato.
        JSONObject test = value.optJSONObject("restoreTest");
        if (test != null) {
            card.addView(ui.divider());
            boolean passed = test.optBoolean("ok");
            card.addView(ui.infoRow("Prova di ripristino", (passed ? "Riuscita, " : "Non riuscita, ") + date(test.optLong("at"))));
        }
        LinearLayout actions = ui.buttons();
        actions.setPadding(0, ui.dp(10), 0, 0);
        Button now = ui.button(backingUp ? "Backup in corso…" : "Backup ora", true, false);
        now.setTag("backup-run");
        now.setEnabled(!backingUp && pending.isEmpty());
        now.setOnClickListener(v -> runBackup());
        actions.addView(now);
        card.addView(actions, new LinearLayout.LayoutParams(-1, -2));
    }

    private LinearLayout backupRow(JSONObject entry, boolean restorable) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(8), 0, ui.dp(8));
        LinearLayout text = new LinearLayout(ui.context());
        text.setOrientation(LinearLayout.VERTICAL);
        boolean ok = entry.optBoolean("ok");
        text.addView(ui.bold(ui.text(date(entry.optLong("createdAt")), 14, NexusUi.TEXT)));
        text.addView(ui.text(ok ? entry.optInt("files") + " file · " + kb(entry.optLong("bytes")) : "Non integro: non si può ripristinare", 12, ok ? NexusUi.MUTED : NexusUi.DANGER_TEXT));
        row.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
        if (!ok || restore == null || !restorable) return row;
        String id = entry.optString("id");
        long createdAt = entry.optLong("createdAt");
        Button button = ui.button("Ripristina", false, true);
        button.setTag("backup-restore:" + id);
        button.setPadding(ui.dp(16), ui.dp(8), ui.dp(16), ui.dp(8));
        button.setContentDescription("Ripristina il backup del " + date(createdAt) + ", dopo la conferma");
        button.setOnClickListener(v -> restore.planBackupRestore(id, createdAt));
        row.addView(button, new LinearLayout.LayoutParams(-2, -2));
        return row;
    }

    // #endregion

    private void runBackup() {
        if (backingUp) return;
        backingUp = true;
        render();
        session.request("POST", "/api/system/backups/run", new JSONObject(), true, result -> {
            backingUp = false;
            if (foreground.active()) Notice.show(ui.context(), result.optString("message", "Backup completato."));
            refreshNow();
        }, false, () -> { backingUp = false; signature = ""; render(); });
    }

    /** Accende o spegne la ricerca locale: comando firmato come quelli del motore AI, senza conferma (rischio basso). */
    void switchSearch(boolean on, Runnable failed) {
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", on ? "search-start" : "search-stop"), plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { failed.run(); return; }
            JSONObject body = new JSONObject();
            try { body.put("ticketId", proposal.optString("id")).put("approved", true); } catch (Exception ignored) { }
            session.requestWithProof("service-execute", "/api/system/service/execute", body, result -> {
                if (foreground.active()) Notice.show(ui.context(), result.optString("message", "Comando inviato."));
            }, false, failed);
        }, false, failed);
    }

    private static JSONObject json(String key, String value) {
        JSONObject object = new JSONObject();
        try { object.put(key, value); } catch (Exception ignored) { }
        return object;
    }

    static String date(long at) {
        return at <= 0 ? "—" : Formats.day(at) + ", " + Formats.clock(at);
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
            runtimePaint.setColor(HistoryChart.SECOND);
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
