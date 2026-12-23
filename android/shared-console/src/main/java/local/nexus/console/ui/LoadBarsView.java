package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;

/**
 * Livelli luminosi in una sola vista: colonnine affiancate (un thread della CPU ciascuna) oppure una barra
 * orizzontale (memoria, spazio). Scorrono dal valore precedente al nuovo; oltre il 90% il colore avvisa,
 * e il numero accanto dice sempre la stessa cosa a parole.
 */
@SuppressLint("ViewConstructor")
public final class LoadBarsView extends NexusCanvasView {
    private final boolean columns;
    private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private float[] shown = new float[0];
    private float[] from = new float[0];
    private float[] target = new float[0];
    private ValueAnimator animator;
    private boolean calm;

    public LoadBarsView(Context context, Motion motion, boolean columns) {
        super(context, motion);
        this.columns = columns;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        track.setColor(Color.argb(30, 132, 190, 192));
    }

    /** Un livello che può essere pieno senza essere un problema: la memoria video con un modello caricato. */
    public LoadBarsView calm() { calm = true; return this; }

    public void setValues(int... values) {
        boolean same = values.length == target.length;
        for (int index = 0; same && index < values.length; index++) same = Math.round(target[index]) == values[index];
        if (same) return;
        if (animator != null) animator.cancel();
        if (shown.length != values.length) shown = new float[values.length];
        from = shown.clone();
        target = new float[values.length];
        for (int index = 0; index < values.length; index++) target[index] = Math.max(0, Math.min(100, values[index]));
        if (!motion.enabled() || !isAttachedToWindow() || !isShown()) { shown = target.clone(); invalidate(); return; }
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(motion.duration(NexusMotion.CURSOR_PULSE));
        animator.setInterpolator(motion.standard());
        animator.addUpdateListener(animation -> {
            float progress = (float) animation.getAnimatedValue();
            for (int index = 0; index < shown.length; index++) shown[index] = from[index] + (target[index] - from[index]) * progress;
            invalidate();
        });
        animator.start();
    }

    @Override protected void onDetachedFromWindow() {
        if (animator != null) animator.cancel();
        shown = target.clone();
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (shown.length == 0) return;
        if (!columns) {
            float radius = getHeight() / 2f;
            canvas.drawRoundRect(0, 0, getWidth(), getHeight(), radius, radius, track);
            fill.setColor(shown[0] >= 90 && !calm ? NexusUi.DANGER : NexusUi.ACCENT);
            canvas.drawRoundRect(0, 0, Math.max(getHeight(), getWidth() * shown[0] / 100f), getHeight(), radius, radius, fill);
            return;
        }
        float gap = dp(4);
        float width = (getWidth() - gap * (shown.length - 1)) / shown.length;
        float radius = Math.min(width / 2f, dp(3));
        for (int index = 0; index < shown.length; index++) {
            float left = index * (width + gap);
            canvas.drawRoundRect(left, 0, left + width, getHeight(), radius, radius, track);
            fill.setColor(shown[index] >= 90 ? NexusUi.DANGER : NexusUi.ACCENT);
            float height = Math.max(dp(3), getHeight() * shown[index] / 100f);
            canvas.drawRoundRect(left, getHeight() - height, left + width, getHeight(), radius, radius, fill);
        }
    }
}