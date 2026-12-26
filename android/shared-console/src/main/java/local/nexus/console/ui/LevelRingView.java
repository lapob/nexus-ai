package local.nexus.console.ui;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;

import local.nexus.motion.NexusMotion;

/**
 * Segno dentro un anello che si riempie quanto il valore. Senza un valore resta il solo segno sul suo disco. Si muove
 * soltanto quando il livello cambia davvero: fermo non chiede fotogrammi.
 */
@SuppressLint("ViewConstructor")
public final class LevelRingView extends NexusCanvasView {
    /** Sotto questa differenza l'arco si sposta e basta: ogni secondo, su tante tessere, animarlo costerebbe batteria. */
    private static final float WORTH = .04f;
    /** Il colore di ieri, dovunque se ne parli. */
    public static final int YESTERDAY = Color.rgb(214, 226, 255);
    private static final int TRACK = Color.rgb(20, 48, 50), DISC = Color.rgb(8, 27, 28), LIT = Color.rgb(12, 50, 52);
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring = new RectF();
    private final int sign;
    private NexusGlyphDrawable glyph;
    private String icon = "";
    private ValueAnimator animator;
    private float shown, goal = -1f, mark = -1f;
    private int color = NexusUi.ACCENT;
    private boolean lit;

    public LevelRingView(NexusUi ui, String icon) {
        super(ui.context(), ui.motion());
        sign = ui.dp(18);
        setGlyph(icon);
        paint.setStrokeCap(Paint.Cap.ROUND);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void setGlyph(String value) {
        if (value.equals(icon)) return;
        icon = value;
        glyph = new NexusGlyphDrawable(motion, value, Color.rgb(176, 214, 214), sign);
        invalidate();
    }

    /** Da 0 a 100; un numero negativo toglie l'anello. */
    public void setLevel(int percent, int tint) {
        float next = percent < 0 ? -1f : Math.min(100, percent) / 100f;
        if (next == goal && tint == color) return;
        boolean first = goal < 0f;
        color = tint;
        goal = next;
        if (animator != null) animator.cancel();
        animator = null;
        if (next < 0f || !motion.enabled() || !isShown() || Math.abs(next - (first ? 0f : shown)) < WORTH) { shown = Math.max(0f, next); invalidate(); return; }
        ValueAnimator run = ValueAnimator.ofFloat(first ? 0f : shown, next);
        animator = run;
        run.setDuration(motion.duration(NexusMotion.CURSOR_PULSE));
        run.setInterpolator(motion.emphasized());
        run.addUpdateListener(animation -> { shown = (float) animation.getAnimatedValue(); invalidate(); });
        run.start();
    }

    /** Dov'era ieri a quest'ora: una tacca chiara sull'anello; un numero negativo la toglie. */
    public void setMark(int percent) {
        float next = percent < 0 ? -1f : Math.min(100, percent) / 100f;
        if (next != mark) { mark = next; invalidate(); }
    }

    /** Tessera aperta: il disco si accende. */
    public void setLit(boolean value) { if (lit != value) { lit = value; invalidate(); } }

    /** La tacca di ieri, uguale su telefono e orologio: chiara, staccata dalla luce da un filo scuro. */
    public static void notch(Canvas canvas, Paint paint, float x, float y, float from, float to, float degrees, float width) {
        double angle = Math.toRadians(degrees);
        float dx = (float) Math.cos(angle), dy = (float) Math.sin(angle);
        Paint.Cap cap = paint.getStrokeCap();
        int alpha = paint.getAlpha();
        paint.setStrokeCap(Paint.Cap.BUTT);
        paint.setStrokeWidth(width * 2.6f);
        paint.setColor(NexusUi.BG);
        paint.setAlpha(alpha);
        canvas.drawLine(x + dx * from, y + dy * from, x + dx * to, y + dy * to, paint);
        paint.setStrokeWidth(width);
        paint.setColor(YESTERDAY);
        paint.setAlpha(alpha);
        canvas.drawLine(x + dx * from, y + dy * from, x + dx * to, y + dy * to, paint);
        paint.setStrokeCap(cap);
    }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        if (animator != null) { animator.cancel(); animator = null; shown = Math.max(0f, goal); }
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float x = getWidth() / 2f, y = getHeight() / 2f, line = dp(1) * 2.5f, radius = Math.min(x, y) - line / 2f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(lit ? LIT : DISC);
        canvas.drawCircle(x, y, radius, paint);
        int half = Math.round(radius * .52f);
        glyph.setBounds(Math.round(x) - half, Math.round(y) - half, Math.round(x) + half, Math.round(y) + half);
        glyph.draw(canvas);
        if (goal < 0f) return;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(line);
        ring.set(x - radius, y - radius, x + radius, y + radius);
        paint.setColor(TRACK);
        canvas.drawOval(ring, paint);
        if (shown > 0f) {
            paint.setColor(color);
            canvas.drawArc(ring, -90f, 360f * shown, false, paint);
        }
        if (mark >= 0f) notch(canvas, paint, x, y, radius - line * .5f, radius + line * .5f, -90f + 360f * mark, line * .62f);
    }
}