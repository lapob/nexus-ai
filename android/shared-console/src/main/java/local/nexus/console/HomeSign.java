package local.nexus.console;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/**
 * Il PC dà segno di sé nella rete di casa. Sotto sforzo il server può rispondere tardi, ma la macchina accetta subito la
 * connessione: finché lo fa non è spenta, e non si propone di accenderla. Una sola domanda leggera, con l'attesa davanti.
 */
final class HomeSign {
    private static final int WAIT_MS = 900;
    private static final long AGAIN_MS = 1_000L, FRESH_MS = 40_000L;
    private static boolean asking, up;
    private static long askedAt, heardAt;

    private HomeSign() { }

    /** Chiede in sottofondo; {@code onChange} avvisa (thread principale) alla prima risposta e quando cambia. */
    static synchronized void feel(Context context, Runnable onChange) {
        long now = SystemClock.elapsedRealtime();
        if (asking || askedAt > 0L && now - askedAt < AGAIN_MS) return;
        asking = true;
        askedAt = now;
        boolean before = up(), first = heardAt == 0L;
        new Thread(() -> {
            boolean found = HomeLink.stirs(context, WAIT_MS);
            synchronized (HomeSign.class) { asking = false; up = found; heardAt = SystemClock.elapsedRealtime(); }
            if (first || found != before) new Handler(Looper.getMainLooper()).post(onChange);
        }, "nexus-home-sign").start();
    }

    /** Acceso secondo l'ultima risposta, se è recente. */
    static synchronized boolean up() { return up && SystemClock.elapsedRealtime() - heardAt < FRESH_MS; }

    static synchronized boolean asking() { return asking; }

    /** Si è chiesto ma nessuna risposta è mai arrivata: non si dice ancora né acceso né spento. */
    static synchronized boolean unsure() { return asking && heardAt == 0L; }
}
