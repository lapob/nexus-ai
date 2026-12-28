package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Sessione privata con la workstation: token cifrato (SecureTokenStore) con
 * rotazione giornaliera, identità hardware (DeviceIdentityStore) che firma ogni
 * comando sensibile, e tutte le richieste HTTPS verso gli ingressi configurati.
 *
 * Nessuna classe dell'interfaccia apre connessioni da sé: passano tutte da qui,
 * così redirect disabilitati, timeout e gestione del 401 restano in un punto.
 */
final class ConsoleSession {
    interface Host {
        boolean isForeground();
        boolean isClosed();
        void runOnUi(Runnable action);
        /** Una lettura periodica è arrivata: chi disegna può aspettare che la pagina sia ferma. */
        default void whenCalm(Runnable action) { runOnUi(action); }
        /** Nessun ingresso ha risposto: mostrare il varco offline. */
        void onConnectionLost();
        /** Il PC c'è, ma ha detto no a questo comando: di norma non è un motivo per lasciare la pagina. */
        default void onRefused(boolean command) { onConnectionLost(); }
        /** Bootstrap riuscito: aprire la superficie autenticata. */
        void onSignedIn();
        /** Scollegato per scelta: niente associazione automatica finché non si tocca «Collega di nuovo». */
        void onUserDisconnected();
        /** Primo collegamento: il proprietario deve dire sì sul PC o da un dispositivo già collegato, dove vede lo stesso numero. */
        default void onApprovalNeeded(String code) { }
    }

    interface ObjectCallback { void accept(JSONObject value); }
    interface RescueCallback { void accept(int status, JSONObject value); }

    private final ExecutorService network = Executors.newFixedThreadPool(2);
    /** Corsia riservata ai comandi firmati: spegni, riavvia e conferme non aspettano gli aggiornamenti di stato. */
    private final ExecutorService commands = Executors.newFixedThreadPool(2);
    /** Aprire un programma può durare secondi: più aperture insieme non devono occupare la corsia di spegni e riavvia. */
    private final ExecutorService launches = Executors.newFixedThreadPool(4);
    /** I file hanno la loro corsia: un invio lungo non rallenta mai i comandi. */
    private final ExecutorService transfers = Executors.newSingleThreadExecutor();
    /** Sfide del server già pronte per uno scopo (preparate mentre l'utente legge la conferma): valgono 90 s, si usano entro 60. */
    private final java.util.Map<String, JSONObject> readyChallenges = new java.util.concurrent.ConcurrentHashMap<>();
    private static final long READY_CHALLENGE_MS = 60_000;
    private final Set<HttpURLConnection> activeConnections = ConcurrentHashMap.newKeySet();
    private final Context context;
    private final SharedPreferences preferences;
    private final SecureTokenStore secureTokenStore;
    private final DeviceIdentityStore deviceIdentityStore;
    private final Host host;
    private volatile String token;
    private volatile String serverUrl;
    private boolean sessionRotationInFlight;
    private boolean bootstrapInFlight;

    ConsoleSession(Context context, SharedPreferences preferences, Host host) {
        this.context = context.getApplicationContext();
        this.preferences = preferences;
        this.host = host;
        secureTokenStore = new SecureTokenStore(context);
        deviceIdentityStore = new DeviceIdentityStore(context);
        token = secureTokenStore.read();
        // Un token senza identità hardware registrata non viene mai riusato.
        if (!token.isEmpty() && !preferences.getBoolean("identityEnrolled", false)) {
            token = "";
            secureTokenStore.clear();
        }
        serverUrl = preferences.getString("serverUrl", "");
    }

    String token() { return token; }
    boolean signedIn() { return !token.isEmpty(); }
    boolean rotationInFlight() { return sessionRotationInFlight; }

    // #region Credenziali: bootstrap, rotazione, revoca

    boolean userDisconnected() { return preferences.getBoolean("userDisconnected", false); }

    /** Accesso tolto da un altro dispositivo: il server rifiuta questa chiave finché il proprietario non la riammette. */
    boolean revoked() { return preferences.getBoolean("accessRevoked", false); }

    /** La richiesta di collegamento ha ricevuto un no. */
    boolean refused() { return preferences.getBoolean("accessRefused", false); }

    private void onRevoked(boolean refused) {
        preferences.edit().putBoolean("userDisconnected", true).putBoolean("accessRevoked", !refused).putBoolean("accessRefused", refused).apply();
        if (host.isForeground()) host.onUserDisconnected();
    }

    /** «Collega di nuovo» dopo «Scollega»: da qui torna l'associazione automatica via Tailscale. */
    void reconnectByUser() {
        preferences.edit().remove("userDisconnected").remove("accessRevoked").remove("accessRefused").apply();
        bootstrapConsole();
    }

    void bootstrapConsole() {
        if (bootstrapInFlight || host.isClosed() || !token.isEmpty()) return;
        // Scollegato dal proprietario: ri-associarsi da soli annullerebbe la scelta (e creerebbe un nuovo dispositivo).
        if (userDisconnected()) { if (host.isForeground()) host.onUserDisconnected(); return; }
        bootstrapInFlight = true;
        JSONObject enrollment;
        try { enrollment = deviceIdentityStore.enrollment(); }
        catch (Exception error) { bootstrapInFlight = false; if (host.isForeground()) host.onConnectionLost(); return; }
        JSONObject bootstrapBody = json("deviceName", android.os.Build.MODEL);
        try { bootstrapBody.put("deviceIdentity", enrollment); }
        catch (Exception ignored) { bootstrapInFlight = false; return; }
        askAdmission(bootstrapBody);
    }

    private static final long APPROVAL_POLL_MS = 2_500L;
    private final android.os.Handler clock = new android.os.Handler(android.os.Looper.getMainLooper());

    /**
     * Ogni passo porta la firma della chiave hardware su una sfida nuova del server. Finché il proprietario non risponde
     * si richiede ogni pochi secondi; con Control in secondo piano ci si ferma e si riprende al ritorno.
     */
    private void askAdmission(JSONObject body) {
        request("POST", "/api/console/bootstrap", body, false, result -> {
            JSONObject challenge = result.optJSONObject("challenge");
            if (challenge != null) {
                boolean waiting = "approval-required".equals(result.optString("status"));
                if (waiting && !host.isForeground()) { bootstrapInFlight = false; return; }
                if (waiting) host.onApprovalNeeded(result.optString("code"));
                clock.postDelayed(() -> {
                    if (host.isClosed() || !host.isForeground()) { bootstrapInFlight = false; return; }
                    try {
                        body.put("deviceProof", new JSONObject().put("challengeId", challenge.optString("challengeId"))
                            .put("signature", deviceIdentityStore.signPayload(challenge.optString("payload"))));
                        askAdmission(body);
                    } catch (Exception error) { bootstrapInFlight = false; if (host.isForeground()) host.onConnectionLost(); }
                }, waiting ? APPROVAL_POLL_MS : 0L);
                return;
            }
            bootstrapInFlight = false;
            token = result.optString("token");
            if (token.isEmpty()) { if (host.isForeground()) host.onConnectionLost(); return; }
            secureTokenStore.write(token);
            JSONObject identity = result.optJSONObject("identity");
            preferences.edit().putBoolean("identityEnrolled", identity != null && identity.optBoolean("enrolled")).apply();
            preferences.edit().putLong("tokenRotatedAt", System.currentTimeMillis()).apply();
            if (host.isForeground()) host.onSignedIn();
        }, false, () -> bootstrapInFlight = false);
    }

    /** Ruota il token una volta al giorno; true se una rotazione è in corso. */
    boolean rotateSessionIfDue(Runnable completed) {
        if (sessionRotationInFlight) return true;
        if (token.isEmpty() || System.currentTimeMillis() - preferences.getLong("tokenRotatedAt", 0L) < 86_400_000L) return false;
        sessionRotationInFlight = true;
        request("POST", "/api/session/rotate", new JSONObject(), true, result -> {
            sessionRotationInFlight = false;
            String rotated = result.optString("token");
            if (!rotated.isEmpty()) {
                token = rotated;
                secureTokenStore.write(token);
                preferences.edit().putLong("tokenRotatedAt", result.optLong("rotatedAt", System.currentTimeMillis())).apply();
            }
            completed.run();
        }, true, () -> { sessionRotationInFlight = false; completed.run(); });
        return true;
    }

    /**
     * Il server ha rifiutato la credenziale. Si cancella solo se è ancora
     * quella inviata: un 401 tardivo non cancella il token di una rotazione.
     */
    /** Questo dispositivo è stato scollegato dal server per scelta: credenziale cancellata, nessuna ri-associazione da sola. */
    void forget() {
        preferences.edit().putBoolean("userDisconnected", true).apply();
        rejectSession(token);
    }

    void rejectSession(String requestToken) {
        if (!requestToken.equals(token)) return;
        token = "";
        secureTokenStore.clear();
        bootstrapConsole();
    }

    String signPayload(String payload) throws Exception {
        return deviceIdentityStore.signPayload(payload);
    }

    // #endregion

    // #region Richieste

    /**
     * I comandi di apertura sono operazioni best-effort distinte dalla sonda di
     * raggiungibilita. L'applicazione desktop puo impiegare alcuni secondi ad
     * avviarsi: un timeout della conferma non deve distruggere la dashboard,
     * invalidare la sessione o mostrare falsamente il PC come offline.
     */
    void requestCommandWithProof(String purpose, String path, JSONObject body, ObjectCallback done, Runnable onFailure) {
        requestWithProof(purpose, path, body, done, true, () -> {
            if (onFailure != null) onFailure.run();
        });
    }

    void requestWithProof(String purpose, String path, JSONObject body, ObjectCallback done) {
        requestWithProof(purpose, path, body, done, false, () -> { });
    }

    /** Chiede in anticipo la sfida per un comando firmato: al tocco di conferma resta un solo scambio con il server. */
    void prefetchProof(String purpose) {
        JSONObject ready = readyChallenges.get(purpose);
        if (ready != null && System.currentTimeMillis() - ready.optLong("_readyAt") < READY_CHALLENGE_MS / 2) return;
        request("POST", "/api/device/challenge", json("purpose", purpose), true, challenge -> {
            try { challenge.put("_readyAt", System.currentTimeMillis()); readyChallenges.put(purpose, challenge); } catch (Exception ignored) { }
        }, true, () -> { });
    }

    /**
     * Ogni comando sensibile porta la firma della chiave hardware su una sfida del server. La chiave protetta risponde in
     * decine di millisecondi: si firma sempre fuori dal thread dello schermo, che intanto continua ad animare.
     */
    void requestWithProof(String purpose, String path, JSONObject body, ObjectCallback done, boolean silentFailure, Runnable onFailure) {
        if (host.isClosed() || commands.isShutdown()) return;
        JSONObject ready = readyChallenges.remove(purpose);
        if (ready == null || System.currentTimeMillis() - ready.optLong("_readyAt") >= READY_CHALLENGE_MS) { signAfresh(purpose, path, body, done, silentFailure, onFailure); return; }
        try {
            commands.execute(() -> {
                try { seal(body, ready); } catch (Exception unusable) { signAfresh(purpose, path, body, done, silentFailure, onFailure); return; }
                request("POST", path, body, true, done, silentFailure, onFailure, () -> requestWithProof(purpose, path, body, done, silentFailure, onFailure), false);
            });
        } catch (RejectedExecutionException closing) { /* Control si sta chiudendo */ }
    }

    private void signAfresh(String purpose, String path, JSONObject body, ObjectCallback done, boolean silentFailure, Runnable onFailure) {
        request("POST", "/api/device/challenge", json("purpose", purpose), true, challenge -> {
            try { seal(body, challenge); } catch (Exception error) {
                host.runOnUi(() -> { onFailure.run(); if (!silentFailure && host.isForeground()) host.onConnectionLost(); });
                return;
            }
            request("POST", path, body, true, done, silentFailure, onFailure);
        }, silentFailure, onFailure, null, true);
    }

    private void seal(JSONObject body, JSONObject challenge) throws Exception {
        body.put("deviceProof", new JSONObject().put("challengeId", challenge.optString("challengeId"))
            .put("signature", deviceIdentityStore.signPayload(challenge.optString("payload"))));
    }

    void request(String method, String path, JSONObject body, boolean authenticated, ObjectCallback done) {
        request(method, path, body, authenticated, done, false);
    }

    void request(String method, String path, JSONObject body, boolean authenticated, ObjectCallback done, boolean silentFailure) {
        request(method, path, body, authenticated, done, silentFailure, () -> { });
    }

    void request(String method, String path, JSONObject body, boolean authenticated, ObjectCallback done, boolean silentFailure, Runnable onFailure) {
        request(method, path, body, authenticated, done, silentFailure, onFailure, null, false);
    }

    /**
     * @param stale la sfida preparata prima non vale più (il server è ripartito): il comando non è stato eseguito e si può rifare.
     * @param aside la risposta serve a un altro passo, non allo schermo: arriva sul thread della rete.
     */
    private void request(String method, String path, JSONObject body, boolean authenticated, ObjectCallback done, boolean silentFailure, Runnable onFailure, Runnable stale, boolean aside) {
        if (host.isClosed() || network.isShutdown()) return;
        // Associa la risposta alla credenziale realmente inviata. Una richiesta
        // partita prima della rotazione puo ricevere 401 dopo che il token nuovo
        // e gia stato salvato: in quel caso non deve cancellare la sessione nuova.
        final String requestToken = authenticated ? token : "";
        try {
            boolean command = "POST".equals(method) && (path.startsWith("/api/device/challenge") || path.endsWith("/plan") || path.endsWith("/execute"));
            // Le attese lunghe non devono occupare le corsie delle letture.
            boolean launch = command && path.startsWith("/api/presence/") || path.contains("?wait=");
            (launch ? launches : command ? commands : network).execute(() -> {
                boolean answered = false, doubt = false;
                for (String candidate : connectionCandidates()) {
                    HttpURLConnection connection = null;
                    try {
                        connection = open(candidate + path, method, path.contains("/power/") ? 30000 : 10000, requestToken, body);
                        int status = connection.getResponseCode();
                        // «Un attimo»: il comando non è partito e la firma vale ancora, quindi si rimanda da solo.
                        for (int again = 0; status == 429 && authenticated && command && again < BUSY_TRIES && !host.isClosed(); again++) {
                            release(connection);
                            Thread.sleep(BUSY_MS << again);
                            connection = open(candidate + path, method, path.contains("/power/") ? 30000 : 10000, requestToken, body);
                            status = connection.getResponseCode();
                        }
                        String text = readBody(connection, status, Integer.MAX_VALUE);
                        // Una firma scaduta non è un accesso negato: la sessione resta, si rifà solo la firma.
                        boolean proof = text.contains("DEVICE_CHALLENGE_") || text.contains("DEVICE_SIGNATURE_");
                        if (status == 401 && !proof) {
                            host.runOnUi(() -> {
                                onFailure.run();
                                if (!authenticated) {
                                    if (!silentFailure && host.isForeground()) host.onConnectionLost();
                                    return;
                                }
                                if (sessionRotationInFlight && !"/api/session/rotate".equals(path)) return;
                                rejectSession(requestToken);
                            });
                            return;
                        }
                        boolean refused = text.contains("DEVICE_REFUSED") || text.contains("DEVICE_ADMISSION_LIMIT");
                        if ((status == 403 || status == 429) && !authenticated && (refused || text.contains("DEVICE_REVOKED"))) {
                            host.runOnUi(() -> { onFailure.run(); onRevoked(refused); });
                            return;
                        }
                        if (status < 200 || status >= 300) {
                            // La risposta è del PC, non di un passaggio in mezzo: chiederlo di nuovo da un'altra strada non serve.
                            answered = text.startsWith("{") && text.contains("\"error\"");
                            if (answered && !doubt && stale != null && text.contains("DEVICE_CHALLENGE_")) { host.runOnUi(stale); return; }
                            if (answered) break;
                            throw new Exception("unavailable");
                        }
                        JSONObject result = new JSONObject(text);
                        rememberServer(candidate);
                        if (aside) done.accept(result);
                        else if (silentFailure && "GET".equals(method)) host.whenCalm(() -> done.accept(result));
                        else host.runOnUi(() -> done.accept(result));
                        return;
                    } catch (Exception ignored) { doubt = true; }
                    finally { release(connection); }
                }
                final boolean refused = answered && authenticated;
                host.runOnUi(() -> {
                    onFailure.run();
                    if (silentFailure || !host.isForeground()) return;
                    if (refused) host.onRefused(!"GET".equals(method)); else host.onConnectionLost();
                });
            });
        } catch (RejectedExecutionException ignored) {
            // La chiusura dell'activity prevale su un refresh arrivato in ritardo.
        }
    }

    private static final int DELIVER_MS = 5_000, BUSY_TRIES = 3;
    private static final long BUSY_MS = 600L;

    /**
     * Un comando che si può ripetere senza farlo due volte: riporta solo com'è andata (-1 se nessuna strada ha risposto) e
     * non tocca mai la schermata. Chi lo manda decide se riprovare.
     */
    void deliver(String path, JSONObject body, RescueCallback done) {
        if (host.isClosed() || commands.isShutdown()) return;
        final String requestToken = token;
        try {
            commands.execute(() -> {
                int status = -1;
                JSONObject result = null;
                for (String candidate : connectionCandidates()) {
                    HttpURLConnection connection = null;
                    try {
                        connection = open(candidate + path, "POST", DELIVER_MS, requestToken, body);
                        int code = connection.getResponseCode();
                        JSONObject parsed = new JSONObject(readBody(connection, code, Integer.MAX_VALUE));
                        status = code;
                        result = parsed;
                        if (code < 300) rememberServer(candidate);
                        if (code < 300 || parsed.has("error")) break;
                    } catch (Exception silent) { /* si prova la strada dopo */ }
                    finally { release(connection); }
                }
                final int last = status;
                final JSONObject answer = result;
                host.runOnUi(() -> {
                    done.accept(last, answer);
                    if (last == 401 && !sessionRotationInFlight) rejectSession(requestToken);
                });
            });
        } catch (RejectedExecutionException closing) { /* Control si sta chiudendo */ }
    }

    /**
     * Richiesta al punto di ripristino del Desktop Bridge. A differenza di
     * request() non porta mai al varco offline né tocca la sessione: riporta
     * soltanto lo stato HTTP (-1 se nessun ingresso ha risposto).
     */
    void rescueRequest(String method, String path, JSONObject body, RescueCallback done) {
        if (host.isClosed() || network.isShutdown()) return;
        // Una domanda si fa a tutte le strade insieme; un comando a una per volta, perché parta una volta sola.
        if ("GET".equals(method)) { rescueRace(path, done); return; }
        final String requestToken = token;
        try {
            network.execute(() -> {
                int lastStatus = -1;
                JSONObject lastResult = null;
                for (String candidate : connectionCandidates()) {
                    HttpURLConnection connection = null;
                    try {
                        connection = open(candidate + path, method, 8000, requestToken, body);
                        int status = connection.getResponseCode();
                        String text = readBody(connection, status, 16_384);
                        JSONObject parsed = null;
                        try { parsed = new JSONObject(text); } catch (Exception ignored) { }
                        lastStatus = status;
                        lastResult = parsed;
                        if (status >= 200 && status < 300) break;
                    } catch (Exception error) { rescueFailure = failureReason(error); }
                    finally { release(connection); }
                }
                final int status = lastStatus;
                final JSONObject result = lastResult;
                host.runOnUi(() -> done.accept(status, result));
            });
        } catch (RejectedExecutionException ignored) { }
    }

    private void rescueRace(String path, RescueCallback done) {
        final String requestToken = token;
        final Set<HttpURLConnection> open = ConcurrentHashMap.newKeySet();
        final java.util.concurrent.atomic.AtomicInteger refused = new java.util.concurrent.atomic.AtomicInteger(-1);
        RoadRace.<JSONObject>run(connectionCandidates(), HEAD_START_MS, RESCUE_MS, road -> {
            HttpURLConnection connection = open(road + path, "GET", 5_000, requestToken, null);
            open.add(connection);
            try {
                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) { refused.set(status); throw new java.io.IOException("HTTP " + status); }
                return new JSONObject(readBody(connection, status, 16_384));
            } catch (Exception error) { if (refused.get() < 0) rescueFailure = failureReason(error); throw error; }
            finally { open.remove(connection); release(connection); }
        }, (road, answer) -> {
            host.runOnUi(() -> done.accept(200, answer));
            for (HttpURLConnection slow : open) slow.disconnect();
        }, () -> {
            host.runOnUi(() -> done.accept(refused.get(), null));
            for (HttpURLConnection slow : open) slow.disconnect();
        });
    }

    /** Vantaggio dell'ultima strada buona, e tempo massimo per trovarne una. */
    private static final long HEAD_START_MS = 350L, ROADS_MS = 12_000L, RESCUE_MS = 5_000L;
    /** All'ultima ricerca il PC ha risposto, ma non era pronto: è acceso e il server sta ripartendo. */
    private volatile boolean stirring;
    boolean stirring() { return stirring; }

    /**
     * Una lettura chiesta su tutte le strade insieme ({@link RoadRace}): la prima che risponde resta quella buona. Come
     * {@link #rescueRequest} non tocca la sessione; stato -1 se nessuna ha risposto.
     */
    void race(String path, RescueCallback done) {
        if (host.isClosed()) return;
        final String requestToken = token;
        final Set<HttpURLConnection> open = ConcurrentHashMap.newKeySet();
        final java.util.concurrent.atomic.AtomicBoolean heard = new java.util.concurrent.atomic.AtomicBoolean();
        RoadRace.<Object[]>run(connectionCandidates(), HEAD_START_MS, ROADS_MS, road -> {
            HttpURLConnection connection = open(road + path, "GET", 10_000, requestToken, null);
            open.add(connection);
            try {
                int status = connection.getResponseCode();
                heard.set(true);
                if (status != 200 && status != 401) throw new java.io.IOException("HTTP " + status);
                return new Object[] { status, status == 200 ? new JSONObject(readBody(connection, status, Integer.MAX_VALUE)) : null };
            } finally { open.remove(connection); release(connection); }
        }, (road, answer) -> {
            stirring = false;
            rememberServer(road);
            host.runOnUi(() -> done.accept((Integer) answer[0], (JSONObject) answer[1]));
            // Le altre strade non servono più.
            for (HttpURLConnection slow : open) slow.disconnect();
        }, () -> {
            stirring = heard.get();
            host.runOnUi(() -> done.accept(-1, null));
            for (HttpURLConnection slow : open) slow.disconnect();
        });
    }

    /** {@link #race} per la schermata aperta: una credenziale rifiutata chiude la sessione, come in {@link #request}. */
    void reach(String path, ObjectCallback done, Runnable onFailure) {
        final String requestToken = token;
        race(path, (status, value) -> {
            if (value != null) { done.accept(value); return; }
            onFailure.run();
            if (status == 401 && !sessionRotationInFlight) rejectSession(requestToken);
        });
    }

    /** Si sta passando dall'indirizzo di casa. */
    boolean atHome() { return !serverUrl.isEmpty() && serverUrl.equals(HomeLink.url(context)); }

    private volatile String rescueFailure = "";

    /** Perché l'ultima richiesta al Bridge non ha avuto risposta, in parole semplici. */
    String rescueFailure() { return rescueFailure; }

    private static String failureReason(Exception error) {
        if (error instanceof java.net.UnknownHostException) return "nome del PC non trovato: rete o VPN assenti";
        if (error instanceof java.net.SocketTimeoutException) return "nessuna risposta in tempo";
        if (error instanceof javax.net.ssl.SSLException) return "collegamento cifrato interrotto";
        if (error instanceof java.net.ConnectException) return "connessione rifiutata";
        return "rete non disponibile";
    }

    /** Connessione dalla rete giusta ({@link LinkRoute}), già registrata tra quelle da chiudere. */
    HttpURLConnection connect(String url) throws java.io.IOException {
        HttpURLConnection connection = LinkRoute.open(context, url);
        track(connection);
        return connection;
    }

    /** Connessione HTTPS senza redirect: un ingresso non può dirottare la credenziale. */
    private HttpURLConnection open(String url, String method, int readTimeout, String requestToken, JSONObject body) throws Exception {
        for (int again = 0; ; again++) {
            HttpURLConnection connection = connect(url);
            boolean linked = false;
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod(method);
                connection.setReadTimeout(readTimeout);
                connection.setRequestProperty("Accept", "application/json");
                if (!requestToken.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + requestToken);
                if (body != null) {
                    connection.setDoOutput(true);
                    connection.setRequestProperty("Content-Type", "application/json");
                }
                connection.connect();
                linked = true;
                if (body != null) try (OutputStream output = connection.getOutputStream()) { output.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
                return connection;
            } catch (Exception failed) {
                release(connection);
                // Caduta mentre ci si presentava: non è partito nulla, quindi rifarlo non esegue niente due volte.
                boolean dropped = !linked && (failed instanceof javax.net.ssl.SSLException || failed instanceof java.net.SocketException && !(failed instanceof java.net.ConnectException));
                if (!dropped || again >= RELINK_TRIES || host.isClosed()) throw failed;
                Thread.sleep(RELINK_MS << again);
            }
        }
    }

    private static final int RELINK_TRIES = 2;
    private static final long RELINK_MS = 120L;

    private static String readBody(HttpURLConnection connection, int status, int limit) throws Exception {
        InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
        StringBuilder text = new StringBuilder();
        if (stream != null) try (BufferedReader input = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line; while ((line = input.readLine()) != null && text.length() < limit) text.append(line);
        }
        return text.toString();
    }

    // #region Trasferimento di file

    interface Source { InputStream open() throws Exception; }
    interface Sink { OutputStream open() throws Exception; }
    interface Progress { void at(int percent); }
    interface Failure { void because(String message); }

    /** Un trasferimento in corso: annullarlo chiude la connessione e non lascia pezzi. */
    static final class Transfer {
        private volatile boolean cancelled;
        void cancel() { cancelled = true; }
    }

    private static final int TRANSFER_ATTEMPTS = 6;

    /** Invia a blocchi: se la rete cade, riparte dall'ultimo blocco arrivato davvero sul PC. */
    Transfer sendFile(Source source, String name, long size, Progress progress, Runnable done, Failure failure) {
        Transfer transfer = new Transfer();
        transfers.execute(() -> {
            String id = "", base = transferBase(), message = "";
            try (InputStream input = source.open()) {
                JSONObject answer = transferRequest(base, "POST", "/api/files", json("name", name, "size", size), null, 0);
                id = answer.optString("id");
                byte[] block = new byte[Math.max(64 * 1024, Math.min(16 * 1024 * 1024, answer.optInt("chunkBytes", 1024 * 1024)))];
                long received = 0;
                int shown = -1;
                while (!answer.optBoolean("done")) {
                    int length = 0;
                    while (length < block.length && received + length < size) {
                        int read = input.read(block, length, (int) Math.min(block.length - length, size - received - length));
                        if (read < 0) throw new IllegalStateException("il file è cambiato durante l'invio");
                        length += read;
                    }
                    int sent = 0;
                    for (int attempt = 0; sent < length; ) {
                        if (transfer.cancelled) throw new InterruptedException();
                        try {
                            answer = transferRequest(base, "PUT", "/api/files/" + id + "?offset=" + (received + sent), null, java.util.Arrays.copyOfRange(block, sent, length), length - sent);
                            long now = answer.optLong("received") - received;
                            if (now < sent || now > length) throw new IllegalStateException("il PC ha perso il filo");
                            sent = (int) now;
                        } catch (java.io.IOException dropped) {
                            if (++attempt >= TRANSFER_ATTEMPTS) throw dropped;
                            Thread.sleep(700L * attempt);
                        }
                    }
                    received += length;
                    int percent = size == 0 ? 100 : (int) (received * 100 / size);
                    if (percent != shown) { shown = percent; host.runOnUi(() -> progress.at(percent)); }
                }
                host.runOnUi(done);
                return;
            } catch (InterruptedException stopped) { message = ""; }
            catch (IllegalStateException refused) { message = refused.getMessage(); }
            catch (Exception error) { message = failureReason(error); }
            if (!id.isEmpty()) try { transferRequest(base, "DELETE", "/api/files/" + id, null, null, 0); } catch (Exception ignored) { }
            String reason = message;
            host.runOnUi(() -> failure.because(reason));
        });
        return transfer;
    }

    /** Scarica un file dell'elenco: è completo solo se arrivano tutti i byte annunciati. */
    Transfer receiveFile(String id, long size, Sink sink, Progress progress, Runnable done, Failure failure) {
        Transfer transfer = new Transfer();
        transfers.execute(() -> {
            HttpURLConnection connection = null;
            String message;
            try (OutputStream output = sink.open()) {
                connection = open(transferBase() + "/api/files/" + id, "GET", 30_000, token, null);
                if (connection.getResponseCode() != 200) throw new IllegalStateException("il file non c'è più sul PC");
                byte[] block = new byte[256 * 1024];
                long received = 0;
                int shown = -1, read;
                try (InputStream input = connection.getInputStream()) {
                    while ((read = input.read(block)) >= 0) {
                        if (transfer.cancelled) throw new InterruptedException();
                        output.write(block, 0, read);
                        received += read;
                        int percent = size == 0 ? 100 : (int) Math.min(100, received * 100 / size);
                        if (percent != shown) { shown = percent; host.runOnUi(() -> progress.at(percent)); }
                    }
                }
                if (received != size) throw new IllegalStateException("arrivato incompleto, riprova");
                output.flush();
                message = null;
            } catch (InterruptedException stopped) { message = ""; }
            catch (IllegalStateException refused) { message = refused.getMessage(); }
            catch (Exception error) { message = failureReason(error); }
            finally { release(connection); }
            String reason = message;
            host.runOnUi(() -> { if (reason == null) done.run(); else failure.because(reason); });
        });
        return transfer;
    }

    /**
     * Una risposta grande, con l'avanzamento misurato sui byte arrivati. Usa la corsia dei file: comandi e letture
     * continuano a passare. Prova gli stessi ingressi di {@link #request}.
     */
    void download(String path, long expectedBytes, Progress progress, ObjectCallback done, Failure failure) {
        if (host.isClosed() || transfers.isShutdown()) return;
        final String requestToken = token;
        transfers.execute(() -> {
            String reason = "rete non disponibile";
            for (String candidate : connectionCandidates()) {
                HttpURLConnection connection = null;
                try {
                    connection = open(candidate + path, "GET", 30_000, requestToken, null);
                    int status = connection.getResponseCode();
                    if (status != 200) { reason = status == 404 ? "versione non più disponibile" : "il PC non ha dato il pacchetto"; continue; }
                    java.io.ByteArrayOutputStream text = new java.io.ByteArrayOutputStream((int) Math.max(1_024L, Math.min(64L << 20, expectedBytes)));
                    byte[] block = new byte[64 * 1024];
                    int read, shown = -1;
                    try (InputStream input = connection.getInputStream()) {
                        while ((read = input.read(block)) >= 0) {
                            text.write(block, 0, read);
                            int percent = expectedBytes <= 0 ? 0 : (int) Math.min(100, text.size() * 100L / expectedBytes);
                            if (percent != shown) { shown = percent; host.runOnUi(() -> progress.at(percent)); }
                        }
                    }
                    JSONObject result = new JSONObject(text.toString("UTF-8"));
                    rememberServer(candidate);
                    host.runOnUi(() -> done.accept(result));
                    return;
                } catch (Exception error) { reason = failureReason(error); }
                finally { release(connection); }
            }
            String last = reason;
            host.runOnUi(() -> failure.because(last));
        });
    }

    private String transferBase() { return connectionCandidates().get(0); }

    private JSONObject transferRequest(String base, String method, String path, JSONObject body, byte[] block, int length) throws Exception {
        HttpURLConnection connection = null;
        try {
            connection = open(base + path, method, 60_000, token, body);
            if (block != null) {
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(length);
                connection.setRequestProperty("Content-Type", "application/octet-stream");
                try (OutputStream output = connection.getOutputStream()) { output.write(block, 0, length); }
            }
            int status = connection.getResponseCode();
            String text = readBody(connection, status, 16_384);
            JSONObject answer = text.isEmpty() ? new JSONObject() : new JSONObject(text);
            if (status >= 200 && status < 300) return answer;
            if (status >= 500 && status != 507) throw new java.io.IOException("HTTP " + status);
            throw new IllegalStateException(answer.optString("error", "il PC ha rifiutato il file"));
        } finally { release(connection); }
    }

    // #endregion

    void track(HttpURLConnection connection) { activeConnections.add(connection); }

    void release(HttpURLConnection connection) {
        if (connection == null) return;
        activeConnections.remove(connection);
        connection.disconnect();
    }

    // #endregion

    List<String> connectionCandidates() { return LinkRoute.candidates(context, serverUrl); }

    void rememberServer(String candidate) {
        serverUrl = candidate;
        preferences.edit().putString("serverUrl", serverUrl).apply();
    }

    static JSONObject json(Object... entries) {
        JSONObject value = new JSONObject();
        try { for (int index = 0; index + 1 < entries.length; index += 2) value.put(String.valueOf(entries[index]), entries[index + 1]); }
        catch (Exception ignored) { }
        return value;
    }

    boolean closed() { return host.isClosed(); }

    void shutdown() {
        for (HttpURLConnection connection : activeConnections) connection.disconnect();
        activeConnections.clear();
        network.shutdownNow();
        commands.shutdownNow();
        launches.shutdownNow();
        transfers.shutdownNow();
    }
}
