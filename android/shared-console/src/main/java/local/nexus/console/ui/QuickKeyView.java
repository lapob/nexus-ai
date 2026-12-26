package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Comando rapido di solo segno. Racconta da sé com'è andata: una scia mentre il PC risponde, un anello che si riempie se
 * c'è un avanzamento, una spunta quando è fatto. Fermo non chiede fotogrammi.
 */
@SuppressLint("ViewConstructor")
public final class QuickKeyView extends NexusCanvasView {
    private static final int REST = Color.rgb(168, 205, 206);
    private static final long LAP_MS = 1_100L, DRAW_MS = 320L, SEEN_MS = 1_300L;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring = new RectF();
    private final Path check = new Path(), traced = new Path();
    private final PathMeasure measure = new PathMeasure();
    private final NexusGlyphDrawable glyph, cancel;
    private boolean busy;
    private int progress = -1;
    private float filled;
    private long doneAt;

    public QuickKeyView(NexusUi ui, String icon, String description) {
        super(ui.context(), ui.motion());
        glyph = new NexusGlyphDrawable(motion, icon, REST, ui.dp(23));
        cancel = new NexusGlyphDrawable(motion, "close-app", NexusUi.TEXT, ui.dp(17));
        glyph.setCallback(this);
        cancel.setCallback(this);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
        setContentDescription(description);
        setClickable(true);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
    }

    /** In attesa del PC: il tocco non riparte finché non ha risposto. */
    public void setBusy(boolean value) { if (value == busy) return; busy = value; invalidate(); }

    public boolean busy() { return busy; }

    /** Avanzamento tra 0 e 100; -1 se non ce n'è uno. Mentre avanza il tocco annulla. */
    public void setProgress(int percent) {
        if (progress < 0) filled = 0f;
        progress = percent;
        invalidate();
    }

    /** Fatto: la spunta si disegna e poi torna il segno. */
    public void done() {
        busy = false;
        progress = -1;
        doneAt = SystemClock.uptimeMillis();
        performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK);
        invalidate();
    }

    @Override protected boolean verifyDrawable(Drawable who) { return who == glyph || who == cancel || super.verifyDrawable(who); }

    @Override protected void drawableStateChanged() {
        super.drawableStateChanged();
        if (glyph != null) glyph.setState(getDrawableState());
        invalidate();
    }

    @Override public void setEnabled(boolean enabled) { super.setEnabled(enabled); setAlpha(enabled ? 1f : .38f); }

    @Override public boolean performClick() {
        if (busy) return true;
        performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        return super.performClick();
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Button");
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        setMeasuredDimension(MeasureSpec.getMode(widthSpec) == MeasureSpec.EXACTLY ? MeasureSpec.getSize(widthSpec) : dp(48), dp(48));
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        float x = width / 2f, y = height / 2f, unit = getResources().getDisplayMetrics().density;
        check.rewind();
        check.moveTo(x - 7.5f * unit, y + .6f * unit);
        check.lineTo(x - 2.4f * unit, y + 5.700f * unit);
        check.lineTo(x + 8f * unit, y - 5.300f * unit);
        measure.setPath(check, false);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float x = getWidth() / 2f, y = getHeight() / 2f, unit = getResources().getDisplayMetrics().density, radius = Math.min(getWidth() / 2f - unit, 21f * unit);
        if (isPressed() || isFocused()) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(Color.rgb(12, 46, 48));
            canvas.drawCircle(x, y, radius, paint);
        }
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f * unit);
        ring.set(x - radius + unit, y - radius + unit, x + radius - unit, y + radius - unit);
        if (isFocused()) { paint.setColor(Color.argb(200, 120, 236, 233)); canvas.drawOval(ring, paint); }
        long since = now - doneAt;
        if (doneAt > 0L && since < SEEN_MS) {
            float drawn = motion.enabled() ? Math.min(1f, since / (float) DRAW_MS) : 1f, eased = 1f - (1f - drawn) * (1f - drawn), leaving = Math.max(0f, 1f - (SEEN_MS - since) / 180f);
            paint.setColor(NexusUi.ACCENT);
            paint.setAlpha(Math.round(90 * (1f - eased * .6f) * (1f - leaving)));
            canvas.drawArc(ring, -90f, 360f * eased, false, paint);
            paint.setStrokeWidth(2.6f * unit);
            paint.setAlpha(Math.round(255 * (1f - leaving)));
            traced.rewind();
            measure.getSegment(0f, measure.getLength() * eased, traced, true);
            canvas.drawPath(traced, paint);
            if (motion.enabled() && (drawn < 1f || leaving > 0f)) postInvalidateOnAnimation(); else postInvalidateDelayed(Math.max(1L, SEEN_MS - 180L - since));
            if (leaving > 0f) sign(canvas, glyph, x, y, 11.5f * unit, leaving);
            return;
        }
        if (progress >= 0) {
            float goal = progress / 100f;
            filled += (goal - filled) * (motion.enabled() ? .2f : 1f);
            paint.setColor(Color.rgb(18, 50, 52));
            canvas.drawOval(ring, paint);
            paint.setColor(NexusUi.ACCENT);
            canvas.drawArc(ring, -90f, 360f * Math.max(.02f, filled), false, paint);
            sign(canvas, cancel, x, y, 8.5f * unit, 1f);
            if (Math.abs(goal - filled) > .002f) postInvalidateOnAnimation();
            return;
        }
        sign(canvas, glyph, x, y, 11.5f * unit, busy ? .6f : 1f);
        if (!busy) return;
        paint.setColor(NexusUi.ACCENT);
        canvas.drawArc(ring, motion.enabled() ? 360f * (now % LAP_MS) / LAP_MS : -90f, 84f, false, paint);
        if (motion.enabled()) postInvalidateOnAnimation();
    }

    private static void sign(Canvas canvas, NexusGlyphDrawable sign, float x, float y, float half, float shown) {
        sign.setAlpha(Math.round(255 * shown));
        sign.setBounds(Math.round(x - half), Math.round(y - half), Math.round(x + half), Math.round(y + half));
        sign.draw(canvas);
    }
}
