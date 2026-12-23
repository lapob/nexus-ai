package local.nexus.console.ui;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Tieni premuto il nucleo per dare un comando: l'orbita si carica sotto il dito e, piena, il comando parte. Lasciata prima
 * si scarica e non succede nulla; un tocco breve resta un tocco. Vale anche con il tasto Invio della tastiera e, per i
 * lettori di schermo, come azione con il suo nome. Il tempo lo tiene un timer, non l'animazione: con i movimenti ridotti
 * la durata non cambia.
 */
public final class HoldGesture {
    private static final long HOLD_MS = 900L, DRAIN_MS = 220L;

    private final View target;
    private final ControlCoreView core;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final int slop;
    private final Runnable begin = this::begin, complete = this::complete;
    private Runnable command, tap;
    private String commandLabel, tapLabel;
    private boolean pressed, charging, consumed;
    private float charge, downX, downY;
    private ValueAnimator animator;

    @SuppressLint("ClickableViewAccessibility")
    public HoldGesture(View target, ControlCoreView core) {
        this.target = target;
        this.core = core;
        slop = ViewConfiguration.get(target.getContext()).getScaledTouchSlop() * 2;
        target.setOnTouchListener((view, event) -> touch(event));
        target.setOnKeyListener((view, key, event) -> key(key, event));
        target.setOnClickListener(view -> {
            if (tap == null) return;
            view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
            tap.run();
        });
        target.setDefaultFocusHighlightEnabled(false);
        target.setOnFocusChangeListener((view, focused) -> core.setHighlighted(focused));
        target.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                if (tap != null) info.addAction(new AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, tapLabel));
                if (command != null) info.addAction(new AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, commandLabel));
            }

            @Override public boolean performAccessibilityAction(View host, int action, android.os.Bundle arguments) {
                if (action == AccessibilityNodeInfo.ACTION_LONG_CLICK && command != null) { command.run(); return true; }
                return super.performAccessibilityAction(host, action, arguments);
            }
        });
    }

    /** Che cosa fanno il tocco e la pressione prolungata adesso; null se non fanno nulla. */
    public void set(Runnable tap, String tapLabel, Runnable command, String commandLabel) {
        this.tap = tap;
        this.tapLabel = tapLabel;
        this.command = command;
        this.commandLabel = commandLabel;
        boolean active = tap != null || command != null;
        target.setClickable(active);
        target.setFocusable(active);
        if (command == null && charging) release();
    }

    private boolean touch(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX();
                downY = event.getY();
                press();
                return false;
            case MotionEvent.ACTION_MOVE:
                // Uno scorrimento non è una pressione; una volta partita la carica, il dito può muoversi sul nucleo.
                boolean away = charging ? event.getX() < 0 || event.getY() < 0 || event.getX() > target.getWidth() || event.getY() > target.getHeight()
                    : Math.hypot(event.getX() - downX, event.getY() - downY) > slop;
                if (away) release();
                return false;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                release();
                if (!consumed) return false;
                // Il dito si alza dopo la carica: non è anche un tocco.
                MotionEvent cancel = MotionEvent.obtain(event);
                cancel.setAction(MotionEvent.ACTION_CANCEL);
                target.onTouchEvent(cancel);
                cancel.recycle();
                return true;
            default: return false;
        }
    }

    private boolean key(int code, KeyEvent event) {
        if (command == null || (code != KeyEvent.KEYCODE_ENTER && code != KeyEvent.KEYCODE_DPAD_CENTER)) return false;
        if (event.getAction() == KeyEvent.ACTION_DOWN) { if (event.getRepeatCount() == 0) press(); return false; }
        release();
        if (consumed) target.setPressed(false);
        return consumed;
    }

    private void press() {
        consumed = false;
        pressed = true;
        if (command != null) main.postDelayed(begin, ViewConfiguration.getTapTimeout() + 80L);
    }

    private void begin() {
        if (!pressed || command == null || !target.isAttachedToWindow()) return;
        charging = consumed = true;
        if (target.getParent() != null) target.getParent().requestDisallowInterceptTouchEvent(true);
        target.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        run(1f, Math.round(HOLD_MS * (1f - charge)));
        main.postDelayed(complete, HOLD_MS);
    }

    private void complete() {
        Runnable action = command;
        boolean ready = charging && action != null && target.isAttachedToWindow();
        release();
        if (!ready) return;
        target.performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
        action.run();
    }

    private void release() {
        pressed = false;
        main.removeCallbacks(begin);
        main.removeCallbacks(complete);
        if (!charging) return;
        charging = false;
        run(0f, DRAIN_MS);
    }

    private void run(float goal, long duration) {
        if (animator != null) animator.cancel();
        // Con le animazioni di sistema spente l'orbita passa subito al valore finale: il timer resta lo stesso.
        animator = ValueAnimator.ofFloat(charge, goal);
        animator.setDuration(duration);
        animator.setInterpolator(null);
        animator.addUpdateListener(animation -> { charge = (float) animation.getAnimatedValue(); core.setCharge(charge); });
        animator.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) { if (animation == animator) animator = null; }
        });
        animator.start();
    }
}
