package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;
import static local.nexus.console.NativeMainActivity.SCREEN_POWER;

import local.nexus.console.ui.Notice;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.widget.Button;
import android.widget.LinearLayout;

import org.json.JSONObject;

/**
 * Comandi sensibili con conferma esplicita: Riavvia, Spegni e Arresta server.
 *
 * Il flusso è sempre lo stesso: piano firmato dalla chiave hardware → schermata
 * di conferma, che nasce dal pulsante toccato → biometria → esecuzione firmata del ticket. La conferma si apre subito e
 * il suo pulsante si accende quando arriva il piano: senza piano firmato non c'è nulla da eseguire.
 * Una risposta tardiva non riapre mai la conferma dopo Indietro o in background.
 */
final class PowerConfirmations implements ServiceControls, CarePanel.Restore {
    private final NativeMainActivity host;
    private final NexusUi ui;
    private final ConsoleSession session;
    private final DeviceAuthenticator authenticator;
    private final OperationalAlerts alerts;
    private ConsoleShell shell;

    PowerConfirmations(NativeMainActivity host, NexusUi ui, ConsoleSession session,
                       DeviceAuthenticator authenticator, OperationalAlerts alerts) {
        this.host = host;
        this.ui = ui;
        this.session = session;
        this.authenticator = authenticator;
        this.alerts = alerts;
    }

    /** La shell nasce col dock costruito qui: si collega subito dopo. */
    void attach(ConsoleShell shell) { this.shell = shell; }

    /** Dock della dashboard: Riavvia e Spegni portano sempre alla conferma. */
    LinearLayout powerActions() {
        Button restart = ui.symbol("restart", Color.rgb(142, 211, 211), false);
        restart.setContentDescription("Riavvia il computer, dopo la conferma");
        restart.setOnClickListener(v -> planPower("restart"));
        // Appena il dito tocca il pulsante si prepara la sfida firmata: il piano arriva prima.
        armOnTouch(restart, "power-plan");
        Button shutdown = ui.dangerSymbol("power");
        shutdown.setContentDescription("Spegni il computer, dopo la conferma. Per la sola AI usa Spegni AI");
        shutdown.setOnClickListener(v -> planPower("shutdown"));
        armOnTouch(shutdown, "power-plan");
        Button assistant = ui.symbol("voice", NexusUi.ACCENT, true);
        assistant.setContentDescription("Parla con NexusNXS");
        assistant.setOnClickListener(view -> host.openAssistant());
        assistant.setOnLongClickListener(view -> {
            // Tenendo premuto si scrive dalla tendina: la risposta torna nella notifica stessa.
            if (!ControlAsk.showPrompt(ui.context())) Notice.show(ui.context(), "Notifiche di Control spente");
            return true;
        });
        LinearLayout dock = new LinearLayout(ui.context());
        for (Button key : new Button[] { restart, assistant, shutdown }) dock.addView(key, ui.spaced(0, ui.dp(56), 1, key == restart ? 0 : 8));
        for (Button key : new Button[] { restart, assistant, shutdown }) key.setPadding(0, ui.dp(17), 0, 0);
        return dock;
    }

    /** Domanda passata dall’assistente: la stessa di quando si tocca il pulsante. */
    void ask(String action) {
        int timed = action.indexOf(':');
        if (action.startsWith("public-open")) planPublic(timed > 0 ? Integer.parseInt(action.substring(timed + 1)) : PublicAccess.USUAL_MINUTES);
        else if (timed > 0) planPowerIn("shutdown".equals(action.substring(0, timed)), Integer.parseInt(action.substring(timed + 1)));
        else if ("shutdown".equals(action) || "restart".equals(action)) planPower(action);
        else planAi("all-stop".equals(action) ? "ai-stop" : action);
    }

    private void armOnTouch(android.view.View view, String purpose) {
        view.setOnTouchListener((target, event) -> {
            if (event.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) session.prefetchProof(purpose);
            return false;
        });
    }

    // #region Conferma: una scena, dal tocco all'esito

    private static final String OWNER = "power";
    private static final int CALM = Color.rgb(211, 242, 241);

    /** Una domanda: testi, segno e cosa parte se la risposta è sì. */
    private static final class Ask {
        String glyph, title, detail, label, sending, executeProof;
        boolean danger = true;
        Runnable confirm, later;
        String laterLabel = "Quando l'AI ha finito", laterGlyph = "pulse", laterDescription;
    }

    private Ask asking;
    private String ticket = "";
    private boolean sending;

    private Ask question(String glyph, String title, String detail, String label, String sendingLabel) {
        Ask ask = new Ask();
        ask.glyph = glyph;
        ask.title = title;
        ask.detail = detail;
        ask.label = label;
        ask.sending = sendingLabel;
        ask.executeProof = "service-execute";
        return ask;
    }

    /** La domanda compare al tocco; intanto il PC prepara il piano firmato. */
    private void ask(Ask ask, String proof, String path, JSONObject body) {
        asking = ask;
        onReturn = null;
        ticket = "";
        sending = false;
        if (!shell.stage().onScreen()) shell.launchFromTouch();
        host.enterCommandScreen();
        presentQuestion();
        Runnable refused = () -> { if (host.screen() == SCREEN_POWER && asking == ask) host.cancelPowerConfirmation(); };
        session.requestWithProof(proof, path, body, result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (asking != ask) return;
            if (proposal == null) { refused.run(); return; }
            ticket = proposal.optString("id");
            // Mentre si legge e si usa l'impronta, la sfida dell'esecuzione è già pronta.
            session.prefetchProof(ask.executeProof);
            presentQuestion();
            host.refreshDock(false);
        }, false, refused);
    }

    private void presentQuestion() {
        Ask ask = asking;
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = sending ? GateStage.Mood.STOPPING : ask.danger ? GateStage.Mood.ASK_STOP : GateStage.Mood.ASK_RESTART;
        if (sending && !ask.danger) spec.mood = GateStage.Mood.STARTING;
        spec.badge = ask.glyph;
        spec.emblemDescription = ask.title;
        spec.title = ask.title;
        spec.detail = ask.detail;
        boolean ready = !ticket.isEmpty() && !sending;
        spec.actions.add(new GateStage.Action("confirm", sending ? ask.sending : ask.label, ask.glyph, ask.danger ? NexusUi.DANGER_TEXT : CALM, true, ready,
            ask.label, ask.confirm).danger(ask.danger));
        if (ask.later != null) spec.actions.add(new GateStage.Action("later", ask.laterLabel, ask.laterGlyph, CALM, false, ready, ask.laterDescription, ask.later));
        spec.secondary.add(new GateStage.Action("cancel", "Annulla", "close-app", NexusUi.MUTED, false, !sending, "Annulla e torna allo stato", host::cancelPowerConfirmation));
        shell.stage().present(OWNER, spec, true);
    }

    /** Esito arrivato a telefono bloccato o con Control in secondo piano: si mostra al ritorno, mai scartato. */
    private Runnable onReturn;
    /** Il piano firmato vale un minuto sul PC: dopo un'assenza più lunga la domanda va rifatta da capo. */
    private static final long TICKET_MS = 60_000L;

    private void whenVisible(Runnable outcome) {
        if (host.isForegroundActive()) outcome.run();
        else onReturn = outcome;
    }

    /**
     * Control torna davanti con una conferma aperta. Prima restava com'era: una risposta giunta a telefono bloccato la
     * lasciava su «Spengo…» con ogni pulsante spento, e un conto alla rovescia finito non ripartiva più.
     */
    void resumed(long awayMs) {
        Runnable outcome = onReturn;
        onReturn = null;
        if (outcome != null) { outcome.run(); return; }
        if (disconnectedShowing()) return;
        if (asking != null) {
            if (!sending && awayMs > TICKET_MS) host.cancelPowerConfirmation();
            return;
        }
        long left = PcPower.downAt(ui.context()) - System.currentTimeMillis();
        if (left <= 0L) { host.reconnectNow(); return; }
        tickCountdown(PcPower.shutdown(ui.context()));
        host.reconnectAfter(left + 3_000L);
    }

    /** Comando confermato e in viaggio: stessa scena, il nucleo si accende e il pulsante dice cosa sta succedendo. */
    private void sending(boolean value) {
        sending = value;
        if (host.screen() == SCREEN_POWER && asking != null && shell.stage().ownedBy(OWNER)) presentQuestion();
    }

    /** Nessuna risposta dal PC. Lontani da Control il piano firmato è già speso: al ritorno si riparte dallo stato vero. */
    private void failed() {
        sending(false);
        if (!host.isForegroundActive()) onReturn = () -> { if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation(); };
    }

    /** Comando concluso: lo si dice e si torna allo stato del PC. */
    private void finish(String message) {
        whenVisible(() -> {
            Notice.show(ui.context(), message);
            if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
        });
    }

    /** Le luci dicono già com'è andata: si torna allo stato del PC senza aggiungere un avviso sopra le schede. */
    private void settle() { whenVisible(() -> { if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation(); }); }

    private void withTicket(java.util.function.Consumer<String> execute) {
        String approved = ticket;
        if (approved.isEmpty()) return;
        authenticator.authenticateThen(() -> execute.accept(approved));
    }

    // #endregion

    private void planPower(String action) {
        boolean shutdown = "shutdown".equals(action), aiBusy = PcPower.aiBusy(host.dashboardSnapshot());
        Ask ask = question(shutdown ? "power" : "restart", shutdown ? "Spegnere il PC?" : "Riavviare il PC?",
            aiBusy ? "L'AI sta ancora rispondendo" : "",
            shutdown ? "Spegni il computer" : "Riavvia il computer", shutdown ? "Spengo…" : "Riavvio…");
        ask.danger = shutdown;
        ask.executeProof = "power-execute";
        ask.confirm = () -> confirmPower(shutdown, false);
        if (aiBusy) {
            // L'AI è al lavoro: si può lasciarla finire, poi parte il solito conto alla rovescia.
            ask.later = () -> confirmPower(shutdown, true);
            ask.laterDescription = shutdown ? "Spegni il PC appena l'AI ha finito di rispondere" : "Riavvia il PC appena l'AI ha finito di rispondere";
        }
        ask(ask, "power-plan", "/api/system/power/plan", json("action", action));
    }

    /** A tempo: la durata è dentro il piano firmato, non si cambia dopo il sì. */
    private void planPowerIn(boolean shutdown, int minutes) {
        String at = Formats.clock(System.currentTimeMillis() + minutes * 60_000L);
        Ask ask = question("timer", (shutdown ? "Spegnere il PC alle " : "Riavviare il PC alle ") + at + "?", "", shutdown ? "Spegni alle " + at : "Riavvia alle " + at, "Imposto il timer…");
        ask.danger = false;
        ask.executeProof = "power-execute";
        ask.confirm = () -> withTicket(approved -> {
            sending(true);
            session.requestWithProof("power-execute", "/api/system/power/execute", json("ticketId", approved, "approved", true), result -> whenVisible(() -> {
                if (host.screen() != SCREEN_POWER) return;
                host.cancelPowerConfirmation();
                Notice.show(ui.context(), (shutdown ? "Il PC si spegne alle " : "Il PC si riavvia alle ") + at);
            }), false, () -> failed());
        });
        ask(ask, "power-plan", "/api/system/power/plan", json("action", shutdown ? "shutdown" : "restart", "afterMinutes", minutes));
    }

    private void confirmPower(boolean shutdown, boolean whenIdle) {
        String approved = ticket;
        if (approved.isEmpty()) return;
        authenticator.authenticateThen(() -> executePower(approved, shutdown, whenIdle));
    }

    @Override public void planAi(String action) {
        if (!"ai-stop".equals(action) && !"ai-restart".equals(action)) return;
        boolean restart = "ai-restart".equals(action);
        Ask ask = question(restart ? "restart" : "power", restart ? "Riavviare l’AI?" : "Spegnere l’AI?",
            PcPower.aiBusy(host.dashboardSnapshot()) ? "L'AI sta ancora rispondendo" : "",
            restart ? "Riavvia l’AI" : "Spegni l’AI", restart ? "Riavvio l’AI…" : "Spengo l’AI…");
        ask.danger = !restart;
        ask.confirm = () -> withTicket(approved -> executeAi(action, approved));
        ask(ask, "service-plan", "/api/system/service/plan", json("action", action));
    }

    @Override public void planAiPause(int minutes) {
        if (minutes != 60 && minutes != 120 && minutes != 240) return;
        String span = minutes == 60 ? "1 ora" : (minutes / 60) + " ore";
        Ask ask = question("power", "Spegnere l’AI per " + span + "?",
            "Fino alle " + Formats.clock(System.currentTimeMillis() + minutes * 60_000L),
            "Spegni per " + span, "Spengo l’AI…");
        ask.confirm = () -> withTicket(approved -> executeAi("ai-stop", approved));
        ask(ask, "service-plan", "/api/system/service/plan", json("action", "ai-stop", "minutes", minutes));
    }

    @Override public void openPublic(String[] parts, Runnable settled) {
        authenticator.unlockedThen(() -> PublicAccess.choose(session, true, parts, settled, () -> { settled.run(); Notice.show(ui.context(), "L’AI è rimasta privata: riprova tra poco"); }), settled);
    }

    @Override public void choosePublic() { planPublic(PublicAccess.USUAL_MINUTES); }

    /** La durata è dentro il piano firmato; 0: resta aperta finché non la si chiude. */
    private void planPublic(int minutes) {
        Ask ask = question("people", "Aprire l’AI a tutti?", minutes > 0 ? "Si richiude alle " + Formats.clock(System.currentTimeMillis() + minutes * 60_000L) : "Resta aperta finché non la chiudi",
            minutes == 60 ? "Apri per un’ora" : minutes > 0 && minutes % 60 == 0 ? "Apri per " + minutes / 60 + " ore" : minutes > 0 ? "Apri per " + minutes + " minuti" : "Apri senza scadenza", "Apro…");
        ask.danger = false;
        if (minutes > 0) {
            ask.laterLabel = "Senza scadenza";
            ask.laterGlyph = "people";
            ask.laterDescription = "Apri a tutti finché non la chiudi tu";
            ask.later = () -> planPublic(0);
        }
        ask.confirm = () -> withTicket(approved -> {
            sending(true);
            session.requestWithProof("service-execute", "/api/system/service/execute", json("ticketId", approved, "approved", true), result -> {
                PublicAccess.settled(true);
                settle();
                if (AiPower.canStart(AiPower.state(host.dashboardSnapshot()))) startAi();
            }, false, () -> failed());
        });
        ask(ask, "service-plan", "/api/system/service/plan", json("action", "public-open", "minutes", minutes));
    }

    @Override public void closePublic(Runnable settled) {
        PublicAccess.close(session, settled, () -> { settled.run(); Notice.show(ui.context(), "L’AI è rimasta aperta: riprova tra poco"); });
    }

    @Override public void share(String part, boolean on, Runnable settled) {
        Runnable send = () -> PublicAccess.share(session, part, on, settled, () -> { settled.run(); Notice.show(ui.context(), "Nulla è cambiato: riprova tra poco"); });
        if (on) authenticator.unlockedThen(send, settled); else send.run();
    }

    @Override public void startAi() {
        // L'accensione parte subito: i comandi si spengono già al tocco, prima della risposta del PC.
        PowerPace.begin(PowerPace.AI);
        AiPower.markPending(AiPower.READY);
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "ai-start"), result -> {
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal != null) executeAi("ai-start", proposal.optString("id")); else unstarted();
        }, false, PowerConfirmations::unstarted);
    }

    /** L'accensione non è arrivata al PC: i comandi tornano subito com'erano. */
    private static void unstarted() { PowerPace.clear(PowerPace.AI); AiPower.forget(); }

    @Override public void planAll(String action) {
        if ("all-start".equals(action)) {
            // Accendere non toglie nulla: parte subito, come Accendi AI.
            AiPower.markPending(AiPower.READY);
            session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "all-start"), result -> {
                JSONObject proposal = result.optJSONObject("proposal");
                if (proposal != null) executeAll("all-start", proposal.optString("id"));
                else AllPower.cancel();
            }, false, AllPower::cancel);
            return;
        }
        if (!"all-stop".equals(action)) return;
        Ask ask = question("power", "Spegnere tutto?",
            PublicAccess.open(host.dashboardSnapshot()) ? "AI, web, immagini e pubblico" : "AI, ricerca web e immagini",
            "Spegni tutto", "Spengo tutto…");
        ask.confirm = () -> withTicket(approved -> executeAll("all-stop", approved));
        ask(ask, "service-plan", "/api/system/service/plan", json("action", "all-stop"));
    }

    private void executeAll(String action, String ticket) {
        // Il cronometro parte al comando confermato: «Spegnimento in corso · N s» fino allo stato raggiunto.
        if ("all-stop".equals(action)) { AllPower.begin(AllPower.ALL_OFF); sending(true); }
        session.requestWithProof("service-execute", "/api/system/service/execute",
            json("ticketId", ticket, "approved", true), result -> {
                if ("all-stop".equals(action)) { AiPower.markPending(AiPower.PAUSED); PublicAccess.withAll(host.dashboardSnapshot()); }
                whenVisible(() -> { if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation(); });
            }, false, () -> { AllPower.cancel(); failed(); });
    }

    private void executeAi(String action, String ticket) {
        if (!"ai-start".equals(action)) sending(true);
        session.requestWithProof("service-execute", "/api/system/service/execute",
            json("ticketId", ticket, "approved", true), result -> {
                // I comandi del motore restano spenti finché la telemetria non riporta il nuovo stato.
                if ("ai-stop".equals(action)) { PowerPace.end(PowerPace.AI); AiPower.markPending(AiPower.PAUSED); }
                else if (!"ai-start".equals(action)) AiPower.markPending();
                // Il collegamento resta: si torna alla dashboard, che segue lo stato del motore dalla telemetria live.
                settle();
            }, false, () -> { if ("ai-start".equals(action)) unstarted(); failed(); });
    }

    /** Ripristina un backup cifrato: stessa conferma con l'emblema rosso e sblocco del telefono di Spegni. */
    @Override public void planBackupRestore(String id, long createdAt) {
        String when = CarePanel.date(createdAt);
        Ask ask = question("restart", "Tornare al " + when + "?",
            "Quello fatto dopo si perde",
            "Ripristina il backup", "Ripristino…");
        ask.executeProof = "backup-execute";
        ask.confirm = () -> withTicket(approved -> executeBackupRestore(approved, when));
        ask(ask, "backup-plan", "/api/system/backups/plan", json("id", id));
    }

    private void executeBackupRestore(String ticket, String when) {
        host.refreshDock(false);
        sending(true);
        session.requestWithProof("backup-execute", "/api/system/backups/execute", json("ticketId", ticket, "approved", true), result -> {
            finish(result.optString("message", "Ripristino in corso: il server si riavvia."));
        }, false, () -> failed());
    }

    @Override public void planServerStop() {
        Ask ask = question("stop", "Arrestare il server?",
            "Si ferma anche il collegamento di Control",
            "Arresta server", "Arresto il server…");
        ask.confirm = () -> withTicket(this::executeServerStop);
        ask(ask, "service-plan", "/api/system/service/plan", json("action", "stop"));
    }

    private void executeServerStop(String ticket) {
        host.refreshDock(false);
        sending(true);
        session.requestWithProof("service-execute", "/api/system/service/execute",
            json("ticketId", ticket, "approved", true), result -> {
                String message = result.optString("message", "Server NexusNXS in arresto.");
                alerts.notifyUser("server", message + " Le app torneranno online al prossimo avvio del servizio.");
                whenVisible(() -> {
                    if (host.screen() != SCREEN_POWER) return;
                    Notice.show(ui.context(), message);
                    host.showOfflineAfter(900);
                });
            }, false, () -> failed());
    }

    private void executePower(String ticket, boolean shutdown, boolean whenIdle) {
        host.refreshDock(false);
        sending(true);
        JSONObject body = json("ticketId", ticket, "approved", true);
        try { if (whenIdle) body.put("whenIdle", true); } catch (org.json.JSONException ignored) { }
        session.requestWithProof("power-execute", "/api/system/power/execute", body, result -> {
            String message = result.optString("message", shutdown ? "Spegnimento programmato." : "Riavvio programmato.");
            boolean waiting = result.optBoolean("waiting", false);
            if (!waiting) PcPower.record(ui.context(), shutdown, Math.max(0, result.optInt("delaySeconds", 5)));
            alerts.notifyUser("power", message);
            whenVisible(() -> {
                if (host.screen() != SCREEN_POWER) return;
                if (waiting) showWaitingForAi(shutdown);
                else showScheduled(shutdown);
            });
        }, false, () -> failed());
    }

    private static final String ADMISSION = "admission";
    /** Richieste già viste: chi torna indietro senza rispondere non viene richiamato per la stessa. */
    private final java.util.Set<String> seenAdmissions = new java.util.HashSet<>();

    /** Un dispositivo nuovo chiede di entrare: stesso numero sui due schermi, poi impronta e firma di questo telefono. */
    void offerAdmission(org.json.JSONArray waiting) {
        JSONObject next = waiting == null ? null : waiting.optJSONObject(0);
        if (next == null) {
            if (host.screen() == SCREEN_POWER && shell.stage().ownedBy(ADMISSION) && !sending) host.cancelPowerConfirmation();
            return;
        }
        String id = next.optString("id");
        if (host.screen() != NativeMainActivity.SCREEN_DASHBOARD || !seenAdmissions.add(id)) return;
        asking = null;
        onReturn = null;
        host.enterCommandScreen();
        boolean foreign = next.optBoolean("foreign");
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = GateStage.Mood.ASK_RESTART;
        spec.counter = next.optString("code");
        spec.emblemDescription = "Numero di conferma " + spec.counter;
        spec.title = "Far entrare «" + next.optString("name", "Dispositivo") + "»?";
        spec.detail = foreign ? "Altro account: si approva solo dal PC" : "Potrà controllare il PC";
        if (!foreign) spec.actions.add(new GateStage.Action("admit", "Consenti", "shield", CALM, true, true, "Consenti l'accesso al dispositivo", () -> decideAdmission(id, true)));
        spec.secondary.add(new GateStage.Action("refuse", "Rifiuta", "close-app", NexusUi.DANGER_TEXT, false, true, "Rifiuta il dispositivo", () -> decideAdmission(id, false)));
        shell.stage().present(ADMISSION, spec, true);
        session.prefetchProof("device-admit");
        host.refreshDock(false);
    }

    private void decideAdmission(String id, boolean allow) {
        Runnable send = () -> session.requestWithProof("device-admit", "/api/security/devices/admit", json("id", id, "allow", allow),
            result -> finish(allow ? "Dispositivo collegato." : "Dispositivo rifiutato."), true, () -> finish("La richiesta è scaduta."));
        // Il no non ha bisogno dell'impronta: chiudere la porta è sempre immediato.
        if (allow) authenticator.authenticateThen(send); else send.run();
    }

    static final String DISCONNECTED = "disconnected";

    boolean disconnectedShowing() {
        return host.screen() == SCREEN_POWER && shell.stage().ownedBy(DISCONNECTED);
    }

    /**
     * Dopo «Scollegato»: il telefono non ha più accesso finché non si ricollega di proposito. È uno stato
     * della scena d'ingresso, così «Collega di nuovo» torna al collegamento sul posto.
     */
    void showDisconnected(boolean revoked, boolean refused, Runnable reconnect) {
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = GateStage.Mood.OFFLINE;
        spec.pc = local.nexus.console.ui.ControlCoreView.PC_DARK;
        spec.emblemDescription = revoked ? "Accesso revocato" : refused ? "Accesso rifiutato" : "Dispositivo scollegato";
        spec.title = spec.emblemDescription;
        if (revoked) spec.detail = "Tolto da un altro tuo dispositivo";
        spec.actions.add(new GateStage.Action("reconnect", "Collega di nuovo", "restart", Color.rgb(211, 242, 241), true, true,
            "Associa di nuovo questo dispositivo al server", reconnect));
        shell.stage().present(DISCONNECTED, spec, true);
    }

    /** In attesa che l'AI finisca: niente conto alla rovescia ancora, «Non spegnere più» sempre a portata. */
    private void showWaitingForAi(boolean shutdown) {
        asking = null;
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = GateStage.Mood.STARTING;
        spec.badge = shutdown ? "power" : "restart";
        spec.emblemDescription = "In attesa dell'AI";
        spec.title = shutdown ? "Si spegne quando l'AI ha finito" : "Si riavvia quando l'AI ha finito";
        addAbort(spec, shutdown, shutdown ? "Non spegnere più" : "Non riavviare più", true);
        shell.stage().present(OWNER, spec, true);
        session.prefetchProof("power-abort");
        host.refreshDock(false);
    }

    private void addAbort(GateStage.Spec spec, boolean shutdown, String label, boolean enabled) {
        spec.actions.add(new GateStage.Action("abort", label, "stop", CALM, true, enabled, "Il PC resta acceso", () -> abortPower(shutdown)));
        spec.secondary.add(new GateStage.Action("back", "Torna allo stato", "dashboard", NexusUi.MUTED, false, true, "Torna allo stato del PC", host::cancelPowerConfirmation));
    }

    /** Dalla scheda Tutto insieme: ferma uno spegnimento in attesa dell'AI (o nel conto alla rovescia). */
    @Override public void abortPcPower() {
        authenticator.authenticateThen(() -> session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), result -> {
            PcPower.clear(ui.context());
            if (host.isForegroundActive()) Notice.show(ui.context(), result.optString("message", "Annullato: il PC resta acceso."));
        }));
    }

    private static final int COUNTING = 0, ABORTING = 1, EXPIRED = 2;
    private int countdown;

    /**
     * Conto alla rovescia del PC: i secondi scendono dentro il nucleo e l'orbita si riempie, «Annulla» finché il tempo
     * non scade. Allo zero il PC si ferma e la stessa scena diventa «PC spento» (o «PC in riavvio»).
     */
    private void showScheduled(boolean shutdown) {
        asking = null;
        countdown = COUNTING;
        presentCountdown(shutdown);
        long left = Math.max(0L, PcPower.downAt(ui.context()) - System.currentTimeMillis()), now = SystemClock.uptimeMillis();
        shell.stage().ring(now, now + left);
        tickCountdown(shutdown);
        // La sfida dell'annullamento è già pronta: il tocco su Annulla è un solo scambio col server.
        session.prefetchProof("power-abort");
        host.refreshDock(false);
        host.reconnectAfter(Math.max(7000, PcPower.downAt(ui.context()) - System.currentTimeMillis() + 3000));
    }

    private void presentCountdown(boolean shutdown) {
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = shutdown ? GateStage.Mood.STOPPING : GateStage.Mood.STARTING;
        if (countdown == EXPIRED) {
            spec.badge = shutdown ? "power" : "restart";
            spec.pc = shutdown ? local.nexus.console.ui.ControlCoreView.PC_DARK : local.nexus.console.ui.ControlCoreView.PC_SOUGHT;
        } else spec.counter = secondsLeft();
        spec.emblemDescription = shutdown ? "PC in spegnimento" : "PC in riavvio";
        addAbort(spec, shutdown, countdown == ABORTING ? "Annullo…" : countdown == EXPIRED ? "Tempo scaduto"
            : shutdown ? "Annulla lo spegnimento" : "Annulla il riavvio", countdown == COUNTING);
        shell.stage().present(OWNER, spec, true);
    }

    private String secondsLeft() {
        return String.valueOf(Math.max(0L, (PcPower.downAt(ui.context()) - System.currentTimeMillis() + 999) / 1000));
    }

    private String lastSecond = "";

    private void tickCountdown(boolean shutdown) {
        if (host.screen() != SCREEN_POWER || asking != null || !shell.stage().ownedBy(OWNER) || PcPower.downAt(ui.context()) <= 0) return;
        long left = PcPower.downAt(ui.context()) - System.currentTimeMillis();
        if (left <= 0) {
            countdown = EXPIRED;
            presentCountdown(shutdown);
            return;
        }
        String seconds = secondsLeft();
        // Ultimi 5 secondi: un tic di vibrazione a ogni secondo, si sente senza guardare.
        if (left <= 5_000L && !seconds.equals(lastSecond))
            shell.root.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
        lastSecond = seconds;
        shell.stage().setCounter(seconds);
        checkAbortedOnPc(left, shutdown);
        shell.root.postDelayed(() -> tickCountdown(shutdown), 250);
    }

    private long lastPcAbortCheckAt;

    /**
     * Ogni 2 s durante il conto alla rovescia: se chi è al PC ha premuto «Annulla» sull'avviso, il server non
     * dichiara più lo spegnimento e Control lo dice subito invece di contare fino a zero.
     */
    private void checkAbortedOnPc(long left, boolean shutdown) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (left < 2_000L || now - lastPcAbortCheckAt < 2_000L) return;
        lastPcAbortCheckAt = now;
        session.request("GET", "/api/system/telemetry", null, true, snapshot -> {
            if (!PcPower.cancelledElsewhere(ui.context(), snapshot)) return;
            PcPower.clear(ui.context());
            finish("Annullato da chi è al PC: resta acceso.");
        }, true, () -> { });
    }

    /** Ripensamento: firma, shutdown /a sul PC, e Control torna allo stato con il PC acceso. */
    private void abortPower(boolean shutdown) {
        boolean counting = PcPower.downAt(ui.context()) > 0;
        countdown = ABORTING;
        if (counting) presentCountdown(shutdown);
        session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), result -> {
            PcPower.clear(ui.context());
            finish(result.optString("message", "Annullato: il PC resta acceso."));
        }, false, () -> {
            // Non annullato (tempo scaduto o rete): il pulsante torna utilizzabile solo se c'è ancora tempo.
            countdown = PcPower.downAt(ui.context()) > System.currentTimeMillis() ? COUNTING : EXPIRED;
            if (counting && host.screen() == SCREEN_POWER && shell.stage().ownedBy(OWNER)) presentCountdown(shutdown);
        });
    }
}
