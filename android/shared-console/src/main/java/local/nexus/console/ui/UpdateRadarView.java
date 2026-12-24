package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.os.SystemClock;

/** Il segno degli aggiornamenti da solo, per una riga dell'orologio. Fermo non costa nulla. */
@SuppressLint("ViewConstructor")
public final class UpdateRadarView extends NexusCanvasView {
    public static final int IDLE = UpdateSign.IDLE, SEARCHING = UpdateSign.SEARCHING, FRESH = UpdateSign.FRESH, FOUND = UpdateSign.FOUND, FAILED = UpdateSign.FAILED;
    private final int size;
    private final UpdateSign sign;

    public UpdateRadarView(NexusUi ui, int size) {
        super(ui.context(), ui.motion());
        this.size = size;
        sign = new UpdateSign(size * .35f);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void show(int next) { if (sign.show(next, SystemClock.uptimeMillis(), motion.enabled() && isShown())) invalidate(); }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(size, size); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        canvas.translate(getWidth() / 2f, getHeight() / 2f);
        if (sign.draw(canvas, SystemClock.uptimeMillis(), motion.enabled())) postInvalidateOnAnimation();
    }
}
