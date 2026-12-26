package local.nexus.console;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;

/**
 * Il suono che passa in ogni canale del mixer, adesso. Un solo collegamento, aperto solo mentre `wanted` dice che qualcuno
 * sta guardando: appena smette si chiude, e in silenzio il PC non manda nulla.
 */
final class LiveLevels {
    interface Watcher {
        boolean wanted();
        /** Livelli da 1 a 100 per canale; chi non c'è tace. */
        void onLevels(JSONObject levels);
    }

    /** Il PC manda almeno un battito ogni cinque secondi. */
    private static final int SILENCE_MS = 12_000;
    private static final long RETRY_MS = 3_000L;

    private final ConsoleSession session;
    private final android.os.Handler main;
    private final Watcher watcher;
    private final Runnable retry = this::follow;
    private volatile int turn;
    private volatile HttpURLConnection open;
    private boolean running;
    private long playUntil;

    LiveLevels(ConsoleSession session, android.os.Handler main, Watcher watcher) {
        this.session = session;
        this.main = main;
        this.watcher = watcher;
    }

    /** Da chiamare quando può essere cambiato ciò che si vede: apre, chiude o non fa nulla. */
    void follow() {
        boolean wanted = session.signedIn() && watcher.wanted();
        if (wanted == running) return;
        if (!wanted) { stop(); return; }
        main.removeCallbacks(retry);
        running = true;
        int mine = ++turn;
        String token = session.token();
        new Thread(() -> listen(mine, token), "nexus-levels").start();
    }

    void stop() {
        main.removeCallbacks(retry);
        turn++;
        running = false;
        playUntil = 0L;
        HttpURLConnection connection = open;
        open = null;
        // Chiudere un collegamento cifrato può attendere la rete: mai sul thread che disegna lo schermo.
        if (connection != null) new Thread(connection::disconnect, "nexus-levels-close").start();
    }

    private void listen(int mine, String token) {
        for (String candidate : session.connectionCandidates()) {
            if (mine != turn) return;
            HttpURLConnection connection = null;
            try {
                connection = session.connect(candidate + "/api/media/levels");
                open = connection;
                connection.setInstanceFollowRedirects(false);
                connection.setReadTimeout(SILENCE_MS);
                connection.setRequestProperty("Accept", "text/event-stream");
                connection.setRequestProperty("Authorization", "Bearer " + token);
                if (connection.getResponseCode() != 200) continue;
                try (BufferedReader input = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while (mine == turn && (line = input.readLine()) != null) if (line.startsWith("data:")) receive(line.substring(5), mine);
                }
                break;
            } catch (Exception ignored) {
                // Rete caduta o collegamento chiuso da qui: si riprova solo se qualcuno guarda ancora.
            } finally {
                session.release(connection);
                if (open == connection) open = null;
            }
        }
        main.post(() -> {
            if (mine != turn) return;
            running = false;
            main.postDelayed(retry, RETRY_MS);
        });
    }

    /** Un gruppo di istantanee arriva insieme e si mostra al suo passo, una dopo l'altra. */
    private void receive(String raw, int mine) {
        try {
            JSONObject event = new JSONObject(raw);
            JSONArray frames = "levels".equals(event.optString("type")) ? event.optJSONArray("frames") : null;
            if (frames == null) return;
            long every = Math.max(16L, Math.min(200L, event.optLong("every", 50L)));
            main.post(() -> {
                if (mine != turn) return;
                long now = android.os.SystemClock.uptimeMillis(), at = Math.max(now, Math.min(playUntil, now + every));
                for (int index = 0; index < frames.length(); index++) {
                    JSONObject levels = frames.optJSONObject(index);
                    main.postAtTime(() -> { if (mine == turn && levels != null) { if (watcher.wanted()) watcher.onLevels(levels); else stop(); } }, at + index * every);
                }
                playUntil = at + frames.length() * every;
            });
        } catch (Exception ignored) { }
    }
}
