package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;

/**
 * La luce di una scelta, una goccia sola su telefono e orologio: il bordo davanti parte, quello dietro lo raggiunge e a metà
 * strada si assottiglia. Lo slancio si spegne contro le pareti senza superarle. Ha un colore solo: attese e conferme le
 * racconta il nucleo. Un filo sotto, che si accorcia, dice quanto resta. Ferma non chiede fotogrammi.
 */
public final class LiquidLight {
    private static final int LEAD = 420, TRAIL = 640;
    private static final int FILL = Color.rgb(9, 46, 47), LINE = Color.argb(110, 101, 221, 218);
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF shape = new RectF();
    private final Runnable redraw;
    private final float dp;
    private final Glide left, right, top, thread;
    private float from, to, y, rest, width, give, low = Float.NEGATIVE_INFINITY, high = Float.POSITIVE_INFINITY;

    /** {@code redraw}: ridisegna chi la ospita. */
    public LiquidLight(NexusUi ui, Runnable redraw) {
        this.redraw = redraw;
        Motion motion = ui.motion();
        dp = ui.context().getResources().getDisplayMetrics().density;
        left = new Glide(motion, false, .3f, value -> { from = value; redraw.run(); });
        right = new Glide(motion, false, .3f, value -> { to = value; redraw.run(); });
        top = new Glide(motion, true, .3f, value -> { y = value; redraw.run(); });
        thread = new Glide(motion, true, .002f, value -> { rest = value; redraw.run(); });
        paint.setStrokeCap(Paint.Cap.ROUND);
    }

    /**
     * Le due pareti, dove la luce sta ferma alla prima e all'ultima voce. {@code margin}: quanto spazio c'è oltre; ne usa
     * poco più di metà per ammorbidire l'arrivo, e senza margine si ferma lì.
     */
    public void walls(float first, float last, float margin) { low = first; high = last; give = margin * .6f; }

    /** Oltre la parete si avanza sempre meno: nessun arresto secco e nessun taglio. */
    private float held(float at) {
        float past = at < low ? low - at : at - high;
        if (past <= 0f) return at;
        float soft = give <= 0f ? 0f : give * (1f - (float) Math.exp(-past / give));
        return at < low ? low - soft : high + soft;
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

    /** Sotto il dito: si sposta intera e, lasciata, prosegue alla sua velocità. */
    public void follow(float start) {
        left.follow(from = start);
        right.follow(to = start + width);
        redraw.run();
    }

    public float start() { return from; }

    /** Il centro della luce, per far cambiare tinta a ciò che attraversa. */
    public float middle() { return (from + to) / 2f; }

    /** Parte dell'ora che resta, da 0 a 1; zero toglie il filo. */
    public void remains(float share, boolean animate) {
        if (share == thread.goal()) return;
        if (animate) thread.to(share, share == 0f ? NexusMotion.PRESS : NexusMotion.LEVEL); else { thread.place(rest = share); redraw.run(); }
    }

    public void draw(Canvas canvas, float height, float radius) {
        if (width <= 0f) return;
        float stretch = Math.max(0f, to - from - width) / width, squeeze = Math.min(.1f, .16f * stretch) * height;
        float line = Math.max(1f, dp), start = held(from), end = held(to), round = Math.max(1f, Math.min(radius, height / 2f) - squeeze / 2f);
        shape.set(start + line / 2f, y + squeeze / 2f + line / 2f, end - line / 2f, y + height - squeeze / 2f - line / 2f);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(FILL);
        canvas.drawRoundRect(shape, round, round, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(line);
        paint.setColor(LINE);
        canvas.drawRoundRect(shape, round, round, paint);
        if (rest <= .002f) return;
        float flat = Math.max(0f, shape.width() - 2f * round) * rest / 2f, center = shape.centerX();
        paint.setStrokeWidth(2f * line);
        paint.setColor(NexusUi.ACCENT);
        canvas.drawLine(center - flat, shape.bottom, center + flat, shape.bottom, paint);
    }
}
