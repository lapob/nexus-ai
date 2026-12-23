package local.nexus.console;

import local.nexus.console.ui.Motion;
import local.nexus.console.ui.PageScrollView;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;

/**
 * Vetro ai bordi della pagina: sfocatura sotto le barre fisse e la stessa dissolvenza su ogni lato, come quella del
 * dock di alimentazione. L'unica sorgente è il contenuto che scorre.
 *
 * Ogni banda è un solo passaggio fuori schermo: fondale, contenuto e maschera
 * di sfumatura vengono registrati nel RenderNode che porta già la sfocatura,
 * senza saveLayer aggiuntivi. Misurato su Galaxy S25 a 120 Hz: con saveLayer
 * e maschera separati lo scorrimento di Panoramica perdeva il 4-6% dei frame.
 */
final class ControlBackdropView extends View {
    private final PageScrollView source;
    private final Drawable base;
    private final Motion motion;
    private final float fade;
    private final float bottomFade;
    private int topBand;
    private int bottomBand;
    private HardwareBackdrop hardware;

    ControlBackdropView(Context context, PageScrollView source, Drawable base, Motion motion) {
        super(context);
        this.motion = motion;
        this.source = source;
        this.base = base;
        fade = 40f * getResources().getDisplayMetrics().density;
        bottomFade = 32f * getResources().getDisplayMetrics().density;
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

    void setBands(int top, int bottom) {
        if (topBand == top && bottomBand == bottom) return;
        topBand = top;
        bottomBand = bottom;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        if (getWidth() == 0 || getHeight() == 0) return;
        drawGlass(canvas);
        drawVeils(canvas);
    }

    private void drawGlass(Canvas canvas) {
        if (Build.VERSION.SDK_INT < 31 || motion.minimal() || !canvas.isHardwareAccelerated()
                || getWidth() == 0 || getHeight() == 0 || (topBand == 0 && bottomBand == 0)) return;
        if (hardware == null) hardware = new HardwareBackdrop(base, fade, bottomFade);
        float density = getResources().getDisplayMetrics().density;
        int width = getWidth(), height = getHeight();
        if (topBand > 0) {
            // La sfocatura allarga anche la maschera: questa finisce prima, così il vetro svanisce dentro la banda e non sul taglio.
            float blurDp = 2.5f + 3f * depth;
            int spread = Math.round(4f * blurDp * density);
            int bandBottom = Math.min(topBand + Math.round((TAIL_DP * density + spread) * depth), height);
            hardware.top.capture(source, width, height, 0, Math.min(height, bandBottom + margin(density)), 0, bandBottom - spread, true, density, blurDp);
            drawBand(canvas, 0, bandBottom, hardware.top);
        }
        if (bottomBand > 0) {
            int bandTop = Math.max(0, height - bottomBand);
            hardware.bottom.capture(source, width, height, Math.max(0, bandTop - margin(density)), height, bandTop, height, false, density, 4f);
            drawBand(canvas, bandTop, height, hardware.bottom);
        }
    }

    private static int margin(float density) { return (int) Math.ceil(16f * density); }

    @androidx.annotation.RequiresApi(31)
    private void drawBand(Canvas canvas, float top, float bottom, HardwareBackdrop.Band band) {
        int clip = canvas.save();
        canvas.clipRect(0, top, getWidth(), bottom);
        band.draw(canvas);
        canvas.restoreToCount(clip);
    }

    @Override protected void onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >= 31 && hardware != null) hardware.release();
        hardware = null;
        super.onDetachedFromWindow();
    }

    @androidx.annotation.RequiresApi(31)
    private static final class HardwareBackdrop {
        final Band top;
        final Band bottom;

        HardwareBackdrop(Drawable base, float fade, float bottomFade) {
            top = new Band(base, fade);
            bottom = new Band(base, bottomFade);
        }

        void release() { top.node.discardDisplayList(); bottom.node.discardDisplayList(); }

        static final class Band {
            final android.graphics.RenderNode node = new android.graphics.RenderNode("Control bar backdrop");
            private final Drawable base;
            private final float fadeLength;
            private final Paint mask = new Paint();
            private float radius = -1f;
            private int origin;
            private float maskStart = Float.NaN, maskEnd;

            Band(Drawable base, float fadeLength) {
                this.base = base;
                this.fadeLength = fadeLength;
                mask.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
            }

            /**
             * Registra la fascia [start, end) del contenuto a un quarto di risoluzione.
             * La banda visibile è [bandTop, bandBottom): fuori da lì la maschera azzera
             * il contenuto, così la sfocatura non riporta dentro ciò che sta oltre.
             */
            void capture(PageScrollView source, int width, int height, int start, int end, int bandTop, int bandBottom, boolean upper, float density, float blurDp) {
                origin = start;
                int sampledWidth = Math.max(1, (width + 3) / 4);
                int sampledHeight = Math.max(1, (end - start + 3) / 4);
                // Fascia a righe intere: l'ultima, coperta a metà, sfuggiva alla maschera e la sfocatura la ripeteva in una riga chiara.
                end = start + sampledHeight * 4;
                node.setPosition(0, 0, sampledWidth, sampledHeight);
                // Raggio a passi di mezzo dp: l'effetto si ricrea solo quando cambia davvero.
                float stepped = Math.round(blurDp * 2f) / 2f;
                if (stepped != radius) {
                    radius = stepped;
                    node.setRenderEffect(android.graphics.RenderEffect.createBlurEffect(stepped * density, stepped * density, Shader.TileMode.CLAMP));
                }
                float from = upper ? Math.max(bandTop, bandBottom - fadeLength) : bandTop;
                float to = upper ? bandBottom : Math.min(bandBottom, bandTop + fadeLength);
                if (from != maskStart || to != maskEnd) {
                    maskStart = from; maskEnd = to;
                    int[] alpha = upper ? new int[]{255, 215, 128, 40, 0} : new int[]{0, 40, 128, 215, 255};
                    int[] colors = new int[alpha.length];
                    for (int i = 0; i < alpha.length; i++) colors[i] = Color.argb(alpha[i], 0, 0, 0);
                    mask.setShader(new LinearGradient(0, from, 0, Math.max(from + 1f, to), colors, null, Shader.TileMode.CLAMP));
                }
                Canvas recording = node.beginRecording(sampledWidth, sampledHeight);
                try {
                    recording.scale(.25f, .25f);
                    recording.translate(0, -origin);
                    // Solo la fascia sotto la barra: senza ritaglio la GPU ridisegnava
                    // a ogni frame di scorrimento l'intera pagina.
                    recording.clipRect(0, start, width, end);
                    // Il fondale cosmico copre il contenuto nitido sotto la barra:
                    // dietro il titolo resta solo vetro, mai testo leggibile sovrapposto.
                    if (base != null) {
                        base.setBounds(0, 0, width, height);
                        base.draw(recording);
                    }
                    source.drawPage(recording);
                    recording.drawRect(0, start, width, end, mask);
                } finally { node.endRecording(); }
            }

            void draw(Canvas canvas) {
                int saved = canvas.save();
                canvas.translate(0, origin);
                canvas.scale(4f, 4f);
                canvas.drawRenderNode(node);
                canvas.restoreToCount(saved);
            }
        }
    }
}
