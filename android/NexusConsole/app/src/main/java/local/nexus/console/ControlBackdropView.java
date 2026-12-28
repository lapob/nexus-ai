package local.nexus.console;

import local.nexus.console.ui.MeltingEdge;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.PageScrollView;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;

/**
 * Vetro ai bordi della pagina: sfocatura sotto le barre fisse e la stessa dissolvenza su ogni lato, come quella del
 * dock di alimentazione. L'unica sorgente è il contenuto che scorre.
 *
 * La fascia è un solo passaggio fuori schermo: fondale e contenuto nel RenderNode che porta già la sfocatura, senza
 * saveLayer aggiuntivi. Misurato su Galaxy S25 a 120 Hz: con saveLayer lo scorrimento perdeva il 4-6% dei frame.
 */
final class ControlBackdropView extends View {
    private final PageScrollView source;
    private final Drawable base;
    private final Motion motion;
    private int topBand, floor;
    private Glass upper, lower;

    ControlBackdropView(Context context, PageScrollView source, Drawable base, Motion motion) {
        super(context);
        this.motion = motion;
        this.source = source;
        this.base = base;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(false);
        setFocusable(false);
    }

    /** 0 = nulla sotto la barra (vetro leggero), 1 = contenuto pieno che scorre (sfocatura profonda). */
    private float depth;

    void setDepth(float value) {
        float clamped = Math.max(0f, Math.min(1f, value));
        if (Math.abs(clamped - depth) < .04f && clamped != 0f && clamped != 1f) return;
        depth = clamped;
    }

    private int sideVeil, bottomVeil;
    private final Paint topPaint = new Paint(), bottomPaint = new Paint(), leftPaint = new Paint(), rightPaint = new Paint();
    private long veilShape = -1L;

    /** Margini laterali e, dove il dock non c'è (telefono in orizzontale), il bordo inferiore. */
    void setVeils(int side, int bottom) {
        if (sideVeil == side && bottomVeil == bottom) return;
        sideVeil = side;
        bottomVeil = bottom;
        invalidate();
    }

    /** Le tappe della dissolvenza del dock: da nulla al fondo pieno, senza gradini. */
    static int[] veil(int solid) {
        return new int[]{Color.TRANSPARENT, veilTone(70 * solid / 255), veilTone(165 * solid / 255), veilTone(232 * solid / 255), veilTone(solid)};
    }

    private static int veilTone(int alpha) { return Color.argb(alpha, 2, 6, 7); }

    /** Quanto la coda superiore scende sul contenuto, e la sua lunghezza fino al fondo pieno. */
    private static final int TAIL_DP = 16, VEIL_DP = 68;

    private void drawVeils(Canvas canvas) {
        int width = getWidth(), height = getHeight();
        float density = getResources().getDisplayMetrics().density;
        float end = topBand + TAIL_DP * density;
        long shape = (((width * 31L + height) * 31L + topBand) * 31L + sideVeil) * 31L + bottomVeil;
        if (shape != veilShape) {
            veilShape = shape;
            topPaint.setShader(new LinearGradient(0, end, 0, end - VEIL_DP * density, veil(255), null, Shader.TileMode.CLAMP));
            bottomPaint.setShader(new LinearGradient(0, height - bottomVeil, 0, height, veil(255), null, Shader.TileMode.CLAMP));
            leftPaint.setShader(new LinearGradient(sideVeil, 0, 0, 0, veil(200), null, Shader.TileMode.CLAMP));
            rightPaint.setShader(new LinearGradient(width - sideVeil, 0, width, 0, veil(200), null, Shader.TileMode.CLAMP));
        }
        if (sideVeil > 0) {
            canvas.drawRect(0, 0, sideVeil, height, leftPaint);
            canvas.drawRect(width - sideVeil, 0, width, height, rightPaint);
        }
        if (bottomVeil > 0) canvas.drawRect(0, height - bottomVeil, width, height, bottomPaint);
        if (topBand == 0) return;
        // In cima non c'è nulla sotto: il velo resta leggero e lascia vedere il cielo, poi si fa pieno scorrendo.
        topPaint.setAlpha(Math.round(255 * (.3f + .7f * depth)));
        canvas.drawRect(0, 0, width, end, topPaint);
    }

    /** Altezza del dock: anche lì la pagina si scioglie prima di sparire. */
    void setFloor(int height) {
        if (floor == height) return;
        floor = height;
        invalidate();
    }

    void setBand(int top) {
        if (topBand == top) return;
        topBand = top;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        if (getWidth() == 0 || getHeight() == 0) return;
        drawGlass(canvas);
        drawVeils(canvas);
    }

    private void drawGlass(Canvas canvas) {
        if (Build.VERSION.SDK_INT < 33 || motion.minimal() || !canvas.isHardwareAccelerated() || topBand == 0) return;
        float density = getResources().getDisplayMetrics().density;
        if (upper == null) { upper = new Glass(true); lower = new Glass(false); }
        upper.draw(canvas, 0, Math.min(getHeight(), topBand + Math.round(MELT_DP * density * depth)), density);
        if (floor > 0) lower.draw(canvas, Math.max(0, getHeight() - floor - Math.round(MELT_DP * density)), getHeight(), density);
    }

    @Override protected void onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >= 33 && upper != null) { upper.node.discardDisplayList(); lower.node.discardDisplayList(); }
        upper = lower = null;
        super.onDetachedFromWindow();
    }

    /** Quanto prima della barra la pagina comincia a perdere fuoco, e in quanto spazio lo perde del tutto. */
    private static final int MELT_DP = 48, SOFTEN_DP = 62;
    private static final int SHRINK = 4, STEPS = 32;

    @androidx.annotation.RequiresApi(33)
    private final class Glass {
        final RenderNode node = new RenderNode("Control bar backdrop");
        private final boolean top;
        private int step = -1, wide, high;

        Glass(boolean top) { this.top = top; }

        /** La fascia tra {@code from} e {@code to} si registra a un quarto di lato, fondale compreso, nel nodo che porta già la sfocatura. */
        void draw(Canvas canvas, int from, int to, float density) {
            int width = getWidth(), height = to - from;
            int small = Math.max(1, (width + SHRINK - 1) / SHRINK), low = Math.max(1, (height + SHRINK - 1) / SHRINK);
            // L'effetto si ricrea solo quando cambia davvero.
            int now = Math.round((top ? .4f + .6f * depth : 1f) * STEPS);
            if (now != step || small != wide || low != high) {
                step = now;
                wide = small;
                high = low;
                node.setPosition(0, 0, small, low);
                node.setRenderEffect(MeltingEdge.soft(MeltingEdge.BAR, small, low, now / (float) STEPS, (top ? SOFTEN_DP : -SOFTEN_DP) * density / SHRINK, MeltingEdge.REACH_DP * density / SHRINK, 0f));
            }
            Canvas recording = node.beginRecording(small, low);
            try {
                recording.scale(1f / SHRINK, 1f / SHRINK);
                recording.translate(0, -from);
                // Solo la fascia sotto la barra: senza ritaglio la GPU ridisegnava
                // a ogni frame di scorrimento l'intera pagina.
                recording.clipRect(0, from, width, from + low * SHRINK);
                // Il fondale cosmico copre il contenuto nitido sotto la barra:
                // dietro il titolo resta solo vetro, mai testo leggibile sovrapposto.
                if (base != null) {
                    base.setBounds(0, 0, width, getHeight());
                    base.draw(recording);
                }
                source.drawPage(recording);
            } finally { node.endRecording(); }
            int saved = canvas.save();
            canvas.translate(0, from);
            canvas.scale(SHRINK, SHRINK);
            canvas.drawRenderNode(node);
            canvas.restoreToCount(saved);
        }
    }
}
