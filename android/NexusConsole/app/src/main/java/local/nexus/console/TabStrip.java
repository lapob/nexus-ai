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
import android.os.Build;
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
    private final Glide left, right, light0;

    TabStrip(NexusUi ui) {
        super(ui.context());
        this.ui = ui;
        motion = ui.motion();
        rest = ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, RADIUS, Color.argb(26, 132, 190, 192)), RADIUS, false);
        light = light(ui);
        left = new Glide(motion, false, .002f, value -> { from = value; invalidate(); });
        right = new Glide(motion, false, .002f, value -> { to = value; invalidate(); });
        light0 = new Glide(motion, true, .01f, value -> { lit = value; invalidate(); });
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
        float goal = index < 0 ? 0f : 1f;
        if (instant || !motion.enabled()) {
            if (index >= 0) put(index, index + 1f);
            light0.place(lit = goal);
            invalidate();
            return;
        }
        if (off && index >= 0) put(index, index + 1f);
        light0.to(goal, NexusMotion.ENTER);
        if (index < 0) return;
        postDelayed(() -> hush(getChildAt(index).getBackground()), HANDOVER_MS);
        // Il bordo davanti tira, quello dietro lo raggiunge: la luce si allunga e si raccoglie.
        boolean onward = index > from;
        left.to(index, onward ? TRAIL : LEAD);
        right.to(index + 1f, onward ? LEAD : TRAIL);
    }

    /** Il tocco ha già risposto: quando arriva la luce il suo cerchio non deve restarle sotto come un'ombra. */
    private static void hush(Drawable touch) { touch.setVisible(false, false); touch.setVisible(true, false); }

    private static final long HANDOVER_MS = 90L;
    private static final int LEAD = 480, TRAIL = 640;

    private void put(float start, float end) {
        left.place(from = start);
        right.place(to = end);
    }

    /** La pagina è a metà strada: la luce si allunga verso {@code index} e a gesto fatto lo raggiunge. */
    void lean(int index, float share) {
        if (open < 0 || index < 0 || index >= getChildCount()) return;
        float step = index - open, amount = Math.max(0f, Math.min(1f, share));
        float stretch = .16f * (float) Math.sin(Math.PI * amount) * step;
        from = open + step * amount - Math.max(0f, stretch) / 2f + Math.min(0f, stretch) / 2f;
        to = open + 1f + step * amount + Math.abs(stretch) / 2f;
        left.follow(from);
        right.follow(to);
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
        float edge = index == last || share < 0f ? here + share * tab.getWidth() : here + (there - here) * share, past = edge < 0f ? -edge : edge - getWidth();
        if (past <= 0f) return edge;
        // Oltre la fila avanza sempre meno: lo slancio si spegne da solo, senza un arresto.
        float soft = ui.dp(BEYOND) * (1f - (float) Math.exp(-past / ui.dp(BEYOND)));
        return edge < 0f ? -soft : getWidth() + soft;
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
        Rect glow = light.getBounds();
        if (Build.VERSION.SDK_INT >= 31 && canvas.isHardwareAccelerated() && (glow.left < 0 || glow.right > getWidth())) melt(canvas, glow); else light.draw(canvas);
    }

    /** Quanto la luce può sporgere oltre la fila per lo slancio, e quanto prima del bordo comincia a sciogliersi. */
    private static final int BEYOND = 12, MELT = 22;
    private Object haze;

    /** Lo slancio porta la luce oltre l'ultima scheda: lì perde fuoco e si scioglie, invece di finire su un taglio. */
    @androidx.annotation.RequiresApi(31)
    private void melt(Canvas canvas, Rect glow) {
        if (haze == null) haze = new Haze();
        Haze soft = (Haze) haze;
        int out = ui.dp(BEYOND) * 2, width = getWidth(), height = getHeight();
        boolean before = glow.left < 0;
        float beyond = Math.min(1f, (before ? -glow.left : glow.right - width) / (float) ui.dp(BEYOND));
        soft.blur(Math.round(beyond * 6f), getResources().getDisplayMetrics().density);
        for (android.graphics.RenderNode node : new android.graphics.RenderNode[] { soft.far, soft.near }) {
            node.setPosition(-out, -out, width + out, height + out);
            Canvas copy = node.beginRecording();
            copy.translate(out, out);
            light.draw(copy);
            if (node == soft.near) {
                float edge = before ? 0f : width, inside = edge + (before ? 1 : -1) * ui.dp(MELT) * beyond;
                soft.mask.setShader(new android.graphics.LinearGradient(inside, 0f, edge, 0f, Color.BLACK, Color.TRANSPARENT, android.graphics.Shader.TileMode.CLAMP));
                copy.drawRect(-out, -out, width + out, height + out, soft.mask);
            }
            node.endRecording();
        }
        canvas.drawRenderNode(soft.far);
        canvas.drawRenderNode(soft.near);
    }

    @androidx.annotation.RequiresApi(31)
    private static final class Haze {
        final android.graphics.RenderNode far = new android.graphics.RenderNode("alone"), near = new android.graphics.RenderNode("luce");
        final Paint mask = new Paint();
        private int step;

        Haze() {
            mask.setXfermode(new android.graphics.PorterDuffXfermode(PorterDuff.Mode.DST_IN));
            near.setUseCompositingLayer(true, null);
        }

        void blur(int next, float density) {
            if (next == step) return;
            step = next;
            far.setRenderEffect(next == 0 ? null : android.graphics.RenderEffect.createBlurEffect(next * density, next * density, android.graphics.Shader.TileMode.DECAL));
        }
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