package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.accessibility.AccessibilityNodeInfo;

/** Avanzamento da 0 a 100 su una barra sottile a capsula. */
@SuppressLint("ViewConstructor")
public final class LevelBarView extends NexusCanvasView {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bar = new RectF();
    private float shown = -1f;
    private int level;
    private boolean dimmed;
    private Shader glow;

    public LevelBarView(Context context, Motion motion) { super(context, motion); }

    public void setLevel(int next, boolean dim) {
        int value = Math.max(0, Math.min(100, next));
        if (value == level && dim == dimmed && shown >= 0) return;
        level = value;
        dimmed = dim;
        if (shown < 0 || !motion.enabled()) shown = value;
        invalidate();
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.ProgressBar");
        info.setRangeInfo(AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_PERCENT, 0, 100, level));
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(MeasureSpec.getSize(widthSpec), dp(8)); }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        glow = new LinearGradient(0, 0, width, 0, Color.rgb(47, 150, 152), Color.rgb(142, 244, 240), Shader.TileMode.CLAMP);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (Math.abs(level - shown) > .3f) { shown += (level - shown) * .28f; postInvalidateOnAnimation(); } else shown = level;
        float height = dp(6), radius = height / 2f, middle = getHeight() / 2f;
        bar.set(0, middle - radius, getWidth(), middle + radius);
        paint.setShader(null);
        paint.setColor(Color.rgb(13, 34, 36));
        canvas.drawRoundRect(bar, radius, radius, paint);
        if (shown <= .4f) return;
        bar.right = Math.max(height, getWidth() * shown / 100f);
        paint.setColor(Color.WHITE);
        paint.setShader(glow);
        paint.setAlpha(dimmed ? 90 : 255);
        canvas.drawRoundRect(bar, radius, radius, paint);
        paint.setAlpha(255);
    }
}
