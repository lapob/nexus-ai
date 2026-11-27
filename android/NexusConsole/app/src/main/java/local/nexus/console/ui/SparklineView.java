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
    private static final int SAMPLE_CAPACITY = 20;
    private final float[] samples = new float[SAMPLE_CAPACITY];
    private int sampleCount;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path curve = new Path();
    private final Path area = new Path();
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint head = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix fadeMatrix = new Matrix();
    private float shaderStart = Float.NaN;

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
    }

    private float dp(float value) { return value * getResources().getDisplayMetrics().density; }

    /** Margine destro: raggio dell'alone più un respiro, così il punto finale è sempre intero. */
    private float headroom() { return dp(7); }

    public void add(int value) {
        float bounded = Math.max(0, Math.min(100, value));
        if (sampleCount < SAMPLE_CAPACITY) {
            samples[sampleCount++] = bounded;
        } else {
            System.arraycopy(samples, 1, samples, 0, SAMPLE_CAPACITY - 1);
            samples[SAMPLE_CAPACITY - 1] = bounded;
        }
        invalidate();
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
        return inset + span - samples[index] / 100f * span;
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (sampleCount < 2) return;
        float plot = getWidth() - headroom();
        float step = plot / (SAMPLE_CAPACITY - 1);
        // Il buffer si riempie da destra: il valore più recente è sempre sul bordo del grafico.
        float start = plot - (sampleCount - 1) * step;
        float inset = dp(6); // anche a 0% o 100% l'alone resta dentro la vista
        float span = getHeight() - inset * 2;
        curve.reset();
        float previousX = start, previousY = yOf(0, inset, span);
        curve.moveTo(previousX, previousY);
        for (int index = 1; index < sampleCount; index++) {
            float x = start + index * step, y = yOf(index, inset, span);
            float middle = (previousX + x) / 2f;
            curve.cubicTo(middle, previousY, middle, y, x, y);
            previousX = x; previousY = y;
        }
        area.set(curve);
        area.lineTo(previousX, getHeight());
        area.lineTo(start, getHeight());
        area.close();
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
        head.setAlpha(60);
        canvas.drawCircle(previousX, previousY, dp(5), head);
        head.setAlpha(255);
        canvas.drawCircle(previousX, previousY, dp(2.25f), head);
    }
}
