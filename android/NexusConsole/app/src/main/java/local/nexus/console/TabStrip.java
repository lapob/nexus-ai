package local.nexus.console;

import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

/**
 * Le schede in alto con una luce sola, che scivola da una all'altra: segue il dito mentre la pagina si trascina e
 * parte da dov'è quando si tocca una scheda. Nomi e simboli cambiano colore esattamente sul suo bordo.
 */
final class TabStrip extends LinearLayout {
    private static final int RADIUS = 16;
    private static final int NAME = Color.rgb(176, 202, 203), GLYPH = Color.rgb(140, 184, 186);

    private final NexusUi ui;
    private final Motion motion;
    private final Drawable rest;
    private final GradientDrawable light;
    private final Rect place = new Rect();
    private final Path shape = new Path();
    private final Paint dark = new Paint();
    /** Bordi della luce in schede: 1 e 2 sono la seconda scheda. */
    private float from, to = 1f;
    /** Quanto la luce è accesa: nessuna scheda è aperta quando si guarda il centro notifiche. */
    private float lit;
    private int open = -1;
    private ValueAnimator glide;

    TabStrip(NexusUi ui) {
        super(ui.context());
        this.ui = ui;
        motion = ui.motion();
        rest = ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, RADIUS, Color.argb(26, 132, 190, 192)), RADIUS, false);
        light = light(ui);
        dark.setColorFilter(new PorterDuffColorFilter(NexusUi.BG, PorterDuff.Mode.SRC_IN));
        setWillNotDraw(false);
    }

    /** Superficie accesa ghiaccio→ciano, come il nucleo: la stessa della campanella aperta. */
    static GradientDrawable light(NexusUi ui) {
        GradientDrawable surface = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[] { Color.rgb(236, 252, 251), Color.rgb(176, 240, 238) });
        surface.setCornerRadius(ui.dp(RADIUS));
        return surface;
    }

    void add(Button tab, String glyph, int height) {
        ui.decorateTab(tab, glyph, GLYPH);
        tab.setTextColor(NAME);
        // La superficie la disegna la fila, sotto la luce: la scheda porta solo tocco e focus.
        StateListDrawable focus = new StateListDrawable();
        GradientDrawable ring = ui.rounded(Color.TRANSPARENT, RADIUS, Color.TRANSPARENT);
        ring.setStroke(ui.dp(2), Color.rgb(120, 236, 233));
        focus.addState(new int[] { android.R.attr.state_focused }, ring);
        tab.setBackground(new RippleDrawable(ColorStateList.valueOf(NexusUi.RIPPLE), focus, ui.rounded(Color.WHITE, RADIUS, Color.TRANSPARENT)));
        LayoutParams params = new LayoutParams(0, height, 1);
        if (getChildCount() > 0) params.leftMargin = ui.dp(6);
        addView(tab, params);
    }

    /** Un nome lungo si rimpicciolisce per entrare: gli altri lo seguono, così la fila ha una misura sola. */
    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        super.onLayout(changed, left, top, right, bottom);
        float least = Float.MAX_VALUE;
        for (int index = 0; index < getChildCount(); index++) least = Math.min(least, ((Button) getChildAt(index)).getTextSize());
        for (int index = 0; index < getChildCount(); index++) {
            Button tab = (Button) getChildAt(index);
            if (tab.getTextSize() <= least + .5f) continue;
            tab.setAutoSizeTextTypeWithDefaults(android.widget.TextView.AUTO_SIZE_TEXT_TYPE_NONE);
            tab.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, least);
        }
    }

    /** Scheda aperta, o -1. Alla prima volta la luce c'è già; poi ci scivola, con il bordo davanti che anticipa. */
    void open(int index, boolean instant) {
        boolean off = lit == 0f;
        open = index;
        if (glide != null) glide.cancel();
        glide = null;
        float goal = index < 0 ? 0f : 1f;
        if (instant || !motion.enabled()) {
            if (index >= 0) { from = index; to = index + 1f; }
            lit = goal;
            invalidate();
            return;
        }
        if (off && index >= 0) { from = index; to = index + 1f; }
        float startFrom = from, startTo = to, startLit = lit;
        float endFrom = index < 0 ? from : index, endTo = index < 0 ? to : index + 1f;
        if (startFrom == endFrom && startTo == endTo && startLit == goal) return;
        boolean onward = endFrom > startFrom;
        ValueAnimator next = ValueAnimator.ofFloat(0f, 1f);
        glide = next;
        next.setDuration(motion.duration(NexusMotion.SPRING));
        next.setInterpolator(null);
        next.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            float ahead = NexusMotion.spring(t), behind = NexusMotion.spring(Math.max(0f, (t - .1f) / .9f));
            from = startFrom + (endFrom - startFrom) * (onward ? behind : ahead);
            to = startTo + (endTo - startTo) * (onward ? ahead : behind);
            lit = startLit + (goal - startLit) * Math.min(1f, t * 3f);
            invalidate();
        });
        next.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) { if (glide == next) glide = null; }
        });
        next.start();
    }

    /** La pagina è a metà strada: la luce si allunga verso {@code index} e a gesto fatto lo raggiunge. */
    void lean(int index, float share) {
        if (open < 0 || index < 0 || index >= getChildCount()) return;
        if (glide != null) glide.cancel();
        glide = null;
        float step = index - open, amount = Math.max(0f, Math.min(1f, share));
        float stretch = .16f * (float) Math.sin(Math.PI * amount) * step;
        from = open + step * amount - Math.max(0f, stretch) / 2f + Math.min(0f, stretch) / 2f;
        to = open + 1f + step * amount + Math.abs(stretch) / 2f;
        invalidate();
    }

    /** Gesto annullato: la luce torna sulla scheda aperta. */
    void settle() { open(open, false); }

    /** Bordo in pixel: tra una scheda e l'altra salta il vuoto che le separa. */
    private float edge(float at, boolean right) {
        int last = getChildCount() - 1;
        int index = Math.max(0, Math.min(last, (int) Math.floor(right ? at - 1f : at)));
        float share = (right ? at - 1f : at) - index;
        View tab = getChildAt(index), after = getChildAt(Math.min(last, index + 1));
        float here = right ? tab.getRight() : tab.getLeft(), there = right ? after.getRight() : after.getLeft();
        // La molla supera appena la meta: sull'ultima scheda prosegue senza un'altra a cui arrivare.
        return Math.max(-ui.dp(3), Math.min(getWidth() + ui.dp(3), index == last || share < 0f ? here + share * tab.getWidth() : here + (there - here) * share));
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (getChildCount() == 0) return;
        for (int index = 0; index < getChildCount(); index++) {
            View tab = getChildAt(index);
            place.set(tab.getLeft(), tab.getTop(), tab.getRight(), tab.getBottom());
            rest.setBounds(place);
            rest.draw(canvas);
        }
        if (lit <= 0f) return;
        View tab = getChildAt(0);
        light.setAlpha(Math.round(255 * lit));
        light.setBounds(Math.round(edge(from, false)), tab.getTop(), Math.round(edge(to, true)), tab.getBottom());
        light.draw(canvas);
    }

    /** I nomi si disegnano chiari fuori dalla luce e scuri dentro: a metà strada restano interi da leggere. */
    @Override protected void dispatchDraw(Canvas canvas) {
        if (lit <= 0f) { super.dispatchDraw(canvas); return; }
        Rect glow = light.getBounds();
        shape.rewind();
        shape.addRoundRect(glow.left, glow.top, glow.right, glow.bottom, ui.dp(RADIUS), ui.dp(RADIUS), Path.Direction.CW);
        int saved = canvas.save();
        if (lit >= 1f) canvas.clipOutPath(shape);
        super.dispatchDraw(canvas);
        canvas.restoreToCount(saved);
        saved = canvas.save();
        canvas.clipPath(shape);
        dark.setAlpha(Math.round(255 * lit));
        canvas.saveLayer(glow.left, glow.top, glow.right, glow.bottom, dark);
        super.dispatchDraw(canvas);
        canvas.restoreToCount(saved);
    }
}