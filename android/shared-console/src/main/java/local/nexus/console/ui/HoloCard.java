package local.nexus.console.ui;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;

/**
 * Scheda che arriva e se ne va come un pannello di luce. Chiudendosi il testo si spegne, la superficie si raccoglie
 * in un filo luminoso e il filo in un punto; aprendosi fa la stessa strada al contrario. L'altezza cambia nello stesso
 * movimento, spazi compresi, quindi ciò che sta sotto la segue e la pagina non salta mai.
 */
@SuppressLint("ViewConstructor")
public final class HoloCard extends ViewGroup {
    private static final int TRAVEL_MS = 640;
    private static final int LIGHT = Color.rgb(150, 244, 241);
    private final Motion motion;
    private final LinearLayout card;
    private final Drawable surface;
    private final int gap;
    private final float density;
    private final Paint beam = new Paint(Paint.ANTI_ALIAS_FLAG), core = new Paint(Paint.ANTI_ALIAS_FLAG);
    private ValueAnimator animator;
    private boolean shown;
    /** 0 = sparita, 1 = aperta; le fasi si leggono tutte da qui, così un'inversione riparte da dove si trova. */
    private float openness;
    private int shaderWidth;

    public HoloCard(NexusUi ui, LinearLayout card, boolean shown) {
        super(ui.context());
        motion = ui.motion();
        gap = ui.dp(6);
        density = ui.dp(100) / 100f;
        this.card = card;
        this.shown = shown;
        openness = shown ? 1f : 0f;
        // La superficie la disegna questo riquadro: si accorcia restando intera, con i suoi angoli e il suo bordo.
        surface = card.getBackground();
        card.setBackground(null);
        addView(card);
        setWillNotDraw(false);
        apply();
    }

    public void open() { move(true, null); }

    /** Esce ed esegue {@code gone} una volta sola, quando non occupa più posto. */
    public void leave(Runnable gone) { move(false, gone); }

    private void move(boolean value, Runnable done) {
        if (value == shown) return;
        shown = value;
        if (animator != null) animator.cancel();
        float goal = value ? 1f : 0f;
        card.setImportantForAccessibility(value ? IMPORTANT_FOR_ACCESSIBILITY_AUTO : IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        if (!motion.enabled() || !isAttachedToWindow() || getParent() instanceof View && !((View) getParent()).isShown()) {
            openness = goal;
            apply();
            if (done != null) done.run();
            return;
        }
        ValueAnimator run = animator = ValueAnimator.ofFloat(openness, goal);
        run.setDuration(Math.max(1L, Math.round(motion.duration(TRAVEL_MS) * Math.abs(goal - openness))));
        run.setInterpolator(null);
        run.addUpdateListener(animation -> { openness = (float) animation.getAnimatedValue(); apply(); });
        run.addListener(new AnimatorListenerAdapter() {
            private boolean cancelled;
            @Override public void onAnimationCancel(Animator animation) { cancelled = true; }
            @Override public void onAnimationEnd(Animator animation) {
                if (animator == run) animator = null;
                // Fuori dal fotogramma in corso: togliere una vista mentre si anima la pagina la farebbe misurare due volte.
                if (!cancelled && done != null) post(done);
            }
        });
        run.start();
    }

    private void apply() {
        int visibility = openness > 0f || animator != null ? VISIBLE : GONE;
        if (getVisibility() != visibility) setVisibility(visibility);
        card.setAlpha(phase(.62f, .98f));
        requestLayout();
        invalidate();
    }

    /** Avanzamento morbido tra due punti del percorso. */
    private float phase(float from, float to) {
        float t = Math.max(0f, Math.min(1f, (openness - from) / (to - from)));
        return t * t * t * (t * (t * 6f - 15f) + 10f);
    }

    private float height() { return phase(.2f, 1f); }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec);
        card.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
        setMeasuredDimension(width, Math.round(2 * gap * phase(0f, .5f) + card.getMeasuredHeight() * height()));
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        // Il contenuto resta centrato nella parte visibile: la scheda si chiude verso il proprio centro.
        int full = card.getMeasuredHeight(), start = Math.round((bottom - top - full) / 2f);
        card.layout(0, start, right - left, start + full);
    }

    @Override protected void dispatchDraw(Canvas canvas) {
        if (openness >= 1f) { super.dispatchDraw(canvas); return; }
        int half = Math.round(card.getMeasuredHeight() * height() / 2f);
        canvas.save();
        canvas.clipRect(0, getHeight() / 2 - half, getWidth(), getHeight() / 2 + half);
        super.dispatchDraw(canvas);
        canvas.restore();
        drawLight(canvas);
    }

    @Override protected void onDraw(Canvas canvas) {
        float open = height();
        int half = Math.round(card.getMeasuredHeight() * open / 2f), middle = getHeight() / 2;
        if (surface == null || half <= 0) return;
        int bottom = openness >= 1f ? getHeight() - gap : middle + half;
        surface.setBounds(0, openness >= 1f ? gap : middle - half, getWidth(), bottom);
        surface.setAlpha(Math.round(255 * Math.min(1f, open * 6f)));
        surface.draw(canvas);
    }

    /** Il filo: più vivo quando la scheda è sottile, si accorcia verso il centro e si spegne in un punto. */
    private void drawLight(Canvas canvas) {
        float strength = (1f - phase(.3f, .72f)) * Math.min(1f, openness / .06f);
        if (strength <= 0f || getWidth() == 0) return;
        if (shaderWidth != getWidth()) {
            shaderWidth = getWidth();
            beam.setShader(new LinearGradient(-1f, 0f, 1f, 0f, new int[] { LIGHT & 0x00FFFFFF, LIGHT, Color.WHITE, LIGHT, LIGHT & 0x00FFFFFF },
                new float[] { 0f, .3f, .5f, .7f, 1f }, Shader.TileMode.CLAMP));
            core.setShader(new RadialGradient(0f, 0f, 1f, LIGHT, LIGHT & 0x00FFFFFF, Shader.TileMode.CLAMP));
        }
        float reach = Math.max(4f * density, getWidth() / 2f * phase(0f, .42f)), thick = density * (.6f + .8f * strength);
        canvas.save();
        canvas.translate(getWidth() / 2f, getHeight() / 2f);
        canvas.save();
        canvas.scale(reach, 1f);
        beam.setAlpha(Math.round(235 * strength));
        canvas.drawRect(-1f, -thick, 1f, thick, beam);
        canvas.restore();
        // Alone basso e largo: la luce del filo sulla pagina, senza sfocature costose.
        canvas.scale(reach * .8f, 7f * density);
        core.setAlpha(Math.round(70 * strength));
        canvas.drawCircle(0f, 0f, 1f, core);
        canvas.restore();
    }

    /** Mentre se ne va non risponde più: un secondo tocco non ripete il comando. */
    @Override public boolean onInterceptTouchEvent(MotionEvent event) { return !shown; }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        // Pagina ricostruita a metà corsa: si torna subito allo stato finale.
        if (animator != null) { animator.cancel(); animator = null; openness = shown ? 1f : 0f; apply(); }
    }

    @Override public boolean hasOverlappingRendering() { return false; }
}
