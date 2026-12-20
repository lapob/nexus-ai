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
    private static int lastRaw = UNKNOWN;

    private AiPower() { }

    /** Stato dalla telemetria live: aiReady/aiPaused del servizio e fase del runtime. */
    static int state(JSONObject snapshot) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        if (service == null || !(service.opt("aiReady") instanceof Boolean)) return effective(UNKNOWN);
        int raw;
        if (service.optBoolean("aiPaused")) raw = PAUSED;
        else if (service.optBoolean("aiReady")) raw = READY;
        else {
            JSONObject runtime = snapshot.optJSONObject("runtime");
            raw = runtime != null && "warming".equals(runtime.optString("phase")) ? STARTING : DOWN;
        }
        return effective(raw);
    }

    /** Un comando appena inviato tiene spenti i pulsanti finché lo stato non cambia davvero. */
    static synchronized void markPending() {
        if (lastRaw == UNKNOWN) return;
        pendingFrom = lastRaw;
        pendingUntil = SystemClock.elapsedRealtime() + PENDING_MS;
    }

    private static synchronized int effective(int raw) {
        lastRaw = raw;
        if (pendingFrom < 0) return raw;
        if (raw != pendingFrom || SystemClock.elapsedRealtime() > pendingUntil) { pendingFrom = -1; return raw; }
        return BUSY;
    }

    static boolean canStart(int state) { return state == PAUSED; }
    static boolean canStop(int state) { return state == READY || state == STARTING || state == DOWN; }
    static boolean canRestart(int state) { return state == READY || state == DOWN; }

    /** Valore di `pausedUntil` per il motore spento all'accensione del PC (nessuna riaccensione a tempo). */
    static final long PAUSED_AT_BOOT = -1L;

    /**
     * Come {@link #hint(int, long)}; con `quickStart` il server ha già verificato il runtime mentre era spento
     * (Control aperto): l'accensione richiede pochi secondi e lo si dice.
     */
    static String hint(int state, long pausedUntil, boolean quickStart) {
        String text = hint(state, pausedUntil);
        return state == PAUSED && quickStart ? text + " Accensione rapida pronta: pochi secondi." : text;
    }

    /** Come {@link #hint(int)}, con l'ora di riaccensione di una pausa a tempo. */
    static String hint(int state, long pausedUntil) {
        if (state == PAUSED && pausedUntil == PAUSED_AT_BOOT) {
            return "Spento all'accensione del PC, così RAM e GPU restano libere. Accendilo quando ti serve.";
        }
        if (state == PAUSED && pausedUntil > System.currentTimeMillis()) {
            return "Spento fino alle " + android.text.format.DateFormat.format("HH:mm", pausedUntil)
                + ", poi si riaccende da solo. Control resta collegato al PC.";
        }
        return hint(state);
    }

    static String hint(int state) {
        switch (state) {
            case READY: return "Acceso. Spegnerlo libera la GPU senza scollegare Control dal PC.";
            case STARTING: return "In accensione: controlli di sicurezza e caricamento del modello. Il riavvio torna attivo quando è pronto.";
            case PAUSED: return "Spento: la chat è ferma e la memoria video è libera. Control resta collegato al PC.";
            case DOWN: return "Non pronto: il motore non risponde o non ha superato i controlli. Puoi riavviarlo o spegnerlo.";
            case BUSY: return "Comando inviato: i pulsanti tornano attivi appena il motore cambia stato.";
            default: return "Verifico lo stato del motore…";
        }
    }
}
