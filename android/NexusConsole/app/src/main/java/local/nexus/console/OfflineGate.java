package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;
import static local.nexus.console.ui.NexusGateView.PC_OFFLINE;
import static local.nexus.console.ui.NexusGateView.PROBING;
import static local.nexus.console.ui.NexusGateView.SERVER_OFFLINE;
import static local.nexus.console.ui.NexusGateView.SERVER_STARTING;

import local.nexus.console.ui.NexusGateView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.Handler;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

/**
 * Varco offline: sostituisce l'intero contenuto finché il server non risponde e offre solo ciò che serve a
 * tornare online — accendere il PC dalla sua stessa rete (Wake-on-LAN), riaccendere il server o tutto (server e AI).
 *
 * Distingue il PC irraggiungibile (nessuna risposta dal collegamento privato)
 * dal server spento con PC acceso (risponde il Desktop Bridge su /rescue): in
 * quel caso il server si riaccende dal telefono, dopo biometria e con la firma
 * della chiave hardware su una sfida del Bridge.
 */
final class OfflineGate {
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
    /** Ultimi tentativi (dal più recente), mostrati con la pressione prolungata sull'emblema. */
    private final java.util.ArrayDeque<String> attempts = new java.util.ArrayDeque<>();
    private static final int MAX_ATTEMPTS = 5;
    private boolean attemptsShown;
    private int attemptCount;
    private long lastGateFastReconnectAt;
    private long nextProbeAt;
    private TextView pulseLine;
    private final Runnable gateProbe = this::probeGate;
    /** Riga viva del varco: prossimo controllo e ultimo contatto, aggiornati ogni secondo. */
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
        if (entering) attemptsShown = false;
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
            + ":" + known + ":" + place + ":" + (attemptsShown ? attemptCount : -1);
        if (key.equals(renderedGateKey) && isRendered()) return;
        // Dal collegamento (o da un altro stato del varco) cambia sul posto; dalla dashboard entra con il velo.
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

    private void toggleAttempts() {
        attemptsShown = !attemptsShown;
        renderGate();
    }

    private void noteAttempt(String outcome) {
        attempts.addFirst(new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ITALIAN).format(new java.util.Date()) + "  ·  " + outcome);
        while (attempts.size() > MAX_ATTEMPTS) attempts.removeLast();
        attemptCount++;
    }

    private TextView attemptsView() {
        TextView view = ui.text(attempts.isEmpty() ? "Ancora nessun tentativo." : android.text.TextUtils.join("\n", attempts), 13, NexusUi.MUTED);
        view.setGravity(android.view.Gravity.CENTER);
        view.setLineSpacing(ui.dp(5), 1f);
        view.setPadding(ui.dp(12), 0, ui.dp(12), ui.dp(12));
        return view;
    }

    /** Lo stato del varco come descrizione della scena: emblema, testi e i soli pulsanti utili adesso. */
    private GateStage.Spec spec() {
        GateStage.Spec spec = new GateStage.Spec();
        boolean server = gateKind == SERVER_OFFLINE || gateKind == SERVER_STARTING;
        boolean waking = waking();
        // Spento o riavviato da Control: non è un guasto, lo si dice con l'ora e il tempo trascorso.
        boolean ownOff = ownPowerOff();
        boolean ownShutdown = ownOff && PcPower.shutdown(ui.context());
        spec.emblem = waking ? NexusGateView.WAKING : gateKind;
        if (waking) spec.emblemAgoMs = SystemClock.elapsedRealtime() - wakeStartedAt;
        spec.emblemDescription = waking ? "PC in accensione" : gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Server in riaccensione" : server ? "Server spento" : "Verifica del collegamento";

        spec.chip = waking ? "NEXUS · ACCENSIONE" : ownOff ? (ownShutdown ? "PC SPENTO DA CONTROL" : "PC IN RIAVVIO") : gateKind == PC_OFFLINE ? "NEXUS · OFFLINE"
            : gateKind == SERVER_STARTING ? "NEXUS · AVVIO" : server ? "NEXUS · SERVER SPENTO" : "NEXUS · VERIFICA";
        spec.chipColor = server ? Color.rgb(246, 205, 160) : Color.rgb(150, 178, 180);
        spec.chipFill = server ? Color.rgb(28, 20, 12) : Color.rgb(9, 22, 24);
        spec.chipStroke = server ? Color.argb(70, 246, 190, 128) : Color.argb(40, 132, 190, 192);

        spec.title = waking ? "Accensione del PC" : ownOff ? (ownShutdown ? "PC spento" : "PC in riavvio") : gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Riaccensione in corso"
            : server ? "Server NexusNXS spento" : "Verifica del collegamento";

        if (waking) spec.detail = "Segnale inviato. Windows si avvia e il server parte da solo; il motore AI resta spento finché non lo accendi tu. Control entra appena il PC risponde.";
        else if (ownShutdown) spec.detail = "Spento da Control alle " + Formats.clock(PcPower.downAt(ui.context()))
            + ". Server, AI e collegamento ripartono quando riaccendi il PC" + (canWake() ? ": sei sulla sua rete, puoi farlo da qui." : ".");
        else if (ownOff) spec.detail = "Riavvio chiesto da Control alle " + Formats.clock(PcPower.downAt(ui.context()))
            + ". Windows riparte, il server si avvia da solo e Control rientra appena risponde. Il motore AI resta spento finché non lo accendi.";
        else if (gateKind == PC_OFFLINE && wakeUnanswered) spec.detail = "Il PC non ha risposto al segnale. Controlla che sia collegato via cavo e alimentato, poi riprova.";
        else if (canWake()) spec.detail = "Il computer è spento, in sospensione o fuori dalla rete privata. Sei sulla sua rete: puoi accenderlo da qui.";
        else if (gateKind == PC_OFFLINE) spec.detail = "Il computer è spento, in sospensione o fuori dalla rete privata. Control si riconnette da solo appena torna disponibile.";
        else if (gateKind == SERVER_STARTING) spec.detail = "Il server si sta avviando sul PC. Il primo avvio può richiedere qualche minuto: Control entra da solo appena è pronto.";
        else if (server && !gateRescueAvailable) spec.detail = "Il PC è acceso ma il server non risponde e il collegamento desktop non è attivo. Riaccendi il server dal PC.";
        else if (server && gateOwnerStopped && gateAiPaused) spec.detail = "Il server è stato spento di proposito e anche il motore AI era spento. Puoi riaccendere tutto o solo il server.";
        else if (server && gateOwnerStopped) spec.detail = "Il server è stato spento di proposito. Riaccenderlo lo rimette in funzione e riattiva il riavvio automatico.";
        else if (server) spec.detail = "Il PC è acceso ma il server non risponde. Puoi riaccenderlo da qui.";
        else spec.detail = "Sto controllando se il PC e il server sono raggiungibili.";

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
        // In accensione lo stesso pulsante resta al suo posto e diventa l'avanzamento: nessun salto di schermata.
        if (canWake() || waking) {
            spec.actions.add(new GateStage.Action("wake", waking ? "Accensione in corso…" : wakeInFlight ? "Invio del segnale…" : wakeUnanswered ? "Riprova l'accensione" : "Accendi il PC",
                "power", bright, true, !wakeInFlight && !waking,
                waking ? "PC in accensione" : "Accendi il PC dalla sua rete", this::wakePc));
            if (!waking) spec.note = wakeUnanswered ? "Windows è pronto: controlla nel BIOS «Power On By PCI-E» attivo ed «ErP» disattivato, e il cavo di rete."
                    : "Funziona se il PC è collegato via cavo e il Wake-on-LAN è attivo nel BIOS.";
        } else if (gateKind == PC_OFFLINE && WakeOnLan.known(ui.context()) && place != WakeOnLan.CHECKING) {
            spec.note = "Per accenderlo da qui, collega il telefono alla stessa rete del PC.";
        }
        // Riprova anticipa il prossimo controllo; se uno è già in corso, non ne parte un secondo.
        spec.secondary.add(new GateStage.Action("retry", "Riprova", "restart", soft, false, true, "Controlla di nuovo adesso", this::probeGate));
        spec.pulse = true;
        spec.emblemAction = this::toggleAttempts;
        spec.emblemActionLabel = attemptsShown ? "nascondere gli ultimi tentativi" : "mostrare gli ultimi tentativi";
        spec.footnote = attemptsShown ? "Tieni premuto l'emblema per chiudere." : "Tieni premuto l'emblema per vedere gli ultimi tentativi.";
        if (attemptsShown) {
            // Al posto della spiegazione: la scena resta in una schermata sola.
            spec.detail = "";
            spec.note = null;
            spec.accessory = attemptsView();
            spec.accessoryKey = "attempts:" + attemptCount;
        }
        return spec;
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
                    if (now - lastGateFastReconnectAt > 2_000L) {
                        lastGateFastReconnectAt = now;
                        host.reconnectNow();
                    }
                    return;
                }
                gateKind = "starting".equals(core) ? SERVER_STARTING : SERVER_OFFLINE;
            } else if (status > 0) {
                // Il collegamento privato risponde (il PC è acceso) ma non il Desktop Bridge.
                noteAttempt("PC acceso, il server non risponde (" + status + ")");
                gateKind = SERVER_OFFLINE;
                gateRescueAvailable = false;
            } else {
                noteAttempt(session.rescueFailure().isEmpty() ? "nessuna risposta" : session.rescueFailure());
                gateKind = PC_OFFLINE;
                gateRescueAvailable = false;
                gateOwnerStopped = false;
                gateAiPaused = false;
            }
            // Il PC ha risposto: l'accensione è riuscita. Altrimenti, finita l'attesa, lo si dice chiaramente.
            if (gateKind != PC_OFFLINE) { wakeStartedAt = 0L; wakeUnanswered = false; }
            else if (wakeStartedAt > 0L && !waking()) { wakeStartedAt = 0L; wakeUnanswered = true; }
            renderGate();
            long next = nextProbeDelay();
            nextProbeAt = SystemClock.elapsedRealtime() + next;
            main.postDelayed(gateProbe, next);
            updatePulseLine();
        });
        updatePulseLine();
    }

    private void updatePulseLine() {
        main.removeCallbacks(tick);
        if (pulseLine == null || !gateOnScreen()) return;
        long remaining = (nextProbeAt - SystemClock.elapsedRealtime() + 999L) / 1000L;
        if (waking()) {
            long seconds = (SystemClock.elapsedRealtime() - wakeStartedAt) / 1000L;
            pulseLine.setText(String.format(java.util.Locale.ITALY, "In accensione da %d:%02d · %s", seconds / 60, seconds % 60,
                gateProbeInFlight || remaining <= 0 ? "controllo in corso…" : "nuovo controllo tra " + remaining + " s"));
            main.postDelayed(tick, 1_000L);
            return;
        }
        String next = gateProbeInFlight || remaining <= 0 ? "Controllo in corso…" : "Nuovo controllo tra " + remaining + " s";
        if (ownPowerOff()) {
            long downAt = PcPower.downAt(ui.context()), now = System.currentTimeMillis();
            boolean shutdown = PcPower.shutdown(ui.context());
            pulseLine.setText(now < downAt ? (shutdown ? "Si spegne tra " : "Si riavvia tra ") + PcPower.span(downAt - now)
                : (shutdown ? "Spento da " : "In riavvio da ") + PcPower.span(now - downAt) + " · " + next.toLowerCase(java.util.Locale.ITALIAN));
            main.postDelayed(tick, 1_000L);
            return;
        }
        long contact = host.lastContactAt(), now = System.currentTimeMillis();
        String last = contact <= 0 ? ""
            : now - contact < 60_000L ? " · ultimo contatto meno di un minuto fa"
            : " · ultimo contatto " + PcPower.span(now - contact) + " fa";
        pulseLine.setText(next + last);
        main.postDelayed(tick, 1_000L);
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
                    Toast.makeText(ui.context(), "Segnale non inviato: il telefono non è più sulla rete del PC.", Toast.LENGTH_LONG).show();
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
        Toast.makeText(ui.context(), message.isEmpty() ? "Riaccensione non riuscita. Riprova tra poco." : message, Toast.LENGTH_LONG).show();
        renderedGateKey = "";
        renderGate();
        probeGate();
    }
}
