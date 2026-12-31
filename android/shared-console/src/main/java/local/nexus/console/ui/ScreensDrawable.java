package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;

/** I monitor del PC in fila, come sulla scrivania: è acceso quello su cui sta la finestra, e la luce ci scorre quando si sposta. */
public final class ScreensDrawable extends Drawable {
    private static final int MOST = 4;

    private final Motion motion;
    private final float unit;
    private final Paint frame = new Paint(Paint.ANTI_ALIAS_FLAG), light = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF box = new RectF();
    private int count, goal = -1;
    private float place;
    private ValueAnimator slide;

    public ScreensDrawable(NexusUi ui) { this(ui, 1f); }

    public ScreensDrawable(NexusUi ui, float scale) {
        motion = ui.motion();
        unit = scale * ui.context().getResources().getDisplayMetrics().density;
        frame.setStyle(Paint.Style.STROKE);
        frame.setStrokeWidth(unit);
        frame.setColor(Color.rgb(96, 134, 136));
        light.setColor(NexusUi.ACCENT);
    }

    /** Vero se cambia la larghezza: chi lo tiene deve rifargli posto. */
    public boolean show(int monitors, int next) {
        int shown = Math.min(MOST, monitors);
        next = Math.min(shown - 1, next);
        boolean resized = shown != count;
        count = shown;
        if (next == goal && !resized) return false;
        boolean glide = goal >= 0 && !resized && motion.enabled() && getCallback() != null;
        goal = next;
        if (slide != null) slide.cancel();
        if (!glide) { place = next; invalidateSelf(); return resized; }
        slide = ValueAnimator.ofFloat(place, next);
        slide.setDuration(motion.duration(NexusMotion.SPRING));
        slide.setInterpolator(motion.spring());
        slide.addUpdateListener(animation -> { place = (float) animation.getAnimatedValue(); invalidateSelf(); });
        slide.start();
        return false;
    }

    @Override public void draw(Canvas canvas) {
        float left = getBounds().left + unit / 2f, top = getBounds().top + unit / 2f, wide = 12 * unit, tall = 8 * unit, step = 15 * unit;
        for (int index = 0; index < count; index++) {
            box.set(left + index * step, top, left + index * step + wide, top + tall);
            canvas.drawRoundRect(box, 2 * unit, 2 * unit, frame);
        }
        if (goal < 0) return;
        float inset = 2 * unit;
        box.set(left + place * step + inset, top + inset, left + place * step + wide - inset, top + tall - inset);
        canvas.drawRoundRect(box, unit, unit, light);
    }

    @Override public int getIntrinsicWidth() { return Math.round((15 * count - 2) * unit); }
    @Override public int getIntrinsicHeight() { return Math.round(9 * unit); }
    @Override public void setAlpha(int alpha) { frame.setAlpha(alpha); light.setAlpha(alpha); }
    @Override public void setColorFilter(ColorFilter filter) { frame.setColorFilter(filter); light.setColorFilter(filter); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}