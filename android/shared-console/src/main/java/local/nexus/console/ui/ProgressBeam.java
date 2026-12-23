package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.SystemClock;

/**
 * Avanzamento vero come fascio di luce: insegue il valore con un movimento continuo invece di saltare da un numero
 * all'altro, e un riflesso lo percorre finché c'è lavoro in corso. Fermo e a riposo non costa un fotogramma.
 */
@SuppressLint("ViewConstructor")
public final class ProgressBeam extends NexusCanvasView {
    private static final long SWEEP_MS = 1_500L;
    private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(Paint.ANTI_ALIAS_FLAG), glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix place = new Matrix();
    private float goal, value;
    private boolean busy;
    private long last;
    private Shader shine;

    public ProgressBeam(NexusUi ui) {
        super(ui.context(), ui.motion());
        track.setColor(Color.rgb(9, 29, 30));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void set(float share, boolean working) {
        goal = Math.max(0f, Math.min(1f, share));
        busy = working;
        // Un nuovo tentativo riparte da capo, senza tornare indietro sotto gli occhi.
        if (goal < value - .02f || !motion.enabled()) value = goal;
        last = 0L;
        invalidate();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        fill.setShader(new LinearGradient(0f, 0f, Math.max(1, width), 0f, Color.argb(170, 75, 231, 233), Color.rgb(170, 246, 244), Shader.TileMode.CLAMP));
        shine = new LinearGradient(0f, 0f, dp(70), 0f, new int[] { 0x00FFFFFF, 0xCCFFFFFF, 0x00FFFFFF }, null, Shader.TileMode.CLAMP);
        glint.setShader(shine);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float radius = getHeight() / 2f;
        canvas.drawRoundRect(0f, 0f, getWidth(), getHeight(), radius, radius, track);
        long now = SystemClock.uptimeMillis();
        if (last > 0L) value += (goal - value) * (1f - (float) Math.exp(-Math.min(64L, now - last) / 130f));
        last = now;
        if (Math.abs(goal - value) < .002f) value = goal;
        float end = Math.max(getHeight(), getWidth() * value);
        if (value > 0f) {
            canvas.drawRoundRect(0f, 0f, end, getHeight(), radius, radius, fill);
            if (busy && motion.enabled()) {
                place.setTranslate((getWidth() + dp(70)) * (now % SWEEP_MS) / (float) SWEEP_MS - dp(70), 0f);
                shine.setLocalMatrix(place);
                canvas.drawRoundRect(0f, 0f, end, getHeight(), radius, radius, glint);
            }
        }
        if (value != goal || busy && motion.enabled()) postInvalidateOnAnimation();
    }
}
