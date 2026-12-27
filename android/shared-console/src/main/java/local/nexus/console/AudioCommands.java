package local.nexus.console;

import android.os.Handler;
import android.os.SystemClock;

import org.json.JSONObject;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * La fila dei comandi audio, la stessa su telefono e orologio. Ne viaggia uno per volta: mentre un cursore si muove, i valori
 * di mezzo si fondono nell'ultimo, e il PC riceve solo quello che serve. Un comando non riuscito non tocca il resto di Control.
 */
final class AudioCommands {
    interface Listener {
        /** Lo stato vero dopo l'ultimo comando della fila. */
        void onAudio(JSONObject state);
        void onAudioRefused();
    }

    private static final long SPACING_MS = 70L;
    /** Dopo un comando il mixer impiega un attimo a dire il valore nuovo. */
    private static final long SETTLE_MS = 400L;

    private final ConsoleSession session;
    private final Handler main;
    private final Listener listener;
    private final Map<String, JSONObject> queue = new LinkedHashMap<>();
    private final Runnable next = this::next;
    private boolean flying;
    private long sentAt, quietUntil;
    private int serial;

    AudioCommands(ConsoleSession session, Handler main, Listener listener) {
        this.session = session;
        this.main = main;
        this.listener = listener;
    }

    void send(String op, Object value) {
        queue.put(subject(op, value), value == null ? ConsoleSession.json("op", op) : ConsoleSession.json("op", op, "value", value));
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
        long now = SystemClock.uptimeMillis(), wait = sentAt + SPACING_MS - now;
        if (wait > 0) { main.postDelayed(next, wait); return; }
        Iterator<JSONObject> first = queue.values().iterator();
        JSONObject body = first.next();
        first.remove();
        flying = true;
        sentAt = now;
        session.request("POST", "/api/media", body, true, state -> {
            flying = false;
            quietUntil = SystemClock.uptimeMillis() + SETTLE_MS;
            if (queue.isEmpty()) listener.onAudio(state); else next();
        }, true, () -> {
            flying = false;
            quietUntil = 0L;
            queue.clear();
            listener.onAudioRefused();
        });
    }
}