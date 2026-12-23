package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;

/** Filo che dice quanta RAM del PC occupa un programma. Il valore è già scritto accanto: per TalkBack non esiste. */
@SuppressLint("ViewConstructor")
public final class ShareBarView extends NexusCanvasView {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private float share = -1f, shown;
    private ValueAnimator animator;

    public ShareBarView(Context context, Motion motion) {
        super(context, motion);
        paint.setStrokeCap(Paint.Cap.ROUND);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void setShare(float value) {
        float next = Math.max(0f, Math.min(1f, value));
        if (Math.abs(next - share) < .002f) return;
        boolean first = share < 0f;
        share = next;
        if (animator != null) animator.cancel();
        if (first || !motion.enabled()) { shown = next; invalidate(); return; }
        animator = ValueAnimator.ofFloat(shown, next);
        animator.setDuration(motion.duration(NexusMotion.CONTENT_SWAP) * 2);
        animator.setInterpolator(motion.emphasized());
        animator.addUpdateListener(animation -> { shown = (float) animation.getAnimatedValue(); invalidate(); });
        animator.start();
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(MeasureSpec.getSize(widthSpec), Math.round(dp(3))); }

    @Override protected void onDetachedFromWindow() {
        if (animator != null) animator.cancel();
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float half = getHeight() / 2f, end = getWidth() - half;
        paint.setStrokeWidth(getHeight());
        paint.setColor(Color.rgb(13, 34, 36));
        canvas.drawLine(half, half, end, half, paint);
        if (shown <= 0f) return;
        paint.setColor(NexusUi.ACCENT);
        paint.setAlpha(190);
        canvas.drawLine(half, half, half + (end - half) * Math.max(.01f, shown), half, paint);
    }
}
