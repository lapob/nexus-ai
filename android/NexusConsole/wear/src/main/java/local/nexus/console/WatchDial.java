package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusUi;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.SystemClock;

/**
 * L'anello sul bordo dell'orologio: è sempre lo stesso e cambia significato con la pagina. Nel nucleo e nel sistema
 * porta quattro quarti (CPU, GPU, RAM, VRAM) che si riempiono dal basso; nell'audio diventa il volume. A destra i punti
 * delle pagine, solo mentre si scorre. Nessuna allocazione in onDraw e nessun fotogramma quando è fermo.
 */
@SuppressLint("ViewConstructor")
final class WatchDial extends NexusCanvasView {
    static final int CPU = 0, GPU = 1, RAM = 2, VRAM = 3;
    /** Inizio e verso di ogni quarto: i due lati salgono specchiati. */
    private static final float[] START = { 186f, 354f, 96f, 84f };
    private static final float[] TURN = { 78f, -78f, 78f, -78f };
    private static final int TRACK = Color.rgb(12, 30, 32);
    private static final long DOTS_MS = 1_100L;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring = new RectF();
    private final float[] target = new float[4], shown = new float[4];
    private final int pages;
    private float position, stage, volume, volumeTarget, dots;
    private boolean volumeKnown, muted;
    private long lastFrame, dotsUntil;

    WatchDial(Context context, Motion motion, int pages) {
        super(context, motion);
        this.pages = pages;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void setMetrics(int cpu, int gpu, int ram, int vram) {
        target[CPU] = cpu / 100f;
        target[GPU] = gpu / 100f;
        target[RAM] = ram / 100f;
        target[VRAM] = vram / 100f;
        invalidate();
    }

    /** Percentuale del volume; -1 se il PC non ha audio da comandare. */
    void setVolume(int percent, boolean silent) {
        volumeKnown = percent >= 0;
        volumeTarget = Math.max(0, percent) / 100f;
        muted = silent;
        invalidate();
    }

    /** Pagina (anche a metà strada) e quanto è aperta la scena di conferma. */
    void setPlace(float page, float stageOpen) {
        if (page != position) dotsUntil = SystemClock.uptimeMillis() + DOTS_MS;
        position = page;
        stage = stageOpen;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float dt = lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f);
        lastFrame = now;
        float ease = motion.enabled() ? 1f - (float) Math.exp(-7f * dt) : 1f;
        boolean moving = false;
        for (int index = 0; index < shown.length; index++) {
            shown[index] += (target[index] - shown[index]) * ease;
            moving |= Math.abs(target[index] - shown[index]) > .002f;
        }
        volume += (volumeTarget - volume) * ease;
        moving |= Math.abs(volumeTarget - volume) > .002f;
        float dotsGoal = now < dotsUntil && stage < .5f ? 1f : 0f;
        dots += (dotsGoal - dots) * ease;
        moving |= Math.abs(dotsGoal - dots) > .01f;

        float size = Math.min(getWidth(), getHeight()), stroke = size * .02f, inset = size * .024f;
        ring.set(inset, inset, size - inset, size - inset);
        paint.setStrokeWidth(stroke);
        float audio = Math.max(0f, 1f - Math.abs(position - WatchPages.AUDIO)) * (volumeKnown ? 1f : 0f);
        // Pieno dove i numeri si leggono, tenue dove il protagonista è un altro.
        float focus = position <= 1f ? 1f : Math.max(.4f, 1f - (position - 1f) * .6f);
        float quarters = (1f - audio) * focus * (1f - .85f * stage);
        for (int index = 0; index < shown.length; index++) {
            stroke(canvas, START[index], TURN[index], TRACK, quarters);
            if (shown[index] > .004f) stroke(canvas, START[index], TURN[index] * Math.min(1f, shown[index]),
                index != VRAM && target[index] >= .9f ? NexusUi.DANGER : NexusUi.ACCENT, quarters);
        }
        float level = audio * (1f - .85f * stage);
        stroke(canvas, 130f, 280f, TRACK, level);
        if (volume > .004f) stroke(canvas, 130f, 280f * volume, muted ? Color.rgb(246, 205, 160) : NexusUi.ACCENT, level);
        drawDots(canvas, size);
        if (moving || now < dotsUntil) postInvalidateOnAnimation(); else lastFrame = 0L;
    }

    private void stroke(Canvas canvas, float start, float sweep, int color, float alpha) {
        if (alpha < .01f) return;
        paint.setColor(color);
        paint.setAlpha(Math.round(255 * alpha));
        canvas.drawArc(ring, start, sweep, false, paint);
    }

    private void drawDots(Canvas canvas, float size) {
        if (dots < .01f) return;
        paint.setStyle(Paint.Style.FILL);
        float reach = size * .5f - size * .066f, step = 6.5f, center = size / 2f;
        for (int index = 0; index < pages; index++) {
            double angle = Math.toRadians((index - (pages - 1) / 2f) * step);
            float near = Math.max(0f, 1f - Math.abs(position - index));
            paint.setColor(ControlCoreView.blend(Color.rgb(74, 98, 100), NexusUi.ACCENT, near));
            paint.setAlpha(Math.round(255 * dots * (.6f + .4f * near)));
            canvas.drawCircle(center + (float) Math.cos(angle) * reach, center + (float) Math.sin(angle) * reach, size * (.0075f + .005f * near), paint);
        }
        paint.setStyle(Paint.Style.STROKE);
    }
}