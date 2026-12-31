package local.nexus.console;

import android.os.SystemClock;

import org.json.JSONObject;

/**
 * Stato del motore AI per i comandi di Control: ogni pulsante è attivo solo quando ha senso.
 * Acceso → Spegni e Riavvia; spento → Accendi; in accensione → solo Spegni; bloccato → Spegni e Riavvia.
 * Dopo un comando tutti i pulsanti restano spenti finché la telemetria non riporta il nuovo stato.
 */
final class AiPower {
    static final int UNKNOWN = 0, READY = 1, STARTING = 2, PAUSED = 3, DOWN = 4, BUSY = 5;
    /** Margine massimo di attesa del cambio di stato: poi i comandi tornano disponibili. */
    private static final long PENDING_MS = 45_000L;
    private static int pendingFrom = -1;
    private static long pendingUntil;
    /** L'attesa è dedotta (fine di una pausa a tempo), non chiesta da qui: se l'AI risulta ancora spenta, si torna a dirlo. */
    private static boolean pendingGuessed;
    private static int lastRaw = UNKNOWN;

    private AiPower() { }

    /** Stato dalla telemetria live: aiReady/aiPaused del servizio e fase del runtime. */
    static int state(JSONObject snapshot) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        if (service == null || !(service.opt("aiReady") instanceof Boolean)) return effective(UNKNOWN);
        int raw;
        if (service.optBoolean("aiPaused")) raw = PAUSED;
        // Il motore risponde ma il modello sta ancora entrando nella memoria video: non è ancora pronto a rispondere.
        else if (service.optBoolean("aiReady")) raw = service.optBoolean("aiLoading") ? STARTING : READY;
        else {
            JSONObject runtime = snapshot.optJSONObject("runtime");
            raw = runtime != null && "warming".equals(runtime.optString("phase")) ? STARTING : DOWN;
        }
        return effective(raw);
    }

    /** Un comando appena inviato tiene spenti i pulsanti finché lo stato non cambia davvero. */
    static synchronized void markPending() { markPending(UNKNOWN); }

    /** `wanted`: dove porta il comando. Se il motore è già lì non cambierà nulla, e non c'è niente da aspettare. */
    static synchronized void markPending(int wanted) {
        if (lastRaw == UNKNOWN || lastRaw == wanted) return;
        pendingFrom = lastRaw;
        pendingGuessed = false;
        pendingUntil = SystemClock.elapsedRealtime() + PENDING_MS;
    }

    /** Il comando non è arrivato al PC: si torna subito allo stato misurato, senza aspettare. */
    static synchronized void forget() { pendingFrom = -1; }

    private static synchronized int effective(int raw) {
        // Fine di una pausa a tempo: il motore riparte senza un comando da qui, ma il passaggio è lo stesso.
        if (pendingFrom < 0 && lastRaw == PAUSED && raw == DOWN) { markPending(); pendingGuessed = true; }
        lastRaw = raw;
        if (pendingFrom < 0) return raw;
        if (SystemClock.elapsedRealtime() > pendingUntil) { pendingFrom = -1; return raw; }
        // Tra «spento» e «in accensione» il motore per qualche secondo non risponde: è attesa, non un guasto.
        if (raw == DOWN) return pendingFrom == PAUSED ? STARTING : BUSY;
        if (raw == pendingFrom && !pendingGuessed) return BUSY;
        pendingFrom = -1;
        return raw;
    }

    static boolean canStart(int state) { return state == PAUSED; }
    static boolean canStop(int state) { return state == READY || state == STARTING || state == DOWN; }
    static boolean canRestart(int state) { return state == READY || state == DOWN; }

    /** Stato in poche parole, per la riga del motore; `pausedUntil` è l'ora di fine di una pausa a tempo. */
    static String hint(int state, long pausedUntil) {
        switch (state) {
            case READY: return "Acceso: la chat è pronta";
            case STARTING: return "In accensione, pochi secondi";
            case PAUSED: return pausedUntil > System.currentTimeMillis()
                ? "Spento fino alle " + Formats.clock(pausedUntil) + ", poi si riaccende" : "Spento: la chat è ferma";
            case DOWN: return "Non risponde: riavvialo o spegnilo";
            case BUSY: return "Comando inviato…";
            default: return "Verifico lo stato…";
        }
    }
}
