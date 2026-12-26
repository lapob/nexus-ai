package local.nexus.console;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import java.util.Locale;

/**
 * Aggiornamenti dell'orologio dallo stesso ingresso firmato dei comandi: attraverso il telefono, il tunnel o la rete di
 * casa, senza ADB. Il pacchetto arriva in silenzio e resta su disco; se Android lo permette si installa da solo dopo che
 * Control è stata chiusa ({@link SelfUpdate}), altrimenti si propone qui. Un «no» vale un giorno, ma non ferma lo scaricamento.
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
    private static final long CHECK_MS = 10 * 60_000L, AGAIN_MS = 60_000L, LATER_MS = 24 * 60 * 60_000L, SEARCH_MS = 1_300L;

    private final Activity activity;
    private final ConsoleSession session;
    private final Host host;
    private SelfUpdate.Kept ready;
    private long checkedAt, lookedAt;
    private boolean busy, asked, permission, recalled;
    private boolean installing;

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
        if (installing) return;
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
    private void offer() {
        host.onUpdateNote(ready.version + " pronta");
        // Se si installa da sola appena la si chiude, non c'è nulla da chiedere.
        if (asked || !SelfUpdate.automatic(activity, ready.version) && System.currentTimeMillis() - prefs().getLong(LATER, 0L) >= LATER_MS) host.onUpdateReady(ready.version, asked);
        asked = false;
    }

    /** Aprendo Control e poi al massimo una richiesta ogni dieci minuti; nessuna mentre un pacchetto è in viaggio. */
    void check() {
        if (busy || installing) return;
        if (!recalled) { recall(); return; }
        if (System.currentTimeMillis() - checkedAt < CHECK_MS) { if (ready != null) offer(); return; }
        busy = true;
        session.request("GET", "/api/console/control-update?app=wear&current=" + Uri.encode(BuildConfig.VERSION_NAME), null, true, value -> {
            busy = false;
            checkedAt = System.currentTimeMillis();
            String sha = value.optString("sha256").toLowerCase(Locale.ROOT);
            if (!value.optBoolean("available") || !sha.matches("[a-f0-9]{64}")) { ready = null; end("È la più recente"); }
            else if (ready != null && sha.equals(ready.sha)) offer();
            else fetch(value.optString("latestVersion"), sha, value.optLong("sizeBytes"));
        }, true, () -> { busy = false; checkedAt = System.currentTimeMillis() - CHECK_MS + AGAIN_MS; end("Il PC non risponde"); });
    }

    /** Quello che è già arrivato con Control chiusa. */
    private void recall() {
        recalled = busy = true;
        new Thread(() -> {
            SelfUpdate.Kept kept = SelfUpdate.kept(activity);
            activity.runOnUiThread(() -> { busy = false; ready = kept; check(); });
        }, "nexus-watch-recall").start();
    }

    private void fetch(String latest, String expected, long bytes) {
        busy = true;
        session.download("/api/console/control-update/package?app=wear&version=" + Uri.encode(latest), bytes * 4 / 3, percent -> tell("Scarico " + percent + "%"), result -> new Thread(() -> {
            SelfUpdate.Kept verified = SelfUpdate.verified(result, latest, expected);
            if (verified != null) SelfUpdate.keep(activity, verified);
            activity.runOnUiThread(() -> {
                busy = false;
                if (verified == null) { end("Riprova più tardi"); return; }
                ready = verified;
                offer();
            });
        }, "nexus-watch-verify").start(), reason -> { busy = false; end("Riprova più tardi"); });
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
        SelfUpdate.Kept update = ready;
        if (update == null || installing) return;
        installing = true;
        new Thread(() -> {
            try {
                SelfUpdate.commit(activity, update, new Intent(STATUS).setPackage(activity.getPackageName()), prefs(), "session");
            } catch (Exception error) {
                activity.runOnUiThread(() -> { installing = false; host.onUpdateStopped("Riprova più tardi"); });
            }
        }, "nexus-watch-update").start();
    }

    /** Esito della sola sessione aperta qui. Se riesce, Android chiude l'app e la riapre chi la usa. */
    private final BroadcastReceiver status = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != prefs().getInt("session", -2)) return;
            int code = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (code == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = Build.VERSION.SDK_INT >= 33 ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class) : intent.getParcelableExtra(Intent.EXTRA_INTENT);
                try { activity.startActivity(confirm); } catch (Exception refused) { installing = false; host.onUpdateStopped("Conferma non disponibile"); }
                return;
            }
            installing = false;
            if (code != PackageInstaller.STATUS_SUCCESS) host.onUpdateStopped(code == PackageInstaller.STATUS_FAILURE_ABORTED ? "" : "Riprova più tardi");
        }
    };
}
