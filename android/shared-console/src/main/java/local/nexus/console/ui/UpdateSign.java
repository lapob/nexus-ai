package local.nexus.console.ui;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RectF;
import android.graphics.SweepGradient;

/**
 * Il segno degli aggiornamenti, uguale su telefono e orologio. È un movimento solo: il segno di prima si ritira, una scia
 * gira attorno al nucleo, rallenta senza strappi, si chiude in un cerchio e disegna l'esito. Tutto resta entro {@link #REACH}
 * volte il raggio, così nessun bordo lo taglia.
 */
final class UpdateSign {
    static final int IDLE = 0, SEARCHING = 1, FRESH = 2, FOUND = 3, FAILED = 4;
    /** Quanto si allarga l'onda oltre il cerchio. */
    static final float REACH = 1.3f;
    static final int SETTLE_MS = 820;
    private static final int WARM = Color.rgb(240, 190, 120), ICE = Color.rgb(206, 250, 247);
    private static final float TURN_MS = 1_150f, LEAVE_MS = 260f, TAIL = 130f;
    /** Gradi percorsi mentre rallenta: con questa curva la velocità iniziale è quella della ricerca. */
    private static final float COAST = 360f / TURN_MS * SETTLE_MS / 3f;

    private final float radius, thick;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), trail = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring = new RectF();
    private final Matrix turn = new Matrix();
    private final SweepGradient light = new SweepGradient(0f, 0f, new int[] { Color.TRANSPARENT, Color.TRANSPARENT, NexusUi.ACCENT, ICE }, new float[] { 0f, 1f - TAIL / 360f, .97f, 1f });
    private final Path sign = new Path(), drawn = new Path();
    private final PathMeasure measure = new PathMeasure();
    private int state = IDLE, last = IDLE;
    private long since;
    /** Dove stava la testa della scia, e quanto era lunga, quando è arrivata la risposta. */
    private float closing, length;
    private boolean settling;

    UpdateSign(float radius) {
        this.radius = radius;
        thick = Math.max(1f, radius * .1f);
        ring.set(-radius, -radius, radius, radius);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        trail.setStyle(Paint.Style.STROKE);
        trail.setStrokeWidth(thick * 1.7f);
        trail.setShader(light);
    }

    int state() { return state; }

    /** {@code moving}: la vista si vede e le animazioni sono accese. Restituisce falso se non cambia nulla. */
    boolean show(int next, long now, boolean moving) {
        if (next == state) return false;
        settling = moving && state == SEARCHING;
        if (settling) { closing = head(now); length = tail(now); }
        last = moving ? state : SEARCHING;
        state = next;
        since = now;
        return true;
    }

    /** Colore dell'esito. */
    int tone() { return state == FAILED ? WARM : state == FOUND ? ICE : NexusUi.ACCENT; }

    /** Da 0 a 1: quanto è avanti l'esito che si sta disegnando; 1 quando è fermo. */
    float settled(long now) { return settling ? Math.min(1f, (now - since) / (float) SETTLE_MS) : 1f; }

    private float head(long now) { return (now - since) / TURN_MS * 360f % 360f - 90f; }

    private float tail(long now) { return Math.min(TAIL, (now - since) / TURN_MS * 360f); }

    private void ink(int color, float alpha) { line.setColor(color); line.setAlpha(Math.round(255 * Math.max(0f, Math.min(1f, alpha)))); }

    private static float smooth(float t) { t = Math.max(0f, Math.min(1f, t)); return t * t * (3f - 2f * t); }

    private static float coast(float t) { float left = 1f - Math.max(0f, Math.min(1f, t)); return 1f - left * left * left; }

    /** Disegna attorno all'origine. Vero se serve un altro fotogramma. */
    boolean draw(Canvas canvas, long now, boolean moving) {
        line.setStrokeWidth(thick);
        ink(NexusUi.ACCENT, .2f);
        canvas.drawCircle(0f, 0f, radius, line);
        if (state == SEARCHING) return search(canvas, now, moving);
        if (state == IDLE) { core(canvas, radius * .2f, NexusUi.ACCENT, .75f); return false; }
        float t = settled(now);
        answer(canvas, now, t);
        if (t < 1f) return true;
        settling = false;
        return false;
    }

    private void core(Canvas canvas, float size, int color, float alpha) {
        dot.setColor(color);
        dot.setAlpha(Math.round(255 * alpha));
        canvas.drawCircle(0f, 0f, size, dot);
    }

    private boolean search(Canvas canvas, long now, boolean moving) {
        float turns = moving ? (now - since) / TURN_MS : .25f, wave = turns % 1f;
        float in = moving && last != IDLE && last != SEARCHING ? smooth((now - since) / LEAVE_MS) : 1f;
        if (in < 1f) {
            // Il cerchio e il segno di prima si ritirano mentre la scia nasce.
            int before = last == FAILED ? WARM : last == FOUND ? ICE : NexusUi.ACCENT;
            line.setStrokeWidth(thick * 1.4f);
            ink(before, .85f * (1f - in));
            canvas.drawCircle(0f, 0f, radius, line);
            trace(canvas, last, before, 1f - in);
        }
        line.setStrokeWidth(thick);
        // L'onda parte dal nucleo a ogni giro e si spegne sul bordo.
        ink(NexusUi.ACCENT, .55f * (1f - wave) * Math.min(1f, wave * 6f) * in);
        canvas.drawCircle(0f, 0f, radius * (.22f + .78f * wave), line);
        core(canvas, radius * (.2f + .07f * (float) Math.sin(turns * Math.PI * 2)) * in, ICE, .95f);
        comet(canvas, moving ? head(now) : 0f, moving ? tail(now) : TAIL, 1f);
        return moving;
    }

    private void comet(Canvas canvas, float head, float tail, float alpha) {
        turn.setRotate(head);
        light.setLocalMatrix(turn);
        trail.setAlpha(Math.round(255 * alpha));
        canvas.drawArc(ring, head - tail, tail, false, trail);
        double angle = Math.toRadians(head);
        dot.setColor(ICE);
        dot.setAlpha(Math.round(255 * alpha));
        canvas.drawCircle((float) Math.cos(angle) * radius, (float) Math.sin(angle) * radius, thick * 1.5f, dot);
    }

    private void answer(Canvas canvas, long now, float t) {
        int tone = tone();
        float close = smooth(t / .6f), lit = t >= 1f ? 1f : close;
        if (t < 1f) {
            // La testa continua per la sua strada rallentando, mentre la coda si allunga fino a raggiungerla.
            float head = closing + COAST * coast(t), arc = length + (360f - length) * close;
            line.setStrokeWidth(thick * 1.4f);
            ink(tone, .85f * lit);
            canvas.drawArc(ring, head - arc, arc, false, line);
            if (close < 1f) {
                comet(canvas, head, length, 1f - close);
                core(canvas, radius * .2f * (1f - close), ICE, .95f);
            }
            float wave = coast((t - .4f) / .6f);
            line.setStrokeWidth(thick);
            ink(tone, t > .4f ? .55f * (1f - wave) : 0f);
            canvas.drawCircle(0f, 0f, radius * (1f + (REACH - 1f) * wave), line);
        } else {
            line.setStrokeWidth(thick * 1.4f);
            ink(tone, .85f);
            canvas.drawCircle(0f, 0f, radius, line);
        }
        core(canvas, radius, tone, .1f * lit);
        trace(canvas, state, tone, smooth((t - .3f) / .7f));
    }

    /** Il segno si traccia come a mano: la lunghezza di ogni tratto cresce fino alla sua misura. */
    private void trace(Canvas canvas, int which, int tone, float share) {
        if (share <= 0f) return;
        float r = radius;
        sign.rewind();
        if (which == FRESH) {
            sign.moveTo(-.4f * r, .04f * r);
            sign.lineTo(-.1f * r, .33f * r);
            sign.lineTo(.42f * r, -.27f * r);
        } else if (which == FOUND) {
            sign.moveTo(0f, -.42f * r);
            sign.lineTo(0f, .38f * r);
            sign.moveTo(-.32f * r, .07f * r);
            sign.lineTo(0f, .39f * r);
            sign.lineTo(.32f * r, .07f * r);
        } else {
            sign.moveTo(0f, -.42f * r);
            sign.lineTo(0f, .1f * r);
            sign.moveTo(0f, .38f * r);
            sign.lineTo(0f, .39f * r);
        }
        line.setStrokeWidth(thick * 1.9f);
        ink(tone, 1f);
        if (share >= 1f) { canvas.drawPath(sign, line); return; }
        measure.setPath(sign, false);
        do {
            drawn.rewind();
            measure.getSegment(0f, measure.getLength() * share, drawn, true);
            canvas.drawPath(drawn, line);
        } while (measure.nextContour());
    }
}
