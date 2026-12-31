package local.nexus.console;

import local.nexus.console.ui.Glide;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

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
 * parte da dov'è quando si tocca una scheda. Ha sempre la misura di una scheda. Nomi e simboli cambiano colore esattamente sul suo bordo.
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
    /** Dove sta la luce, in schede: 1 è la seconda. */
    private float at;
    /** Quanto la luce è accesa: nessuna scheda è aperta quando si guarda il centro notifiche. */
    private float lit;
    private int open = -1;
    private final Glide sliding, glowing;

    TabStrip(NexusUi ui) {
        super(ui.context());
        this.ui = ui;
        motion = ui.motion();
        rest = ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, RADIUS, Color.argb(26, 132, 190, 192)), RADIUS, false);
        light = light(ui);
        sliding = new Glide(motion, true, .002f, value -> { at = value; invalidate(); });
        glowing = new Glide(motion, true, .01f, value -> { lit = value; invalidate(); });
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

    /** Scheda aperta, o -1. Alla prima volta la luce c'è già; poi ci scivola insieme alla pagina. */
    void open(int index, boolean instant) {
        boolean off = lit == 0f;
        open = index;
        float goal = index < 0 ? 0f : 1f;
        if (instant || !motion.enabled()) {
            if (index >= 0) sliding.place(at = index);
            glowing.place(lit = goal);
            invalidate();
            return;
        }
        if (off && index >= 0) sliding.place(at = index);
        glowing.to(goal, NexusMotion.ENTER);
        if (index < 0) return;
        postDelayed(() -> hush(getChildAt(index).getBackground()), HANDOVER_MS);
        sliding.to(index, NexusMotion.SECTION_SWAP);
    }

    /** Il tocco ha già risposto: quando arriva la luce il suo cerchio non deve restarle sotto come un'ombra. */
    private static void hush(Drawable touch) { touch.setVisible(false, false); touch.setVisible(true, false); }

    private static final long HANDOVER_MS = 90L;

    /** La pagina è a metà strada: la luce è a metà strada verso {@code index} e a gesto fatto lo raggiunge. */
    void lean(int index, float share) {
        if (open < 0 || index < 0 || index >= getChildCount()) return;
        sliding.follow(at = open + (index - open) * Math.max(0f, Math.min(1f, share)));
        invalidate();
    }

    /** Gesto annullato: la luce torna sulla scheda aperta. */
    void settle() { open(open, false); }

    /** Il posto in pixel: le schede sono larghe uguali, quindi la luce lo è sempre. */
    private int edge() {
        int index = Math.max(0, Math.min(getChildCount() - 1, (int) at));
        View tab = getChildAt(index), after = getChildAt(Math.min(getChildCount() - 1, index + 1));
        return Math.round(tab.getLeft() + (after.getLeft() - tab.getLeft()) * (at - index));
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
        int start = edge();
        light.setBounds(start, tab.getTop(), start + tab.getWidth(), tab.getBottom());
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