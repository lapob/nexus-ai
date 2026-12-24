package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.view.View;
import android.widget.LinearLayout;

/**
 * Posto di una scheda che si riscrive quando arriva un dato. Se il contenuto nuovo è più alto o più basso, l'altezza
 * scorre da quella vecchia alla nuova e ciò che sta sotto la segue: la pagina non salta mai. Fuori schermo, senza
 * animazioni o su un telefono in affanno prende subito la misura giusta.
 */
@SuppressLint("ViewConstructor")
public final class GlideSlot extends LinearLayout {
    private final Motion motion;
    private final int[] place = new int[2];
    private ValueAnimator animator;
    private boolean rebuilt;
    private int from, shown;
    private float progress = 1f;

    public GlideSlot(NexusUi ui) {
        super(ui.context());
        motion = ui.motion();
        setOrientation(VERTICAL);
    }

    /** Il contenuto ha cambiato righe al suo interno: l'altezza lo segue scorrendo. */
    public void follow() { rebuilt = true; requestLayout(); }

    @Override public void onViewAdded(View child) { super.onViewAdded(child); rebuilt = true; }

    @Override public void onViewRemoved(View child) { super.onViewRemoved(child); rebuilt = true; }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        super.onMeasure(widthSpec, heightSpec);
        int goal = getMeasuredHeight();
        if (rebuilt) {
            rebuilt = false;
            if (goal != shown && visibleNow()) glide();
        }
        shown = progress < 1f ? Math.round(from + (goal - from) * progress) : goal;
        if (shown == goal) return;
        // Restringendosi, l'ultima scheda accompagna lo spazio: non si accorcia prima lasciando un vuoto sotto di sé.
        View last = getChildAt(getChildCount() - 1);
        if (shown > goal && last != null && last.getVisibility() != GONE) last.measure(MeasureSpec.makeMeasureSpec(last.getMeasuredWidth(), MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(last.getMeasuredHeight() + shown - goal, MeasureSpec.EXACTLY));
        setMeasuredDimension(getMeasuredWidth(), shown);
    }

    private boolean visibleNow() {
        if (!motion.enabled() || motion.lowBudget() || !isLaidOut() || !isShown()) return false;
        getLocationInWindow(place);
        return place[1] + getHeight() >= 0 && place[1] < getRootView().getHeight();
    }

    private void glide() {
        if (animator != null) animator.cancel();
        from = shown;
        progress = 0f;
        boolean appearing = from == 0;
        ValueAnimator run = ValueAnimator.ofFloat(0f, 1f);
        animator = run;
        run.setDuration(motion.duration(NexusMotion.CONTENT_SWAP));
        run.setInterpolator(motion.emphasized());
        run.addUpdateListener(animation -> {
            progress = (float) animation.getAnimatedValue();
            if (appearing) fade(progress);
            requestLayout();
        });
        run.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                if (appearing) fade(1f);
                if (animator != run) return;
                animator = null;
                progress = 1f;
                requestLayout();
            }
        });
        if (appearing) fade(0f);
        // Si parte dal fotogramma dopo: qui la pagina si sta ancora misurando.
        postOnAnimation(() -> { if (animator == run) run.start(); });
    }

    private void fade(float alpha) { for (int index = 0; index < getChildCount(); index++) getChildAt(index).setAlpha(alpha); }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        ValueAnimator run = animator;
        animator = null;
        if (run != null) run.cancel();
        if (progress < 1f) { progress = 1f; fade(1f); }
    }
}
