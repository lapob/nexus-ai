package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ArgbEvaluator;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Build;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Interruttore di una parte dell'AI. Mostra solo lo stato misurato: il tocco chiede il cambio, il cursore si ferma
 * a metà finché il PC non lo conferma e poi arriva in fondo. Nessun controllo nativo, focus dentro la forma.
 */
@SuppressLint("ViewConstructor")
public final class PowerToggleView extends NexusCanvasView {
    public static final int OFF = 0, MOVING = 1, ON = 2;
    private static final int TRACK_OFF = Color.rgb(13, 30, 32), TRACK_ON = Color.rgb(24, 104, 106), WARM = Color.rgb(246, 205, 160);
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF track = new RectF();
    private final ArgbEvaluator blend = new ArgbEvaluator();
    private int state = -1;
    private float shown;
    private ValueAnimator animator;

    public PowerToggleView(Context context, Motion motion) {
        super(context, motion);
        setClickable(true);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
    }

    public void setState(int next) {
        if (next == state) return;
        boolean first = state < 0;
        state = next;
        if (Build.VERSION.SDK_INT >= 30) setStateDescription(next == ON ? "Acceso" : next == OFF ? "Spento" : "Sta cambiando");
        if (animator != null) animator.cancel();
        float goal = next / 2f;
        if (first || !motion.enabled()) { shown = goal; invalidate(); return; }
        animator = ValueAnimator.ofFloat(shown, goal);
        animator.setDuration(motion.duration(NexusMotion.RELEASE) * 2);
        animator.setInterpolator(motion.emphasized());
        animator.addUpdateListener(animation -> { shown = (float) animation.getAnimatedValue(); invalidate(); });
        animator.start();
    }

    @Override public void setEnabled(boolean enabled) {
        if (enabled == isEnabled()) return;
        super.setEnabled(enabled);
        invalidate();
    }

    @Override protected void drawableStateChanged() { super.drawableStateChanged(); invalidate(); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Switch");
        info.setCheckable(true);
        info.setChecked(state == ON);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(Math.round(dp(60)), Math.round(dp(48))); }

    @Override protected void onDetachedFromWindow() {
        if (animator != null) animator.cancel();
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float height = dp(30), top = (getHeight() - height) / 2f, radius = height / 2f, edge = dp(1);
        track.set(edge, top, getWidth() - edge, top + height);
        float alpha = isEnabled() || state == MOVING ? 1f : .45f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor((int) blend.evaluate(shown, TRACK_OFF, TRACK_ON));
        paint.setAlpha(Math.round(255 * alpha));
        canvas.drawRoundRect(track, radius, radius, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(dp(isFocused() ? 2 : 1));
        paint.setColor(isFocused() ? Color.argb(200, 120, 236, 233) : Color.argb(Math.round((38 + 70 * shown) * alpha), 132, 214, 214));
        canvas.drawRoundRect(track, radius, radius, paint);
        float knob = dp(isPressed() ? 12 : 11);
        float x = track.left + radius + (track.width() - height) * shown;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(state == MOVING ? WARM : (int) blend.evaluate(shown, Color.rgb(122, 150, 152), Color.rgb(222, 252, 251)));
        paint.setAlpha(Math.round(255 * alpha));
        canvas.drawCircle(x, track.centerY(), knob, paint);
    }
}
