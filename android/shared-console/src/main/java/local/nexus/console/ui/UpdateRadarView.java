package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.os.SystemClock;

/**
 * Ricerca di aggiornamenti come un radar: una scia gira attorno al nucleo e ogni giro manda un'onda. Trovata la risposta
 * la scia si chiude in un cerchio, un'onda si allarga e il segno dell'esito si disegna da solo. Ferma non costa nulla.
 */
@SuppressLint("ViewConstructor")
public final class UpdateRadarView extends NexusCanvasView {
    public static final int IDLE = 0, SEARCHING = 1, FRESH = 2, FOUND = 3, FAILED = 4;
    private static final int WARM = Color.rgb(240, 190, 120), ICE = Color.rgb(206, 250, 247);
    private static final float TURN_MS = 1_150f, SETTLE_MS = 760f, TAIL = 130f;

    private final int size;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), trail = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring = new RectF();
    private final Matrix turn = new Matrix();
    private final Path sign = new Path(), drawn = new Path();
    private final PathMeasure measure = new PathMeasure();
    private int state = IDLE;
    private long since;
    /** Dove stava la testa della scia quando è arrivata la risposta. */
    private float closing;
    private boolean settling;

    public UpdateRadarView(NexusUi ui, int size) {
        super(ui.context(), ui.motion());
        this.size = size;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        trail.setStyle(Paint.Style.STROKE);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void show(int next) {
        if (next == state) return;
        long now = SystemClock.uptimeMillis();
        settling = state == SEARCHING && motion.enabled() && isShown();
        if (settling) closing = head(now);
        state = next;
        since = now;
        invalidate();
    }

    private float head(long now) { return (now - since) / TURN_MS * 360f % 360f - 90f; }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(size, size); }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        trail.setShader(new SweepGradient(0f, 0f, new int[] { Color.TRANSPARENT, Color.TRANSPARENT, NexusUi.ACCENT, ICE }, new float[] { 0f, 1f - TAIL / 360f, .97f, 1f }));
    }

    private int tone() { return state == FAILED ? WARM : state == FOUND ? ICE : NexusUi.ACCENT; }

    private void ink(int color, float alpha) { line.setColor(color); line.setAlpha(Math.round(255 * Math.max(0f, Math.min(1f, alpha)))); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float radius = size * .36f, thick = Math.max(1f, size * .035f);
        canvas.save();
        canvas.translate(getWidth() / 2f, getHeight() / 2f);
        ring.set(-radius, -radius, radius, radius);
        line.setStrokeWidth(thick);
        ink(NexusUi.ACCENT, .2f);
        canvas.drawCircle(0f, 0f, radius, line);
        if (state == SEARCHING) search(canvas, now, radius, thick);
        else if (state == IDLE) core(canvas, radius * .2f, NexusUi.ACCENT, .75f);
        else answer(canvas, settling ? Math.min(1f, (now - since) / SETTLE_MS) : 1f, radius, thick);
        canvas.restore();
    }

    private void core(Canvas canvas, float radius, int color, float alpha) {
        dot.setColor(color);
        dot.setAlpha(Math.round(255 * alpha));
        canvas.drawCircle(0f, 0f, radius, dot);
    }

    private void search(Canvas canvas, long now, float radius, float thick) {
        boolean moving = motion.enabled();
        float turns = moving ? (now - since) / TURN_MS : .25f, head = turns * 360f - 90f, wave = turns % 1f;
        // L'onda parte dal nucleo a ogni giro e si spegne sul bordo.
        ink(NexusUi.ACCENT, .55f * (1f - wave) * Math.min(1f, wave * 6f));
        canvas.drawCircle(0f, 0f, radius * (.22f + .78f * wave), line);
        core(canvas, radius * (.2f + .07f * (float) Math.sin(turns * Math.PI * 2)), ICE, .95f);
        trail.setStrokeWidth(thick * 1.7f);
        turn.setRotate(head);
        Shader light = trail.getShader();
        if (light != null) light.setLocalMatrix(turn);
        // Entrando la scia si allunga dal punto in cui nasce.
        float tail = moving ? Math.min(TAIL, turns * 360f) : TAIL;
        canvas.drawArc(ring, head - tail, tail, false, trail);
        double angle = Math.toRadians(head);
        dot.setColor(ICE);
        canvas.drawCircle((float) Math.cos(angle) * radius, (float) Math.sin(angle) * radius, thick * 1.5f, dot);
        if (moving) postInvalidateOnAnimation();
    }

    private void answer(Canvas canvas, float t, float radius, float thick) {
        float left = 1f - t, close = 1f - (float) Math.pow(1f - Math.min(1f, t / .55f), 3), draw = Math.max(0f, (t - .3f) / .7f);
        draw = 1f - (1f - draw) * (1f - draw) * (1f - draw);
        int tone = tone();
        line.setStrokeWidth(thick * 1.4f);
        ink(tone, .85f);
        if (close >= 1f) canvas.drawCircle(0f, 0f, radius, line);
        else canvas.drawArc(ring, closing - TAIL - (360f - TAIL) * close, TAIL + (360f - TAIL) * close, false, line);
        if (t < 1f) {
            float wave = Math.max(0f, (t - .35f) / .65f);
            ink(tone, wave > 0f ? .6f * (1f - wave) : 0f);
            canvas.drawCircle(0f, 0f, radius * (1f + .34f * wave), line);
            if (t < .4f) core(canvas, radius * .2f * (1f - t / .4f), ICE, .95f);
        }
        dot.setColor(tone);
        dot.setAlpha(Math.round(26 * (1f - left * left)));
        canvas.drawCircle(0f, 0f, radius, dot);
        sign(radius);
        line.setStrokeWidth(thick * 1.9f);
        ink(tone, 1f);
        // Il segno si traccia come a mano: la lunghezza di ogni tratto cresce fino alla sua misura.
        measure.setPath(sign, false);
        if (draw > 0f) do {
            drawn.rewind();
            measure.getSegment(0f, measure.getLength() * draw, drawn, true);
            canvas.drawPath(drawn, line);
        } while (measure.nextContour());
        if (t < 1f) postInvalidateOnAnimation(); else settling = false;
    }

    private void sign(float r) {
        sign.rewind();
        if (state == FRESH) {
            sign.moveTo(-.4f * r, .04f * r);
            sign.lineTo(-.1f * r, .33f * r);
            sign.lineTo(.42f * r, -.27f * r);
        } else if (state == FOUND) {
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
    }
}
