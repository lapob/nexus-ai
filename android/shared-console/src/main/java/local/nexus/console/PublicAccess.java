package local.nexus.console;

import android.os.SystemClock;

import org.json.JSONObject;

/**
 * L'ingresso pubblico della tua AI: aperto a tutti o chiuso. Telefono, orologio e il tuo PC entrano sempre, da un'altra
 * strada. Si sceglie con un tocco, sempre con la firma della chiave di questo dispositivo.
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
        if (goal != null && !busy() && (goal == measured(snapshot) || SystemClock.elapsedRealtime() - askedAt > PATIENCE_MS)) goal = null;
        return goal != null;
    }

    /** Da che parte sta la luce: dove si è chiesto, altrimenti dove misura il PC. Anche se intanto ha scelto un altro dispositivo. */
    static boolean shown(JSONObject snapshot) { return known(snapshot) && (waiting(snapshot) ? goal : measured(snapshot)); }

    static int visitors(JSONObject snapshot) { return open(snapshot) ? Math.max(0, read(snapshot).optInt("visitors")) : 0; }

    /** Quando si richiude da sola; 0 se resta aperta finché non la si chiude. */
    static long until(JSONObject snapshot) { return open(snapshot) ? Math.max(0L, read(snapshot).optLong("until")) : 0L; }

    /** Quanto resta dell'ultima ora, da 1 a 0; 0 anche quando non c'è una fine. */
    static float remains(JSONObject snapshot) {
        long end = until(snapshot);
        return end <= 0L ? 0f : Math.max(0f, Math.min(1f, (end - System.currentTimeMillis()) / (USUAL_MINUTES * 60_000f)));
    }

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

    /** Chi sta portando un comando al PC, e da quando: un collegamento rimasto a metà non blocca la scelta. */
    private static ConsoleSession carrier;
    private static long carriedAt;
    private static final long CARRY_MS = 25_000L;

    private static boolean busy() { return carrier != null && !carrier.closed() && SystemClock.elapsedRealtime() - carriedAt < CARRY_MS; }

    static void close(ConsoleSession session, Runnable done, Runnable failed) { choose(session, false, done, failed); }

    /** Un tocco dopo l'altro non si perde: mentre un comando viaggia si cambia la meta, e all'arrivo parte solo ciò che manca. */
    static void choose(ConsoleSession session, boolean open, Runnable done, Runnable failed) {
        boolean carried = busy() && carrier == session;
        sent(open);
        if (!carried) carry(session, open, true, done, failed);
    }

    private static void carry(ConsoleSession session, boolean open, boolean again, Runnable done, Runnable failed) {
        carrier = session;
        long mine = carriedAt = SystemClock.elapsedRealtime();
        Runnable undo = () -> {
            if (carrier != session || carriedAt != mine) return;
            // Una strada caduta a metà si riprova una volta: chiedere due volte la stessa cosa non cambia l'esito.
            if (again && goal != null) { carry(session, goal, false, done, failed); return; }
            carrier = null;
            forget();
            failed.run();
        };
        session.requestWithProof("service-plan", "/api/system/service/plan", ConsoleSession.json("action", open ? "public-open" : "public-close", "minutes", open ? USUAL_MINUTES : 0), plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { undo.run(); return; }
            session.requestWithProof("service-execute", "/api/system/service/execute",
                ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true), result -> {
                    if (carrier != session || carriedAt != mine) return;
                    if (goal != null && goal != open) { carry(session, goal, true, done, failed); return; }
                    carrier = null;
                    settled(open);
                    done.run();
                }, true, undo);
        }, true, undo);
    }
}