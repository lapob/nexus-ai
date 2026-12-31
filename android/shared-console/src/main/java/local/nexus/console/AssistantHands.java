package local.nexus.console;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.UUID;

/**
 * L’assistente esegue: ogni ordine capito dal PC parte da qui con la firma del dispositivo, sulle stesse strade e con le stesse
 * regole dei pulsanti di Control. App, audio e accensioni partono subito; un lavoro sui file si approva e si sblocca;
 * spegnere e riavviare tornano sempre alla domanda di Control.
 */
final class AssistantHands {
    interface Body {
        void confirmThen(Runnable action, Runnable refused);
        /** Domande che restano di Control: spegnere o riavviare il PC, spegnere l'AI. */
        void handOver(String action);
        /** La strada per un posto, nelle mappe di questo dispositivo; false se non ne ha. */
        boolean toMaps(String place);
        /** La torcia di questo dispositivo; false se non ne ha una. */
        boolean torch(boolean on);
        /** Un lavoro sui file da approvare: che cosa farà. */
        void approve(String title, Runnable yes);
        /** Una delle cose da fare è fatta. */
        void onStep(int index);
        /** Finito: `trouble` vuoto se è andato tutto bene. */
        void onDone(String result, String trouble);
        void onWaking();
        /** Sveglie e timer li tiene l'orologio di questo dispositivo; false se non ne ha uno. */
        boolean toClock(android.content.Intent request);
    }

    private final ConsoleSession session;
    private final Body body;
    private int turn;

    AssistantHands(ConsoleSession session, Body body) {
        this.session = session;
        this.body = body;
    }

    void stop() { turn++; }

    /** Accendere e chiudere agli altri partono subito; spegnere, riavviare e aprire a tutti passano dalla conferma. */
    static boolean asks(String action) { return !action.endsWith("-start") && !"public-close".equals(action); }

    void run(JSONArray commands) {
        int mine = ++turn;
        for (int index = 0; index < commands.length(); index++) {
            JSONObject command = commands.optJSONObject(index);
            String kind = command == null ? "" : command.optString("do"), action = command == null ? "" : command.optString("action");
            // Queste domande le fa Control, con la sua conferma: qui non si esegue nulla.
            if ("public-open".equals(action)) { body.handOver(action + ":" + command.optInt("minutes", PublicAccess.USUAL_MINUTES)); return; }
            if ("power".equals(kind) || "service".equals(kind) && asks(action)) { int minutes = command.optInt("minutes"); body.handOver(minutes > 0 ? action + ":" + minutes : action); return; }
        }
        next(mine, commands, 0);
    }

    private void next(int mine, JSONArray commands, int at) {
        if (mine != turn) return;
        if (at >= commands.length()) { body.onDone("", ""); return; }
        JSONObject command = commands.optJSONObject(at);
        Runnable then = () -> { if (mine == turn) { body.onStep(at); next(mine, commands, at + 1); } };
        switch (command.optString("do")) {
            case "open": case "close": window(mine, command, then); break;
            case "media": sound(mine, command, then); break;
            case "service": wake(mine, command.optString("action"), then); break;
            case "timer": case "alarm": if (body.toClock(clock(command))) then.run(); else trouble(mine, "Qui non trovo un orologio"); break;
            case "page": desktop(mine, ConsoleSession.json("action", "open-page", "site", command.optString("site"), "query", command.optString("query")), then, () -> trouble(mine, "Il browser del PC non si è aperto")); break;
            case "move": desktop(mine, ConsoleSession.json("action", "move-application", "applicationId", command.optString("id")), then, () -> trouble(mine, command.optString("label") + ": non si è spostata")); break;
            case "tuck": desktop(mine, ConsoleSession.json("action", "minimize-application", "applicationId", command.optString("id")), then, () -> trouble(mine, command.optString("label") + ": non si è ridotta a icona")); break;
            case "sweep": desktop(mine, ConsoleSession.json("action", "minimize-all"), then, () -> trouble(mine, "Nessuna finestra si è ridotta")); break;
            case "unsweep": desktop(mine, ConsoleSession.json("action", "restore-all"), then, () -> trouble(mine, "Le finestre non sono tornate")); break;
            case "pair": desktop(mine, ConsoleSession.json("action", "pair-applications", "applicationId", command.optString("id"), "besideId", command.optString("besideId")), then, () -> trouble(mine, "Per affiancarle devono essere aperte tutte e due")); break;
            case "keep-on": session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), done -> then.run(), true, () -> trouble(mine, "Non c'è nessuno spegnimento da annullare")); break;
            case "copy": session.requestWithProof("clipboard", "/api/clipboard", ConsoleSession.json("op", "write", "text", command.optString("text")), done -> { if (done.optBoolean("ok")) then.run(); else trouble(mine, "Non è arrivato negli appunti del PC"); }, true, () -> trouble(mine, "Non è arrivato negli appunti del PC")); break;
            case "backup": session.request("POST", "/api/system/backups/run", new JSONObject(), true, done -> then.run(), true, () -> trouble(mine, "Il backup non è riuscito")); break;
            case "torch": if (body.torch(command.optBoolean("on"))) then.run(); else trouble(mine, "Qui non c'è una torcia"); break;
            case "route": if (body.toMaps(command.optString("place"))) then.run(); else trouble(mine, "Qui non trovo le mappe"); break;
            case "task": work(mine, command.optString("instruction")); break;
            default: then.run();
        }
    }

    private void trouble(int mine, String message) { if (mine == turn) body.onDone("", message); }

    private static android.content.Intent clock(JSONObject command) {
        boolean timer = "timer".equals(command.optString("do"));
        android.content.Intent request = new android.content.Intent(timer ? android.provider.AlarmClock.ACTION_SET_TIMER : android.provider.AlarmClock.ACTION_SET_ALARM)
            .putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, true).putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, command.optString("label", "NexusNXS"));
        return timer ? request.putExtra(android.provider.AlarmClock.EXTRA_LENGTH, command.optInt("seconds"))
            : request.putExtra(android.provider.AlarmClock.EXTRA_HOUR, command.optInt("hour")).putExtra(android.provider.AlarmClock.EXTRA_MINUTES, command.optInt("minute"));
    }

    private void window(int mine, JSONObject command, Runnable then) {
        boolean opens = "open".equals(command.optString("do"));
        String id = command.optString("id"), label = command.optString("label"), verb = opens ? "open-" : "close-";
        boolean nexus = "nexusnxs".equals(id), claude = "claude".equals(id);
        JSONObject request = nexus ? ConsoleSession.json("action", verb + "full-app") : claude ? ConsoleSession.json("action", verb + "claude")
            : ConsoleSession.json("action", verb + "application", "applicationId", id);
        // Ripresa dall'ultima volta: il browser riporta le sue pagine e ognuna torna sul suo monitor.
        if (command.optBoolean("back")) try { request.put("restore", true); } catch (org.json.JSONException impossible) { return; }
        Runnable failed = () -> trouble(mine, label + (opens ? ": non si è aperta" : ": è ancora aperta, forse chiede di salvare"));
        desktop(mine, request, then, failed);
    }

    /** Un comando per le finestre del PC: piano firmato, poi esecuzione firmata. */
    private void desktop(int mine, JSONObject request, Runnable then, Runnable failed) {
        session.requestCommandWithProof("presence-plan", "/api/presence/plan", request, plan -> {
            if (mine != turn) return;
            // Era già così: non c'è nulla da fare.
            if (!plan.optBoolean("changed", true)) { then.run(); return; }
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { failed.run(); return; }
            session.requestCommandWithProof("presence-execute", "/api/presence/execute",
                ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true), done -> then.run(), failed);
        }, failed);
    }

    private void sound(int mine, JSONObject command, Runnable then) {
        JSONObject request = ConsoleSession.json("op", command.optString("op"), "ticket", UUID.randomUUID().toString());
        try { if (command.has("value")) request.put("value", command.opt("value")); } catch (org.json.JSONException impossible) { return; }
        session.deliver("/api/media", request, (status, state) -> {
            if (status >= 200 && status < 300) then.run(); else trouble(mine, "L'audio del PC non risponde");
        });
    }

    private void wake(int mine, String action, Runnable then) {
        if ("public-close".equals(action)) { PublicAccess.close(session, then, () -> trouble(mine, "L'AI è rimasta aperta a tutti")); return; }
        boolean ai = !"search-start".equals(action);
        Runnable failed = () -> trouble(mine, ai ? "L'AI non si è accesa" : "La ricerca non si è accesa");
        if (ai) { PowerPace.begin(PowerPace.AI); AiPower.markPending(AiPower.READY); }
        session.requestWithProof("service-plan", "/api/system/service/plan", ConsoleSession.json("action", action), plan -> {
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { failed.run(); return; }
            session.requestWithProof("service-execute", "/api/system/service/execute",
                ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true), done -> { if (mine == turn && !"search-start".equals(action)) body.onWaking(); then.run(); }, true, failed);
        }, true, failed);
    }

    /** Un lavoro sui file: il PC propone, si vede che cosa farà e parte solo dopo il sì. */
    private void work(int mine, String instruction) {
        Runnable failed = () -> trouble(mine, "Non è riuscito");
        session.requestWithProof("action-plan", "/api/actions/plan", ConsoleSession.json("instruction", instruction), plan -> {
            if (mine != turn) return;
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { body.onDone(plan.optString("message"), ""); return; }
            body.approve(proposal.optString("summary", plan.optString("message")), () -> body.confirmThen(() ->
                session.requestWithProof("action-execute", "/api/actions/execute", ConsoleSession.json("ticketId", proposal.optString("id"), "approved", true),
                    done -> { if (mine == turn) body.onDone(done.optString("message", "Fatto."), ""); }, true, failed), () -> trouble(mine, "Non confermato")));
        }, true, failed);
    }
}