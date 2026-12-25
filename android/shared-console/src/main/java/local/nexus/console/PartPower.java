package local.nexus.console;

import android.os.SystemClock;

/**
 * Luce di una parte che si accende da sola (ricerca web, immagini): dice solo ciò che il PC ha misurato, ma ogni cambio
 * passa dall'attesa. Il PC può confermare all'istante: la luce resta in movimento il tempo di vederla partire.
 */
final class PartPower {
    static final int OFF = 0, MOVING = 1, ON = 2;
    /** Un comando senza risposta non si aspetta oltre. */
    private static final long PATIENCE_MS = 150_000L;
    static final long SEEN_MS = 2_400L;
    /** Dopo un'assenza si parte da ciò che c'è: un cambio avvenuto nel frattempo non si rimette in scena. */
    private static final long ABSENCE_MS = 12_000L;

    private final int part;
    private Boolean goal;
    private boolean rising;
    private long askedAt, movedAt, readAt;
    private int shown = -1;

    /** `part`: il suo posto in {@link PowerPace}, che ne impara i tempi. */
    PartPower(int part) { this.part = part; }

    /** Chiesto da qui e non ancora misurato. */
    boolean ask(boolean on) {
        if (on) PowerPace.begin(part); else PowerPace.clear(part);
        goal = on;
        askedAt = SystemClock.elapsedRealtime();
        return on;
    }

    /** Il comando non è partito: si torna a dire soltanto ciò che è misurato. */
    void forget() { goal = null; PowerPace.clear(part); }

    /** `state` come in {@link AllPower}: on, busy, starting, off, fallback, none, unknown. */
    int read(String state) {
        long now = SystemClock.elapsedRealtime();
        if (now - readAt > ABSENCE_MS) shown = -1;
        readAt = now;
        if ("unknown".equals(state)) { shown = -1; return OFF; }
        boolean on = "on".equals(state) || "busy".equals(state), whole = AllPower.inProgress(), allOn = whole && AllPower.target() == AllPower.ALL_ON;
        if (goal != null && (goal == on || now - askedAt > PATIENCE_MS)) goal = null;
        boolean waiting = goal != null || "starting".equals(state) || whole && on != allOn && !"none".equals(state);
        int next = waiting ? MOVING : on ? ON : OFF;
        if (next == MOVING) rising = goal != null ? goal : !whole || allOn;
        boolean begins = shown >= 0 && shown != MOVING && next != shown;
        if (begins) { movedAt = now; if (next != MOVING) rising = on; }
        if (begins || shown == MOVING && now - movedAt < SEEN_MS) next = MOVING;
        PowerPace.follow(part, on, next);
        return shown = next;
    }

    /** Verso del cambio in corso: true se si sta accendendo. */
    boolean rising() { return rising; }

    /** Vero finché serve ridisegnare per arrivare allo stato finale. */
    boolean moving() { return shown == MOVING; }
}
