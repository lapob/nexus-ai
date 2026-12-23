package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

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
 * Quando Control è l'installatore di sé stesso (Android 12+) fa tutto da solo: scarica e verifica mentre lo usi,
 * installa pochi secondi dopo che esci dalla dashboard, mai durante una conferma o uno sblocco.
 */
final class ControlUpdater {
    static final String ACTION_INSTALL_STATUS = "local.nexus.console.CONTROL_INSTALL_STATUS";
    private static final String PREFS = "nexus_control_update";
    private static final String PREF_SESSION = "session";
    private static final String PREF_AUTO = "auto";
    private static final String PREF_AUTO_REFUSED = "auto_refused";
    private static final long CHECK_INTERVAL_MS = 30 * 60_000L;
    private static final long QUIET_MS = 4_000L;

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
    /** Pacchetto già scaricato e verificato, in attesa che Control esca dallo schermo. */
    private byte[] staged;
    private final Runnable installStaged = this::installStaged;
    private LinearLayout slot;
    /** Riga delle versioni: in fondo alla Panoramica, separata dalla scheda d'aggiornamento che sta in alto. */
    private LinearLayout historySlot;

    ControlUpdater(Activity activity, NexusUi ui, ConsoleSession session, Handler main) {
        this.activity = activity;
        this.ui = ui;
        this.session = session;
        this.main = main;
    }

    /** Collega lo spazio della Panoramica e controlla il server al massimo ogni mezz'ora. */
    void attach(LinearLayout target, LinearLayout historyTarget) {
        slot = target;
        historySlot = historyTarget;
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
            } else if (!availableVersion.isEmpty() && automatic()) stage();
        }, true, () -> { checking = false; if (installWhenReady) { installWhenReady = false; toast("Server non raggiungibile: riprova più tardi."); } });
    }

    private void render() {
        if (slot == null) return;
        slot.removeAllViews();
        if (historySlot != null) historySlot.removeAllViews();
        if (!availableVersion.isEmpty()) renderUpdate();
        renderHistory();
    }

    /**
     * Versioni in una riga: Control installato e server, più la data dell'ultima pubblicazione. Le novità stanno
     * nella scheda «Novità» e nell'aggiornamento; l'impronta resta nella descrizione per l'accessibilità.
     */
    private void renderHistory() {
        if (history == null || history.length() == 0) return;
        LinearLayout card = ui.card();
        card.setTag("control-history");
        String installed = BuildConfig.VERSION_NAME.replaceAll("-.*$", "");
        JSONObject latest = history.optJSONObject(0);
        long at = latest == null ? 0L : latest.optLong("publishedAt");
        String sha = latest == null ? "" : latest.optString("sha256").replaceAll("[^a-f0-9]", "");
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView name = ui.text("Versioni", 13, NexusUi.MUTED);
        TextView value = ui.text("Control " + installed + (desktopVersion.isEmpty() ? "" : " · server " + desktopVersion), 13, NexusUi.TEXT);
        value.setGravity(android.view.Gravity.END);
        row.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(value, new LinearLayout.LayoutParams(-2, -2));
        card.addView(row);
        if (at > 0) {
            TextView when = ui.text("Ultima pubblicazione " + Formats.day(at) + " alle " + Formats.clock(at), 12, NexusUi.MUTED);
            when.setPadding(0, ui.dp(3), 0, 0);
            card.addView(when);
        }
        card.setContentDescription("Control " + installed + " installata" + (desktopVersion.isEmpty() ? "" : ", server " + desktopVersion)
            + (sha.isEmpty() ? "" : ", impronta " + sha));
        (historySlot != null ? historySlot : slot).addView(card, ui.wrapBlock());
    }

    private void renderUpdate() {
        LinearLayout card = ui.card();
        card.setTag("control-update");
        card.addView(ui.eyebrow("Aggiornamento"));
        TextView title = ui.bold(ui.text("Control " + availableVersion + " è pronto", 16, NexusUi.TEXT));
        title.setPadding(0, ui.dp(4), 0, ui.dp(2));
        card.addView(title);
        card.addView(ui.text(installing ? "Scarico e verifico il pacchetto…" : staged != null ? "Già verificato: si installa da solo quando esci da Control" : "Dal tuo server, " + Formats.formatBytes(availableBytes) + " · firma verificata da Android"
            + (staged == null && !installing && versionsBehind > 1 ? " · include le novità di " + versionsBehind + " versioni" : ""), 13, NexusUi.MUTED));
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
                android.view.View dot = ui.dot(5, NexusUi.ACCENT);
                ((LinearLayout.LayoutParams) dot.getLayoutParams()).setMargins(0, ui.dp(7), ui.dp(10), 0);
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

    /** Android accetta l'aggiornamento senza chiedere nulla solo se è stato Control a installare sé stesso. */
    private boolean automatic() {
        if (Build.VERSION.SDK_INT < 31 || !activity.getPackageManager().canRequestPackageInstalls()) return false;
        if (availableVersion.equals(prefs(activity).getString(PREF_AUTO_REFUSED, ""))) return false;
        try {
            return activity.getPackageName().equals(activity.getPackageManager().getInstallSourceInfo(activity.getPackageName()).getInstallingPackageName());
        } catch (Exception error) { return false; }
    }

    private void stage() {
        if (staged != null || installing) return;
        final String version = availableVersion;
        final String expected = availableSha256;
        session.request("GET", "/api/console/control-update/package?version=" + Uri.encode(version), null, true, result -> new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(result.optString("data"), Base64.DEFAULT);
                if (!version.equals(result.optString("versionName")) || !expected.equals(sha256(bytes))) return;
                main.post(() -> { staged = bytes; render(); });
            } catch (Exception ignored) { }
        }, "nexus-control-stage").start(), true, () -> { });
    }

    /** Control non è più visibile: se è fermo sulla dashboard, l'aggiornamento pronto parte dopo un attimo. */
    void leftScreen(boolean idle) {
        if (staged != null && idle && !installing) main.postDelayed(installStaged, QUIET_MS);
    }

    void backOnScreen() { main.removeCallbacks(installStaged); }

    private void installStaged() {
        byte[] bytes = staged;
        if (bytes == null || installing) return;
        installing = true;
        staged = null;
        prefs(activity).edit().putString(PREF_AUTO, availableVersion).apply();
        new Thread(() -> {
            try { commit(bytes); } catch (Exception error) { main.post(() -> { installing = false; render(); }); }
        }, "nexus-control-update").start();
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
        prefs(activity).edit().remove(PREF_AUTO).remove(PREF_AUTO_REFUSED).apply();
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

    /** Vero se l'installazione in corso è partita da sola; un rifiuto non si ripropone per quella versione. */
    static boolean refusedAutomatic(Context context) {
        String version = prefs(context).getString(PREF_AUTO, "");
        if (version.isEmpty()) return false;
        prefs(context).edit().remove(PREF_AUTO).putString(PREF_AUTO_REFUSED, version).apply();
        return true;
    }

    static void clearPending(Context context) { prefs(context).edit().remove(PREF_SESSION).apply(); }

    static String sha256(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder value = new StringBuilder(digest.length * 2);
        for (byte item : digest) value.append(String.format(Locale.ROOT, "%02x", item));
        return value.toString();
    }

    private void toast(String message) { Notice.show(activity, message); }
}
