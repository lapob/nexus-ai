package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.View;

/** Una barra divisa in parti colorate: quanto pesa ogni voce sul totale. Le parti scorrono da un valore all'altro. */
public final class PartsBarView extends View {
    private final Motion motion;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF area = new RectF();
    private final Path shape = new Path();
    private final int[] colors;
    private final float[] shown, from, to;
    private final float gap;
    private ValueAnimator glide;

    public PartsBarView(Context context, Motion motion, int[] colors) {
        super(context);
        this.motion = motion;
        this.colors = colors;
        shown = new float[colors.length];
        from = new float[colors.length];
        to = new float[colors.length];
        gap = 2f * context.getResources().getDisplayMetrics().density;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** Valori in qualsiasi unità: conta solo la proporzione. */
    public void setValues(double[] values) {
        double total = 0;
        for (double value : values) total += Math.max(0, value);
        for (int index = 0; index < to.length; index++) {
            from[index] = shown[index];
            to[index] = total <= 0 ? 0f : (float) (Math.max(0, values[index]) / total);
        }
        if (glide != null) glide.cancel();
        if (!motion.enabled() || !isShown()) { System.arraycopy(to, 0, shown, 0, to.length); invalidate(); return; }
        glide = ValueAnimator.ofFloat(0f, 1f);
        glide.setDuration(motion.duration(NexusMotion.CONTENT_SWAP));
        glide.setInterpolator(motion.emphasized());
        glide.addUpdateListener(animation -> {
            float progress = (float) animation.getAnimatedValue();
            for (int index = 0; index < to.length; index++) shown[index] = from[index] + (to[index] - from[index]) * progress;
            invalidate();
        });
        glide.start();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        area.set(0, 0, width, height);
        shape.reset();
        shape.addRoundRect(area, height / 2f, height / 2f, Path.Direction.CW);
    }

    @Override protected void onDraw(Canvas canvas) {
        canvas.save();
        canvas.clipPath(shape);
        float left = 0f;
        for (int index = 0; index < shown.length; index++) {
            float width = shown[index] * getWidth();
            if (width <= 0f) continue;
            paint.setColor(colors[index]);
            // Lo spazio sta fra due parti: la barra arriva sempre da un bordo all'altro.
            canvas.drawRect(left == 0f ? 0f : Math.min(left + gap, left + width), 0, left + width, getHeight(), paint);
            left += width;
        }
        canvas.restore();
    }

    @Override protected void onDetachedFromWindow() {
        if (glide != null) glide.end();
        super.onDetachedFromWindow();
    }
}
