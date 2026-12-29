package local.nexus.console;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Il collegamento dell’assistente: si apre con la firma della chiave del dispositivo e riceve un permesso a tempo, tenuto solo in
 * memoria. Passa dalle stesse strade di Control ({@link LinkRoute}): rete privata o casa.
 */
final class AssistantLink {
    /** @param status codice HTTP, -1 se il PC non ha risposto. */
    interface Answer { void accept(int status, JSONObject value); }

    interface Listening {
        void onStart();
        /** Che cosa sta facendo il PC, già in parole da dire. */
        void onPhase(String say);
        void onToken(String token);
        void onEnd(String message);
        void onFailed(int status, JSONObject value);
    }

    private static final String ROOT = "/api/console/assistant/";
    private static final int PATIENCE_MS = 60_000;
    private static final java.util.regex.Pattern VOICE = java.util.regex.Pattern.compile("audio/pcm;\\s*rate=(\\d{4,5});\\s*channels=([12])");

    private final ConsoleSession session;
    private final ConsoleSession.Host host;
    private final ExecutorService lanes = Executors.newFixedThreadPool(3);
    private volatile String pass = "";
    private volatile HttpURLConnection talking;
    private volatile int talk;

    AssistantLink(ConsoleSession session, ConsoleSession.Host host) {
        this.session = session;
        this.host = host;
    }

    void open(Answer done) {
        session.requestWithProof("assistant", ROOT + "open", new JSONObject(), result -> {
            pass = result.optString("pass");
            done.accept(201, result);
        }, true, () -> done.accept(-1, null));
    }

    /** Si cambia discorso: da qui in poi il PC non trascina ciò che si diceva prima. */
    void afresh() { json("afresh", new JSONObject(), (status, value) -> { }); }

    void understand(String text, Answer done) { json("understand", ConsoleSession.json("text", text), done); }

    void hear(byte[] wave, Answer done) { run(() -> {
        Reply reply = post("hear", wave, "audio/wav");
        deliver(reply, done);
    }, done); }

    /** Una frase detta con la voce del PC, versata in {@code sound} mentre arriva. Da chiamare fuori dal thread dello schermo. */
    void voice(String text, AssistantSound sound, java.util.function.BooleanSupplier wanted) {
        JSONObject body = ConsoleSession.json("text", text);
        try { body.put("flow", true); } catch (org.json.JSONException impossible) { return; }
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        if (speak(bytes, sound, wanted)) { reopen(); speak(bytes, sound, wanted); }
    }

    /** true se il permesso era scaduto. */
    private boolean speak(byte[] body, AssistantSound sound, java.util.function.BooleanSupplier wanted) {
        for (String road : session.connectionCandidates()) {
            HttpURLConnection connection = null;
            boolean sounding = false;
            try {
                connection = dress(road + ROOT + "say", body, "application/json");
                int status = connection.getResponseCode();
                if (status != 200) return new Reply(status, read(connection.getErrorStream())).closed();
                java.util.regex.Matcher kind = VOICE.matcher(String.valueOf(connection.getContentType()));
                if (!kind.matches()) return false;
                sound.begin(Integer.parseInt(kind.group(1)), Integer.parseInt(kind.group(2)));
                byte[] block = new byte[8_192];
                try (InputStream input = connection.getInputStream()) {
                    for (int count; (count = input.read(block)) > 0; ) {
                        if (!wanted.getAsBoolean()) { connection.disconnect(); return false; }
                        sounding = true;
                        sound.add(block, count);
                    }
                }
                return false;
            } catch (Exception lost) { if (sounding) return false; /* altrimenti si prova la strada dopo */ }
            finally { session.release(connection); }
        }
        return false;
    }

    private void json(String route, JSONObject body, Answer done) {
        run(() -> deliver(post(route, body.toString().getBytes(StandardCharsets.UTF_8), "application/json"), done), done);
    }

    private void run(Runnable work, Answer done) {
        try { lanes.execute(work); } catch (RejectedExecutionException closing) { done.accept(-1, null); }
    }

    private void deliver(Reply reply, Answer done) {
        JSONObject value = reply.json();
        host.runOnUi(() -> done.accept(reply.status, value));
    }

    // #region Una domanda, la risposta parola per parola

    void ask(JSONObject body, Listening listening) { listen("ask", body, listening); }

    /** La risposta cominciata su un altro dispositivo continua qui. */
    void takeOver(Listening listening) { listen("follow", new JSONObject(), listening); }

    private void listen(String route, JSONObject body, Listening listening) {
        int mine = ++talk;
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        try { lanes.execute(() -> follow(mine, route, bytes, listening, true)); }
        catch (RejectedExecutionException closing) { /* NexusNXS si sta chiudendo */ }
    }

    /** Smette di ascoltare la risposta: chiudendo il collegamento il PC smette di scriverla. */
    void hush() {
        talk++;
        HttpURLConnection open = talking;
        talking = null;
        if (open != null) new Thread(open::disconnect, "nexus-assistant-hush").start();
    }

    private void follow(int mine, String route, byte[] body, Listening listening, boolean again) {
        Reply failed = new Reply(-1, null);
        for (String road : session.connectionCandidates()) {
            if (mine != talk) return;
            HttpURLConnection connection = null;
            boolean sent = false;
            try {
                connection = dress(road + ROOT + route, body, "application/json");
                talking = connection;
                sent = true;
                int status = connection.getResponseCode();
                if (status != 200) { failed = new Reply(status, read(connection.getErrorStream())); break; }
                try (BufferedReader input = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while (mine == talk && (line = input.readLine()) != null) if (!line.isEmpty() && said(mine, new JSONObject(line), listening)) return;
                }
                failed = new Reply(-1, null);
                break;
            } catch (Exception lost) {
                if (mine != talk) return;
                // La domanda è partita: ripeterla da un'altra strada la farebbe due volte.
                if (sent) break;
            } finally {
                session.release(connection);
                if (talking == connection) talking = null;
            }
        }
        if (mine != talk) return;
        if (again && failed.closed()) { reopen(); follow(mine, route, body, listening, false); return; }
        Reply reply = failed;
        host.runOnUi(() -> { if (mine == talk) listening.onFailed(reply.status, reply.json()); });
    }

    /** true se la risposta è finita. */
    private boolean said(int mine, JSONObject event, Listening listening) {
        String type = event.optString("type");
        boolean ends = "complete".equals(type) || "error".equals(type);
        host.runOnUi(() -> {
            if (mine != talk) return;
            if ("start".equals(type)) listening.onStart();
            else if ("phase".equals(type)) { if (!event.optString("say").isEmpty()) listening.onPhase(event.optString("say")); }
            else if ("token".equals(type)) listening.onToken(event.optString("token"));
            else if ("complete".equals(type)) listening.onEnd(event.optString("message"));
            else if ("error".equals(type)) listening.onFailed(200, event);
        });
        return ends;
    }

    // #endregion

    // #region Il discorso è uno solo

    private static final long BREATH_MS = 5_000L;
    private volatile int guard;
    private volatile HttpURLConnection guarding;

    /** Aspetta, senza chiedere di continuo, che il discorso passi a un altro dispositivo. */
    void guard(Runnable moved) {
        unguard();
        int mine = guard;
        Thread waits = new Thread(() -> {
            while (mine == guard) {
                int answer = held(mine);
                if (mine != guard) return;
                if (answer > 0) { host.runOnUi(() -> { if (mine == guard) moved.run(); }); return; }
                if (answer < 0) try { Thread.sleep(BREATH_MS); } catch (InterruptedException closing) { return; }
            }
        }, "nexus-assistant-floor");
        waits.setDaemon(true);
        waits.start();
    }

    void unguard() {
        guard++;
        HttpURLConnection open = guarding;
        guarding = null;
        if (open != null) new Thread(open::disconnect, "nexus-assistant-hush").start();
    }

    /** 1 se è passato altrove, 0 se è ancora qui, -1 se il PC non ha risposto. */
    private int held(int mine) {
        for (String road : session.connectionCandidates()) {
            if (mine != guard) return 0;
            HttpURLConnection connection = null;
            try {
                connection = dress(road + ROOT + "floor", new byte[] { '{', '}' }, "application/json");
                guarding = connection;
                if (mine != guard) return 0;
                if (connection.getResponseCode() != 200) return -1;
                return new Reply(200, read(connection.getInputStream())).json().optBoolean("moved") ? 1 : 0;
            } catch (Exception silent) { /* si prova la strada dopo */ }
            finally { session.release(connection); if (guarding == connection) guarding = null; }
        }
        return -1;
    }

    // #endregion

    // #region Richieste

    private static final class Reply {
        final int status;
        final byte[] body;

        Reply(int status, byte[] body) { this.status = status; this.body = body; }

        JSONObject json() {
            try { return new JSONObject(new String(body, StandardCharsets.UTF_8)); } catch (Exception other) { return new JSONObject(); }
        }

        /** Il permesso è scaduto o il server è ripartito. */
        boolean closed() { return status == 403 && "ASSISTANT_CLOSED".equals(json().optString("code")); }
    }

    private Reply post(String route, byte[] body, String type) {
        Reply reply = attempt(route, body, type);
        if (!reply.closed()) return reply;
        reopen();
        return attempt(route, body, type);
    }

    private Reply attempt(String route, byte[] body, String type) {
        for (String road : session.connectionCandidates()) {
            HttpURLConnection connection = null;
            try {
                connection = dress(road + ROOT + route, body, type);
                int status = connection.getResponseCode();
                return new Reply(status, read(status < 300 ? connection.getInputStream() : connection.getErrorStream()));
            } catch (Exception silent) { /* si prova la strada dopo */ }
            finally { session.release(connection); }
        }
        return new Reply(-1, null);
    }

    private void reopen() {
        java.util.concurrent.CountDownLatch opened = new java.util.concurrent.CountDownLatch(1);
        host.runOnUi(() -> open((status, value) -> opened.countDown()));
        try { opened.await(12, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException closing) { Thread.currentThread().interrupt(); }
    }

    private HttpURLConnection dress(String url, byte[] body, String type) throws IOException {
        HttpURLConnection connection = session.connect(url);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestMethod("POST");
        connection.setReadTimeout(PATIENCE_MS);
        connection.setRequestProperty("Authorization", "Bearer " + session.token());
        connection.setRequestProperty("X-Nexus-Assistant", pass);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", type);
        connection.setFixedLengthStreamingMode(body.length);
        try (OutputStream output = connection.getOutputStream()) { output.write(body); }
        return connection;
    }

    private static byte[] read(InputStream stream) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        if (stream != null) try (InputStream input = stream) {
            byte[] block = new byte[16_384];
            for (int count; (count = input.read(block)) > 0 && all.size() < 17_000_000; ) all.write(block, 0, count);
        }
        return all.toByteArray();
    }

    // #endregion

    void shutdown() {
        unguard();
        hush();
        lanes.shutdownNow();
    }
}