package local.nexus.console;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BlendMode;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

import local.nexus.console.ui.GlassEdge;

/**
 * Il vetro ai bordi del telefono, attorno alla cornice: stessa sfocatura e stessa dissolvenza. Ogni punto è nitido o sfocato
 * in parti che insieme fanno uno: mai due copie sovrapposte. A pagina ferma, dove al bordo non c'è nulla, si spegne.
 */
final class WatchLens extends FrameLayout {
    /** Frazioni del raggio: dove il vetro comincia, dove è pieno e dove ciò che passa comincia a sciogliersi. */
    private static final float START = .7f, FULL = .92f, MELT = .84f;
    private static final int STEPS = 20, MASK = 96;
    private final Paint keep = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Rect all = new Rect();
    private final Bitmap clear = Bitmap.createBitmap(MASK, MASK, Bitmap.Config.ARGB_8888), glazed = Bitmap.createBitmap(MASK, MASK, Bitmap.Config.ARGB_8888);
    private final int[] clearAlpha = new int[MASK * MASK], glazedAlpha = new int[MASK * MASK];
    private int strength, rim;
    private Object glass;

    WatchLens(Context context) {
        super(context);
        setClipChildren(false);
        keep.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
    }

    /** Quanto la lente è presente, da 0 a 1: tutt'attorno mentre qualcosa passa, sopra e sotto dove un elenco scorre. */
    void set(float around, float list) {
        int next = steps(around), band = steps(list);
        if (next == strength && band == rim) return;
        strength = next;
        rim = band;
        shape();
        invalidate();
    }

    private static int steps(float value) { return Build.VERSION.SDK_INT < 31 ? 0 : Math.round(Math.max(0f, Math.min(1f, value)) * STEPS); }

    /** Le maschere si preparano piccole e una volta per passo: allargate dalla GPU restano morbide e costano nulla. */
    private void shape() {
        if (strength <= 0 && rim <= 0) return;
        float ring = strength / (float) STEPS, band = rim / (float) STEPS;
        int[] enter = GlassEdge.enter(), melt = GlassEdge.melt();
        for (int y = 0, at = 0; y < MASK; y++) for (int x = 0; x < MASK; x++, at++) {
            float dx = (x + .5f) / MASK * 2f - 1f, dy = (y + .5f) / MASK * 2f - 1f;
            float away = (float) Math.hypot(dx, dy), tall = (float) Math.hypot(dx * .6f, dy);
            int covered = Math.round(255 * Math.max(ring * GlassEdge.at(enter, (away - START) / (FULL - START)), band * GlassEdge.at(enter, (tall - START) / (FULL - START))));
            float gone = Math.max(ring * GlassEdge.at(melt, (away - MELT) / (1.02f - MELT)), band * GlassEdge.at(melt, (tall - MELT) / (1.02f - MELT)));
            clearAlpha[at] = 255 - covered << 24;
            glazedAlpha[at] = Math.round(covered * (1f - gone)) << 24;
        }
        clear.setPixels(clearAlpha, 0, MASK, 0, 0, MASK, MASK);
        glazed.setPixels(glazedAlpha, 0, MASK, 0, 0, MASK, MASK);
    }

    /** La copia sfocata non si accorge da sola di ciò che cambia dentro: si rifà insieme al contenuto. */
    @Override public void onDescendantInvalidated(@NonNull View child, @NonNull View target) {
        super.onDescendantInvalidated(child, target);
        if (strength > 0 || rim > 0) invalidate();
    }

    @Override protected void dispatchDraw(@NonNull Canvas canvas) {
        if (strength <= 0 && rim <= 0 || Build.VERSION.SDK_INT < 31 || !canvas.isHardwareAccelerated() || getWidth() == 0) { super.dispatchDraw(canvas); return; }
        bend(canvas);
    }

    @RequiresApi(31)
    private void bend(Canvas canvas) {
        int width = getWidth(), height = getHeight(), shrink = GlassEdge.SHRINK, small = (width + shrink - 1) / shrink, low = (height + shrink - 1) / shrink;
        if (glass == null) glass = new Glass(getResources().getDisplayMetrics().density);
        Glass nodes = (Glass) glass;
        all.set(0, 0, width, height);
        nodes.content.setPosition(0, 0, width, height);
        super.dispatchDraw(nodes.content.beginRecording(width, height));
        nodes.content.endRecording();
        nodes.blurred.setPosition(0, 0, small, low);
        Canvas copy = nodes.blurred.beginRecording(small, low);
        copy.scale(1f / shrink, 1f / shrink);
        copy.drawRenderNode(nodes.content);
        nodes.blurred.endRecording();
        nodes.edge.setPosition(0, 0, small, low);
        Canvas edge = nodes.edge.beginRecording(small, low);
        edge.drawRenderNode(nodes.blurred);
        edge.scale(1f / shrink, 1f / shrink);
        edge.drawBitmap(glazed, null, all, keep);
        nodes.edge.endRecording();
        nodes.middle.setPosition(0, 0, width, height);
        Canvas middle = nodes.middle.beginRecording(width, height);
        middle.drawRenderNode(nodes.content);
        middle.drawBitmap(clear, null, all, keep);
        nodes.middle.endRecording();
        // Le due parti si sommano in un livello loro: insieme danno la scena una volta sola.
        nodes.whole.setPosition(0, 0, width, height);
        Canvas sum = nodes.whole.beginRecording(width, height);
        int saved = sum.save();
        sum.scale(shrink, shrink);
        sum.drawRenderNode(nodes.edge);
        sum.restoreToCount(saved);
        sum.drawRenderNode(nodes.middle);
        nodes.whole.endRecording();
        canvas.drawRenderNode(nodes.whole);
    }

    @Override protected void onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >= 31 && glass != null) ((Glass) glass).release();
        glass = null;
        super.onDetachedFromWindow();
    }

    @RequiresApi(31)
    private static final class Glass {
        final RenderNode content = new RenderNode("scena"), blurred = new RenderNode("vetro"), edge = new RenderNode("bordo"), middle = new RenderNode("centro"), whole = new RenderNode("lente");

        Glass(float density) {
            content.setClipToBounds(false);
            blurred.setRenderEffect(GlassEdge.blur(GlassEdge.REST_DP, density));
            Paint add = new Paint();
            add.setBlendMode(BlendMode.PLUS);
            // Le maschere ritagliano solo il loro livello, non ciò che sta sotto.
            edge.setUseCompositingLayer(true, null);
            middle.setUseCompositingLayer(true, add);
            whole.setUseCompositingLayer(true, null);
        }

        void release() { for (RenderNode node : new RenderNode[] { content, blurred, edge, middle, whole }) node.discardDisplayList(); }
    }

    // #region Messa a fuoco

    private static final int FOCUS_STEPS = 8;
    private static final Object[] BLURS = new Object[FOCUS_STEPS + 1];

    /** Una vista che cede il posto va fuori fuoco: 0 nitida, 1 lontana. */
    static void focus(View view, float away) {
        if (Build.VERSION.SDK_INT < 31) return;
        int step = Math.round(Math.max(0f, Math.min(1f, away)) * FOCUS_STEPS);
        Object now = view.getTag(R.id.focus);
        if (now == null ? step == 0 : (int) now == step) return;
        view.setTag(R.id.focus, step);
        if (step > 0 && BLURS[step] == null) {
            float radius = step * view.getResources().getDisplayMetrics().density;
            BLURS[step] = RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.DECAL);
        }
        view.setRenderEffect((RenderEffect) BLURS[step]);
    }

    // #endregion
}