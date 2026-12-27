package local.nexus.console;

import android.os.Handler;
import android.os.SystemClock;

import org.json.JSONObject;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * La fila dei comandi audio, la stessa su telefono e orologio. Ne viaggia uno per volta: mentre un cursore si muove, i valori
 * di mezzo si fondono nell'ultimo, e il PC riceve solo quello che serve. Se la rete salta o il PC riparte il comando si rimanda da
 * solo, con lo stesso biglietto: il PC lo esegue una volta sola. Ci si arrende dopo qualche secondo, senza toccare il resto di Control.
 */
final class AudioCommands {
    interface Listener {
        /** Lo stato vero dopo l'ultimo comando della fila. */
        void onAudio(JSONObject state);
        /** @param lost il comando non è mai arrivato; altrimenti il PC ha risposto di no. */
        void onAudioRefused(boolean lost);
    }

    private static final long SPACING_MS = 70L;
    /** Dopo un comando il mixer impiega un attimo a dire il valore nuovo. */
    private static final long SETTLE_MS = 400L;
    private static final long PATIENCE_MS = 12_000L, FIRST_RETRY_MS = 200L, LAST_RETRY_MS = 1_600L;

    private final ConsoleSession session;
    private final Handler main;
    private final Listener listener;
    private final Map<String, JSONObject> queue = new LinkedHashMap<>();
    private final Runnable next = this::next;
    private boolean flying;
    private long sentAt, quietUntil, troubleSince, retry;
    private int serial;

    AudioCommands(ConsoleSession session, Handler main, Listener listener) {
        this.session = session;
        this.main = main;
        this.listener = listener;
    }

    void send(String op, Object value) {
        String ticket = UUID.randomUUID().toString();
        queue.put(subject(op, value), value == null ? ConsoleSession.json("op", op, "ticket", ticket) : ConsoleSession.json("op", op, "value", value, "ticket", ticket));
        next();
    }

    /** Una lettura partita prima dell'ultimo gesto riporterebbe indietro ciò che si è appena mosso. */
    boolean busy() { return flying || !queue.isEmpty() || SystemClock.uptimeMillis() < quietUntil; }

    /** Che cosa tocca il comando: due comandi sulla stessa cosa diventano l'ultimo. I tasti del brano invece contano tutti. */
    private String subject(String op, Object value) {
        if (value == null) return op + "#" + serial++;
        if (!(value instanceof JSONObject)) return op;
        JSONObject change = (JSONObject) value;
        StringBuilder subject = new StringBuilder(op).append(':').append(change.optString("id"));
        if (change.has("band")) return subject.append(":band").append(change.optInt("band")).toString();
        if (change.has("route")) return subject.append(':').append(change.optString("route")).toString();
        for (Iterator<String> keys = change.keys(); keys.hasNext(); ) { String key = keys.next(); if (!"id".equals(key)) subject.append(':').append(key); }
        return subject.toString();
    }

    private void next() {
        main.removeCallbacks(next);
        if (flying || queue.isEmpty()) return;
        long now = SystemClock.uptimeMillis(), wait = sentAt + Math.max(SPACING_MS, retry) - now;
        if (wait > 0) { main.postDelayed(next, wait); return; }
        Iterator<Map.Entry<String, JSONObject>> first = queue.entrySet().iterator();
        Map.Entry<String, JSONObject> oldest = first.next();
        String subject = oldest.getKey();
        JSONObject body = oldest.getValue();
        first.remove();
        flying = true;
        sentAt = now;
        session.deliver("/api/media", body, (status, state) -> {
            flying = false;
            if (status >= 200 && status < 300) {
                troubleSince = retry = 0L;
                quietUntil = SystemClock.uptimeMillis() + SETTLE_MS;
                if (queue.isEmpty()) listener.onAudio(state); else next();
            } else if (status >= 400 && status < 500 && status != 401 && status != 408 && status != 429) refused(false);
            else again(subject, body);
        });
    }

    /** Non è arrivato, o il PC non era pronto: torna in cima alla fila, a meno che il dito non abbia già scelto un valore nuovo. */
    private void again(String subject, JSONObject body) {
        long now = SystemClock.uptimeMillis();
        if (troubleSince == 0L) troubleSince = now;
        if (now - troubleSince > PATIENCE_MS) { queue.clear(); refused(true); return; }
        if (!queue.containsKey(subject)) {
            Map<String, JSONObject> later = new LinkedHashMap<>(queue);
            queue.clear();
            queue.put(subject, body);
            queue.putAll(later);
        }
        sentAt = now;
        retry = retry == 0L ? FIRST_RETRY_MS : Math.min(LAST_RETRY_MS, retry * 2);
        next();
    }

    private void refused(boolean lost) {
        troubleSince = retry = quietUntil = 0L;
        listener.onAudioRefused(lost);
        next();
    }
}