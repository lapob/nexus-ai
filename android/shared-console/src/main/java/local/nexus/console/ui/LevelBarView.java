package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Livello da 0 a 100 su una barra a capsula: con un ascoltatore si trascina (volume), senza mostra un avanzamento.
 * Il gesto orizzontale resta alla barra, quello verticale alla pagina. Nessun controllo nativo.
 */
@SuppressLint("ViewConstructor")
public final class LevelBarView extends NexusCanvasView {
    public interface Listener {
        /** `settled` è vero quando il dito si alza: l'ultimo valore va sempre inviato. */
        void onLevel(int level, boolean settled);
    }

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bar = new RectF();
    private final Listener listener;
    private final int slop;
    private float shown = -1f, downX, downY;
    private int level;
    private boolean dragging, dimmed;
    private Shader glow;

    public LevelBarView(Context context, Motion motion, Listener listener) {
        super(context, motion);
        this.listener = listener;
        slop = ViewConfiguration.get(context).getScaledTouchSlop();
        setFocusable(listener != null);
        setDefaultFocusHighlightEnabled(false);
    }

    public boolean dragging() { return dragging; }

    public int level() { return level; }

    public void setLevel(int next, boolean dim) {
        int value = Math.max(0, Math.min(100, next));
        if (dragging || value == level && dim == dimmed && shown >= 0) return;
        level = value;
        dimmed = dim;
        if (shown < 0 || !motion.enabled()) shown = value;
        invalidate();
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        if (listener == null || !isEnabled()) return false;
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX();
                downY = event.getY();
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!dragging) {
                    float across = Math.abs(event.getX() - downX);
                    if (across < slop || across < Math.abs(event.getY() - downY)) return true;
                    dragging = true;
                    getParent().requestDisallowInterceptTouchEvent(true);
                }
                follow(event.getX(), false);
                return true;
            case MotionEvent.ACTION_UP:
                boolean changed = dragging || Math.hypot(event.getX() - downX, event.getY() - downY) < slop;
                dragging = false;
                if (changed) follow(event.getX(), true);
                return true;
            case MotionEvent.ACTION_CANCEL:
                if (dragging) { dragging = false; listener.onLevel(level, true); }
                return true;
            default: return true;
        }
    }

    private void follow(float x, boolean settled) {
        int next = Math.round(Math.max(0f, Math.min(1f, x / Math.max(1f, getWidth()))) * 100f);
        if (next == level && !settled) return;
        if (dragging && (next == 0 || next == 100) && next != level) performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
        level = next;
        if (dragging) shown = next;
        invalidate();
        listener.onLevel(next, settled);
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName(listener == null ? "android.widget.ProgressBar" : "android.widget.SeekBar");
        info.setRangeInfo(AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_PERCENT, 0, 100, level));
        if (listener == null) return;
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
    }

    @Override public boolean performAccessibilityAction(int action, Bundle arguments) {
        int step = action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD ? 5 : action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD ? -5 : 0;
        if (step == 0 || listener == null) return super.performAccessibilityAction(action, arguments);
        setLevel(level + step, dimmed);
        listener.onLevel(level, true);
        return true;
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        setMeasuredDimension(MeasureSpec.getSize(widthSpec), dp(listener == null ? 8 : 48));
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        glow = new LinearGradient(0, 0, width, 0, Color.rgb(47, 150, 152), Color.rgb(142, 244, 240), Shader.TileMode.CLAMP);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (Math.abs(level - shown) > .3f) { shown += (level - shown) * .28f; postInvalidateOnAnimation(); } else shown = level;
        float height = dp(listener == null ? 6 : dragging ? 18 : 14), radius = height / 2f, middle = getHeight() / 2f;
        bar.set(0, middle - radius, getWidth(), middle + radius);
        paint.setShader(null);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(Color.rgb(13, 34, 36));
        canvas.drawRoundRect(bar, radius, radius, paint);
        if (shown > .4f) {
            float width = Math.max(height, getWidth() * shown / 100f);
            bar.right = width;
            paint.setColor(Color.WHITE);
            paint.setShader(glow);
            paint.setAlpha(dimmed || !isEnabled() ? 90 : 255);
            canvas.drawRoundRect(bar, radius, radius, paint);
            paint.setShader(null);
            paint.setAlpha(255);
        }
        if (!isFocused()) return;
        bar.right = getWidth();
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(dp(2));
        paint.setColor(Color.argb(200, 120, 236, 233));
        bar.inset(dp(1), dp(1));
        canvas.drawRoundRect(bar, radius, radius, paint);
    }
}
