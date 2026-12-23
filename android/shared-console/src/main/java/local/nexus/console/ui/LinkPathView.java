package local.nexus.console.ui;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.SystemClock;
import android.util.TypedValue;

/**
 * Percorso del collegamento: telefono, PC e server in fila, con il tratto che funziona, quello in prova e quello
 * interrotto. Dice a colpo d'occhio dove si ferma il collegamento. Fermo, tranne un punto sul tratto in prova.
 */
@SuppressLint("ViewConstructor")
public final class LinkPathView extends NexusCanvasView {
    public static final int WAITING = 0, OK = 1, TRYING = 2, BROKEN = 3;
    private static final String[] NAMES = { "Telefono", "PC", "Server" };
    private static final String[] SPOKEN = { "in attesa", "collegato", "in verifica", "non risponde" };
    private static final int WARM = Color.rgb(246, 190, 128), COOL = Color.rgb(84, 102, 104);

    private final int[] states = { OK, WAITING, WAITING };
    private final int[] from = new int[3], shown = new int[3];
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint node = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint label = new Paint(Paint.ANTI_ALIAS_FLAG);
    private ValueAnimator change;

    public LinkPathView(Context context, Motion motion, android.graphics.Typeface face) {
        super(context, motion);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeWidth(dp(2));
        label.setTextAlign(Paint.Align.CENTER);
        label.setTypeface(face);
        label.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 12, getResources().getDisplayMetrics()));
        for (int index = 0; index < 3; index++) shown[index] = tone(states[index]);
        describe();
    }

    /** Stato di PC e server; il telefono è questo, quindi sempre presente. */
    public void set(int pc, int server) {
        if (states[1] == pc && states[2] == server) return;
        states[1] = pc;
        states[2] = server;
        describe();
        if (change != null) change.cancel();
        if (!motion.enabled() || !isAttachedToWindow()) {
            for (int index = 0; index < 3; index++) shown[index] = tone(states[index]);
            invalidate();
            return;
        }
        System.arraycopy(shown, 0, from, 0, 3);
        int[] to = { tone(states[0]), tone(pc), tone(server) };
        change = ValueAnimator.ofFloat(0f, 1f);
        change.setDuration(motion.duration(local.nexus.motion.NexusMotion.CONTENT_SWAP));
        change.addUpdateListener(value -> {
            for (int index = 0; index < 3; index++) shown[index] = ControlCoreView.blend(from[index], to[index], (float) value.getAnimatedValue());
            invalidate();
        });
        change.start();
    }

    private void describe() {
        setContentDescription(NAMES[1] + " " + SPOKEN[states[1]] + ", " + NAMES[2].toLowerCase(java.util.Locale.ITALIAN) + " " + SPOKEN[states[2]]);
    }

    private static int tone(int state) { return state == OK || state == TRYING ? NexusUi.ACCENT : state == BROKEN ? WARM : COOL; }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = Math.min(MeasureSpec.getSize(widthSpec), dp(320));
        setMeasuredDimension(width, Math.round(dp(14) + dp(9) + label.getFontSpacing()));
    }

    @Override protected void onDetachedFromWindow() {
        if (change != null) change.cancel();
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float step = getWidth() / 3f, y = dp(7), radius = dp(5), gap = dp(6);
        boolean moving = false;
        for (int index = 0; index < 3; index++) {
            float x = step * (index + .5f);
            if (index > 0) {
                float start = x - step + radius + gap, end = x - radius - gap;
                int state = states[index];
                line.setColor(shown[index]);
                line.setAlpha(state == OK ? 200 : state == WAITING ? 60 : 110);
                if (state == BROKEN) {
                    // Interrotto: il tratto si apre al centro.
                    float middle = (start + end) / 2f, hole = dp(9);
                    canvas.drawLine(start, y, middle - hole, y, line);
                    canvas.drawLine(middle + hole, y, end, y, line);
                    line.setAlpha(230);
                    canvas.drawLine(middle - dp(3), y - dp(3), middle + dp(3), y + dp(3), line);
                    canvas.drawLine(middle + dp(3), y - dp(3), middle - dp(3), y + dp(3), line);
                } else canvas.drawLine(start, y, end, y, line);
                if (state == TRYING && motion.enabled()) {
                    float t = (SystemClock.uptimeMillis() % 1_600L) / 1_600f;
                    node.setStyle(Paint.Style.FILL);
                    node.setColor(shown[index]);
                    node.setAlpha(Math.round(230 * (float) Math.sin(Math.PI * t)));
                    canvas.drawCircle(start + (end - start) * t, y, dp(2), node);
                    moving = true;
                }
            }
            boolean solid = states[index] == OK;
            node.setStyle(solid ? Paint.Style.FILL : Paint.Style.STROKE);
            node.setStrokeWidth(dp(2));
            node.setColor(shown[index]);
            node.setAlpha(states[index] == WAITING ? 150 : 240);
            canvas.drawCircle(x, y, solid ? radius : radius - dp(1), node);
            label.setColor(states[index] == WAITING ? NexusUi.MUTED : NexusUi.TEXT);
            canvas.drawText(NAMES[index], x, dp(14) + dp(9) - label.ascent() - label.descent() * .2f, label);
        }
        if (moving && isAttachedToWindow()) postInvalidateOnAnimation();
    }
}
