package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

/**
 * L'accensione in corso, da qualunque dispositivo sia partita. Resta scritta: chiudere e riaprire Control, o un processo
 * fermato da Android, ritrova lo stesso caricamento allo stesso punto. Scade da sola.
 */
final class WakeMemory {
    /** Oltre questo tempo il PC non ha risposto; l'avvio tipico chiude l'anello prima. */
    static final long WINDOW_MS = 180_000L, EXPECTED_MS = 90_000L;
    private static final String AT = "at";

    private WakeMemory() { }

    private static SharedPreferences memory(Context context) { return context.getSharedPreferences("nexus-waking", Context.MODE_PRIVATE); }

    /** Da quando (elapsedRealtime), 0 se non c'è un'accensione in corso. */
    static long since(Context context) {
        long at = memory(context).getLong(AT, 0L), age = System.currentTimeMillis() - at;
        return at <= 0L || age < 0L || age >= WINDOW_MS ? 0L : Math.max(1L, SystemClock.elapsedRealtime() - age);
    }

    static void begin(Context context, long since) {
        memory(context).edit().putLong(AT, System.currentTimeMillis() - (SystemClock.elapsedRealtime() - since)).apply();
    }

    static void clear(Context context) { if (memory(context).contains(AT)) memory(context).edit().clear().apply(); }
}