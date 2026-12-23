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
        long now = System.currentTimeMillis();
        prefs(context).edit().putBoolean("shutdown", shutdown).putLong("recordedAt", now)
            .putLong("downAt", now + Math.max(0, delaySeconds) * 1000L).apply();
    }

    /**
     * Conto alla rovescia annullato altrove (da chi è al PC o da un altro telefono): il server non lo dichiara più
     * mentre qui mancano ancora secondi. I primi 2 s dopo la conferma si ignorano: una telemetria partita prima
     * del comando (cache di 1 s, lettura lenta) non deve cancellarlo per errore.
     */
    static boolean cancelledElsewhere(Context context, org.json.JSONObject snapshot) {
        if (snapshot == null || !snapshot.has("power") || pending(snapshot) != null) return false;
        long now = System.currentTimeMillis();
        return downAt(context) - now > 1_500L && now - prefs(context).getLong("recordedAt", 0L) > 2_000L;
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

    /** Telemetria: l'AI sta rispondendo (o disegnando) proprio ora. */
    static boolean aiBusy(org.json.JSONObject snapshot) {
        org.json.JSONObject power = snapshot == null ? null : snapshot.optJSONObject("power");
        return power != null && power.optBoolean("aiBusy", false);
    }

    /** Spegnimento in corso dichiarato dal server: { action, mode: countdown|idle, until } oppure null. */
    static org.json.JSONObject pending(org.json.JSONObject snapshot) {
        org.json.JSONObject power = snapshot == null ? null : snapshot.optJSONObject("power");
        return power == null ? null : power.optJSONObject("pending");
    }

    /** Millisecondi che mancano alla scadenza del server, misurati sul suo orologio (niente scarto tra telefono e PC). */
    static long serverLeft(org.json.JSONObject snapshot, org.json.JSONObject pending) {
        long serverNow = snapshot == null ? 0L : snapshot.optLong("updatedAt", 0L);
        long until = pending == null ? 0L : pending.optLong("until", 0L);
        return serverNow > 0L && until > 0L ? Math.max(0L, until - serverNow) : 0L;
    }

    /**
     * Il conto alla rovescia può partire senza che questo telefono lo veda (dopo l'attesa dell'AI):
     * dalla telemetria si registra lo stesso, così il varco dice «PC spento da Control» e non «irraggiungibile».
     */
    static void sync(Context context, org.json.JSONObject snapshot) {
        org.json.JSONObject pending = pending(snapshot);
        // Il server non dichiara più nulla ma qui il conto corre ancora: annullato altrove (dal PC o da un altro telefono).
        if (cancelledElsewhere(context, snapshot)) { clear(context); return; }
        if (pending == null || !"countdown".equals(pending.optString("mode")) || recent(context)) return;
        long left = serverLeft(snapshot, pending);
        if (left <= 0L) return;
        prefs(context).edit().putBoolean("shutdown", !"restart".equals(pending.optString("action")))
            .putLong("recordedAt", System.currentTimeMillis()).putLong("downAt", System.currentTimeMillis() + left).apply();
    }

    /** «2 min 05 s», «48 s»: tempo trascorso o mancante, sempre in italiano. */
    static String span(long millis) {
        long seconds = Math.max(0L, millis / 1000L);
        if (seconds < 60) return seconds + " s";
        if (seconds < 3600 && seconds % 60 == 0) return seconds / 60 + " min";
        if (seconds < 3600) return String.format(java.util.Locale.ITALIAN, "%d min %02d s", seconds / 60, seconds % 60);
        return String.format(java.util.Locale.ITALIAN, "%d h %02d min", seconds / 3600, (seconds % 3600) / 60);
    }
}
