package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Aggiornamenti di Control senza ADB né store: il server offre l'ultima APK taggata sullo stesso
 * ingresso autenticato (Tailscale o tunnel). Prima dell'installazione Control verifica l'impronta
 * SHA-256 annunciata; Android accetta il pacchetto solo se firmato con la stessa chiave dell'app.
 * Dalla seconda volta (Control installatore di record, Android 12+) l'aggiornamento non chiede altro.
 */
final class ControlUpdater {
    static final String ACTION_INSTALL_STATUS = "local.nexus.console.CONTROL_INSTALL_STATUS";
    private static final String PREFS = "nexus_control_update";
    private static final String PREF_SESSION = "session";
    private static final long CHECK_INTERVAL_MS = 6 * 60 * 60_000L;

    private final Activity activity;
    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private String availableVersion = "";
    private String availableSha256 = "";
    private long availableBytes;
    private int versionsBehind;
    private JSONArray history;
    private String desktopVersion = "";
    private final List<String> availableNotes = new ArrayList<>();
    private long lastCheckAt;
    private boolean checking;
    private boolean installing;
    private boolean installWhenReady;
    private LinearLayout slot;

    ControlUpdater(Activity activity, NexusUi ui, ConsoleSession session, Handler main) {
        this.activity = activity;
        this.ui = ui;
        this.session = session;
        this.main = main;
    }

    /** Collega lo spazio della Panoramica e controlla il server al massimo ogni sei ore. */
    void attach(LinearLayout target) {
        slot = target;
        render();
        check(false);
    }

    /**
     * «Aggiorna ora» dalla notifica: ricontrolla il server e, se la versione è confermata, installa subito
     * con le stesse verifiche della scheda (impronta SHA-256, firma di Android, permesso d'installazione).
     */
    void checkAndInstall() {
        installWhenReady = true;
        if (checking) return;
        check(true);
    }

    void check(boolean force) {
        if (checking || installing || (!force && System.currentTimeMillis() - lastCheckAt < CHECK_INTERVAL_MS)) return;
        checking = true;
        String path = "/api/console/control-update?current=" + Uri.encode(BuildConfig.VERSION_NAME);
        session.request("GET", path, null, true, result -> {
            checking = false;
            lastCheckAt = System.currentTimeMillis();
            boolean available = result.optBoolean("available");
            String sha = result.optString("sha256").toLowerCase(Locale.ROOT);
            availableVersion = available && sha.matches("[a-f0-9]{64}") ? result.optString("latestVersion") : "";
            availableSha256 = availableVersion.isEmpty() ? "" : sha;
            availableBytes = result.optLong("sizeBytes");
            versionsBehind = availableVersion.isEmpty() ? 0 : Math.max(0, result.optInt("versionsBehind"));
            history = result.optJSONArray("history");
            desktopVersion = result.optString("desktopVersion").replaceAll("[^0-9A-Za-z.+-]", "");
            availableNotes.clear();
            JSONArray notes = availableVersion.isEmpty() ? null : result.optJSONArray("notes");
            // Al massimo cinque righe brevi: testo già pubblico nel codice di Control, mai HTML.
            for (int index = 0; notes != null && index < notes.length() && availableNotes.size() < 5; index++) {
                String note = notes.optString(index, "").trim();
                if (!note.isEmpty()) availableNotes.add(note.length() > 160 ? note.substring(0, 160) : note);
            }
            render();
            boolean installNow = installWhenReady;
            installWhenReady = false;
            if (installNow) {
                if (availableVersion.isEmpty()) toast("Control è già aggiornato.");
                else install();
            }
        }, true, () -> { checking = false; if (installWhenReady) { installWhenReady = false; toast("Server non raggiungibile: riprova più tardi."); } });
    }

    private void render() {
        if (slot == null) return;
        slot.removeAllViews();
        if (!availableVersion.isEmpty()) renderUpdate();
        renderHistory();
    }

    /**
     * Cronologia delle versioni pubblicate: data, impronta abbreviata (la stessa del file .sha256 sul PC) e la
     * prima novità. Mostra anche la versione desktop del server; la versione installata è evidenziata.
     */
    private void renderHistory() {
        if (history == null || history.length() == 0) return;
        LinearLayout card = ui.card();
        card.setTag("control-history");
        card.addView(ui.eyebrow("VERSIONI"));
        String installed = BuildConfig.VERSION_NAME.replaceAll("-.*$", "");
        TextView summary = ui.text("Control " + installed + " installata" + (desktopVersion.isEmpty() ? "" : " · desktop e server " + desktopVersion), 13, NexusUi.MUTED);
        summary.setPadding(0, ui.dp(4), 0, ui.dp(4));
        card.addView(summary);
        for (int index = 0; index < history.length() && index < 4; index++) {
            JSONObject item = history.optJSONObject(index);
            if (item == null) continue;
            String version = item.optString("version").replaceAll("[^0-9.]", "");
            if (version.isEmpty()) continue;
            boolean current = version.equals(installed);
            long at = item.optLong("publishedAt");
            String sha = item.optString("sha256").replaceAll("[^a-f0-9]", "");
            LinearLayout row = new LinearLayout(ui.context());
            row.setOrientation(LinearLayout.VERTICAL);
            row.setPadding(0, ui.dp(9), 0, 0);
            TextView head = ui.text(version + (current ? " · in uso" : "")
                + (at > 0 ? " · " + android.text.format.DateFormat.format("d MMM", at) : "")
                + (sha.isEmpty() ? "" : " · " + sha), 13, current ? NexusUi.ACCENT : NexusUi.TEXT);
            head.setContentDescription("Control " + version + (current ? ", installata" : "") + (sha.isEmpty() ? "" : ", impronta verificata " + sha));
            row.addView(head);
            JSONArray notes = item.optJSONArray("notes");
            String first = notes == null ? "" : notes.optString(0, "").trim();
            if (!first.isEmpty()) {
                TextView note = ui.text(first.length() > 120 ? first.substring(0, 120) : first, 12, NexusUi.MUTED);
                note.setPadding(0, ui.dp(2), 0, 0);
                row.addView(note);
            }
            card.addView(row);
        }
        slot.addView(card, ui.wrapBlock());
    }

    private void renderUpdate() {
        LinearLayout card = ui.card();
        card.setTag("control-update");
        card.addView(ui.eyebrow("AGGIORNAMENTO"));
        TextView title = ui.bold(ui.text("Control " + availableVersion + " è pronto", 16, NexusUi.TEXT));
        title.setPadding(0, ui.dp(4), 0, ui.dp(2));
        card.addView(title);
        card.addView(ui.text(installing ? "Scarico e verifico il pacchetto…" : "Dal tuo server, " + Formats.formatBytes(availableBytes) + " · firma verificata da Android"
            + (versionsBehind > 1 ? " · include le novità di " + versionsBehind + " versioni" : ""), 13, NexusUi.MUTED));
        if (!availableNotes.isEmpty()) {
            LinearLayout notes = new LinearLayout(ui.context());
            notes.setOrientation(LinearLayout.VERTICAL);
            notes.setTag("control-update-notes");
            notes.setContentDescription("Novità di Control " + availableVersion);
            notes.setPadding(0, ui.dp(6), 0, 0);
            for (String note : availableNotes) {
                // Punto e testo in colonne separate, come la scheda Novità.
                LinearLayout row = new LinearLayout(ui.context());
                row.setPadding(0, ui.dp(6), 0, 0);
                TextView dot = ui.text("●", 7, NexusUi.ACCENT);
                dot.setPadding(0, ui.dp(5), ui.dp(10), 0);
                TextView line = ui.text(note, 13, NexusUi.TEXT);
                line.setLineSpacing(ui.dp(2), 1f);
                row.addView(dot);
                row.addView(line, new LinearLayout.LayoutParams(0, -2, 1));
                notes.addView(row);
            }
            card.addView(notes);
        }
        Button install = ui.action(installing ? "Installazione in corso…" : "Installa", "restart", Color.rgb(150, 220, 218), true, false);
        install.setEnabled(!installing);
        install.setContentDescription("Installa Control " + availableVersion + " dal server");
        install.setOnClickListener(view -> install());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(10);
        card.addView(install, params);
        slot.addView(card, ui.wrapBlock());
    }

    private void install() {
        if (installing || availableVersion.isEmpty()) return;
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            toast("Consenti a Control di installare i propri aggiornamenti, poi tocca di nuovo Installa.");
            try {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName())));
            } catch (Exception ignored) { }
            return;
        }
        final String version = availableVersion;
        final String expected = availableSha256;
        installing = true;
        render();
        session.request("GET", "/api/console/control-update/package?version=" + Uri.encode(version), null, true, result -> {
            new Thread(() -> {
                String failure = null;
                try {
                    byte[] bytes = Base64.decode(result.optString("data"), Base64.DEFAULT);
                    if (!version.equals(result.optString("versionName")) || !expected.equals(sha256(bytes))) failure = "Pacchetto non corrispondente: aggiornamento annullato.";
                    else commit(bytes);
                } catch (Exception error) {
                    failure = "Installazione non riuscita.";
                }
                final String message = failure;
                main.post(() -> {
                    if (message != null) { installing = false; render(); toast(message); }
                });
            }, "nexus-control-update").start();
        }, true, () -> { installing = false; render(); toast("Server non raggiungibile: riprova più tardi."); });
    }

    private void commit(byte[] bytes) throws Exception {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(params);
        prefs(activity).edit().putInt(PREF_SESSION, id).apply();
        try (PackageInstaller.Session installSession = installer.openSession(id)) {
            try (OutputStream out = installSession.openWrite("control.apk", 0, bytes.length)) {
                out.write(bytes);
                installSession.fsync(out);
            }
            // Ricevitore interno non esportato: nessuna app esterna può fingere un esito d'installazione.
            Intent status = new Intent(activity, ControlUpdateReceiver.class).setAction(ACTION_INSTALL_STATUS);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            installSession.commit(PendingIntent.getBroadcast(activity, id, status, flags).getIntentSender());
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Sessione d'installazione avviata da Control: l'unica di cui il ricevitore accetta l'esito. */
    static int pendingSession(Context context) { return prefs(context).getInt(PREF_SESSION, -1); }

    static void clearPending(Context context) { prefs(context).edit().remove(PREF_SESSION).apply(); }

    static String sha256(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder value = new StringBuilder(digest.length * 2);
        for (byte item : digest) value.append(String.format(Locale.ROOT, "%02x", item));
        return value.toString();
    }

    private void toast(String message) { Toast.makeText(activity, message, Toast.LENGTH_LONG).show(); }
}
