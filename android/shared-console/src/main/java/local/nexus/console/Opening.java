package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.File;

/**
 * L'avvio di Control: il nucleo si forma e la sua orbita si chiude con ciò che risponde davvero, la rete, l'accesso, il
 * PC e, se è appena acceso, sensori e desktop di Windows. Si entra solo dopo una risposta vera: mai su dati di prima.
 * La scena resta il tempo di vederla e un PC che si prepara non trattiene mai a lungo.
 */
final class Opening {
    static final int LINKED = 1, PAIRED = 2, ANSWERED = 3, STEPS = 4;
    private static final long SEEN_MS = 1_300L, SEEN_AGAIN_MS = 700L, CLOSE_MS = 380L, LOOK_MS = 700L;
    private static final long YOUNG_S = 240L, PATIENCE_MS = 6_000L, SAME_BOOT_MS = 90_000L;
    /** Oltre questa assenza ciò che si vedeva non è più certo: si verifica di nuovo il collegamento. */
    private static final long STALE_MS = 60_000L;
    private static final String FILE = "fresh-start", BOOT = "boot";
    private final SharedPreferences memory;
    private long seenAt, enterAt, since;
    private boolean shown, windows, ready;

    Opening(Context context) {
        memory = context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
        // Le versioni di prima tenevano qui l'ultimo stato del PC.
        new File(context.getNoBackupFilesDir(), "last-state.json").delete();
    }

    static boolean stale(long awayMs) { return awayMs > STALE_MS; }

    /** La scena d'avvio compare adesso; al rientro resta meno. */
    void begin(boolean again) {
        shown = true;
        ready = false;
        since = 0L;
        seenAt = SystemClock.elapsedRealtime() + (again ? SEEN_AGAIN_MS : SEEN_MS);
    }

    /** Quanto manca perché la scena si sia vista: anche un «no» immediato non deve farla lampeggiare. */
    long left() { return shown ? Math.max(0L, seenAt - SystemClock.elapsedRealtime()) : 0L; }

    /** Il PC ha risposto: millisecondi da aspettare prima delle pagine, 0 per entrare adesso. */
    long hold(JSONObject snapshot) {
        if (settling(snapshot)) { shown = true; return LOOK_MS; }
        long now = SystemClock.elapsedRealtime();
        if (shown) {
            ready = true;
            enterAt = now + Math.max(CLOSE_MS, left());
            shown = false;
        }
        // Una seconda risposta, arrivata mentre l'orbita si chiude, non anticipa l'ingresso.
        return Math.max(0L, enterAt - now);
    }

    /** Un PC acceso da poco si aspetta una volta per accensione. */
    private boolean settling(JSONObject snapshot) {
        long up = snapshot.optLong("uptimeSeconds", Long.MAX_VALUE), boot = System.currentTimeMillis() - up * 1000L;
        if (up > YOUNG_S || Math.abs(boot - memory.getLong(BOOT, 0L)) < SAME_BOOT_MS) return false;
        if (since == 0L) since = SystemClock.elapsedRealtime();
        if ((Formats.waiting(snapshot) || !windows) && SystemClock.elapsedRealtime() - since < PATIENCE_MS) return true;
        memory.edit().putLong(BOOT, boot).apply();
        since = 0L;
        windows = false;
        return false;
    }

    /** Risponde tutto: resta solo da vedere l'orbita che si chiude. */
    boolean ready() { return ready; }

    /** Il desktop di Windows è pronto a ricevere comandi. */
    void desktop(JSONObject presence) { windows |= presence.optBoolean("available"); }

    int done() { return ready ? STEPS : ANSWERED; }
}
