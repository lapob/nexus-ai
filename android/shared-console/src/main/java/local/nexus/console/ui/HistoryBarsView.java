package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.function.IntConsumer;

/**
 * Colonne nel tempo, una scelta per volta: un tocco o il dito che scorre di lato sceglie la colonna, in verticale la
 * pagina scorre come sempre. Cambiando dati le colonne vanno da un'altezza all'altra senza ripartire da zero.
 */
@SuppressLint("ViewConstructor")
public final class HistoryBarsView extends NexusCanvasView {
    private static final int REST = Color.rgb(38, 112, 115), EMPTY = Color.argb(34, 132, 190, 192);
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final IntConsumer choose;
    private final int slop;
    private float[] shown = new float[0], from = new float[0], target = new float[0];
    private ValueAnimator animator;
    private int selected = -1;
    private float downX, downY;
    private boolean sliding;

    public HistoryBarsView(Context context, Motion motion, IntConsumer choose) {
        super(context, motion);
        this.choose = choose;
        slop = ViewConfiguration.get(context).getScaledTouchSlop();
        setFocusable(true);
        setClickable(true);
    }

    /** Altezze tra 0 e 1; il testo per TalkBack lo dà chi conosce le unità. */
    public void setValues(float[] values, int choice) {
        selected = choice;
        if (animator != null) animator.cancel();
        // Un altro numero di colonne è un altro grafico: ognuna parte dall'altezza che c'era in quel punto.
        float[] start = new float[values.length];
        for (int index = 0; index < values.length; index++) start[index] = shown.length == 0 ? 0f : shown[Math.min(shown.length - 1, index * shown.length / values.length)];
        shown = start;
        from = start.clone();
        target = values.clone();
        if (!motion.enabled() || !isShown()) { shown = target.clone(); invalidate(); return; }
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(motion.duration(NexusMotion.CONTENT_SWAP) * 2);
        animator.setInterpolator(motion.emphasized());
        animator.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            for (int index = 0; index < shown.length; index++) shown[index] = from[index] + (target[index] - from[index]) * t;
            invalidate();
        });
        animator.start();
    }

    private void pick(int index) {
        if (target.length == 0) return;
        int next = Math.max(0, Math.min(target.length - 1, index));
        if (next == selected) return;
        selected = next;
        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        invalidate();
        choose.accept(next);
    }

    private void pickAt(float x) { pick((int) Math.floor(x / Math.max(1f, getWidth()) * target.length)); }

    @Override public boolean onTouchEvent(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX();
                downY = event.getY();
                sliding = false;
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!sliding && Math.abs(event.getX() - downX) > slop && Math.abs(event.getX() - downX) > Math.abs(event.getY() - downY)) {
                    sliding = true;
                    getParent().requestDisallowInterceptTouchEvent(true);
                }
                if (sliding) pickAt(event.getX());
                return true;
            case MotionEvent.ACTION_UP:
                pickAt(event.getX());
                performClick();
                return true;
            default:
                return true;
        }
    }

    @Override public boolean performClick() { return super.performClick(); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.SeekBar");
        if (selected > 0) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
        if (selected < target.length - 1) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
    }

    @Override public boolean performAccessibilityAction(int action, Bundle arguments) {
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) { pick(selected + 1); return true; }
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) { pick(selected - 1); return true; }
        return super.performAccessibilityAction(action, arguments);
    }

    @Override protected void onDetachedFromWindow() {
        if (animator != null) animator.cancel();
        shown = target.clone();
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (shown.length == 0) return;
        float cell = getWidth() / (float) shown.length;
        // Poche colonne non diventano blocchi: larghezza massima, centrate nel loro posto.
        float width = Math.min(cell * .68f, dp(22)), radius = Math.min(width / 2f, dp(4)), least = dp(3);
        for (int index = 0; index < shown.length; index++) {
            float left = cell * index + (cell - width) / 2f, height = Math.max(least, getHeight() * shown[index]);
            paint.setColor(index == selected ? NexusUi.ACCENT : target[index] <= 0f ? EMPTY : REST);
            canvas.drawRoundRect(left, getHeight() - height, left + width, getHeight(), radius, radius, paint);
        }
    }
}
