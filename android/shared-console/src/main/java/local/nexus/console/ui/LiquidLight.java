package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;

/**
 * La luce di una scelta, una goccia sola su telefono e orologio: il bordo davanti parte, quello dietro lo raggiunge e a metà
 * strada si assottiglia. In attesa è calda e la attraversa un riflesso; alla conferma dà un lampo. Un filo sotto, che si
 * accorcia, dice quanto resta. Ferma non chiede fotogrammi.
 */
public final class LiquidLight {
    private static final int LEAD = 420, TRAIL = 640, FLASH = 720;
    private static final long SWEEP_MS = 1_300L;
    private static final int COLD = Color.rgb(9, 46, 47), WARM = Color.rgb(38, 34, 27), AMBER = Color.rgb(246, 205, 160), LINE = Color.rgb(101, 221, 218);
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG), glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF shape = new RectF();
    private final Matrix slide = new Matrix();
    private final Runnable redraw;
    private final Motion motion;
    private final float dp;
    private final Glide left, right, top, warmth, flash, thread;
    private float from, to, y, warm, lamp = 1f, rest, width;
    private boolean waiting;

    /** {@code redraw}: ridisegna chi la ospita. */
    public LiquidLight(NexusUi ui, Runnable redraw) {
        this.redraw = redraw;
        motion = ui.motion();
        dp = ui.context().getResources().getDisplayMetrics().density;
        left = new Glide(motion, false, .3f, value -> { from = value; redraw.run(); });
        right = new Glide(motion, false, .3f, value -> { to = value; redraw.run(); });
        top = new Glide(motion, true, .3f, value -> { y = value; redraw.run(); });
        warmth = new Glide(motion, true, .01f, value -> { warm = value; redraw.run(); });
        flash = new Glide(motion, true, .01f, value -> { lamp = value; redraw.run(); });
        thread = new Glide(motion, true, .002f, value -> { rest = value; redraw.run(); });
        paint.setStrokeCap(Paint.Cap.ROUND);
        glint.setShader(new LinearGradient(-1f, 0f, 1f, 0f, new int[] { 0x00f6cda0, 0x4cf6cda0, 0x00f6cda0 }, null, Shader.TileMode.CLAMP));
    }

    /** È qui, senza viaggio. */
    public void place(float start, float end, float above) {
        left.place(from = start);
        right.place(to = end);
        top.place(y = above);
        width = end - start;
        redraw.run();
    }

    public void to(float start, float end, float above) {
        boolean onward = start > from;
        width = end - start;
        left.to(start, onward ? TRAIL : LEAD);
        right.to(end, onward ? LEAD : TRAIL);
        top.to(above, NexusMotion.CONTENT_SWAP);
    }

    /** Il centro della luce, per far cambiare tinta a ciò che attraversa. */
    public float middle() { return (from + to) / 2f; }

    /** {@code confirmed}: l'attesa è finita bene. */
    public void waits(boolean value, boolean confirmed, boolean animate) {
        if (value != waiting) {
            waiting = value;
            if (animate) warmth.to(value ? 1f : 0f, NexusMotion.ENTER); else warmth.place(warm = value ? 1f : 0f);
        }
        if (confirmed && animate) { flash.place(lamp = 0f); flash.to(1f, FLASH); }
        redraw.run();
    }

    /** Parte dell'ora che resta, da 0 a 1; zero toglie il filo. */
    public void remains(float share, boolean animate) {
        if (share == thread.goal()) return;
        if (animate) thread.to(share, NexusMotion.LEVEL); else { thread.place(rest = share); redraw.run(); }
    }

    public void draw(Canvas canvas, float height, float radius) {
        if (width <= 0f) return;
        float stretch = Math.max(0f, to - from - width) / width, squeeze = Math.min(.1f, .16f * stretch) * height;
        float line = Math.max(1f, dp), round = Math.max(1f, Math.min(radius, height / 2f) - squeeze / 2f);
        shape.set(from + line / 2f, y + squeeze / 2f + line / 2f, to - line / 2f, y + height - squeeze / 2f - line / 2f);
        float burst = 1f - lamp;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(ControlCoreView.blend(ControlCoreView.blend(COLD, WARM, warm), LINE, .3f * burst * burst));
        canvas.drawRoundRect(shape, round, round, paint);
        if (waiting && motion.enabled()) {
            float at = SystemClock.uptimeMillis() % SWEEP_MS / (float) SWEEP_MS, half = shape.width() * .3f;
            slide.setScale(half, 1f);
            slide.postTranslate(shape.left - half + (shape.width() + 2f * half) * at, 0f);
            glint.getShader().setLocalMatrix(slide);
            glint.setAlpha(Math.round(255 * warm));
            canvas.drawRoundRect(shape, round, round, glint);
            redraw.run();
        }
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(line);
        paint.setColor(ControlCoreView.blend(LINE, AMBER, warm));
        paint.setAlpha(110 + Math.round(145 * burst));
        canvas.drawRoundRect(shape, round, round, paint);
        if (rest <= .002f) return;
        float flat = Math.max(0f, shape.width() - 2f * round) * rest / 2f, center = shape.centerX();
        paint.setStrokeWidth(2f * line);
        paint.setColor(NexusUi.ACCENT);
        paint.setAlpha(Math.round(255 * (1f - warm)));
        canvas.drawLine(center - flat, shape.bottom, center + flat, shape.bottom, paint);
    }
}
