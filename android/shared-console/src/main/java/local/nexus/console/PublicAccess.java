package local.nexus.console;

import android.os.SystemClock;

import org.json.JSONObject;

/**
 * L'ingresso pubblico della tua AI: aperto a tutti o chiuso. Telefono, orologio e il tuo PC entrano sempre, da un'altra
 * strada. Aprire passa da una domanda; chiudere vale subito.
 */
final class PublicAccess {
    private static final long PATIENCE_MS = 12_000L;
    /** Se non si dice altro, si richiude dopo un'ora. */
    static final int USUAL_MINUTES = 60;
    private static Boolean goal;
    /** Il PC ha già detto com'è finita: vale finché non lo ripete anche la misura, che arriva dopo. */
    private static boolean told;
    private static long askedAt;

    private PublicAccess() { }

    private static JSONObject read(JSONObject snapshot) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        return service == null ? null : service.optJSONObject("public");
    }

    /** Un server più vecchio non ha questo interruttore: allora non si mostra. */
    static boolean known(JSONObject snapshot) { return read(snapshot) != null; }

    static boolean open(JSONObject snapshot) { return known(snapshot) && (told && waiting(snapshot) ? goal : measured(snapshot)); }

    private static boolean measured(JSONObject snapshot) { return known(snapshot) && read(snapshot).optBoolean("open"); }

    private static boolean waiting(JSONObject snapshot) {
        if (goal != null && (goal == measured(snapshot) || SystemClock.elapsedRealtime() - askedAt > PATIENCE_MS)) goal = null;
        return goal != null;
    }

    static int visitors(JSONObject snapshot) { return open(snapshot) ? Math.max(0, read(snapshot).optInt("visitors")) : 0; }

    /** Quando si richiude da sola; 0 se resta aperta finché non la si chiude. */
    static long until(JSONObject snapshot) { return open(snapshot) ? Math.max(0L, read(snapshot).optLong("until")) : 0L; }

    /** Comando partito e non ancora misurato. */
    static boolean moving(JSONObject snapshot) { return waiting(snapshot) && !told; }

    static String spoken(JSONObject snapshot) {
        int visitors = visitors(snapshot);
        long until = until(snapshot);
        return !open(snapshot) ? "Solo tu" : visitors == 0 ? until > 0L ? "Fino alle " + Formats.clock(until) : "Aperta a tutti" : visitors == 1 ? "1 persona" : visitors + " persone";
    }

    static void sent(boolean open) { goal = open; told = false; askedAt = SystemClock.elapsedRealtime(); }

    /** Il PC ha risposto di sì. */
    static void settled(boolean open) { sent(open); told = true; }

    static void forget() { goal = null; }

    /** «Spegni tutto» chiude anche agli altri: la luce si muove con le altre. */
    static void withAll(JSONObject snapshot) { if (open(snapshot)) sent(false); }

    /** Chiudere toglie solo agli altri: niente domanda, sempre con la firma della chiave di questo dispositivo. */
    static void close(ConsoleSession session, Runnable done, Runnable failed) {
        sent(false);
        Runnable undo = () -> { forget(); failed.run(); };
        session.requestWithProof("service-plan", "/api/system/service/plan", ConsoleSession.json("action", "public-close"), plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { undo.run(); return; }
            session.requestWithProof("service-execute", "/api/system/service/execute",
                ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true), result -> { settled(false); done.run(); }, true, undo);
        }, true, undo);
    }
}