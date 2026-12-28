package local.nexus.console;

import android.content.Context;
import android.graphics.Bitmap;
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

/**
 * Il bordo del vetro: verso la cornice, su tutti i lati, ciò che passa perde fuoco e si scioglie. A pagina ferma, dove al
 * bordo non c'è nulla, la lente si spegne e la scena si disegna come sempre.
 */
final class WatchLens extends FrameLayout {
    /** Frazioni del raggio: dove comincia a perdere fuoco e dove è tutto sfocato. */
    private static final float START = .66f, FULL = .95f;
    private static final int STEPS = 20, SHRINK = 3;
    private static final int MASK = 96;
    private final Paint keep = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Rect all = new Rect();
    private final Bitmap sharp = Bitmap.createBitmap(MASK, MASK, Bitmap.Config.ARGB_8888), deep = Bitmap.createBitmap(MASK, MASK, Bitmap.Config.ARGB_8888), edge = Bitmap.createBitmap(MASK, MASK, Bitmap.Config.ARGB_8888);
    private final int[] sharpAlpha = new int[MASK * MASK], deepAlpha = new int[MASK * MASK], edgeAlpha = new int[MASK * MASK];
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
        for (int y = 0, at = 0; y < MASK; y++) for (int x = 0; x < MASK; x++, at++) {
            float dx = (x + .5f) / MASK * 2f - 1f, dy = (y + .5f) / MASK * 2f - 1f;
            float away = (float) Math.hypot(dx, dy), tall = (float) Math.hypot(dx * .6f, dy);
            // Tre piani che si passano la mano: nitido, appena fuori fuoco, sfocato a fondo. La somma è sempre piena: niente ombre.
            float first = Math.max(ring * smooth(START, START + .16f, away), band * smooth(.66f, .8f, tall));
            float second = Math.max(ring * smooth(START + .1f, FULL, away), band * smooth(.76f, .92f, tall));
            sharpAlpha[at] = Math.round(255 * (1f - first)) << 24;
            // Sotto il centro nitido la copia sfocata non serve: raddoppierebbe la luce delle superfici trasparenti.
            edgeAlpha[at] = Math.round(255 * Math.max(0f, first - second)) << 24;
            deepAlpha[at] = Math.round(255 * second) << 24;
        }
        sharp.setPixels(sharpAlpha, 0, MASK, 0, 0, MASK, MASK);
        edge.setPixels(edgeAlpha, 0, MASK, 0, 0, MASK, MASK);
        deep.setPixels(deepAlpha, 0, MASK, 0, 0, MASK, MASK);
    }

    private static float smooth(float from, float to, float value) {
        float at = Math.max(0f, Math.min(1f, (value - from) / (to - from)));
        return at * at * (3f - 2f * at);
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
        int width = getWidth(), height = getHeight();
        if (glass == null) glass = new Glass(getResources().getDisplayMetrics().density);
        Glass nodes = (Glass) glass;
        all.set(0, 0, width, height);
        nodes.content.setPosition(0, 0, width, height);
        super.dispatchDraw(nodes.content.beginRecording(width, height));
        nodes.content.endRecording();
        // Dal fondo alla superficie: la copia appena sfocata, quella profonda verso la cornice, il centro nitido.
        blurred(canvas, nodes.content, nodes.soft, null, width, height);
        blurred(canvas, nodes.content, nodes.deep, deep, width, height);
        nodes.sharp.setPosition(0, 0, width, height);
        Canvas middle = nodes.sharp.beginRecording(width, height);
        middle.drawRenderNode(nodes.content);
        middle.drawBitmap(sharp, null, all, keep);
        nodes.sharp.endRecording();
        canvas.drawRenderNode(nodes.sharp);
    }

    @RequiresApi(31)
    private void blurred(Canvas canvas, RenderNode content, RenderNode node, Bitmap mask, int width, int height) {
        int small = (width + SHRINK - 1) / SHRINK, low = (height + SHRINK - 1) / SHRINK;
        node.setPosition(0, 0, small, low);
        Canvas copy = node.beginRecording(small, low);
        copy.scale(1f / SHRINK, 1f / SHRINK);
        copy.drawRenderNode(content);
        copy.drawBitmap(mask == null ? edge : mask, null, all, keep);
        node.endRecording();
        int saved = canvas.save();
        canvas.scale(SHRINK, SHRINK);
        canvas.drawRenderNode(node);
        canvas.restoreToCount(saved);
    }

    @Override protected void onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >= 31 && glass != null) ((Glass) glass).release();
        glass = null;
        super.onDetachedFromWindow();
    }

    @RequiresApi(31)
    private static final class Glass {
        final RenderNode content = new RenderNode("scena"), sharp = new RenderNode("centro"), soft = new RenderNode("bordo"), deep = new RenderNode("cornice");

        Glass(float density) {
            content.setClipToBounds(false);
            // Le maschere ritagliano solo il loro livello, non ciò che sta sotto.
            sharp.setUseCompositingLayer(true, null);
            soft.setRenderEffect(blur(4f * density / SHRINK));
            deep.setRenderEffect(blur(13f * density / SHRINK));
        }

        private static RenderEffect blur(float radius) { return RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP); }

        void release() { content.discardDisplayList(); sharp.discardDisplayList(); deep.discardDisplayList(); soft.discardDisplayList(); }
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