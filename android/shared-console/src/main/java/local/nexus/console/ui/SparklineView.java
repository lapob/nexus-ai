package local.nexus.console.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ComposeShader;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.Shader;
import android.animation.ValueAnimator;
import android.view.View;

/**
 * Storico dell'ultimo minuto: area sfumata sotto la curva e punto luminoso
 * sull'ultimo valore. Buffer fisso, nessuna allocazione a ogni campione o frame.
 *
 * La curva lascia a destra lo spazio dell'alone (prima veniva tagliato dal bordo
 * della vista) e l'area sfuma anche in orizzontale, così non resta uno stacco netto.
 * Linea e bagliore sono un unico tracciato morbido: niente giunture tra segmenti.
 */
public final class SparklineView extends View {
    // Un minuto vero: un valore al secondo (prima 20 valori, cioè circa 20 secondi).
    private static final int SAMPLE_CAPACITY = MetricHistory.CAPACITY;
    private final float[] samples = new float[SAMPLE_CAPACITY];
    private int sampleCount;
    // Scala automatica per valori senza un massimo naturale (traffico di rete): il picco del minuto sta in alto.
    private boolean autoScale;
    private float ceiling = 100f;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path curve = new Path();
    private final Path area = new Path();
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint head = new Paint(Paint.ANTI_ALIAS_FLAG);
    /** Il minuto ancora da misurare: una guida tenue, distinta dalla curva, così il riquadro è intero da subito. */
    private final Paint guide = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix fadeMatrix = new Matrix();
    private float shaderStart = Float.NaN;
    private float progress = 1f;
    private final ValueAnimator slide = ValueAnimator.ofFloat(0f, 1f);

    public SparklineView(Context context) {
        super(context);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        line.setColor(NexusUi.ACCENT); line.setStrokeWidth(dp(1.25f)); line.setStyle(Paint.Style.STROKE);
        glow.setColor(Color.argb(34, 101, 220, 216)); glow.setStrokeWidth(dp(5)); glow.setStyle(Paint.Style.STROKE);
        for (Paint paint : new Paint[] { line, glow }) {
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }
        head.setColor(NexusUi.ACCENT);
        guide.setColor(Color.argb(38, 150, 200, 200)); guide.setStrokeWidth(dp(1)); guide.setStrokeCap(Paint.Cap.ROUND);
        slide.setDuration(760);
        slide.setInterpolator(new android.view.animation.PathInterpolator(.2f, 0f, 0f, 1f));
        slide.addUpdateListener(animation -> { progress = (float) animation.getAnimatedValue(); invalidate(); });
    }

    @Override protected void onDetachedFromWindow() {
        slide.cancel();
        progress = 1f;
        super.onDetachedFromWindow();
    }

    private float dp(float value) { return value * getResources().getDisplayMetrics().density; }

    /** Margine destro: raggio dell'alone più un respiro, così il punto finale è sempre intero. */
    private float headroom() { return dp(7); }

    /** A riposo il punto nuovo entra senza scorrere: un fotogramma invece di quarantacinque. */
    private boolean still;

    public void setStill(boolean value) { still = value; }

    public void setAutoScale(boolean enabled) { autoScale = enabled; invalidate(); }

    /** Riparte dallo storico già raccolto, senza animazione: la ricostruzione della vista non si vede. */
    public void seed(float[] values) {
        slide.cancel();
        progress = 1f;
        int from = Math.max(0, values.length - SAMPLE_CAPACITY);
        sampleCount = values.length - from;
        for (int index = 0; index < sampleCount; index++) samples[index] = bound(values[from + index]);
        invalidate();
    }

    private float bound(float value) { return autoScale ? Math.max(0, value) : Math.max(0, Math.min(100, value)); }

    public void add(int value) {
        float bounded = bound(value);
        boolean animate = !still && sampleCount >= 1 && isAttachedToWindow() && ValueAnimator.areAnimatorsEnabled() && isShown();
        slide.cancel();
        if (sampleCount < SAMPLE_CAPACITY) {
            samples[sampleCount++] = bounded;
        } else {
            System.arraycopy(samples, 1, samples, 0, SAMPLE_CAPACITY - 1);
            samples[SAMPLE_CAPACITY - 1] = bounded;
        }
        // Scorrimento continuo: la curva entra da destra di un passo e il punto sale o scende fino al nuovo
        // valore, invece di saltare a ogni campione. Con movimento ridotto il grafico si aggiorna e basta.
        progress = animate ? 0f : 1f;
        if (animate) slide.start(); else invalidate();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        // Area sotto la curva che sfuma nel vetro, verso il basso e verso i due bordi.
        float plot = Math.max(1, width - headroom());
        Shader vertical = new LinearGradient(0, 0, 0, height,
            Color.argb(46, 75, 231, 233), Color.TRANSPARENT, Shader.TileMode.CLAMP);
        Shader horizontal = new LinearGradient(0, 0, plot, 0,
            new int[] { Color.TRANSPARENT, Color.BLACK, Color.BLACK, Color.TRANSPARENT },
            new float[] { 0f, 0.12f, 0.82f, 1f }, Shader.TileMode.CLAMP);
        fill.setShader(new ComposeShader(vertical, horizontal, PorterDuff.Mode.DST_IN));
        shaderStart = Float.NaN;
    }

    private float yOf(int index, float inset, float span) {
        return inset + span - samples[index] / ceiling * span;
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (sampleCount < 2) return;
        if (autoScale) {
            float peak = 0f;
            for (int index = 0; index < sampleCount; index++) peak = Math.max(peak, samples[index]);
            ceiling = Math.max(1f, peak * 1.15f);
        } else ceiling = 100f;
        float plot = getWidth() - headroom();
        float step = plot / (SAMPLE_CAPACITY - 1);
        // Il buffer si riempie da destra: il valore più recente è sempre sul bordo del grafico.
        // Durante lo scorrimento tutta la curva è spostata a destra di (1 - progress) passi.
        float start = plot - (sampleCount - 1) * step + (1f - progress) * step;
        float inset = dp(6); // anche a 0% o 100% l'alone resta dentro la vista
        float span = getHeight() - inset * 2;
        if (start > dp(4)) canvas.drawLine(0, yOf(0, inset, span), start - dp(4), yOf(0, inset, span), guide);
        curve.reset();
        float previousX = start, previousY = yOf(0, inset, span);
        float beforeLastY = previousY;
        curve.moveTo(previousX, previousY);
        for (int index = 1; index < sampleCount; index++) {
            float x = start + index * step, y = yOf(index, inset, span);
            float middle = (previousX + x) / 2f;
            curve.cubicTo(middle, previousY, middle, y, x, y);
            beforeLastY = previousY;
            previousX = x; previousY = y;
        }
        area.set(curve);
        area.lineTo(previousX, getHeight());
        area.lineTo(start, getHeight());
        area.close();
        // Punto luminoso fermo sul bordo: segue l'ultimo tratto della curva mentre entra.
        float headX = Math.min(previousX, plot);
        float headY = progress >= 1f ? previousY : beforeLastY + (previousY - beforeLastY) * easeAlong(progress);
        canvas.save();
        canvas.clipRect(0, 0, plot, getHeight());
        // La sfumatura orizzontale segue la curva reale, anche mentre il buffer si riempie.
        Shader shader = fill.getShader();
        if (shader != null && start != shaderStart) {
            shaderStart = start;
            fadeMatrix.setScale((plot - start) / Math.max(1f, plot), 1f);
            fadeMatrix.postTranslate(start, 0);
            shader.setLocalMatrix(fadeMatrix);
        }
        canvas.drawPath(area, fill);
        canvas.drawPath(curve, glow);
        canvas.drawPath(curve, line);
        canvas.restore();
        head.setAlpha(60);
        canvas.drawCircle(headX, headY, dp(5), head);
        head.setAlpha(255);
        canvas.drawCircle(headX, headY, dp(2.25f), head);
    }

    /**
     * Altezza lungo l'ultimo tratto (cubica con controlli al punto medio) nel punto in cui attraversa il
     * bordo: x avanza come t³ + 1,5·t·(1 − t), y come 3t² − 2t³. Pochi passi di bisezione bastano.
     */
    private static float easeAlong(float fraction) {
        float low = 0f, high = 1f, t = fraction;
        for (int step = 0; step < 12; step++) {
            t = (low + high) / 2f;
            float x = t * t * t + 1.5f * t * (1f - t);
            if (x < fraction) low = t; else high = t;
        }
        return t * t * (3f - 2f * t);
    }
}
