package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.ViewTreeObserver;
import android.widget.LinearLayout;
import android.widget.ScrollView;

/**
 * Parte che si apre e si chiude a fisarmonica. Il contenuto si misura una volta sola, a misura intera, e viene scoperto
 * dall'alto: a ogni fotogramma cambia solo l'altezza di questo riquadro, così ciò che sta sotto scorre insieme invece
 * di saltare. Un tocco a metà corsa inverte il movimento da dove si trova.
 */
public final class FoldView extends ViewGroup {
    private final Motion motion;
    private final LinearLayout body;
    private ValueAnimator animator;
    private boolean open;
    private float shown;
    private Chevron chevron;
    private Runnable closed;

    public FoldView(NexusUi ui, boolean open) {
        super(ui.context());
        motion = ui.motion();
        body = new LinearLayout(ui.context());
        body.setOrientation(LinearLayout.VERTICAL);
        addView(body);
        this.open = open;
        shown = open ? 1f : 0f;
        apply();
    }

    /** Dove mettere le righe. */
    public LinearLayout body() { return body; }

    public boolean isOpen() { return open; }

    /** La freccia del comando gira insieme all'apertura. */
    public void follow(Chevron value) { chevron = value; chevron.setTurn(shown); }

    /** Una volta sola, appena la parte è del tutto chiusa: per togliere una riga dopo che è uscita. */
    public void whenClosed(Runnable action) { if (open || shown > 0f) closed = action; else post(action); }

    public void setOpen(boolean value) { setOpen(value, false); }

    /** {@code reveal}: se la parte aperta finisce fuori schermo, la pagina la segue. Solo dopo un tocco. */
    public void setOpen(boolean value, boolean reveal) {
        if (value == open) return;
        open = value;
        if (animator != null) animator.cancel();
        float goal = value ? 1f : 0f;
        if (!motion.enabled() || !isAttachedToWindow() || getParent() instanceof View && !((View) getParent()).isShown()) {
            shown = goal;
            apply();
            return;
        }
        ViewTreeObserver.OnPreDrawListener follow = reveal && value ? this::keepInView : null;
        ValueAnimator run = ValueAnimator.ofFloat(shown, goal);
        animator = run;
        run.setDuration(motion.duration(value ? NexusMotion.SECTION_SWAP : NexusMotion.CONTENT_SWAP));
        run.setInterpolator(motion.standard());
        run.addUpdateListener(animation -> { shown = (float) animation.getAnimatedValue(); apply(); });
        run.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                if (follow != null) getViewTreeObserver().removeOnPreDrawListener(follow);
                if (animator == run) animator = null;
            }
        });
        if (follow != null) getViewTreeObserver().addOnPreDrawListener(follow);
        run.start();
    }

    private void apply() {
        // Chiusa non occupa posto e non si raggiunge con tastiera o lettore di schermo.
        int visibility = shown > 0f ? VISIBLE : GONE;
        if (getVisibility() != visibility) setVisibility(visibility);
        // Le righe si accendono mentre vengono scoperte; senza strati fuori schermo, che pesano sui telefoni lenti.
        body.setAlpha(Math.min(1f, shown * 1.25f));
        if (chevron != null) chevron.setTurn(shown);
        requestLayout();
        if (shown > 0f || closed == null) return;
        Runnable done = closed;
        closed = null;
        post(done);
    }

    /** Porta in vista la parte appena aperta, senza mai spingere fuori il suo inizio. */
    private boolean keepInView() {
        int top = 0;
        View view = this;
        while (view.getParent() instanceof View && !(view.getParent() instanceof ScrollView)) { top += view.getTop(); view = (View) view.getParent(); }
        ViewParent parent = view.getParent();
        if (!(parent instanceof ScrollView)) return true;
        ScrollView page = (ScrollView) parent;
        top += view.getTop();
        int floor = page.getScrollY() + page.getHeight() - page.getPaddingBottom();
        int room = top - Math.round(56 * getResources().getDisplayMetrics().density) - page.getScrollY() - page.getPaddingTop();
        int move = Math.min(top + getHeight() - floor, room);
        if (move > 0) page.scrollBy(0, move);
        return true;
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec);
        body.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
        setMeasuredDimension(width, Math.round(body.getMeasuredHeight() * shown));
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        body.layout(0, 0, right - left, body.getMeasuredHeight());
    }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        // Pagina ricostruita a metà corsa: si torna subito allo stato finale.
        if (animator != null) { animator.cancel(); shown = open ? 1f : 0f; apply(); }
    }

    @Override public boolean hasOverlappingRendering() { return false; }

    /** Freccia sottile disegnata, uguale su ogni telefono: giù quando è chiusa, su quando è aperta. */
    public static final class Chevron extends Drawable {
        private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final int size;
        private float turn;

        public Chevron(int size, float stroke, int color) {
            this.size = size;
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeCap(Paint.Cap.ROUND);
            line.setStrokeJoin(Paint.Join.ROUND);
            line.setStrokeWidth(stroke);
            line.setColor(color);
            setBounds(0, 0, size, size);
        }

        void setTurn(float value) { if (turn != value) { turn = value; invalidateSelf(); } }

        @Override public void draw(Canvas canvas) {
            float x = getBounds().exactCenterX(), y = getBounds().exactCenterY(), half = size * .27f;
            // Le ali passano da «giù» a «su» attraverso la linea piatta: nessuna rotazione che sbanda.
            float bend = half * .5f * (1f - 2f * turn);
            path.rewind();
            path.moveTo(x - half, y - bend);
            path.lineTo(x, y + bend);
            path.lineTo(x + half, y - bend);
            canvas.drawPath(path, line);
        }

        @Override public int getIntrinsicWidth() { return size; }
        @Override public int getIntrinsicHeight() { return size; }
        @Override public void setAlpha(int alpha) { line.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { line.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }
}
