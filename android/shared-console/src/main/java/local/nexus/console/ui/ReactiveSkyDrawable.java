package local.nexus.console.ui;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;

/**
 * Fondale cosmico che respira con il server: a riposo è l'alone ciano profondo di sempre; con la GPU (o
 * la CPU) sotto carico l'alone si allarga e si accende, così il lavoro del server si sente prima ancora
 * di leggere i numeri. Nessuna animazione continua: si muove solo quando cambia il carico (una
 * transizione di ~0,9 s), quindi a schermo fermo non costa un frame.
 */
public final class ReactiveSkyDrawable extends Drawable {
    private static final int[] REST = { Color.rgb(13, 36, 38), Color.rgb(6, 16, 18) };
    // Sotto carico l'alone deve vedersi davvero: sul telefono il vecchio passo (+11 livelli) era impercettibile.
    private static final int[] BUSY = { Color.rgb(36, 118, 124), Color.rgb(13, 50, 56) };

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
    private final int ink;
    private final Motion motion;
    private float level;
    private float shaderLevel = -1f;
    private ValueAnimator transition;

    public ReactiveSkyDrawable(int ink, Motion motion) {
        this.ink = ink;
        this.motion = motion;
    }

    /** load in [0, 1]: frazione di carico del server (già combinata tra GPU e CPU). */
    public void setLoad(float load) {
        float target = Math.max(0f, Math.min(1f, load));
        if (Math.abs(target - level) < .02f && transition == null) return;
        if (transition != null) transition.cancel();
        if (motion == null || !motion.enabled() || !ValueAnimator.areAnimatorsEnabled()) {
            level = target;
            invalidateSelf();
            return;
        }
        ValueAnimator animator = ValueAnimator.ofFloat(level, target);
        animator.setDuration(motion.duration(local.nexus.motion.NexusMotion.AMBIENT_PULSE));
        animator.setInterpolator(motion.standard());
        animator.addUpdateListener(animation -> { level = (float) animation.getAnimatedValue(); invalidateSelf(); });
        animator.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) { if (transition == animation) transition = null; }
        });
        transition = animator;
        animator.start();
    }

    public float level() { return level; }

    @Override protected void onBoundsChange(Rect bounds) { shaderLevel = -1f; }

    @Override public void draw(Canvas canvas) {
        Rect bounds = getBounds();
        if (bounds.isEmpty()) return;
        // Il gradiente si ricostruisce solo a passi di 1/64: impercettibile, e niente allocazioni a ogni frame.
        float quantized = Math.round(level * 64f) / 64f;
        if (quantized != shaderLevel) {
            shaderLevel = quantized;
            float radius = Math.max(bounds.width(), bounds.height()) * (.85f + .45f * quantized);
            paint.setShader(new RadialGradient(bounds.exactCenterX(), bounds.top, radius,
                new int[] { mix(REST[0], BUSY[0], quantized), mix(REST[1], BUSY[1], quantized), ink },
                new float[] { 0f, .5f, 1f }, Shader.TileMode.CLAMP));
        }
        canvas.drawRect(bounds, paint);
    }

    private static int mix(int from, int to, float t) {
        return Color.rgb(
            Math.round(Color.red(from) + (Color.red(to) - Color.red(from)) * t),
            Math.round(Color.green(from) + (Color.green(to) - Color.green(from)) * t),
            Math.round(Color.blue(from) + (Color.blue(to) - Color.blue(from)) * t));
    }

    @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); invalidateSelf(); }
    @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.OPAQUE; }
}
