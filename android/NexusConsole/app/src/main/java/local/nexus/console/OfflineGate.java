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
 * Varco offline: nessuna funzione resta accessibile finché il server non
 * risponde. Sostituisce l'intero contenuto e nasconde navigazione e dock.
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
    private boolean gateProbeInFlight;
    private boolean rescueStartInFlight;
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
        String key = gateKind + ":" + gateRescueAvailable + ":" + gateOwnerStopped + ":" + rescueStartInFlight
            + ":" + (config.screenWidthDp > config.screenHeightDp);
        if (key.equals(renderedGateKey) && isRendered() && shell.content.getChildCount() > 0) return;
        shell.swapContent(this::buildGate);
        renderedGateKey = key;
        renderedGeneration = shell.contentGeneration();
    }

    private void buildGate() {
        shell.content.setGravity(Gravity.CENTER);
        boolean server = gateKind == SERVER_OFFLINE || gateKind == SERVER_STARTING;
        NexusGateView gate = new NexusGateView(ui.context(), ui.motion(), gateKind);
        gate.setContentDescription(gateKind == PC_OFFLINE ? "PC non raggiungibile"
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

        TextView chip = ui.chip(gateKind == PC_OFFLINE ? "NEXUS · OFFLINE"
                : gateKind == SERVER_STARTING ? "NEXUS · AVVIO" : server ? "NEXUS · SERVER SPENTO" : "NEXUS · VERIFICA",
            server ? Color.rgb(246, 205, 160) : Color.rgb(150, 178, 180),
            server ? Color.rgb(28, 20, 12) : Color.rgb(9, 22, 24),
            server ? Color.argb(70, 246, 190, 128) : Color.argb(40, 132, 190, 192));
        LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(-2, -2);
        chipParams.gravity = Gravity.CENTER_HORIZONTAL;
        chipParams.bottomMargin = ui.dp(14);
        content.addView(chip, chipParams);

        TextView title = ui.bold(ui.text(gateKind == PC_OFFLINE ? "PC non raggiungibile"
            : gateKind == SERVER_STARTING ? "Riaccensione in corso"
            : server ? "Server NexusNXS spento" : "Verifica del collegamento", 23, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        title.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(10));
        content.addView(title, new LinearLayout.LayoutParams(-1, -2));

        String message;
        if (gateKind == PC_OFFLINE) message = "Il computer è spento, in sospensione o fuori dalla rete privata. Control si riconnette da solo appena torna disponibile.";
        else if (gateKind == SERVER_STARTING) message = "Il server si sta avviando sul PC. Il primo avvio può richiedere qualche minuto: Control entra da solo appena è pronto.";
        else if (server && !gateRescueAvailable) message = "Il PC è acceso ma il server non risponde e il collegamento desktop non è attivo. Riaccendi il server dal PC.";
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
            Button start = ui.action(starting ? "Avvio in corso…" : "Riaccendi il server", "power", Color.rgb(211, 242, 241), true, false);
            start.setEnabled(!starting);
            start.setContentDescription(starting ? "Avvio del server in corso" : "Riaccendi il server NexusNXS sul PC");
            start.setOnClickListener(v -> startServerFromGate());
            start.setMinHeight(ui.dp(56));
            LinearLayout.LayoutParams startParams = new LinearLayout.LayoutParams(-1, -2);
            startParams.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(10));
            content.addView(start, startParams);
        }
        Button retry = ui.action("Riprova", "restart", Color.rgb(142, 211, 211), false, false);
        // Riprova anticipa il prossimo controllo; se uno è già in corso, non ne parte un secondo.
        retry.setOnClickListener(v -> probeGate());
        // Altezza minima fissa, ma il pulsante cresce con il font fino al 200%.
        retry.setMinHeight(ui.dp(50));
        retry.setMinWidth(ui.dp(196));
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(server ? -1 : -2, -2);
        if (server) retryParams.setMargins(ui.dp(26), 0, ui.dp(26), 0);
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

        TextView lock = ui.text("Le funzioni di Control restano bloccate finché il server non torna online.", 12, Color.rgb(134, 158, 160));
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
                gateRescueAvailable = result.optBoolean("canStart") || "starting".equals(core) || result.optLong("retryAfterMs") > 0;
                if ("online".equals(core)) {
                    // Il server è tornato: si rientra subito, senza attendere il backoff
                    // (al massimo una volta ogni pochi secondi se il Core è lento).
                    long now = SystemClock.elapsedRealtime();
                    if (now - lastGateFastReconnectAt > 5_000L) {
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
            }
            renderGate();
            long next = gateKind == SERVER_STARTING ? 2_500L : gateKind == SERVER_OFFLINE ? 6_000L : 9_000L;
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
        String next = gateProbeInFlight || remaining <= 0 ? "Controllo in corso…" : "Nuovo controllo tra " + remaining + " s";
        long contact = host.lastContactAt(), now = System.currentTimeMillis();
        String last = contact <= 0 ? ""
            : now - contact < 60_000L ? " · ultimo contatto meno di un minuto fa"
            : " · ultimo contatto " + android.text.format.DateUtils.getRelativeTimeSpanString(contact, now,
                android.text.format.DateUtils.MINUTE_IN_MILLIS);
        pulseLine.setText(next + last);
        main.postDelayed(tick, 1_000L);
    }

    private void startServerFromGate() {
        if (rescueStartInFlight || !gateRescueAvailable || gateKind != SERVER_OFFLINE) return;
        authenticator.authenticateThen(() -> {
            if (!gateOnScreen()) return;
            rescueStartInFlight = true;
            renderGate();
            session.rescueRequest("POST", "/rescue/challenge", json("purpose", "server-start"), (status, challenge) -> {
                if (status != 201 || challenge == null) { rescueStartFailed(challenge); return; }
                JSONObject body = new JSONObject();
                try {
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
