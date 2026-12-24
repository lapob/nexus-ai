package local.nexus.console;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import androidx.core.content.ContextCompat;

import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Aggiornamenti dell'orologio dallo stesso ingresso firmato dei comandi: attraverso il telefono, il tunnel o la rete di
 * casa, senza ADB. Il pacchetto arriva in silenzio e si propone solo dopo che l'impronta coincide; Android lo accetta
 * solo con la firma dell'app già installata. Un «no» vale un giorno.
 */
final class WatchUpdater {
    interface Host {
        /** Versione pronta, già verificata. */
        void onUpdateReady(String version, boolean asked);
        /** Una ricerca chiesta a mano racconta ogni passo; vuoto quando non c'è più nulla da dire. */
        void onUpdateNote(String note);
        /** Installazione non partita o rifiutata; vuoto se chi usa l'orologio ha annullato. */
        void onUpdateStopped(String reason);
    }

    private static final String PREFS = "watch-update", LATER = "later", STATUS = "local.nexus.console.WATCH_INSTALL_STATUS";
    private static final long CHECK_MS = 30 * 60_000L, LATER_MS = 24 * 60 * 60_000L, SEARCH_MS = 1_300L;

    private final Activity activity;
    private final ConsoleSession session;
    private final Host host;
    private String version = "";
    private byte[] ready;
    private volatile byte[] profile;
    private long checkedAt, lookedAt;
    private boolean busy, asked, permission;
    private int installing = -1;

    WatchUpdater(Activity activity, ConsoleSession session, Host host) {
        this.activity = activity;
        this.session = session;
        this.host = host;
        ContextCompat.registerReceiver(activity, status, new IntentFilter(STATUS), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    void close() { activity.unregisterReceiver(status); }

    private SharedPreferences prefs() { return activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Chiesta a mano: vale anche dopo un «no» e dice sempre com'è andata. */
    void look() {
        if (installing >= 0) return;
        prefs().edit().remove(LATER).apply();
        checkedAt = 0L;
        asked = true;
        lookedAt = System.currentTimeMillis();
        host.onUpdateNote("Cerco…");
        check();
    }

    private void tell(String note) { if (asked) host.onUpdateNote(note); }
    /** L'esito aspetta che la ricerca si sia vista: una risposta immediata sembrerebbe un controllo mai fatto. */
    private void end(String note) {
        if (!asked) return;
        asked = false;
        activity.getWindow().getDecorView().postDelayed(() -> { if (!busy) host.onUpdateNote(note); }, Math.max(0L, lookedAt + SEARCH_MS - System.currentTimeMillis()));
    }
    private void offer() { host.onUpdateNote(version + " pronta"); host.onUpdateReady(version, asked); asked = false; }

    /** Al massimo una richiesta ogni mezz'ora, e nessuna mentre un pacchetto è in viaggio o rimandato. */
    void check() {
        long now = System.currentTimeMillis();
        if (busy || installing >= 0 || now - prefs().getLong(LATER, 0L) < LATER_MS) return;
        if (ready != null) { offer(); return; }
        if (now - checkedAt < CHECK_MS) return;
        busy = true;
        session.request("GET", "/api/console/control-update?app=wear&current=" + Uri.encode(BuildConfig.VERSION_NAME), null, true, value -> {
            busy = false;
            checkedAt = System.currentTimeMillis();
            String sha = value.optString("sha256").toLowerCase(Locale.ROOT);
            if (value.optBoolean("available") && sha.matches("[a-f0-9]{64}")) fetch(value.optString("latestVersion"), sha, value.optLong("sizeBytes"));
            else end("È la più recente");
        }, true, () -> { busy = false; end("Il PC non risponde"); });
    }

    private void fetch(String latest, String expected, long bytes) {
        busy = true;
        session.download("/api/console/control-update/package?app=wear&version=" + Uri.encode(latest), bytes * 4 / 3, percent -> tell("Scarico " + percent + "%"), result -> new Thread(() -> {
            byte[] good = null;
            try {
                byte[] data = Base64.decode(result.optString("data"), Base64.DEFAULT);
                if (latest.equals(result.optString("versionName")) && expected.equals(sha256(data))) { good = data; profile = CompileProfile.of(result); }
            } catch (Exception ignored) { }
            final byte[] verified = good;
            activity.runOnUiThread(() -> {
                busy = false;
                if (verified == null) { end("Riprova più tardi"); return; }
                version = latest;
                ready = verified;
                offer();
            });
        }, "nexus-watch-verify").start(), reason -> { busy = false; checkedAt = 0L; end("Riprova più tardi"); });
    }

    void later() { prefs().edit().putLong(LATER, System.currentTimeMillis()).apply(); }

    /** Falso se Android vuole prima il permesso: si apre la sua pagina e, tornando con il sì, l'installazione parte da sola. */
    boolean allowed() {
        if (activity.getPackageManager().canRequestPackageInstalls()) return true;
        try {
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName())));
            permission = true;
            return false;
        // Orologio senza quella pagina: il permesso lo chiede Android stesso, durante l'installazione.
        } catch (Exception missing) { return true; }
    }

    /** Al ritorno da quella pagina: vero una volta sola, se il permesso è arrivato. */
    boolean justAllowed() {
        boolean result = permission && ready != null && activity.getPackageManager().canRequestPackageInstalls();
        permission = false;
        return result;
    }

    void install() {
        byte[] bytes = ready;
        if (bytes == null || installing >= 0) return;
        new Thread(() -> {
            try {
                PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                int id = installer.createSession(params);
                installing = id;
                try (PackageInstaller.Session open = installer.openSession(id)) {
                    try (OutputStream out = open.openWrite("watch.apk", 0, bytes.length)) {
                        out.write(bytes);
                        open.fsync(out);
                    }
                    CompileProfile.write(open, "watch", profile, version, prefs());
                    Intent answer = new Intent(STATUS).setPackage(activity.getPackageName());
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    open.commit(PendingIntent.getBroadcast(activity, id, answer, flags).getIntentSender());
                }
            } catch (Exception error) {
                activity.runOnUiThread(() -> { installing = -1; host.onUpdateStopped("Riprova più tardi"); });
            }
        }, "nexus-watch-update").start();
    }

    /** Esito della sola sessione aperta qui. Se riesce, Android chiude l'app e la riapre chi la usa. */
    private final BroadcastReceiver status = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != installing || installing < 0) return;
            int code = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (code == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = Build.VERSION.SDK_INT >= 33 ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class) : intent.getParcelableExtra(Intent.EXTRA_INTENT);
                try { activity.startActivity(confirm); } catch (Exception refused) { installing = -1; host.onUpdateStopped("Conferma non disponibile"); }
                return;
            }
            installing = -1;
            if (code != PackageInstaller.STATUS_SUCCESS) host.onUpdateStopped(code == PackageInstaller.STATUS_FAILURE_ABORTED ? "" : "Riprova più tardi");
        }
    };

    private static String sha256(byte[] bytes) throws Exception {
        StringBuilder value = new StringBuilder(64);
        for (byte item : MessageDigest.getInstance("SHA-256").digest(bytes)) value.append(String.format(Locale.ROOT, "%02x", item));
        return value.toString();
    }
}
