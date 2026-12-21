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
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

/**
 * Varco offline: sostituisce l'intero contenuto finché il server non risponde e offre solo ciò che serve a
 * tornare online — accendere il PC dal Wi-Fi di casa (Wake-on-LAN), riaccendere il server o tutto (server e AI).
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
    private int renderedGeneration = -1;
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

    /** Il varco è la superficie attuale (nessun'altra schermata l'ha sostituito). */
    boolean isRendered() {
        return !renderedGateKey.isEmpty() && renderedGeneration == shell.contentGeneration();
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
        String key = gateKind + ":" + gateRescueAvailable + ":" + gateOwnerStopped + ":" + gateAiPaused + ":" + rescueStartInFlight + ":" + wakeInFlight
            + ":" + waking() + ":" + wakeUnanswered + ":" + (config.screenWidthDp > config.screenHeightDp) + ":" + ownPowerOff();
        if (key.equals(renderedGateKey) && isRendered() && shell.content.getChildCount() > 0) return;
        shell.swapContent(this::buildGate);
        renderedGateKey = key;
        renderedGeneration = shell.contentGeneration();
    }

    private void buildGate() {
        shell.content.setGravity(Gravity.CENTER);
        boolean server = gateKind == SERVER_OFFLINE || gateKind == SERVER_STARTING;
        boolean waking = waking();
        // Spento o riavviato da Control: non è un guasto, lo si dice con l'ora e il tempo trascorso.
        boolean ownOff = ownPowerOff();
        boolean ownShutdown = ownOff && PcPower.shutdown(ui.context());
        NexusGateView gate = new NexusGateView(ui.context(), ui.motion(), waking ? NexusGateView.WAKING : gateKind);
        if (waking) gate.startedAgo(SystemClock.elapsedRealtime() - wakeStartedAt);
        gate.setContentDescription(waking ? "PC in accensione" : gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Server in riaccensione" : server ? "Server spento" : "Verifica del collegamento");
        // In orizzontale l'altezza non basta per anello, testi e pulsanti uno sotto l'altro (il pulsante finiva
        // sotto il bordo): anello a sinistra, colonna con testi e pulsanti a destra, tutto centrato.
        android.content.res.Configuration config = ui.context().getResources().getConfiguration();
        boolean wide = config.screenWidthDp > config.screenHeightDp && config.screenHeightDp < 560;
        LinearLayout content;
        if (wide) {
            LinearLayout row = new LinearLayout(ui.context());
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            shell.content.addView(row, new LinearLayout.LayoutParams(-1, -2));
            row.addView(gate, new LinearLayout.LayoutParams(0, ui.dp(Math.min(212, config.screenHeightDp - 96)), .9f));
            content = new LinearLayout(ui.context());
            content.setOrientation(LinearLayout.VERTICAL);
            content.setGravity(Gravity.CENTER);
            row.addView(content, new LinearLayout.LayoutParams(0, -2, 1.1f));
        } else {
            content = shell.content;
            content.addView(gate, new LinearLayout.LayoutParams(-1, ui.dp(212)));
        }

        TextView chip = ui.chip(waking ? "NEXUS · ACCENSIONE" : ownOff ? (ownShutdown ? "PC SPENTO DA CONTROL" : "PC IN RIAVVIO") : gateKind == PC_OFFLINE ? "NEXUS · OFFLINE"
                : gateKind == SERVER_STARTING ? "NEXUS · AVVIO" : server ? "NEXUS · SERVER SPENTO" : "NEXUS · VERIFICA",
            server ? Color.rgb(246, 205, 160) : Color.rgb(150, 178, 180),
            server ? Color.rgb(28, 20, 12) : Color.rgb(9, 22, 24),
            server ? Color.argb(70, 246, 190, 128) : Color.argb(40, 132, 190, 192));
        LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(-2, -2);
        chipParams.gravity = Gravity.CENTER_HORIZONTAL;
        chipParams.bottomMargin = ui.dp(14);
        content.addView(chip, chipParams);

        TextView title = ui.bold(ui.text(waking ? "Accensione del PC" : ownOff ? (ownShutdown ? "PC spento" : "PC in riavvio") : gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Riaccensione in corso"
            : server ? "Server NexusNXS spento" : "Verifica del collegamento", 23, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        title.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(10));
        content.addView(title, new LinearLayout.LayoutParams(-1, -2));

        String message;
        if (waking) message = "Segnale inviato. Windows si avvia e il server parte da solo; il motore AI resta spento finché non lo accendi tu. Control entra appena il PC risponde.";
        else if (ownShutdown) message = "Spento da Control alle " + Formats.clock(PcPower.downAt(ui.context()))
            + ". Server, AI e collegamento ripartono quando riaccendi il PC" + (WakeOnLan.known(ui.context()) ? ": dal Wi-Fi di casa puoi farlo da qui." : ".");
        else if (ownOff) message = "Riavvio chiesto da Control alle " + Formats.clock(PcPower.downAt(ui.context()))
            + ". Windows riparte, il server si avvia da solo e Control rientra appena risponde. Il motore AI resta spento finché non lo accendi.";
        else if (gateKind == PC_OFFLINE && wakeUnanswered) message = "Il PC non ha risposto al segnale. Controlla che sia collegato via cavo e alimentato, poi riprova.";
        else if (gateKind == PC_OFFLINE && WakeOnLan.known(ui.context())) message = "Il computer è spento, in sospensione o fuori dalla rete privata. Dal Wi-Fi di casa puoi accenderlo da qui; Control si riconnette da solo.";
        else if (gateKind == PC_OFFLINE) message = "Il computer è spento, in sospensione o fuori dalla rete privata. Control si riconnette da solo appena torna disponibile.";
        else if (gateKind == SERVER_STARTING) message = "Il server si sta avviando sul PC. Il primo avvio può richiedere qualche minuto: Control entra da solo appena è pronto.";
        else if (server && !gateRescueAvailable) message = "Il PC è acceso ma il server non risponde e il collegamento desktop non è attivo. Riaccendi il server dal PC.";
        else if (server && gateOwnerStopped && gateAiPaused) message = "Il server è stato spento di proposito e anche il motore AI era spento. Puoi riaccendere tutto o solo il server.";
        else if (server && gateOwnerStopped) message = "Il server è stato spento di proposito. Riaccenderlo lo rimette in funzione e riattiva il riavvio automatico.";
        else if (server) message = "Il PC è acceso ma il server non risponde. Puoi riaccenderlo da qui.";
        else message = "Sto controllando se il PC e il server sono raggiungibili.";
        TextView detail = ui.text(message, 14, NexusUi.MUTED);
        detail.setGravity(Gravity.CENTER);
        detail.setLineSpacing(ui.dp(2), 1f);
        detail.setPadding(ui.dp(18), 0, ui.dp(18), ui.dp(26));
        content.addView(detail, new LinearLayout.LayoutParams(-1, -2));

        boolean starting = gateKind == SERVER_STARTING || rescueStartInFlight;
        // Senza punto di ripristino sul PC il pulsante non potrebbe mai funzionare:
        // resta solo il messaggio che indica di riaccendere il server dal PC.
        if (server && (gateRescueAvailable || starting)) {
            // Con il motore AI spento dal proprietario: «Accendi tutto» (server e AI) oppure solo il server.
            boolean offerAll = gateAiPaused && !starting;
            Button start = ui.action(starting ? "Avvio in corso…" : offerAll ? "Accendi tutto" : "Riaccendi il server", "power", Color.rgb(211, 242, 241), true, false);
            start.setEnabled(!starting);
            start.setContentDescription(starting ? "Avvio del server in corso" : offerAll ? "Riaccendi il server e il motore AI sul PC" : "Riaccendi il server NexusNXS sul PC");
            start.setOnClickListener(v -> startServerFromGate(offerAll));
            start.setMinHeight(ui.dp(56));
            LinearLayout.LayoutParams startParams = new LinearLayout.LayoutParams(-1, -2);
            startParams.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(10));
            content.addView(start, startParams);
            if (offerAll) {
                Button onlyServer = ui.action("Solo il server, AI spenta", "services", Color.rgb(142, 211, 211), false, false);
                onlyServer.setContentDescription("Riaccendi il server lasciando spento il motore AI");
                onlyServer.setOnClickListener(v -> startServerFromGate(false));
                onlyServer.setMinHeight(ui.dp(50));
                LinearLayout.LayoutParams onlyParams = new LinearLayout.LayoutParams(-1, -2);
                onlyParams.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(10));
                content.addView(onlyServer, onlyParams);
            }
        }
        // PC spento: dal Wi-Fi di casa Control lo riaccende con il Wake-on-LAN (scheda memorizzata dal server).
        if (gateKind == PC_OFFLINE && WakeOnLan.known(ui.context()) && !waking) {
            boolean local = WakeOnLan.onLocalNetwork(ui.context());
            Button wake = ui.action(wakeInFlight ? "Invio del segnale…" : wakeUnanswered ? "Riprova l'accensione" : "Accendi il PC", "power", Color.rgb(211, 242, 241), true, false);
            wake.setEnabled(local && !wakeInFlight);
            wake.setContentDescription(local ? "Accendi il PC dalla rete di casa" : "Accensione del PC disponibile solo dal Wi-Fi di casa");
            wake.setOnClickListener(v -> wakePc());
            wake.setMinHeight(ui.dp(56));
            LinearLayout.LayoutParams wakeParams = new LinearLayout.LayoutParams(-1, -2);
            wakeParams.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(6));
            content.addView(wake, wakeParams);
            TextView wakeNote = ui.text(local ? (wakeUnanswered ? "Windows è pronto: controlla nel BIOS «Power On By PCI-E» attivo ed «ErP» disattivato, e il cavo di rete."
                    : "Funziona se il PC è collegato via cavo e il Wake-on-LAN è attivo nel BIOS.")
                : "Collegati al Wi-Fi di casa per accendere il PC.", 12, NexusUi.MUTED);
            wakeNote.setGravity(Gravity.CENTER);
            wakeNote.setPadding(ui.dp(24), 0, ui.dp(24), ui.dp(12));
            content.addView(wakeNote, new LinearLayout.LayoutParams(-1, -2));
        }
        Button retry = ui.action("Riprova", "restart", Color.rgb(142, 211, 211), false, false);
        // Riprova anticipa il prossimo controllo; se uno è già in corso, non ne parte un secondo.
        retry.setOnClickListener(v -> probeGate());
        // Altezza minima fissa, ma il pulsante cresce con il font fino al 200%.
        retry.setMinHeight(ui.dp(50));
        retry.setMinWidth(ui.dp(196));
        boolean fullWidth = server || (gateKind == PC_OFFLINE && WakeOnLan.known(ui.context()));
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(fullWidth ? -1 : -2, -2);
        if (fullWidth) retryParams.setMargins(ui.dp(26), 0, ui.dp(26), 0);
        retryParams.gravity = Gravity.CENTER_HORIZONTAL;
        content.addView(retry, retryParams);

        pulseLine = ui.text("", 13, NexusUi.MUTED);
        pulseLine.setGravity(Gravity.CENTER);
        pulseLine.setPadding(ui.dp(24), ui.dp(16), ui.dp(24), 0);
        // Cambia ogni secondo: TalkBack non deve rileggerla, il titolo resta la regione viva.
        pulseLine.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_NONE);
        content.addView(pulseLine, new LinearLayout.LayoutParams(-1, -2));
        main.removeCallbacks(tick);
        updatePulseLine();

        TextView lock = ui.text("Le altre funzioni di Control tornano da sole appena il server è online.", 12, Color.rgb(134, 158, 160));
        lock.setGravity(Gravity.CENTER);
        lock.setPadding(ui.dp(24), ui.dp(10), ui.dp(24), 0);
        content.addView(lock, new LinearLayout.LayoutParams(-1, -2));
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
                gateKind = SERVER_OFFLINE;
                gateRescueAvailable = false;
            } else {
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
     * Accensione del PC: biometria, pacchetto magico sulla rete di casa, poi fase «Accensione» con controlli
     * ogni 3 secondi per 3 minuti. Il varco entra da solo appena il PC risponde, oppure dice che non ha risposto.
     */
    private void wakePc() {
        if (wakeInFlight || waking() || gateKind != PC_OFFLINE) return;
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
                    Toast.makeText(ui.context(), "Segnale non inviato: controlla di essere sul Wi-Fi di casa.", Toast.LENGTH_LONG).show();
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
