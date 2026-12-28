package local.nexus.console;

import android.content.Context;
import android.graphics.BlendMode;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

import local.nexus.console.ui.MeltingEdge;

/**
 * Il bordo del vetro: verso la cornice, su tutti i lati, ciò che passa perde fuoco e si scioglie. A pagina ferma, dove
 * al bordo non c'è nulla, la lente si spegne e la scena si disegna come sempre.
 */
final class WatchLens extends FrameLayout {
    /** Passi della presenza e grandezza della copia sfocata: a un terzo del lato costa un nono e non si vede. */
    private static final int STEPS = 40, SHRINK = 3;
    private int strength, rim;
    private Object glass;

    WatchLens(Context context) {
        super(context);
        setClipChildren(false);
    }

    /** Quanto la lente è presente, da 0 a 1: tutt'attorno mentre qualcosa passa, sopra e sotto dove un elenco scorre. */
    void set(float around, float list) {
        int next = steps(around), band = steps(list);
        if (next == strength && band == rim) return;
        strength = next;
        rim = band;
        invalidate();
    }

    private static int steps(float value) { return Build.VERSION.SDK_INT < 33 ? 0 : Math.round(Math.max(0f, Math.min(1f, value)) * STEPS); }

    /** La copia sfocata non si accorge da sola di ciò che cambia dentro: si rifà insieme al contenuto. */
    @Override public void onDescendantInvalidated(@NonNull View child, @NonNull View target) {
        super.onDescendantInvalidated(child, target);
        if (strength > 0 || rim > 0) invalidate();
    }

    @Override protected void dispatchDraw(@NonNull Canvas canvas) {
        if (strength <= 0 && rim <= 0 || Build.VERSION.SDK_INT < 33 || !canvas.isHardwareAccelerated() || getWidth() == 0) { super.dispatchDraw(canvas); return; }
        bend(canvas);
    }

    @RequiresApi(33)
    private void bend(Canvas canvas) {
        int width = getWidth(), height = getHeight(), small = (width + SHRINK - 1) / SHRINK, low = (height + SHRINK - 1) / SHRINK;
        if (glass == null) glass = new Glass();
        Glass nodes = (Glass) glass;
        nodes.focus(strength, rim, width, height, getResources().getDisplayMetrics().density);
        nodes.content.setPosition(0, 0, width, height);
        super.dispatchDraw(nodes.content.beginRecording(width, height));
        nodes.content.endRecording();
        nodes.veil.setPosition(0, 0, small, low);
        Canvas copy = nodes.veil.beginRecording(small, low);
        copy.scale(1f / SHRINK, 1f / SHRINK);
        copy.drawRenderNode(nodes.content);
        nodes.veil.endRecording();
        nodes.sharp.setPosition(0, 0, width, height);
        nodes.sharp.beginRecording(width, height).drawRenderNode(nodes.content);
        nodes.sharp.endRecording();
        // Le due parti si sommano in un livello loro: insieme danno sempre la scena intera, senza un anello più scuro.
        nodes.whole.setPosition(0, 0, width, height);
        Canvas sum = nodes.whole.beginRecording(width, height);
        int saved = sum.save();
        sum.scale(SHRINK, SHRINK);
        sum.drawRenderNode(nodes.veil);
        sum.restoreToCount(saved);
        sum.drawRenderNode(nodes.sharp);
        nodes.whole.endRecording();
        canvas.drawRenderNode(nodes.whole);
    }

    @Override protected void onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >= 33 && glass != null) ((Glass) glass).release();
        glass = null;
        super.onDetachedFromWindow();
    }

    @RequiresApi(33)
    private static final class Glass {
        final RenderNode content = new RenderNode("scena"), sharp = new RenderNode("centro"), veil = new RenderNode("bordo"), whole = new RenderNode("lente");
        private int shown = -1, wide;

        Glass() {
            content.setClipToBounds(false);
            Paint add = new Paint();
            add.setBlendMode(BlendMode.PLUS);
            sharp.setUseCompositingLayer(true, add);
            whole.setUseCompositingLayer(true, null);
        }

        void focus(int strength, int rim, int width, int height, float density) {
            int now = strength * (STEPS + 1) + rim;
            if (now == shown && width == wide) return;
            shown = now;
            wide = width;
            float around = strength / (float) STEPS, list = rim / (float) STEPS;
            sharp.setRenderEffect(MeltingEdge.sharp(MeltingEdge.ROUND, width, height, around, list));
            veil.setRenderEffect(MeltingEdge.soft(MeltingEdge.ROUND, width / (float) SHRINK, height / (float) SHRINK, around, list, MeltingEdge.REACH_DP * density / SHRINK, .55f));
        }

        void release() { content.discardDisplayList(); sharp.discardDisplayList(); veil.discardDisplayList(); whole.discardDisplayList(); }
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