package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.SystemClock;

/**
 * Emblema delle conferme sensibili (rosso, quasi fermo) e del comando inviato (acceso, in corsa).
 * Un'orbita, un arco e il nucleo: niente altro si muove. Con animazioni ridotte resta fermo.
 */
@SuppressLint("ViewConstructor")
public final class NexusGateView extends NexusCanvasView {
    public static final int CONFIRM = 0, SENT = 1;

    private final boolean sent;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bounds = new RectF();
    private final long born = SystemClock.uptimeMillis();

    public NexusGateView(Context context, Motion motion, int kind) {
        super(context, motion);
        sent = kind == SENT;
        int tone = sent ? NexusUi.ACCENT : NexusUi.DANGER;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setColor(tone);
        dot.setColor(tone);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        boolean moving = motion.enabled() && isAttachedToWindow();
        float t = moving ? (SystemClock.uptimeMillis() - born) / 1000f : 0f;
        float cx = getWidth() / 2f, cy = getHeight() / 2f, radius = Math.min(getWidth(), getHeight()) * .34f;
        line.setStrokeWidth(dp(1));
        line.setAlpha(46);
        canvas.drawCircle(cx, cy, radius, line);
        bounds.set(cx - radius, cy - radius, cx + radius, cy + radius);
        float start = -90f + t * (sent ? 80f : 14f), sweep = sent ? 96f : 128f;
        line.setStrokeWidth(dp(10));
        line.setAlpha(30);
        canvas.drawArc(bounds, start, sweep, false, line);
        line.setStrokeWidth(dp(2));
        line.setAlpha(230);
        canvas.drawArc(bounds, start, sweep, false, line);
        float pulse = moving ? .5f + .5f * (float) Math.sin(t * 1.9f) : .5f;
        dot.setAlpha(40 + Math.round(pulse * 34));
        canvas.drawCircle(cx, cy, dp(15) + pulse * dp(4), dot);
        dot.setAlpha(235);
        canvas.drawCircle(cx, cy, dp(5), dot);
        if (moving) postInvalidateOnAnimation();
    }
}
