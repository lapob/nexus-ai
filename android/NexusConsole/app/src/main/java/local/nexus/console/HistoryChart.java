package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.View;

import org.json.JSONArray;
import org.json.JSONObject;

/** Grafico minimo a due serie: prima serie in ciano, seconda in ghiaccio; asse fisso, nessuna griglia. */
final class HistoryChart extends View {
    private final float[] ram;
    private final float[] vram;
    private final float min;
    private final float max;
    private final Paint ramPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint vramPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();

    HistoryChart(Context context, JSONArray history, int stroke, String firstKey, String secondKey, float min, float max) {
        super(context);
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
        vramPaint.setColor(Color.argb(170, 214, 250, 249));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
    }

    @Override protected void onDraw(Canvas canvas) {
        draw(canvas, vram, vramPaint);
        draw(canvas, ram, ramPaint);
    }

    private void draw(Canvas canvas, float[] values, Paint paint) {
        path.reset();
        float width = getWidth() - getPaddingLeft() - getPaddingRight();
        float height = getHeight() - paint.getStrokeWidth() * 2;
        boolean started = false;
        for (int index = 0; index < values.length; index++) {
            if (values[index] < 0) { started = false; continue; }
            float x = getPaddingLeft() + (values.length == 1 ? 0 : width * index / (values.length - 1));
            float share = (Math.max(min, Math.min(max, values[index])) - min) / (max - min);
            float y = paint.getStrokeWidth() + height * (1 - share);
            if (started) path.lineTo(x, y); else { path.moveTo(x, y); started = true; }
        }
        canvas.drawPath(path, paint);
    }
}
