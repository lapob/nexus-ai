package local.nexus.console;

import local.nexus.console.ui.MetricHistory;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusUi;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ComposeShader;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.Shader;

/**
 * L'ultimo minuto di processore e scheda grafica in un'onda sola, al centro della pagina del PC: due linee che nascono
 * dal buio a sinistra e arrivano accese ad adesso. A ogni lettura si dipinge una volta sola in un'immagine: mentre la
 * pagina scivola o svanisce si sposta quella, senza ricalcolare curve e sfumature a ogni fotogramma.
 */
@SuppressLint("ViewConstructor")
final class WatchWave extends NexusCanvasView {
    static final int SECOND = Color.rgb(232, 246, 246);
    /** Sotto questo carico la scala non si stringe più: un PC a riposo resta un'onda calma. */
    private static final float CALM = 25f;

    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(Paint.ANTI_ALIAS_FLAG), tip = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path curve = new Path(), area = new Path();
    private Shader first, second;
    private Bitmap picture;
    private Canvas easel;

    WatchWave(NexusUi ui) {
        super(ui.context(), ui.motion());
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        setContentDescription("Chi pesa di più sul PC");
        setFocusable(true);
    }

    void show() { if (isShown()) paint(); }

    @Override public void onVisibilityAggregated(boolean visible) { super.onVisibilityAggregated(visible); if (visible) paint(); }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec);
        setMeasuredDimension(width, Math.round(width * .32f));
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        picture = Bitmap.createBitmap(Math.max(1, width), Math.max(1, height), Bitmap.Config.ARGB_8888);
        easel = new Canvas(picture);
        first = fade(width, NexusUi.ACCENT);
        second = fade(width, SECOND);
        // La luce sotto la linea nasce dal buio e nel buio finisce: nessun bordo ai lati.
        fill.setShader(new ComposeShader(new LinearGradient(0, 0, 0, height, Color.argb(80, 75, 231, 233), Color.TRANSPARENT, Shader.TileMode.CLAMP),
            new LinearGradient(0, 0, width - dp(5), 0, new int[] { Color.TRANSPARENT, Color.BLACK, Color.TRANSPARENT }, new float[] { 0f, .8f, 1f }, Shader.TileMode.CLAMP), PorterDuff.Mode.DST_IN));
        paint();
    }

    private static Shader fade(int width, int color) {
        int clear = color & 0xffffff;
        return new LinearGradient(0, 0, width, 0, new int[] { clear, clear | 0x70000000, color }, new float[] { 0f, .4f, 1f }, Shader.TileMode.CLAMP);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (picture != null) canvas.drawBitmap(picture, 0f, 0f, null);
    }

    private void paint() {
        if (easel == null) return;
        picture.eraseColor(Color.TRANSPARENT);
        float top = Math.max(CALM, 1.12f * Math.max(MetricHistory.peak("watch-cpu"), MetricHistory.peak("watch-gpu")));
        draw(easel, MetricHistory.values("watch-gpu"), top, second, SECOND, false);
        draw(easel, MetricHistory.values("watch-cpu"), top, first, NexusUi.ACCENT, true);
        invalidate();
    }

    private void draw(Canvas canvas, float[] values, float top, Shader shader, int color, boolean lead) {
        if (values.length == 0) return;
        float room = dp(5), right = getWidth() - room, span = getHeight() - 2f * room;
        // Un minuto appena cominciato prende comunque tutta la larghezza: la linea non parte da metà.
        float step = right / Math.max(1, values.length - 1), x = 0f, y = room + span * (1f - values[0] / top);
        curve.rewind();
        curve.moveTo(x, y);
        for (int index = 1; index < values.length; index++) {
            float nextX = index * step, nextY = room + span * (1f - values[index] / top), middle = (x + nextX) / 2f;
            curve.cubicTo(middle, y, middle, nextY, nextX, nextY);
            x = nextX;
            y = nextY;
        }
        if (values.length == 1) curve.lineTo(x = right, y);
        if (lead) {
            area.set(curve);
            area.lineTo(x, getHeight());
            area.lineTo(0f, getHeight());
            area.close();
            canvas.drawPath(area, fill);
            line.setShader(shader);
            line.setAlpha(46);
            line.setStrokeWidth(dp(6));
            canvas.drawPath(curve, line);
        }
        line.setShader(shader);
        line.setAlpha(lead ? 255 : 170);
        line.setStrokeWidth(dp(1) * (lead ? 2f : 1.5f));
        canvas.drawPath(curve, line);
        tip.setColor(color);
        tip.setAlpha(60);
        if (lead) canvas.drawCircle(x, y, dp(5), tip);
        tip.setAlpha(255);
        canvas.drawCircle(x, y, dp(1) * (lead ? 2.6f : 2f), tip);
    }
}
