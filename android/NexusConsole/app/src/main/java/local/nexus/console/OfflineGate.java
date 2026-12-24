package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.LinkPathView;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.Handler;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Varco offline: sostituisce l'intero contenuto finché il server non risponde e offre solo ciò che serve a
 * tornare online — accendere il PC dalla sua stessa rete (Wake-on-LAN) tenendo premuto l'emblema, riaccendere il server
 * o tutto (server e AI).
 *
 * Distingue il PC irraggiungibile (nessuna risposta dal collegamento privato)
 * dal server spento con PC acceso (risponde il Desktop Bridge su /rescue): in
 * quel caso il server si riaccende dal telefono, dopo biometria e con la firma
 * della chiave hardware su una sfida del Bridge.
 */
final class OfflineGate {
    private static final int PROBING = 0, PC_OFFLINE = 1, SERVER_OFFLINE = 2, SERVER_STARTING = 3;
    private final NativeMainActivity host;
    private final ConsoleShell shell;
    private final NexusUi ui;
    private final ConsoleSession session;
    private final DeviceAuthenticator authenticator;
    private final Handler main;
    private int gateKind = PROBING;
    private boolean gateRescueAvailable;
    private boolean gateOwnerStopped;
    private boolean gateAiPaused;
    private boolean gateProbeInFlight;
    private boolean rescueStartInFlight;
    private boolean wakeInFlight;
    /** Accensione in corso: istante dell'invio (elapsedRealtime), 0 se nessuna. */
    private long wakeStartedAt;
    /** L'ultima accensione non ha avuto risposta entro la finestra di attesa. */
    private boolean wakeUnanswered;
    private static final long WAKE_WINDOW_MS = 180_000L;
    private String renderedGateKey = "";
    /** Dove si trova il telefono rispetto al PC ({@link WakeOnLan#place}), letto una volta per disegno. */
    private int place = WakeOnLan.NO_LAN;
    /** Scorciatoia «Accendi il PC»: vale per il primo esito certo, poi si dimentica. */
    private boolean wakeRequested;
    /** Esiti dei controlli (dal più recente), nei dettagli che si aprono toccando l'emblema. Esiti uguali di fila contano come uno. */
    private final java.util.ArrayDeque<Outcome> attempts = new java.util.ArrayDeque<>();
    private static final int MAX_ATTEMPTS = 4;
    private boolean factsShown;

    private static final class Outcome {
        final String text;
        final long since;
        long last;
        int times = 1;

        Outcome(String text, long at) { this.text = text; since = last = at; }

        String describe() { return times < 2 ? text : text + "\n" + times + " volte dalle " + Formats.clock(since); }
    }
    private long lastGateFastReconnectAt;
    /** Rientri rifiutati di fila da un server che risponde. */
    private int refusedEntries;
    private long nextProbeAt, probeEndedAt;
    /** Avvio tipico di Windows e server: in questo tempo l'orbita si chiude. */
    private static final long WAKE_EXPECTED_MS = 90_000L;
    private TextView pulseLine;
    private final Runnable gateProbe = this::probeGate;
    /** Orbita e riga viva del varco: prossimo controllo e ultimo contatto. */
    private final Runnable tick = this::updatePulseLine;

    OfflineGate(NativeMainActivity host, ConsoleShell shell, NexusUi ui, ConsoleSession session, DeviceAuthenticator authenticator, Handler main) {
        this.host = host;
        this.shell = shell;
        this.ui = ui;
        this.session = session;
        this.authenticator = authenticator;
        this.main = main;
    }

    static final String OWNER = "gate";

    /** Il varco è lo stato attuale della scena d'ingresso (nessun'altra schermata l'ha sostituito). */
    boolean isRendered() {
        return !renderedGateKey.isEmpty() && shell.stage().ownedBy(OWNER);
    }

    private boolean gateOnScreen() {
        return isRendered() && host.isForegroundActive();
    }

    /**
     * Il varco è l'unico orologio dei nuovi tentativi: entrando controlla subito, poi ogni chiamata
     * successiva (riconnessione fallita, rete persa) ridisegna soltanto, senza azzerare il conto alla
     * rovescia mostrato. Ogni controllo sente il Bridge e ritenta anche la connessione dell'app.
     */
    void show() {
        boolean entering = !isRendered();
        if (entering) { factsShown = false; if (SystemClock.elapsedRealtime() - lastGateFastReconnectAt > 60_000L) refusedEntries = 0; }
        renderGate();
        if (entering || (!gateProbeInFlight && SystemClock.elapsedRealtime() >= nextProbeAt)) probeGate();
        else updatePulseLine();
    }

    /** Dopo una rotazione: se il varco è a schermo lo ridisegna con l'impaginazione adatta, senza ripartire coi controlli. */
    void relayout() {
        if (!isRendered()) return;
        renderGate();
        // La riga del conto alla rovescia è nuova: riparte subito (durante il disegno il varco non era ancora a schermo).
        updatePulseLine();
    }

    private void renderGate() {
        if (!host.isForegroundActive()) return;
        android.content.res.Configuration config = ui.context().getResources().getConfiguration();
        boolean known = WakeOnLan.known(ui.context());
        place = known ? WakeOnLan.place(ui.context(), this::renderIfShown) : WakeOnLan.NO_LAN;
        String key = gateKind + ":" + gateRescueAvailable + ":" + gateOwnerStopped + ":" + gateAiPaused + ":" + rescueStartInFlight + ":" + wakeInFlight
            + ":" + waking() + ":" + wakeUnanswered + ":" + (config.screenWidthDp > config.screenHeightDp) + ":" + ownPowerOff()
            + ":" + known + ":" + place + ":" + factsShown + ":" + (factsShown ? attemptsKey() : "");
        if (key.equals(renderedGateKey) && isRendered()) return;
        // Dal collegamento (o da un altro stato del varco) cambia sul posto; dalla dashboard entra con una dissolvenza.
        shell.stage().present(OWNER, spec(), true);
        renderedGateKey = key;
        pulseLine = shell.stage().pulseLine();
        main.removeCallbacks(tick);
        updatePulseLine();
        consumeWakeRequest();
    }

    private void renderIfShown() { if (gateOnScreen()) renderGate(); }

    /** Dalla scorciatoia dell'icona: appena è certo che il PC è spento e la rete è la sua, chiede lo sblocco e lo accende. */
    void requestWake() {
        wakeRequested = true;
        consumeWakeRequest();
    }

    private void consumeWakeRequest() {
        if (!wakeRequested || !gateOnScreen() || gateKind == PROBING) return;
        if (gateKind == PC_OFFLINE && place == WakeOnLan.CHECKING) return;
        wakeRequested = false;
        if (canWake()) wakePc();
    }

    /** Il comando esiste solo sulla rete del PC: altrove il segnale non può arrivare. */
    private boolean canWake() { return gateKind == PC_OFFLINE && WakeOnLan.known(ui.context()) && place == WakeOnLan.SAME_LAN; }

    private void toggleFacts() {
        factsShown = !factsShown;
        renderGate();
    }

    private String attemptsKey() {
        StringBuilder key = new StringBuilder();
        for (Outcome outcome : attempts) key.append(outcome.last).append(outcome.text);
        return key.toString();
    }

    private void noteAttempt(String outcome) {
        outcome = Character.toUpperCase(outcome.charAt(0)) + outcome.substring(1);
        long now = System.currentTimeMillis();
        Outcome latest = attempts.peekFirst();
        if (latest != null && latest.text.equals(outcome)) { latest.last = now; latest.times++; return; }
        attempts.addFirst(new Outcome(outcome, now));
        while (attempts.size() > MAX_ATTEMPTS) attempts.removeLast();
    }

    /** Lo stato del varco come descrizione della scena: emblema, testi e i soli pulsanti utili adesso. */
    private GateStage.Spec spec() {
        GateStage.Spec spec = new GateStage.Spec();
        boolean server = gateKind == SERVER_OFFLINE || gateKind == SERVER_STARTING;
        boolean waking = waking();
        // Spento o riavviato da Control: non è un guasto, lo si dice con l'ora e il tempo trascorso.
        boolean ownOff = ownPowerOff();
        boolean ownShutdown = ownOff && PcPower.shutdown(ui.context());
        boolean ready = canWake() && !waking;
        spec.mood = waking ? GateStage.Mood.WAKING : ready ? GateStage.Mood.READY : gateKind == PC_OFFLINE ? GateStage.Mood.OFFLINE : gateKind == SERVER_STARTING ? GateStage.Mood.STARTING
            : server ? GateStage.Mood.SERVER_OFF : GateStage.Mood.CONNECTING;
        spec.pc = server ? LinkPathView.OK : waking || gateKind == PROBING ? LinkPathView.TRYING : LinkPathView.BROKEN;
        spec.server = gateKind == SERVER_STARTING ? LinkPathView.TRYING : server ? LinkPathView.BROKEN : LinkPathView.WAITING;
        spec.emblemDescription = waking ? "PC in accensione" : gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Server in riaccensione" : server ? "Server spento" : "Verifica del collegamento";

        spec.title = waking ? "Accensione del PC" : ownOff ? (ownShutdown ? "PC spento" : "PC in riavvio") : gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Server in avvio"
            : server ? "Server spento" : "Verifica del collegamento";

        // Il gesto sta nella spiegazione, sotto l'emblema che lo riceve: nessun pulsante in più.
        String hold = "Tieni premuto l'emblema per " + (wakeUnanswered ? "riprovare." : "accenderlo.");
        if (ready) spec.badge = "power";
        if (wakeInFlight) spec.detail = "Invio del segnale di accensione…";
        else if (waking) spec.detail = "Segnale inviato. Windows si avvia, il server parte da solo e Control entra appena risponde.";
        else if (ready && wakeUnanswered) spec.detail = "Il segnale è partito, ma il PC non ha risposto. " + hold;
        else if (ready && ownShutdown) spec.detail = "Spento da Control alle " + Formats.clock(PcPower.downAt(ui.context())) + ". " + hold;
        else if (ready && !ownOff) spec.detail = "Sei sulla sua stessa rete. " + hold;
        else if (ownShutdown) spec.detail = "Spento da Control alle " + Formats.clock(PcPower.downAt(ui.context())) + ". Al ritorno riparte tutto da solo, tranne il motore AI.";
        else if (ownOff) spec.detail = "Riavvio chiesto da Control alle " + Formats.clock(PcPower.downAt(ui.context())) + ". Control rientra appena il server risponde.";
        else if (gateKind == PC_OFFLINE && wakeUnanswered) spec.detail = "Nessuna risposta al segnale. Controlla cavo di rete e alimentazione, poi riprova.";
        else if (gateKind == PC_OFFLINE) spec.detail = "È spento, in sospensione o fuori rete. Control rientra da solo appena torna.";
        else if (gateKind == SERVER_STARTING) spec.detail = "Può richiedere qualche minuto. Control entra da solo appena è pronto.";
        else if (server && !gateRescueAvailable) spec.detail = "Il PC è acceso, ma il collegamento desktop non è attivo: riaccendi il server dal PC.";
        else if (server && gateOwnerStopped) spec.detail = "È stato spento di proposito" + (gateAiPaused ? ", come il motore AI." : ".") + " Puoi riaccenderlo da qui.";
        else if (server) spec.detail = "Il PC è acceso ma il server non risponde. Puoi riaccenderlo da qui.";
        else spec.detail = "Controllo se PC e server rispondono.";

        int bright = Color.rgb(211, 242, 241), soft = Color.rgb(142, 211, 211);
        boolean starting = gateKind == SERVER_STARTING || rescueStartInFlight;
        // Senza punto di ripristino sul PC il pulsante non potrebbe mai funzionare:
        // resta solo il messaggio che indica di riaccendere il server dal PC.
        if (server && (gateRescueAvailable || starting)) {
            // Con il motore AI spento dal proprietario: «Accendi tutto» (server e AI) oppure solo il server.
            boolean offerAll = gateAiPaused && !starting;
            spec.actions.add(new GateStage.Action("start", starting ? "Avvio in corso…" : offerAll ? "Accendi tutto" : "Riaccendi il server", "power", bright, true, !starting,
                starting ? "Avvio del server in corso" : offerAll ? "Riaccendi il server e il motore AI sul PC" : "Riaccendi il server NexusNXS sul PC",
                () -> startServerFromGate(offerAll)));
            if (offerAll) spec.actions.add(new GateStage.Action("server-only", "Solo il server, AI spenta", "services", soft, false, true,
                "Riaccendi il server lasciando spento il motore AI", () -> startServerFromGate(false)));
        }
        // PC spento: solo dalla sua stessa rete Control lo riaccende con il Wake-on-LAN (scheda memorizzata dal server).
        // L'avanzamento lo mostrano l'orbita e la riga viva.
        if (ready) {
            spec.holdAction = this::wakePc;
            spec.holdLabel = "accendere il PC";
            if (wakeUnanswered) spec.note = "Controlla il cavo di rete e, nel BIOS, «Power On By PCI-E» attivo ed «ErP» disattivato.";
        } else if (gateKind == PC_OFFLINE && !waking && place == WakeOnLan.VPN_BLOCKS) {
            spec.note = "La VPN del telefono chiude la rete di casa. Mettila in pausa un momento per accendere il PC da qui.";
        } else if (gateKind == PC_OFFLINE && !waking && WakeOnLan.known(ui.context()) && place != WakeOnLan.CHECKING) {
            spec.note = "Per accenderlo, collegati alla sua stessa rete.";
        }
        // Riprova anticipa il prossimo controllo; se uno è già in corso, non ne parte un secondo.
        spec.secondary.add(new GateStage.Action("retry", "Riprova", "restart", soft, false, true, "Controlla di nuovo adesso", this::probeGate));
        spec.pulse = true;
        spec.emblemAction = this::toggleFacts;
        spec.emblemActionLabel = factsShown ? "chiudere i dettagli" : "aprire i dettagli";
        // Coi dettagli aperti la spiegazione non si vede: il gesto lo ricorda la riga in fondo.
        spec.footnote = !factsShown ? "Tocca l'emblema per i dettagli." : ready ? "Tocca per chiudere i dettagli, tieni premuto per accendere."
            : "Tocca l'emblema per chiudere i dettagli.";
        addFacts(spec);
        spec.factsShown = factsShown;
        return spec;
    }

    /** Dettagli del caso: dov'è il telefono, ogni quanto si riprova, com'era il PC e gli esiti con la loro ora. */
    private void addFacts(GateStage.Spec spec) {
        java.text.SimpleDateFormat time = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ITALIAN);
        if (attempts.isEmpty()) spec.facts.add(new String[] { "Controllo", "In corso" });
        for (Outcome outcome : attempts) spec.facts.add(new String[] { time.format(new java.util.Date(outcome.last)), outcome.describe() });
        spec.facts.add(new String[] { "Nuovo controllo", "Ogni " + String.format(java.util.Locale.ITALIAN, nextProbeDelay() % 1_000L == 0L ? "%.0f" : "%.1f", nextProbeDelay() / 1_000f) + " secondi" });
        if (WakeOnLan.known(ui.context()) && place != WakeOnLan.CHECKING)
            spec.facts.add(new String[] { "Telefono", place == WakeOnLan.SAME_LAN ? "Sulla rete del PC"
                : place == WakeOnLan.VPN_BLOCKS ? "Rete di casa chiusa dalla VPN" : "Fuori dalla rete del PC" });
        String[] known = ControlWidget.lastKnown(ui.context()).split("\n", 2);
        if (known.length == 2) spec.facts.add(new String[] { "Ultimi dati", known[1].replace(" · AI ", "\nAI ").replaceAll("(CPU|GPU|RAM) ", "$1\u00a0") });
    }

    private void probeGate() {
        main.removeCallbacks(gateProbe);
        if (gateProbeInFlight || !gateOnScreen()) return;
        gateProbeInFlight = true;
        // Stesso istante del conto alla rovescia: anche l'app ritenta, così non esiste un secondo orologio.
        host.reconnectNow();
        session.rescueRequest("GET", "/rescue/status", null, (status, result) -> {
            gateProbeInFlight = false;
            if (!gateOnScreen()) return;
            if (status == 200 && result != null && "nexusnxs-rescue".equals(result.optString("service"))) {
                String core = result.optString("core");
                gateOwnerStopped = result.optBoolean("ownerStopped");
                gateAiPaused = result.optBoolean("aiPaused");
                gateRescueAvailable = result.optBoolean("canStart") || "starting".equals(core) || result.optLong("retryAfterMs") > 0;
                noteAttempt("online".equals(core) ? "PC e server attivi, rientro" : "starting".equals(core) ? "PC acceso, server in avvio" : "PC acceso, server spento");
                if ("online".equals(core)) {
                    // Il server è tornato: si rientra subito, senza attendere il backoff
                    // (al massimo una volta ogni pochi secondi se il Core è lento).
                    long now = SystemClock.elapsedRealtime();
                    // Il prossimo controllo si fissa comunque: se il server rifiuta il rientro (riavvio, troppe richieste)
                    // il varco riprova, sempre più rado, invece di restare fermo o di insistere a vuoto.
                    scheduleProbe(Math.min(15_000L, 3_000L << Math.min(3, refusedEntries++)));
                    if (now - lastGateFastReconnectAt > 2_000L) {
                        lastGateFastReconnectAt = now;
                        host.reconnectNow();
                    }
                    updatePulseLine();
                    return;
                }
                gateKind = "starting".equals(core) ? SERVER_STARTING : SERVER_OFFLINE;
            } else if (status > 0) {
                // Il collegamento privato risponde (il PC è acceso) ma non il Desktop Bridge.
                noteAttempt("PC acceso, il server non risponde (" + status + ")");
                gateKind = SERVER_OFFLINE;
                gateRescueAvailable = false;
            } else {
                noteAttempt(session.rescueFailure().isEmpty() ? "Nessuna risposta" : session.rescueFailure());
                gateKind = PC_OFFLINE;
                gateRescueAvailable = false;
                gateOwnerStopped = false;
                gateAiPaused = false;
            }
            // Il PC ha risposto: l'accensione è riuscita. Altrimenti, finita l'attesa, lo si dice chiaramente.
            if (gateKind != PC_OFFLINE) { wakeStartedAt = 0L; wakeUnanswered = false; }
            else if (wakeStartedAt > 0L && !waking()) { wakeStartedAt = 0L; wakeUnanswered = true; }
            renderGate();
            refusedEntries = 0;
            scheduleProbe(nextProbeDelay());
            updatePulseLine();
        });
        updatePulseLine();
    }

    /** Unico punto che fissa il controllo successivo: l'orbita mostra questo conto alla rovescia. */
    private void scheduleProbe(long delayMs) {
        main.removeCallbacks(gateProbe);
        probeEndedAt = SystemClock.elapsedRealtime();
        nextProbeAt = probeEndedAt + delayMs;
        main.postDelayed(gateProbe, delayMs);
    }

    private void updatePulseLine() {
        main.removeCallbacks(tick);
        if (pulseLine == null || !gateOnScreen()) return;
        // Il conto alla rovescia lo mostra l'orbita dell'emblema: la riga cambia solo quando cambia un fatto.
        long uptimeNow = SystemClock.uptimeMillis(), offset = uptimeNow - SystemClock.elapsedRealtime();
        if (waking()) shell.stage().ring(wakeStartedAt + offset, wakeStartedAt + offset + WAKE_EXPECTED_MS);
        else if (gateProbeInFlight || nextProbeAt + offset <= uptimeNow) shell.stage().ring(0L, 0L);
        else shell.stage().ring(probeEndedAt + offset, nextProbeAt + offset);
        String text = pulseText();
        if (!text.contentEquals(pulseLine.getText())) pulseLine.setText(text);
        main.postDelayed(tick, 1_000L);
    }

    private String pulseText() {
        long now = System.currentTimeMillis();
        if (waking()) {
            long seconds = (SystemClock.elapsedRealtime() - wakeStartedAt) / 1000L;
            return String.format(java.util.Locale.ITALY, "In accensione da %d:%02d", seconds / 60, seconds % 60);
        }
        if (ownPowerOff()) {
            long downAt = PcPower.downAt(ui.context());
            boolean shutdown = PcPower.shutdown(ui.context());
            return now < downAt ? (shutdown ? "Si spegne tra " : "Si riavvia tra ") + PcPower.span(downAt - now)
                : (shutdown ? "Spento da " : "In riavvio da ") + PcPower.span(now - downAt);
        }
        long contact = host.lastContactAt();
        return contact <= 0 ? "Riprovo da solo"
            : now - contact < 60_000L ? "Ultimo contatto meno di un minuto fa" : "Ultimo contatto " + PcPower.span(now - contact) + " fa";
    }

    /**
     * Ritmo dei controlli: fitto quando il ritorno è atteso a breve (accensione, riavvio, server in avvio o appena
     * perso), più rado col PC spento da tempo. Ogni controllo dura al massimo pochi secondi e solo a varco visibile.
     */
    private long nextProbeDelay() {
        if (gateKind == SERVER_STARTING || waking()) return 2_500L;
        if (gateKind == SERVER_OFFLINE) return 4_000L;
        boolean restarting = ownPowerOff() && !PcPower.shutdown(ui.context());
        long lostFor = System.currentTimeMillis() - host.lastContactAt();
        if (restarting || (host.lastContactAt() > 0 && lostFor < 180_000L)) return 3_000L;
        return 6_000L;
    }

    /** PC irraggiungibile dopo uno Spegni o Riavvia confermato da Control (entro la finestra di PcPower). */
    private boolean ownPowerOff() {
        return gateKind == PC_OFFLINE && !waking() && PcPower.recent(ui.context());
    }

    /** Accensione in corso entro la finestra di attesa. */
    private boolean waking() {
        return wakeStartedAt > 0L && SystemClock.elapsedRealtime() - wakeStartedAt < WAKE_WINDOW_MS;
    }

    /**
     * Accensione del PC: biometria, pacchetto magico sulla rete del PC, poi fase «Accensione» con controlli
     * ogni 3 secondi per 3 minuti. Il varco entra da solo appena il PC risponde, oppure dice che non ha risposto.
     */
    private void wakePc() {
        if (wakeInFlight || waking() || !canWake()) return;
        authenticator.authenticateThen(() -> {
            if (!gateOnScreen()) return;
            wakeInFlight = true;
            renderGate();
            WakeOnLan.send(ui.context(), ok -> {
                wakeInFlight = false;
                if (ok) {
                    wakeStartedAt = SystemClock.elapsedRealtime();
                    wakeUnanswered = false;
                    shell.content.performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK);
                } else {
                    Notice.show(ui.context(), "Segnale non inviato: il telefono non è più sulla rete del PC.");
                }
                renderedGateKey = "";
                renderGate();
                if (ok) {
                    main.removeCallbacks(gateProbe);
                    nextProbeAt = SystemClock.elapsedRealtime() + 3_000L;
                    // I controlli ogni 3 s proseguono da soli: il primo dopo la finestra decide «non ha risposto».
                    main.postDelayed(gateProbe, 3_000L);
                }
            });
        });
    }

    private void startServerFromGate(boolean withAi) {
        if (rescueStartInFlight || !gateRescueAvailable || gateKind != SERVER_OFFLINE) return;
        authenticator.authenticateThen(() -> {
            if (!gateOnScreen()) return;
            rescueStartInFlight = true;
            renderGate();
            session.rescueRequest("POST", "/rescue/challenge", json("purpose", "server-start"), (status, challenge) -> {
                if (status != 201 || challenge == null) { rescueStartFailed(challenge); return; }
                JSONObject body = new JSONObject();
                try {
                    if (withAi) body.put("withAi", true);
                    body.put("deviceProof", new JSONObject()
                        .put("challengeId", challenge.optString("challengeId"))
                        .put("signature", session.signPayload(challenge.optString("payload"))));
                } catch (Exception error) { rescueStartFailed(null); return; }
                session.rescueRequest("POST", "/rescue/start", body, (startStatus, result) -> {
                    rescueStartInFlight = false;
                    if (startStatus == 202 || startStatus == 200) {
                        shell.content.performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK);
                        gateKind = SERVER_STARTING;
                        renderGate();
                        main.removeCallbacks(gateProbe);
                        main.postDelayed(gateProbe, 2_000L);
                        return;
                    }
                    rescueStartFailed(result);
                });
            });
        });
    }

    private void rescueStartFailed(JSONObject result) {
        rescueStartInFlight = false;
        String message = result == null ? "" : result.optString("error");
        Notice.show(ui.context(), message.isEmpty() ? "Riaccensione non riuscita. Riprova tra poco." : message);
        renderedGateKey = "";
        renderGate();
        probeGate();
    }
}
