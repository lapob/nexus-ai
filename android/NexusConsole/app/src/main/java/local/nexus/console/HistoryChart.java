package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.view.View;

import org.json.JSONArray;
import org.json.JSONObject;

/** Grafico minimo a due serie: prima in ciano, seconda in ghiaccio. Curve morbide, area sfumata e punto sull'ultimo valore; nessuna griglia. */
final class HistoryChart extends View {
    private final float[] ram;
    private final float[] vram;
    static final int SECOND = Color.rgb(214, 232, 232);
    private float min;
    private float max;
    private final float density;
    private final Paint area = new Paint(Paint.ANTI_ALIAS_FLAG), head = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path below = new Path();
    private final Paint ramPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint vramPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();

    HistoryChart(Context context, JSONArray history, int stroke, String firstKey, String secondKey, float min, float max) {
        super(context);
        density = context.getResources().getDisplayMetrics().density;
        this.min = min;
        this.max = max;
        int count = history.length();
        ram = new float[count];
        vram = new float[count];
        for (int index = 0; index < count; index++) {
            JSONObject point = history.optJSONObject(index);
            ram[index] = point == null || point.isNull(firstKey) ? -1 : (float) point.optDouble(firstKey, -1);
            vram[index] = point == null || point.isNull(secondKey) ? -1 : (float) point.optDouble(secondKey, -1);
        }
        ramPaint.setStyle(Paint.Style.STROKE);
        ramPaint.setStrokeWidth(stroke * 1.6f);
        ramPaint.setColor(NexusUi.ACCENT);
        vramPaint.setStyle(Paint.Style.STROKE);
        vramPaint.setStrokeWidth(stroke * 1.2f);
        vramPaint.setColor(SECOND);
        for (Paint paint : new Paint[] { ramPaint, vramPaint }) { paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND); }
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
    }

    /** Asse stretto intorno ai valori, mai meno di `span`: 40 gradi fissi non finiscono schiacciati sul fondo. */
    HistoryChart fit(float span) {
        float low = Float.MAX_VALUE, high = -1f;
        for (float[] series : new float[][] { ram, vram }) for (float value : series) if (value >= 0) { low = Math.min(low, value); high = Math.max(high, value); }
        if (high < 0) return this;
        float missing = Math.max(0, span - (high - low)) / 2f, floor = min, roof = max;
        min = Math.max(floor, low - missing);
        max = Math.min(roof, Math.max(high + missing, min + span));
        return this;
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        area.setShader(new LinearGradient(0, 0, 0, height, Color.argb(40, 75, 231, 233), Color.TRANSPARENT, Shader.TileMode.CLAMP));
    }

    @Override protected void onDraw(Canvas canvas) {
        draw(canvas, vram, vramPaint);
        draw(canvas, ram, ramPaint);
    }

    private void draw(Canvas canvas, float[] values, Paint paint) {
        path.reset();
        below.reset();
        // A destra resta lo spazio dell'alone del punto finale.
        float room = 5 * density, width = getWidth() - getPaddingLeft() - getPaddingRight() - room, height = getHeight() - room * 2;
        boolean started = false;
        float lastX = 0, lastY = 0;
        for (int index = 0; index < values.length; index++) {
            if (values[index] < 0) { if (started) closeArea(lastX); started = false; continue; }
            float x = getPaddingLeft() + (values.length == 1 ? 0 : width * index / (values.length - 1));
            float share = (Math.max(min, Math.min(max, values[index])) - min) / (max - min);
            float y = room + height * (1 - share), middle = (lastX + x) / 2f;
            if (started) { path.cubicTo(middle, lastY, middle, y, x, y); below.cubicTo(middle, lastY, middle, y, x, y); }
            else { path.moveTo(x, y); below.moveTo(x, getHeight()); below.lineTo(x, y); started = true; }
            lastX = x; lastY = y;
        }
        if (started) closeArea(lastX);
        if (paint == ramPaint) canvas.drawPath(below, area);
        canvas.drawPath(path, paint);
        if (!started) return;
        head.setColor(paint.getColor());
        head.setAlpha(60);
        canvas.drawCircle(lastX, lastY, 4.5f * density, head);
        head.setAlpha(255);
        canvas.drawCircle(lastX, lastY, 2 * density, head);
    }

    private void closeArea(float x) { below.lineTo(x, getHeight()); below.close(); }
}
