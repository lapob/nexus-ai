package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Ultimo comando di alimentazione del PC partito da Control (spegni o riavvia), con l'istante in cui il PC
 * si ferma. Serve a distinguere «PC spento da te» da «PC irraggiungibile» e a contare il tempo trascorso.
 * Resta valido 30 minuti per lo spegnimento e 10 per il riavvio; poi il varco torna al messaggio generico.
 */
final class PcPower {
    private static final String PREFS = "nexus-pc-power";
    private static final long SHUTDOWN_WINDOW_MS = 30 * 60_000L;
    private static final long RESTART_WINDOW_MS = 10 * 60_000L;

    private PcPower() { }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Comando confermato dal server: il PC si ferma tra `delaySeconds`. */
    static void record(Context context, boolean shutdown, int delaySeconds) {
        prefs(context).edit().putBoolean("shutdown", shutdown)
            .putLong("downAt", System.currentTimeMillis() + Math.max(0, delaySeconds) * 1000L).apply();
    }

    /** Annullato in tempo o PC tornato online: si dimentica. */
    static void clear(Context context) {
        prefs(context).edit().clear().apply();
    }

    /** Istante (wall clock) in cui il PC si ferma; 0 se nessun comando recente. */
    static long downAt(Context context) {
        SharedPreferences prefs = prefs(context);
        long downAt = prefs.getLong("downAt", 0L);
        if (downAt <= 0L) return 0L;
        long window = prefs.getBoolean("shutdown", true) ? SHUTDOWN_WINDOW_MS : RESTART_WINDOW_MS;
        return System.currentTimeMillis() - downAt > window ? 0L : downAt;
    }

    static boolean recent(Context context) { return downAt(context) > 0L; }

    static boolean shutdown(Context context) { return prefs(context).getBoolean("shutdown", true); }

    /** «2 min 05 s», «48 s»: tempo trascorso o mancante, sempre in italiano. */
    static String span(long millis) {
        long seconds = Math.max(0L, millis / 1000L);
        if (seconds < 60) return seconds + " s";
        if (seconds < 3600) return String.format(java.util.Locale.ITALIAN, "%d min %02d s", seconds / 60, seconds % 60);
        return String.format(java.util.Locale.ITALIAN, "%d h %02d min", seconds / 3600, (seconds % 3600) / 60);
    }
}
