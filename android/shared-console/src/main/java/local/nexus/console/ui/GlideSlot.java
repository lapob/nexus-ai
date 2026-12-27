package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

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
    private final android.graphics.Rect window = new android.graphics.Rect();
    private final Glide height;
    private boolean rebuilt, appearing;
    private int shown;

    public GlideSlot(NexusUi ui) {
        super(ui.context());
        motion = ui.motion();
        height = new Glide(motion, true, .5f, value -> { if (appearing) light(); requestLayout(); });
        setOrientation(VERTICAL);
        setClipChildren(false);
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
            if (goal != shown && visibleNow() && !height.running()) {
                height.place(shown);
                appearing = shown == 0;
                height.to(goal, NexusMotion.SPRING);
                if (appearing) light();
            }
        }
        // Un dato arrivato a metà corsa sposta la meta: l'altezza curva verso quella nuova senza fermarsi.
        if (height.running()) height.to(goal, NexusMotion.SPRING);
        shown = height.running() ? Math.round(height.value()) : goal;
        if (shown == goal) return;
        // Restringendosi, l'ultima scheda accompagna lo spazio: non si accorcia prima lasciando un vuoto sotto di sé.
        View last = getChildAt(getChildCount() - 1);
        if (shown > goal && last != null && last.getVisibility() != GONE) last.measure(MeasureSpec.makeMeasureSpec(last.getMeasuredWidth(), MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(last.getMeasuredHeight() + shown - goal, MeasureSpec.EXACTLY));
        setMeasuredDimension(getMeasuredWidth(), shown);
    }

    /** Mentre l'altezza scorre si nasconde solo ciò che sta sotto: ai lati le luci dei comandi restano intere. */
    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        super.onLayout(changed, left, top, right, bottom);
        if (!height.running()) { if (getClipBounds() != null) setClipBounds(null); return; }
        int side = getWidth();
        window.set(-side, -side, side * 2, bottom - top);
        setClipBounds(window);
    }

    private boolean visibleNow() {
        if (!motion.enabled() || motion.lowBudget() || !isLaidOut() || !isShown()) return false;
        getLocationInWindow(place);
        return place[1] + getHeight() >= 0 && place[1] < getRootView().getHeight();
    }

    /** Una scheda che arriva dal nulla si accende quanto si apre. */
    private void light() {
        float alpha = height.running() ? Math.max(0f, Math.min(1f, height.value() / Math.max(1f, height.goal()))) : 1f;
        for (int index = 0; index < getChildCount(); index++) getChildAt(index).setAlpha(alpha);
        if (alpha >= 1f) appearing = false;
    }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        if (!height.running()) return;
        height.stop();
        if (appearing) light();
    }
}
