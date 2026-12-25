package local.nexus.console;

import android.os.SystemClock;

import org.json.JSONObject;

/**
 * Stato d'insieme di «Tutto insieme» (motore AI, ricerca web locale, immagini) e cronometro dei comandi
 * Accendi tutto / Spegni tutto: si sa sempre cosa è acceso, cosa sta cambiando e in quanti secondi è finito.
 * Il PC non c'entra: ha il suo comando e il suo conto alla rovescia (vedi {@link PcPower}).
 */
final class AllPower {
    static final int UNKNOWN = 0, ALL_ON = 1, ALL_OFF = 2, MIXED = 3;
    /** Oltre questo tempo il cambio non si aspetta più: si mostrano le singole parti. */
    private static final long TIMEOUT_MS = 150_000L;
    /** Per quanto resta visibile «Tutto spento in 9 s» dopo la fine. */
    private static final long RESULT_MS = 90_000L;

    private static int target = UNKNOWN;
    private static long startedAt;
    private static int doneTarget = UNKNOWN;
    private static long doneAt;
    private static long doneMs;

    private AllPower() { }

    /** Stato di una parte, già in parole: on, off, starting, busy, fallback, none (non presente), unknown. */
    static String research(JSONObject snapshot) {
        JSONObject value = service(snapshot) == null ? null : service(snapshot).optJSONObject("research");
        if (value == null) return "unknown";
        if ("available".equals(value.optString("state"))) return "on";
        return "reference-only".equals(value.optString("mode")) ? "fallback" : "off";
    }

    static String images(JSONObject snapshot) {
        JSONObject service = service(snapshot);
        if (service == null || !service.has("images")) return "unknown";
        JSONObject value = service.optJSONObject("images");
        if (value == null || !value.optBoolean("configured", true)) return "none";
        String state = value.optString("state", "off");
        return "on".equals(state) || "busy".equals(state) || "starting".equals(state) ? state : "off";
    }

    static long imagesStopAt(JSONObject snapshot) {
        JSONObject service = service(snapshot);
        JSONObject value = service == null ? null : service.optJSONObject("images");
        return value == null ? 0L : value.optLong("stopsAt");
    }

    /** Tutto acceso = AI pronta, ricerca dal vivo e immagini non spente (il generatore si sveglia alla prima richiesta). */
    static int overall(int ai, String research, String images) {
        // Server senza stato della ricerca (versione precedente): conta come spenta, non blocca i comandi.
        if (ai == AiPower.UNKNOWN) return UNKNOWN;
        boolean imagesOff = "off".equals(images) || "none".equals(images) || "unknown".equals(images);
        if (ai == AiPower.READY && "on".equals(research)) return "off".equals(images) ? MIXED : ALL_ON;
        if (ai == AiPower.PAUSED && !"on".equals(research) && imagesOff) return ALL_OFF;
        return MIXED;
    }

    static synchronized void begin(int wanted) {
        target = wanted;
        startedAt = SystemClock.elapsedRealtime();
        doneTarget = UNKNOWN;
        if (wanted == ALL_ON) PowerPace.beginAll(); else PowerPace.clearAll();
    }

    /** Comando non partito (rete, conferma annullata): il cronometro si ferma senza risultato. */
    static synchronized void cancel() { target = UNKNOWN; PowerPace.clearAll(); }

    /** A ogni lettura: se lo stato voluto è raggiunto, il cronometro si ferma e resta il tempo impiegato. */
    static synchronized void observe(int overall) {
        if (target == UNKNOWN) return;
        long now = SystemClock.elapsedRealtime();
        if (overall == target) {
            doneTarget = target;
            doneMs = now - startedAt;
            doneAt = now;
            target = UNKNOWN;
        } else if (now - startedAt > TIMEOUT_MS) {
            target = UNKNOWN;
        }
    }

    static synchronized boolean inProgress() { return target != UNKNOWN; }

    static synchronized int target() { return target; }

    static synchronized long elapsedMs() { return target == UNKNOWN ? 0L : SystemClock.elapsedRealtime() - startedAt; }

    /** Risultato recente («spento in 9 s»): ALL_ON, ALL_OFF o UNKNOWN se non c'è o è vecchio. */
    static synchronized int recentResult() {
        return doneTarget != UNKNOWN && SystemClock.elapsedRealtime() - doneAt < RESULT_MS ? doneTarget : UNKNOWN;
    }

    static synchronized long resultMs() { return doneMs; }

    private static JSONObject service(JSONObject snapshot) {
        return snapshot == null ? null : snapshot.optJSONObject("nexusService");
    }
}
