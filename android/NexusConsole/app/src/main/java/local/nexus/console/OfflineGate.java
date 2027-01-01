package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.ControlCoreView;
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
    /** Durante l'accensione non si aspetta che una ricerca partita a PC spento si arrenda: ne parte un'altra. */
    private static final long CHASE_MS = 4_000L;
    private long chasedAt;
    private TextView pulseLine;
    private final Runnable gateProbe = this::probeGate;
    /** Accensione in sincronia con l'orologio, e il PC che dice da sé di essere pronto. */
    private final WakeEcho echo;
    /** Orbita e riga viva del varco: prossimo controllo e ultimo contatto. */
    private final Runnable tick = this::updatePulseLine;

    OfflineGate(NativeMainActivity host, ConsoleShell shell, NexusUi ui, ConsoleSession session, DeviceAuthenticator authenticator, Handler main) {
        this.host = host;
        this.shell = shell;
        this.ui = ui;
        this.session = session;
        this.authenticator = authenticator;
        this.main = main;
        dusk = new HomeDusk(ui.context(), main, this::darken);
        echo = new WakeEcho(ui.context(), main, new WakeEcho.Heard() {
            @Override public void kindled(long since) { if (gateOnScreen()) wakingSince(since); else { wakeStartedAt = since; host.nightfall(); } }
            @Override public void awake() { nudge(); }
            @Override public void settled() { renderIfShown(); }
        });
        wakeStartedAt = WakeMemory.since(ui.context());
    }

    /** Lasciato il varco, o Control in secondo piano: nessun ascolto acceso, tranne per dire un'accensione in corso all'orologio. */
    void rest() {
        echo.close();
        dusk.stop();
        if (waking()) WakeJob.keep(ui.context());
    }

    /** Mentre si cerca il PC si chiede già se l'orologio lo sta accendendo. */
    void listen() {
        WakeJob.stop(ui.context());
        if (!waking()) wakeStartedAt = WakeMemory.since(ui.context());
        echo.open();
    }

    /** Si entra: l'accensione è finita, per tutti. */
    void arrived() {
        wakeStartedAt = 0L;
        wakeUnanswered = false;
        WakeMemory.clear(ui.context());
        WakeJob.stop(ui.context());
    }

    /** L'accensione è partita adesso, da qui o dall'orologio: stesso istante, stessa scena. */
    private void wakingSince(long since) {
        if (gateKind != PC_OFFLINE && gateKind != PROBING || SystemClock.elapsedRealtime() - since >= WakeMemory.WINDOW_MS) return;
        gateKind = PC_OFFLINE;
        wakeStartedAt = since;
        wakeUnanswered = false;
        WakeMemory.begin(ui.context(), since);
        shell.content.performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK);
        renderedGateKey = "";
        renderGate();
        scheduleProbe(nextProbeDelay());
        echo.tell();
    }

    /** In casa il PC tace e il router è il suo: è spento, e lo si mostra senza aspettare le strade più lente. */
    void darken() {
        dark = true;
        if (gateKind != PROBING || !gateOnScreen()) return;
        gateKind = PC_OFFLINE;
        renderGate();
    }

    /** Il PC ha risposto mentre il varco era a schermo: {@code done} tappe dell'avvio. */
    void answered(int done) {
        answered = true;
        main.removeCallbacks(tick);
        main.removeCallbacks(gateProbe);
        GateStage.Spec spec = new GateStage.Spec();
        spec.emblemDescription = "Il PC risponde";
        spec.done = done;
        spec.steps = Opening.STEPS;
        shell.stage().ring(0L, 0L);
        shell.stage().present(OWNER, spec, false);
        renderedGateKey = "answered";
    }

    private static final long AWAY_MS = 5_000L;

    /** Dopo un'assenza ciò che si diceva non è più certo: si riparte dalla ricerca, dal primo fotogramma. */
    void returned(long away) {
        if (!isRendered() || away < AWAY_MS) return;
        gateKind = waking() ? PC_OFFLINE : PROBING;
        told = answered = doubted = wakeUnanswered = factsShown = false;
        HomeSign.forget();
        instant = true;
        renderedGateKey = "";
        renderGate();
        nudge();
    }

    private boolean instant;

    /** Qualcosa è cambiato, la rete o il PC: si guarda adesso, senza aspettare la risposta alla domanda di prima. */
    void nudge() {
        if (!gateOnScreen()) return;
        gateProbeInFlight = false;
        host.reloadNow();
        probeGate();
    }

    /** Un rifiuto da solo non dice che il server è spento: ne servono due di fila. */
    private boolean doubted;
    private static final long DOUBT_MS = 900L;
    private boolean dark;
    /** Lo stato è stato detto: resta finché un fatto nuovo non lo smentisce. */
    private boolean told;
    /** Il PC ha risposto: l'orbita si chiude e si entra, senza più nulla di ciò che si diceva prima. */
    private boolean answered;
    /** Conta solo la risposta all'ultima domanda. */
    private int probe;
    private final HomeDusk dusk;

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
        if (entering || answered) { told = answered = false; renderedGateKey = ""; }
        if (entering) { factsShown = false; gateKind = waking() || dark ? PC_OFFLINE : PROBING; dark = false; if (SystemClock.elapsedRealtime() - lastGateFastReconnectAt > 60_000L) refusedEntries = 0; }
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
        if (!host.isForegroundActive() || answered) return;
        listen();
        android.content.res.Configuration config = ui.context().getResources().getConfiguration();
        boolean known = WakeOnLan.known(ui.context());
        place = known ? WakeOnLan.place(ui.context(), this::renderIfShown) : WakeOnLan.NO_LAN;
        int seen = seen();
        String key = seen + ":" + gateRescueAvailable + ":" + gateOwnerStopped + ":" + gateAiPaused + ":" + rescueStartInFlight + ":" + wakeInFlight
            + ":" + waking() + ":" + wakeUnanswered + ":" + (config.screenWidthDp > config.screenHeightDp) + ":" + ownPowerOff()
            + ":" + canWake() + ":" + known + ":" + (seen == PC_OFFLINE || factsShown ? place : -1) + ":" + host.networked() + ":" + factsShown + ":" + (factsShown ? attemptsKey() : "");
        if (key.equals(renderedGateKey) && isRendered()) return;
        // Dal collegamento (o da un altro stato del varco) cambia sul posto; dalla dashboard entra con una dissolvenza.
        GateStage.Spec spec = spec();
        spec.instant = instant;
        instant = false;
        shell.stage().present(OWNER, spec, true);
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
        if (!wakeRequested || !gateOnScreen() || seen() == PROBING || seen() == PC_OFFLINE && place == WakeOnLan.SAME_LAN && !echo.settled()) return;
        wakeRequested = false;
        if (canWake()) wakePc();
    }

    /** Il comando esiste solo sulla rete del PC: altrove il segnale non può arrivare. */
    private boolean canWake() {
        return seen() == PC_OFFLINE && WakeOnLan.known(ui.context()) && (told || echo.settled()) && !HomeSign.up() && place == WakeOnLan.SAME_LAN;
    }

    /** Ciò che si mostra: finché non è certo resta la ricerca dell'avvio, perché un'ipotesi scritta poi cambierebbe. */
    private int seen() { return gateKind == PC_OFFLINE && !sure() ? PROBING : gateKind; }

    /** In casa serve sapere che la macchina tace e che nessun altro la sta accendendo; altrove, di che rete si tratta. */
    private boolean sure() {
        if (waking() || wakeUnanswered || !host.networked() || PcPower.recent(ui.context())) return true;
        boolean home = place == WakeOnLan.SAME_LAN;
        if (place == WakeOnLan.CHECKING || home && HomeSign.up()) told = false;
        else if (!home || echo.settled() && HomeSign.silent()) told = true;
        return told;
    }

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
        int seen = seen();
        boolean server = seen == SERVER_OFFLINE || seen == SERVER_STARTING;
        boolean waking = waking();
        // Spento o riavviato da Control: non è un guasto, lo si dice con l'ora e il tempo trascorso.
        boolean ownOff = ownPowerOff();
        boolean ownShutdown = ownOff && PcPower.shutdown(ui.context());
        boolean ready = canWake() && !waking;
        spec.mood = waking ? GateStage.Mood.WAKING : ready ? GateStage.Mood.READY : seen == PC_OFFLINE ? GateStage.Mood.OFFLINE : gateKind == SERVER_STARTING ? GateStage.Mood.STARTING
            : server ? GateStage.Mood.SERVER_OFF : GateStage.Mood.CONNECTING;
        // Lontano da casa non si può sapere se è spento: si continua a cercarlo.
        spec.pc = server ? ControlCoreView.PC_LIT : waking || !ownOff && !wakeUnanswered && host.networked() && place != WakeOnLan.SAME_LAN ? ControlCoreView.PC_SOUGHT : ControlCoreView.PC_DARK;
        // Finché si cerca è la stessa scena dell'avvio, con le tappe già fatte.
        if (seen == PROBING) { spec.steps = Opening.STEPS; spec.done = host.networked() ? Opening.PAIRED : 0; }
        spec.emblemDescription = waking ? "PC in accensione" : seen == PC_OFFLINE ? "PC non raggiungibile"
            : seen == SERVER_STARTING ? "Server in riaccensione" : server ? "Server spento" : "Verifica del collegamento";

        // Che cosa succede lo mostra il segno; si scrive solo perché il PC adesso non si può accendere.
        if (ready) spec.badge = "power";
        else if (ownOff && !ownShutdown) spec.badge = "restart";
        if (server && !gateRescueAvailable) spec.detail = "Server spento";
        else if (seen == PC_OFFLINE && !waking) spec.detail = wakeUnanswered ? "Nessuna risposta" : !host.networked() ? "Telefono senza rete"
            : place == WakeOnLan.VPN_BLOCKS ? "La VPN chiude la rete di casa" : place != WakeOnLan.SAME_LAN && WakeOnLan.known(ui.context()) ? "Fuori dalla rete di casa" : "";

        int bright = Color.rgb(211, 242, 241), soft = Color.rgb(142, 211, 211);
        boolean starting = gateKind == SERVER_STARTING || rescueStartInFlight;
        // Senza punto di ripristino sul PC il pulsante non potrebbe mai funzionare.
        if (server && gateRescueAvailable && !starting) {
            // Con il motore AI spento dal proprietario: «Accendi tutto» (server e AI) oppure solo il server.
            boolean offerAll = gateAiPaused;
            spec.actions.add(new GateStage.Action("start", offerAll ? "Accendi tutto" : "Riaccendi il server", "power", bright, true, true,
                offerAll ? "Riaccendi il server e il motore AI sul PC" : "Riaccendi il server NexusNXS sul PC", () -> startServerFromGate(offerAll)));
            if (offerAll) spec.actions.add(new GateStage.Action("server-only", "Solo il server", "services", soft, false, true,
                "Riaccendi il server lasciando spento il motore AI", () -> startServerFromGate(false)));
        }
        // PC spento: solo dalla sua stessa rete Control lo riaccende con il Wake-on-LAN (scheda memorizzata dal server).
        // L'avanzamento lo mostra l'orbita.
        if (ready) {
            spec.holdAction = this::wakePc;
            spec.holdLabel = "accendere il PC";
        }
        spec.pulse = waking;
        spec.emblemAction = this::toggleFacts;
        spec.emblemActionLabel = factsShown ? "chiudere i dettagli" : "aprire i dettagli";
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
        long contact = host.lastContactAt();
        if (contact > 0L) spec.facts.add(new String[] { "Ultimo contatto", Formats.ago(System.currentTimeMillis() - contact) });
        String known = ControlWidget.lastKnown(ui.context());
        if (!known.isEmpty()) spec.facts.add(new String[] { "Ultimi dati", known });
    }

    private void probeGate() {
        main.removeCallbacks(gateProbe);
        if (gateProbeInFlight || !gateOnScreen()) return;
        long now = SystemClock.elapsedRealtime();
        if (waking() && now - chasedAt > CHASE_MS) { chasedAt = now; host.reloadNow(); }
        gateProbeInFlight = true;
        int mine = ++probe;
        listen();
        HomeSign.feel(ui.context(), this::renderIfShown);
        if (gateKind == PROBING) dusk.begin();
        // Stesso istante del conto alla rovescia: anche l'app ritenta, così non esiste un secondo orologio.
        host.reconnectNow();
        session.rescueRequest("GET", "/rescue/status", null, (status, result) -> {
            if (mine != probe) return;
            gateProbeInFlight = false;
            dusk.stop();
            if (!gateOnScreen() || answered) return;
            if (status == 200 && result != null && "nexusnxs-rescue".equals(result.optString("service"))) {
                String core = result.optString("core");
                gateOwnerStopped = result.optBoolean("ownerStopped");
                gateAiPaused = result.optBoolean("aiPaused");
                gateRescueAvailable = result.optBoolean("canStart") || "starting".equals(core) || result.optLong("retryAfterMs") > 0;
                noteAttempt("online".equals(core) ? "PC e server attivi, rientro" : "starting".equals(core) ? "PC acceso, server in avvio" : "PC acceso, server spento");
                if ("online".equals(core)) {
                    // Il server è tornato: si rientra subito, senza attendere il backoff
                    // (al massimo una volta ogni pochi secondi se il Core è lento).
                    long back = SystemClock.elapsedRealtime();
                    // Il prossimo controllo si fissa comunque: se il server rifiuta il rientro (riavvio, troppe richieste)
                    // il varco riprova, sempre più rado, invece di restare fermo o di insistere a vuoto.
                    scheduleProbe(Math.min(15_000L, 3_000L << Math.min(3, refusedEntries++)));
                    if (back - lastGateFastReconnectAt > 2_000L) {
                        lastGateFastReconnectAt = back;
                        host.reconnectNow();
                    }
                    updatePulseLine();
                    return;
                }
                // Un riavvio passa da «fermo» per un istante: si dice spento solo se lo è ancora al controllo dopo.
                if (!"starting".equals(core) && !gateOwnerStopped && gateKind != SERVER_OFFLINE && !doubted) {
                    doubted = true;
                    scheduleProbe(DOUBT_MS);
                    updatePulseLine();
                    return;
                }
                gateKind = "starting".equals(core) ? SERVER_STARTING : SERVER_OFFLINE;
            } else if (status > 0 && !doubted) {
                // Ha risposto qualcuno che non conosce questa domanda: di solito è il server stesso, già tornato, e l'app sta entrando.
                doubted = true;
                scheduleProbe(DOUBT_MS);
                updatePulseLine();
                return;
            } else if (status > 0) {
                // Il collegamento privato risponde (il PC è acceso) ma non il Desktop Bridge.
                noteAttempt("PC acceso, il server non risponde (" + status + ")");
                gateKind = SERVER_OFFLINE;
                gateRescueAvailable = false;
            } else if (!waking() && HomeSign.up() && WakeOnLan.place(ui.context(), this::renderIfShown) == WakeOnLan.SAME_LAN) {
                // La macchina accetta la connessione: è accesa e occupata, si continua a cercare.
                noteAttempt("PC acceso, risponde piano");
                gateKind = PROBING;
            } else {
                noteAttempt(session.rescueFailure().isEmpty() ? "Nessuna risposta" : session.rescueFailure());
                gateKind = PC_OFFLINE;
                gateRescueAvailable = false;
                gateOwnerStopped = false;
                gateAiPaused = false;
            }
            doubted = false;
            // Il PC si è acceso e il server parte da sé: resta lo stesso caricamento, qui e al polso, finché si entra.
            if (waking() && (gateKind == SERVER_STARTING || gateKind == SERVER_OFFLINE && !gateOwnerStopped
                && SystemClock.elapsedRealtime() - wakeStartedAt < WakeMemory.EXPECTED_MS)) gateKind = PC_OFFLINE;
            // Il PC ha risposto: l'accensione è riuscita. Altrimenti, finita l'attesa, lo si dice chiaramente.
            if (gateKind != PC_OFFLINE) arrived();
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
        if (pulseLine == null || answered || !gateOnScreen()) return;
        // Un dubbio si scioglie appena si può, senza aspettare il controllo successivo.
        if (gateKind == PC_OFFLINE && seen() == PROBING) { HomeSign.feel(ui.context(), this::renderIfShown); renderGate(); main.removeCallbacks(tick); }
        // Il conto alla rovescia lo mostra l'orbita dell'emblema: la riga cambia solo quando cambia un fatto.
        long uptimeNow = SystemClock.uptimeMillis(), offset = uptimeNow - SystemClock.elapsedRealtime();
        if (waking()) shell.stage().ring(wakeStartedAt + offset, wakeStartedAt + offset + WakeMemory.EXPECTED_MS);
        else if (seen() == PROBING || gateProbeInFlight || nextProbeAt + offset <= uptimeNow) shell.stage().ring(0L, 0L);
        else shell.stage().ring(probeEndedAt + offset, nextProbeAt + offset);
        String text = pulseText();
        if (!text.contentEquals(pulseLine.getText())) pulseLine.setText(text);
        main.postDelayed(tick, 1_000L);
    }

    /** Da quanto si sta accendendo. */
    private String pulseText() {
        if (!waking()) return "";
        long seconds = (SystemClock.elapsedRealtime() - wakeStartedAt) / 1000L;
        return String.format(java.util.Locale.ITALY, "%d:%02d", seconds / 60, seconds % 60);
    }

    /**
     * Ritmo dei controlli: fitto quando il ritorno è atteso a breve (accensione, riavvio, server in avvio o appena
     * perso), più rado col PC spento da tempo. Ogni controllo dura al massimo pochi secondi e solo a varco visibile.
     */
    private long nextProbeDelay() {
        if (gateKind == SERVER_STARTING || waking()) return 1_000L;
        if (gateKind == SERVER_OFFLINE) return 3_000L;
        boolean restarting = ownPowerOff() && !PcPower.shutdown(ui.context());
        long lostFor = System.currentTimeMillis() - host.lastContactAt();
        if (restarting || (host.lastContactAt() > 0 && lostFor < 180_000L)) return 1_500L;
        return 5_000L;
    }

    /** PC irraggiungibile dopo uno Spegni o Riavvia confermato da Control (entro la finestra di PcPower). */
    private boolean ownPowerOff() {
        return gateKind == PC_OFFLINE && !waking() && PcPower.recent(ui.context());
    }

    /** Accensione in corso entro la finestra di attesa. */
    private boolean waking() {
        return wakeStartedAt > 0L && SystemClock.elapsedRealtime() - wakeStartedAt < WakeMemory.WINDOW_MS;
    }

    /**
     * Accensione del PC: biometria, pacchetto magico sulla rete del PC, poi fase «Accensione» con controlli
     * ogni secondo per 3 minuti. Il varco entra da solo appena il PC risponde, oppure dice che non ha risposto.
     */
    private void wakePc() {
        if (wakeInFlight || waking() || !canWake()) return;
        authenticator.authenticateThen(() -> {
            // Durante lo sblocco può essere arrivata l'accensione dall'orologio.
            if (!gateOnScreen() || waking()) return;
            wakeInFlight = true;
            renderGate();
            WakeOnLan.send(ui.context(), ok -> {
                wakeInFlight = false;
                // I controlli proseguono da soli: il primo dopo la finestra decide «non ha risposto».
                if (ok) { wakingSince(SystemClock.elapsedRealtime()); return; }
                Notice.show(ui.context(), "Segnale non inviato: il telefono non è più sulla rete del PC.");
                renderedGateKey = "";
                renderGate();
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
