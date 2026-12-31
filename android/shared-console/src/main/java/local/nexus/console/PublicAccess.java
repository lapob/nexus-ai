package local.nexus.console;

import android.os.SystemClock;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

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

    /** La schermata che si sta guardando: i comandi tuoi o quelli degli altri. Guardare non apre niente. */
    static boolean viewing;

    private PublicAccess() { }

    /** Aperta e pronta a rispondere: con il motore spento non c'è niente da aprire. */
    static boolean live(JSONObject snapshot, int engine) { return shown(snapshot) && !moving(snapshot) && engine == AiPower.READY; }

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

    /** Le parti appena scelte aprendo, e ciò che si è toccato mentre l'apertura viaggiava. */
    private static String[] chosen = {};
    private static final Map<String, Boolean> later = new HashMap<>();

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

    static void close(ConsoleSession session, Runnable done, Runnable failed) { choose(session, false, new String[0], done, failed); }

    /** Un tocco dopo l'altro non si perde: mentre un comando viaggia si cambia la meta, e all'arrivo parte solo ciò che manca. */
    static void choose(ConsoleSession session, boolean open, String[] parts, Runnable done, Runnable failed) {
        boolean carried = busy() && carrier == session;
        sent(open);
        later.clear();
        if (open) {
            chosen = parts;
            // Accendere viene subito dopo: le luci spente cominciano a riempirsi già da questo tocco.
            PowerPace.promise(PowerPace.AI);
            for (String part : parts) PowerPace.promise(SEARCH.equals(part) ? PowerPace.RESEARCH : PowerPace.IMAGES);
            for (String part : ALL) { wanted.put(part, java.util.Arrays.asList(parts).contains(part)); askedParts.put(part, askedAt); }
        }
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
            later.clear();
            wanted.clear();
            PowerPace.unpromise();
            failed.run();
        };
        JSONObject body = open ? ConsoleSession.json("action", "public-open", "minutes", USUAL_MINUTES, "parts", new org.json.JSONArray(java.util.Arrays.asList(chosen))) : ConsoleSession.json("action", "public-close");
        session.requestWithProof("service-plan", "/api/system/service/plan", body, plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { undo.run(); return; }
            session.requestWithProof("service-execute", "/api/system/service/execute",
                ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true), result -> {
                    if (carrier != session || carriedAt != mine) return;
                    if (goal != null && goal != open) { carry(session, goal, true, done, failed); return; }
                    carrier = null;
                    settled(open);
                    Map<String, Boolean> touched = new HashMap<>(later);
                    later.clear();
                    if (open) for (Map.Entry<String, Boolean> part : touched.entrySet()) share(session, part.getKey(), part.getValue(), done, failed);
                    done.run();
                }, true, undo);
        }, true, undo);
    }

    // #region Che cosa possono usare gli altri

    static final String SEARCH = "search", IMAGES = "images";
    static final String[] ALL = { SEARCH, IMAGES };
    private static final Map<String, Boolean> wanted = new HashMap<>();
    private static final Map<String, Long> askedParts = new HashMap<>(), carriedParts = new HashMap<>();

    /** Ciò che si è chiesto, altrimenti ciò che dice il PC. */
    static boolean shares(JSONObject snapshot, String part) {
        JSONObject parts = known(snapshot) ? read(snapshot).optJSONObject("parts") : null;
        boolean measured = parts == null || parts.optBoolean(part, true);
        Boolean goal = wanted.get(part);
        if (goal != null && !busy() && !carried(part) && (goal == measured || SystemClock.elapsedRealtime() - askedParts.get(part) > PATIENCE_MS)) { wanted.remove(part); goal = null; }
        return goal != null ? goal : measured;
    }

    /** L'AI vista dagli altri: accesa solo se possono usarla davvero, adesso. */
    static int lamp(JSONObject snapshot, int engine) {
        boolean rising = engine == AiPower.STARTING || engine == AiPower.BUSY || AllPower.inProgress() && AllPower.target() == AllPower.ALL_ON;
        return moving(snapshot) || shown(snapshot) && rising ? PartPower.MOVING : live(snapshot, engine) ? PartPower.ON : PartPower.OFF;
    }

    /** Una parte vista dagli altri: vive solo insieme alla loro AI. */
    static int lamp(JSONObject snapshot, String part, int measured, int engine) {
        int whole = lamp(snapshot, engine);
        return whole == PartPower.OFF || !shares(snapshot, part) ? PartPower.OFF : whole == PartPower.MOVING ? PartPower.MOVING : measured;
    }

    /** Inizio e durata prevista di ciò che gli altri vedono cambiare: finché si apre o l'AI si accende tutto arriva insieme, poi ogni parte ha il suo passo. */
    static long[] pace(JSONObject snapshot, int part, int engine) {
        if (lamp(snapshot, engine) != PartPower.MOVING) return new long[] { PowerPace.started(part), PowerPace.expected(part) };
        if (shown(snapshot) && engine != AiPower.READY) return new long[] { PowerPace.started(PowerPace.AI), PowerPace.expected(PowerPace.AI) };
        return new long[] { askedAt, PartPower.SEEN_MS };
    }

    private static boolean carried(String part) {
        Long since = carriedParts.get(part);
        return since != null && SystemClock.elapsedRealtime() - since < CARRY_MS;
    }

    /** Un tocco dopo l'altro vale l'ultimo: all'arrivo del primo parte solo ciò che manca. */
    static void share(ConsoleSession session, String part, boolean on, Runnable done, Runnable failed) {
        wanted.put(part, on);
        askedParts.put(part, SystemClock.elapsedRealtime());
        // L'apertura sta ancora viaggiando con la sua scelta: questa parte la segue.
        if (busy() && Boolean.TRUE.equals(goal)) { later.put(part, on); return; }
        if (!carried(part)) carryPart(session, part, on, true, done, failed);
    }

    private static void carryPart(ConsoleSession session, String part, boolean on, boolean again, Runnable done, Runnable failed) {
        long mine = SystemClock.elapsedRealtime();
        carriedParts.put(part, mine);
        Runnable undo = () -> {
            if (!Long.valueOf(mine).equals(carriedParts.get(part))) return;
            Boolean goal = wanted.get(part);
            if (again && goal != null) { carryPart(session, part, goal, false, done, failed); return; }
            carriedParts.remove(part);
            wanted.remove(part);
            failed.run();
        };
        session.requestWithProof("service-plan", "/api/system/service/plan", ConsoleSession.json("action", (on ? "share-" : "keep-") + part), plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { undo.run(); return; }
            session.requestWithProof("service-execute", "/api/system/service/execute",
                ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true), result -> {
                    if (!Long.valueOf(mine).equals(carriedParts.get(part))) return;
                    Boolean goal = wanted.get(part);
                    if (goal != null && goal != on) { carryPart(session, part, goal, true, done, failed); return; }
                    carriedParts.remove(part);
                    askedParts.put(part, SystemClock.elapsedRealtime());
                    done.run();
                }, true, undo);
        }, true, undo);
    }

    // #endregion
}
