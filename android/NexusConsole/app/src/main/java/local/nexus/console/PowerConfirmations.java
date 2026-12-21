package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;
import static local.nexus.console.NativeMainActivity.SCREEN_POWER;

import local.nexus.console.ui.NexusGateView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

/**
 * Comandi sensibili con conferma esplicita: Riavvia, Spegni e Arresta server.
 *
 * Il flusso è sempre lo stesso: piano firmato dalla chiave hardware → schermata
 * di conferma con l'emblema rosso → biometria → esecuzione firmata del ticket.
 * Una risposta tardiva non riapre mai la conferma dopo Indietro o in background.
 */
final class PowerConfirmations implements ServiceControls, ModelsPanel.Removal, CarePanel.Restore {
    private final NativeMainActivity host;
    private final NexusUi ui;
    private final ConsoleSession session;
    private final DeviceAuthenticator authenticator;
    private final SafeActionHistory history;
    private final OperationalAlerts alerts;
    private ConsoleShell shell;
    private Runnable modelsChanged;

    PowerConfirmations(NativeMainActivity host, NexusUi ui, ConsoleSession session,
                       DeviceAuthenticator authenticator, SafeActionHistory history, OperationalAlerts alerts) {
        this.host = host;
        this.ui = ui;
        this.session = session;
        this.authenticator = authenticator;
        this.history = history;
        this.alerts = alerts;
    }

    /** Dopo un'eliminazione lo Spazio modelli si rilegge subito. */
    void onModelsChanged(Runnable listener) { this.modelsChanged = listener; }

    /** La shell nasce col dock costruito qui: si collega subito dopo. */
    void attach(ConsoleShell shell) { this.shell = shell; }

    /** Dock della dashboard: Riavvia e Spegni portano sempre alla conferma. */
    LinearLayout powerActions() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.HORIZONTAL);
        Button restart = ui.action("Riavvia PC", "restart", Color.rgb(142, 211, 211), false, false);
        restart.setContentDescription("Riavvia il computer, dopo la conferma");
        restart.setOnClickListener(v -> planPower("restart"));
        // Appena il dito tocca il pulsante si prepara la sfida firmata: il piano arriva prima.
        armOnTouch(restart, "power-plan");
        Button shutdown = ui.action("Spegni PC", "power", NexusUi.DANGER_TEXT, false, true);
        shutdown.setContentDescription("Spegni il computer, dopo la conferma. Per la sola AI usa Spegni AI");
        shutdown.setOnClickListener(v -> planPower("shutdown"));
        armOnTouch(shutdown, "power-plan");
        restart.setMinHeight(ui.dp(58));
        shutdown.setMinHeight(ui.dp(58));
        row.addView(restart, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(shutdown, ui.spaced(0, -2, 1, 8));
        return row;
    }

    private void armOnTouch(android.view.View view, String purpose) {
        view.setOnTouchListener((target, event) -> {
            if (event.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) session.prefetchProof(purpose);
            return false;
        });
    }

    private void planPower(String action) {
        host.enterCommandScreen();
        session.requestWithProof("power-plan", "/api/system/power/plan", json("action", action), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> renderConfirmation(action, proposal));
            host.setState("Da confermare", false);
        });
    }

    @Override public void planAi(String action) {
        if (!"ai-stop".equals(action) && !"ai-restart".equals(action)) return;
        host.enterCommandScreen();
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", action), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> renderAiConfirmation(action, proposal));
            host.setState("Da confermare", false);
        });
    }

    @Override public void planAiPause(int minutes) {
        if (minutes != 60 && minutes != 120 && minutes != 240) return;
        host.enterCommandScreen();
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "ai-stop", "minutes", minutes), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> renderAiPauseConfirmation(minutes, proposal));
            host.setState("Da confermare", false);
        });
    }

    private void renderAiPauseConfirmation(int minutes, JSONObject proposal) {
        String span = minutes == 60 ? "1 ora" : (minutes / 60) + " ore";
        Button confirm = ui.action("Spegni per " + span, "power", NexusUi.DANGER_TEXT, true, true);
        confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executeAi("ai-stop", proposal.optString("id"))));
        session.prefetchProof("service-execute");
        renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", "Spegnere l’AI per " + span + "?",
            "La chat si ferma e la memoria video si libera. Dopo " + span + " il motore si riaccende da solo; puoi riaccenderlo prima da Servizi.",
            confirm, cancelButton());
    }

    @Override public void startAi() {
        // L'accensione parte subito: i comandi si spengono già al tocco, prima della risposta del PC.
        AiPower.markPending();
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "ai-start"), result -> {
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal != null) executeAi("ai-start", proposal.optString("id"));
        });
    }

    @Override public void planAll(String action) {
        if ("all-start".equals(action)) {
            // Accendere non toglie nulla: parte subito, come Accendi AI.
            AiPower.markPending();
            session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "all-start"), result -> {
                JSONObject proposal = result.optJSONObject("proposal");
                if (proposal != null) executeAll("all-start", proposal.optString("id"));
                else AllPower.cancel();
            }, false, AllPower::cancel);
            return;
        }
        if (!"all-stop".equals(action)) return;
        host.enterCommandScreen();
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "all-stop"), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> {
                Button confirm = ui.action("Spegni tutto", "power", NexusUi.DANGER_TEXT, true, true);
                confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executeAll("all-stop", proposal.optString("id"))));
                session.prefetchProof("service-execute");
                renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", "Spegnere tutto?",
                    "Si fermano motore AI, ricerca web locale e generatore di immagini: memoria video e RAM tornano libere. Il PC resta acceso e Control collegato.",
                    confirm, cancelButton());
            });
            host.setState("Da confermare", false);
        });
    }

    private void executeAll(String action, String ticket) {
        // Il cronometro parte al comando confermato: «Spegnimento in corso · N s» fino allo stato raggiunto.
        if ("all-stop".equals(action)) AllPower.begin(AllPower.ALL_OFF);
        session.requestWithProof("service-execute", "/api/system/service/execute",
            json("ticketId", ticket, "approved", true), result -> {
                if ("all-stop".equals(action)) AiPower.markPending();
                history.record("all-stop".equals(action) ? "Tutto spento (AI, ricerca, immagini)" : "Tutto acceso (AI e ricerca)");
                if (!host.isForegroundActive()) return;
                if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
            }, false, AllPower::cancel);
    }

    private void renderAiConfirmation(String action, JSONObject proposal) {
        boolean restart = "ai-restart".equals(action);
        Button confirm = ui.action(restart ? "Riavvia l’AI" : "Spegni l’AI", restart ? "restart" : "power",
            restart ? Color.rgb(211, 242, 241) : NexusUi.DANGER_TEXT, true, !restart);
        confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executeAi(action, proposal.optString("id"))));
        session.prefetchProof("service-execute");
        renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", restart ? "Riavviare l’AI?" : "Spegnere l’AI?",
            restart ? "Le risposte in corso si interrompono e il modello si ricarica. Control resta collegato al PC."
                : "La chat si ferma e la memoria video si libera. Control resta collegato al PC: alimentazione, app e file restano disponibili.",
            confirm, cancelButton());
    }

    private void executeAi(String action, String ticket) {
        session.requestWithProof("service-execute", "/api/system/service/execute",
            json("ticketId", ticket, "approved", true), result -> {
                // I comandi del motore restano spenti finché la telemetria non riporta il nuovo stato.
                if (!"ai-start".equals(action)) AiPower.markPending();
                history.record("ai-stop".equals(action) ? "Motore AI spento" : "ai-start".equals(action) ? "Motore AI riacceso" : "Motore AI riavviato");
                if (!host.isForegroundActive()) return;
                Toast.makeText(ui.context(), result.optString("message", "Comando inviato al motore AI."), Toast.LENGTH_LONG).show();
                // Il collegamento resta: si torna alla dashboard, che segue lo stato del motore dalla telemetria live.
                if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
            });
    }

    /** Elimina un modello AI dal PC: stessa conferma con l'emblema rosso e sblocco del telefono di Spegni. */
    @Override public void planModelRemoval(String model, long freeableBytes, int copies) {
        host.enterCommandScreen();
        session.requestWithProof("model-plan", "/api/system/models/plan", json("model", model), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> renderModelConfirmation(proposal));
            host.setState("Da confermare", false);
        });
    }

    private void renderModelConfirmation(JSONObject proposal) {
        String model = proposal.optString("model");
        int copies = Math.max(1, proposal.optInt("copies", 1));
        Button confirm = ui.action("Elimina definitivamente", "stop", NexusUi.DANGER_TEXT, true, true);
        confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executeModelRemoval(model, proposal.optString("id"))));
        renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", "Eliminare " + model + "?",
            "Si cancella da " + (copies > 1 ? "tutte le " + copies + " copie" : "il PC") + " e libera " + ModelsPanel.gb(proposal.optDouble("freeableBytes"))
                + ". Non si può annullare: per riaverlo va scaricato di nuovo.",
            confirm, cancelButton());
    }

    private void executeModelRemoval(String model, String ticket) {
        host.setState("Eliminazione…", false);
        session.requestWithProof("model-execute", "/api/system/models/execute", json("ticketId", ticket, "approved", true), result -> {
            history.record("Modello eliminato: " + model);
            if (modelsChanged != null) modelsChanged.run();
            if (!host.isForegroundActive()) return;
            Toast.makeText(ui.context(), result.optString("message", model + " eliminato."), Toast.LENGTH_LONG).show();
            if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
        });
    }

    /** Ripristina un backup cifrato: stessa conferma con l'emblema rosso e sblocco del telefono di Spegni. */
    @Override public void planBackupRestore(String id, long createdAt) {
        host.enterCommandScreen();
        session.requestWithProof("backup-plan", "/api/system/backups/plan", json("id", id), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> renderBackupConfirmation(proposal));
            host.setState("Da confermare", false);
        });
    }

    private void renderBackupConfirmation(JSONObject proposal) {
        String when = CarePanel.date(proposal.optLong("createdAt"));
        Button confirm = ui.action("Ripristina il backup", "restart", NexusUi.DANGER_TEXT, true, true);
        confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executeBackupRestore(proposal.optString("id"), when)));
        renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", "Tornare al " + when + "?",
            "Chat, memoria, progetti e impostazioni tornano a quel giorno: quello fatto dopo si perde. Lo stato attuale "
                + "viene salvato prima, per sicurezza. Il server si riavvia e Control si ricollega da solo.",
            confirm, cancelButton());
    }

    private void executeBackupRestore(String ticket, String when) {
        host.setState("Ripristino…", false);
        session.requestWithProof("backup-execute", "/api/system/backups/execute", json("ticketId", ticket, "approved", true), result -> {
            history.record("Backup ripristinato: " + when);
            if (!host.isForegroundActive()) return;
            Toast.makeText(ui.context(), result.optString("message", "Ripristino in corso: il server si riavvia."), Toast.LENGTH_LONG).show();
            if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
        });
    }

    @Override public void planServerStop() {
        host.enterCommandScreen();
        session.requestWithProof("service-plan", "/api/system/service/plan", json("action", "stop"), result -> {
            if (host.screen() != SCREEN_POWER) return;
            JSONObject proposal = result.optJSONObject("proposal");
            if (proposal == null) return;
            shell.materializeNext();
            shell.swapContent(() -> renderServerStopConfirmation(proposal));
            host.setState("Da confermare", false);
        });
    }

    /**
     * Struttura unica per conferme sensibili ed esiti: emblema Nexus animato,
     * chip di stato, titolo, spiegazione e azioni. Stesso linguaggio del varco.
     */
    private void renderEmblemScreen(int emblem, String chip, String titleText, String detailText, Button primary, Button secondary) {
        LinearLayout content = shell.content;
        content.setGravity(Gravity.CENTER);
        boolean danger = emblem == NexusGateView.CONFIRM;
        NexusGateView mark = new NexusGateView(ui.context(), ui.motion(), emblem);
        mark.setContentDescription(titleText);
        content.addView(mark, new LinearLayout.LayoutParams(-1, ui.dp(196)));
        TextView badge = ui.chip(chip, danger ? NexusUi.DANGER_TEXT : Color.rgb(150, 220, 218),
            danger ? Color.rgb(33, 15, 13) : Color.rgb(7, 30, 31),
            danger ? Color.argb(70, 232, 153, 132) : Color.argb(60, 101, 221, 218));
        LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(-2, -2);
        badgeParams.gravity = Gravity.CENTER_HORIZONTAL;
        badgeParams.bottomMargin = ui.dp(14);
        content.addView(badge, badgeParams);
        TextView title = ui.bold(ui.text(titleText, 26, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        title.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(10));
        content.addView(title, new LinearLayout.LayoutParams(-1, -2));
        TextView detail = ui.text(detailText, 14, NexusUi.MUTED);
        detail.setGravity(Gravity.CENTER);
        detail.setLineSpacing(ui.dp(2), 1f);
        detail.setPadding(ui.dp(18), 0, ui.dp(18), ui.dp(26));
        content.addView(detail, new LinearLayout.LayoutParams(-1, -2));
        for (Button action : new Button[] { primary, secondary }) {
            if (action == null) continue;
            action.setMinHeight(ui.dp(action == primary ? 56 : 50));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(10));
            content.addView(action, params);
        }
    }

    private Button cancelButton() {
        Button cancel = ui.button("Annulla", false, false);
        cancel.setOnClickListener(v -> host.cancelPowerConfirmation());
        return cancel;
    }

    private void renderServerStopConfirmation(JSONObject proposal) {
        Button confirm = ui.action("Arresta server", "stop", NexusUi.DANGER_TEXT, true, true);
        confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executeServerStop(proposal.optString("id"))));
        session.prefetchProof("service-execute");
        renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", "Arrestare il server?",
            "Si ferma tutto, anche il collegamento di Control al PC, finché non lo riaccendi da qui o dal PC. Per spegnere solo l’AI usa Spegni AI.",
            confirm, cancelButton());
    }

    private void executeServerStop(String ticket) {
        host.setState("Arresto server…", false);
        session.requestWithProof("service-execute", "/api/system/service/execute",
            json("ticketId", ticket, "approved", true), result -> {
                String message = result.optString("message", "Server NexusNXS in arresto.");
                history.record("Arresto server autorizzato");
                alerts.notifyUser("server", message + " Le app torneranno online al prossimo avvio del servizio.");
                if (!host.isForegroundActive() || host.screen() != SCREEN_POWER) return;
                Toast.makeText(ui.context(), message, Toast.LENGTH_LONG).show();
                host.showOfflineAfter(900);
            });
    }

    private void renderConfirmation(String action, JSONObject proposal) {
        boolean shutdown = "shutdown".equals(action);
        Button confirm = ui.action(shutdown ? "Spegni il computer" : "Riavvia il computer", shutdown ? "power" : "restart",
            shutdown ? NexusUi.DANGER_TEXT : Color.rgb(211, 242, 241), true, shutdown);
        confirm.setOnClickListener(v -> authenticator.authenticateThen(() -> executePower(proposal.optString("id"), shutdown, false)));
        // Mentre si legge la conferma e si usa l'impronta, la sfida dell'esecuzione è già pronta.
        session.prefetchProof("power-execute");
        boolean aiBusy = PcPower.aiBusy(host.dashboardSnapshot());
        renderEmblemScreen(NexusGateView.CONFIRM, "CONFERMA RICHIESTA", shutdown ? "Spegnere il PC?" : "Riavviare il PC?",
            (aiBusy ? "L'AI sta ancora rispondendo. " : "")
                + (shutdown ? "Si spegne il computer: con lui server, motore AI e collegamento di Control. Per liberare solo la GPU usa Spegni AI. Salva prima il lavoro aperto."
                : "Il computer si riavvia: server e Control tornano da soli, il motore AI resta spento finché non lo accendi. Salva prima il lavoro aperto."),
            confirm, cancelButton());
        if (aiBusy) {
            // L'AI è al lavoro: si può lasciarla finire, poi parte il solito conto alla rovescia.
            Button later = ui.action("Quando l'AI ha finito", "pulse", Color.rgb(211, 242, 241), false, false);
            later.setContentDescription(shutdown ? "Spegni il PC appena l'AI ha finito di rispondere" : "Riavvia il PC appena l'AI ha finito di rispondere");
            later.setOnClickListener(v -> authenticator.authenticateThen(() -> executePower(proposal.optString("id"), shutdown, true)));
            later.setMinHeight(ui.dp(50));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(10));
            shell.content.addView(later, shell.content.getChildCount() - 1, params);
        }
    }

    private void executePower(String ticket, boolean shutdown, boolean whenIdle) {
        host.setState(whenIdle ? "Programmo…" : shutdown ? "Spengo…" : "Riavvio…", false);
        JSONObject body = json("ticketId", ticket, "approved", true);
        try { if (whenIdle) body.put("whenIdle", true); } catch (org.json.JSONException ignored) { }
        session.requestWithProof("power-execute", "/api/system/power/execute", body, result -> {
            String message = result.optString("message", shutdown ? "Spegnimento programmato." : "Riavvio programmato.");
            boolean waiting = result.optBoolean("waiting", false);
            if (!waiting) PcPower.record(ui.context(), shutdown, Math.max(0, result.optInt("delaySeconds", 15)));
            history.record(waiting ? (shutdown ? "Spegnimento PC dopo l'AI autorizzato" : "Riavvio PC dopo l'AI autorizzato")
                : shutdown ? "Spegnimento PC autorizzato" : "Riavvio PC autorizzato");
            alerts.notifyUser("power", message);
            if (host.screen() != SCREEN_POWER || !host.isForegroundActive()) return;
            if (waiting) showWaitingForAi(shutdown);
            else showScheduled(shutdown);
        });
    }

    static final String DISCONNECTED = "disconnected";

    boolean disconnectedShowing() {
        return host.screen() == SCREEN_POWER && shell.stage().ownedBy(DISCONNECTED);
    }

    /**
     * Dopo «Scollegato»: il telefono non ha più accesso finché non si ricollega di proposito. È uno stato
     * della scena d'ingresso, così «Collega di nuovo» torna al collegamento sul posto.
     */
    void showDisconnected(Runnable reconnect) {
        GateStage.Spec spec = new GateStage.Spec();
        spec.emblem = NexusGateView.PC_OFFLINE;
        spec.emblemDescription = "Dispositivo scollegato";
        spec.chip = "SCOLLEGATO";
        spec.chipColor = Color.rgb(150, 220, 218);
        spec.chipFill = Color.rgb(7, 30, 31);
        spec.chipStroke = Color.argb(60, 101, 221, 218);
        spec.title = "Questo dispositivo è scollegato";
        spec.detail = "Il server non lo riconosce più: niente comandi, notifiche o dati finché non lo colleghi di nuovo. "
            + "Collegarlo crea un nuovo accesso, visibile in Sistema › Sicurezza.";
        spec.actions.add(new GateStage.Action("reconnect", "Collega di nuovo", "restart", Color.rgb(211, 242, 241), true, true,
            "Associa di nuovo questo dispositivo al server", reconnect));
        shell.stage().present(DISCONNECTED, spec, true);
    }

    /** In attesa che l'AI finisca: niente conto alla rovescia ancora, «Non spegnere più» sempre a portata. */
    private void showWaitingForAi(boolean shutdown) {
        shell.materializeNext();
        shell.swapContent(() -> {
            Button abort = ui.action(shutdown ? "Non spegnere più" : "Non riavviare più", "stop", Color.rgb(211, 242, 241), true, false);
            abort.setContentDescription("Il PC resta acceso");
            abort.setOnClickListener(v -> abortPower(shutdown, abort));
            Button back = ui.button("Torna allo stato", false, false);
            back.setOnClickListener(v -> host.cancelPowerConfirmation());
            renderEmblemScreen(NexusGateView.SENT, "IN ATTESA DELL'AI", shutdown ? "Si spegne quando l'AI ha finito" : "Si riavvia quando l'AI ha finito",
                "Appena l'AI smette di rispondere parte il conto alla rovescia di 15 secondi. Se dopo 2 ore è ancora al lavoro, il PC resta acceso.",
                abort, back);
            session.prefetchProof("power-abort");
        });
        host.setState("In attesa dell'AI", false);
    }

    /** Dalla scheda Tutto insieme: ferma uno spegnimento in attesa dell'AI (o nel conto alla rovescia). */
    @Override public void abortPcPower() {
        authenticator.authenticateThen(() -> session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), result -> {
            PcPower.clear(ui.context());
            history.record("Spegnimento PC annullato");
            if (host.isForegroundActive()) Toast.makeText(ui.context(), result.optString("message", "Annullato: il PC resta acceso."), Toast.LENGTH_LONG).show();
        }));
    }

    /**
     * Conto alla rovescia del PC: numero grande che scende al secondo, «Annulla» finché il tempo non scade.
     * Allo zero il PC si ferma e Control passa al varco «PC spento» (o «PC in riavvio») con il tempo trascorso.
     */
    private void showScheduled(boolean shutdown) {
        shell.materializeNext();
        shell.swapContent(() -> {
            Button abort = ui.action(shutdown ? "Annulla lo spegnimento" : "Annulla il riavvio", "stop", Color.rgb(211, 242, 241), true, false);
            abort.setContentDescription("Il PC resta acceso");
            abort.setOnClickListener(v -> abortPower(shutdown, abort));
            Button back = ui.button("Torna allo stato", false, false);
            back.setOnClickListener(v -> host.cancelPowerConfirmation());
            renderEmblemScreen(NexusGateView.SENT, shutdown ? "PC IN SPEGNIMENTO" : "PC IN RIAVVIO",
                shutdown ? "Il PC si spegne" : "Il PC si riavvia",
                shutdown ? "Con il PC si fermano server, motore AI e collegamento. Lo riaccendi da qui dal Wi-Fi di casa."
                    : "Windows riparte e Control rientra da solo appena il server risponde.", abort, back);
            TextView counter = ui.bold(ui.text("", 46, NexusUi.TEXT));
            counter.setGravity(Gravity.CENTER);
            counter.setTag("power:countdown");
            counter.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_NONE);
            shell.content.addView(counter, 3, new LinearLayout.LayoutParams(-1, -2));
            tickCountdown(counter, abort, shutdown);
            // La sfida dell'annullamento è già pronta: il tocco su Annulla è un solo scambio col server.
            session.prefetchProof("power-abort");
        });
        host.setState(shutdown ? "PC in spegnimento" : "PC in riavvio", false);
        host.reconnectAfter(Math.max(7000, PcPower.downAt(ui.context()) - System.currentTimeMillis() + 3000));
    }

    private void tickCountdown(TextView counter, Button abort, boolean shutdown) {
        if (!counter.isAttachedToWindow() && counter.getParent() == null) return;
        long left = PcPower.downAt(ui.context()) - System.currentTimeMillis();
        if (PcPower.downAt(ui.context()) <= 0) return;
        if (left > 0) {
            long seconds = (left + 999) / 1000;
            String label = seconds + " s";
            // Ultimi 5 secondi: un tic di vibrazione a ogni secondo, si sente senza guardare.
            if (seconds <= 5 && !label.contentEquals(counter.getText()))
                counter.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
            counter.setText(label);
            checkAbortedOnPc(left, shutdown);
            counter.postDelayed(() -> tickCountdown(counter, abort, shutdown), 250);
            return;
        }
        counter.setText(shutdown ? "Spento" : "Riavvio");
        counter.setTextColor(NexusUi.MUTED);
        abort.setEnabled(false);
        abort.setText("Tempo scaduto");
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
            history.record(shutdown ? "Spegnimento annullato dal PC" : "Riavvio annullato dal PC");
            if (!host.isForegroundActive()) return;
            Toast.makeText(ui.context(), "Annullato da chi è al PC: resta acceso.", Toast.LENGTH_LONG).show();
            if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
        }, true, () -> { });
    }

    /** Ripensamento: firma, shutdown /a sul PC, e Control torna allo stato con il PC acceso. */
    private void abortPower(boolean shutdown, Button abort) {
        abort.setEnabled(false);
        abort.setText("Annullo…");
        session.requestWithProof("power-abort", "/api/system/power/abort", new JSONObject(), result -> {
            PcPower.clear(ui.context());
            history.record(shutdown ? "Spegnimento PC annullato" : "Riavvio PC annullato");
            if (!host.isForegroundActive()) return;
            Toast.makeText(ui.context(), result.optString("message", "Annullato: il PC resta acceso."), Toast.LENGTH_LONG).show();
            if (host.screen() == SCREEN_POWER) host.cancelPowerConfirmation();
        }, false, () -> {
            // Non annullato (tempo scaduto o rete): il pulsante torna utilizzabile solo se c'è ancora tempo.
            boolean time = PcPower.downAt(ui.context()) > System.currentTimeMillis();
            abort.setEnabled(time);
            abort.setText(time ? (shutdown ? "Annulla lo spegnimento" : "Annulla il riavvio") : "Tempo scaduto");
        });
    }
}
