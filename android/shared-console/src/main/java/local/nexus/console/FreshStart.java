package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import org.json.JSONObject;

/**
 * PC appena acceso: prima di mostrare le pagine l'orbita del nucleo si chiude con ciò che risponde davvero, il
 * collegamento, i sensori e il desktop di Windows. Succede una volta per accensione e non trattiene mai a lungo: chi non
 * ha ancora sbloccato il PC entra comunque.
 */
final class FreshStart {
    static final int STEPS = 4;
    static final long LOOK_MS = 700L, DONE_MS = 520L;
    private static final long YOUNG_S = 240L, PATIENCE_MS = 6_000L, SAME_BOOT_MS = 90_000L;
    private static final String FILE = "fresh-start", BOOT = "boot";

    private final SharedPreferences memory;
    private long since;
    private boolean sensors, windows, over;

    FreshStart(Context context) { memory = context.getSharedPreferences(FILE, Context.MODE_PRIVATE); }

    /** Vero se le pagine possono ancora aspettare; quando tutto risponde lo resta per un attimo, il tempo di vederlo. */
    boolean holds(JSONObject snapshot) {
        long up = snapshot.optLong("uptimeSeconds", Long.MAX_VALUE), boot = System.currentTimeMillis() - up * 1000L;
        if (since == 0L) {
            if (up > YOUNG_S || Math.abs(boot - memory.getLong(BOOT, 0L)) < SAME_BOOT_MS) return false;
            since = SystemClock.elapsedRealtime();
        }
        sensors = !Formats.waiting(snapshot);
        boolean done = over || SystemClock.elapsedRealtime() - since > PATIENCE_MS;
        if (done) { memory.edit().putLong(BOOT, boot).apply(); since = 0L; over = windows = false; return false; }
        over = sensors && windows;
        return true;
    }

    /** Il desktop di Windows è pronto a ricevere comandi. */
    void desktop(JSONObject presence) { windows |= presence.optBoolean("available"); }

    boolean needsDesktop() { return !windows; }

    /** Tratti chiusi: collegamento e lettura ci sono già. */
    int done() { return 2 + (sensors ? 1 : 0) + (windows ? 1 : 0); }

    String words() { return over ? "Tutto pronto" : !sensors ? "Accendo i sensori" : "Aspetto Windows"; }

    long nextMs() { return over ? DONE_MS : LOOK_MS; }
}