/** Il gesto di scuotere il telefono, ascoltato solo mentre chi lo contiene è sullo schermo. */
package local.nexus.console;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.view.View;

/**
 * Vista senza misura: il suo unico compito è esserci. Quando la sezione si vede accende l'accelerometro, quando sparisce
 * lo spegne. Un colpo, una tasca o un passo non bastano: servono quattro spinte decise, ognuna opposta alla precedente,
 * nello stesso secondo.
 */
final class ShakeSense extends View implements SensorEventListener {
    private static final float PUSH = 12f, CALM = .82f;
    private static final int PUSHES = 4;
    private static final long WITHIN_MS = 1_000L, APART_MS = 45L, REST_MS = 1_600L;

    private final Runnable shaken;
    private final float[] still = new float[3], last = new float[3];
    private SensorManager sensors;
    private int pushes;
    private long firstAt, pushedAt, doneAt = -REST_MS;
    private boolean settled;

    ShakeSense(Context context, Runnable shaken) {
        super(context);
        this.shaken = shaken;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    @Override protected void onMeasure(int width, int height) { setMeasuredDimension(0, 0); }

    @Override public void onVisibilityAggregated(boolean visible) {
        super.onVisibilityAggregated(visible);
        listen(visible);
    }

    @Override protected void onDetachedFromWindow() {
        listen(false);
        super.onDetachedFromWindow();
    }

    private void listen(boolean wanted) {
        if (wanted == (sensors != null)) return;
        if (!wanted) { sensors.unregisterListener(this); sensors = null; return; }
        SensorManager manager = getContext().getSystemService(SensorManager.class);
        Sensor accelerometer = manager == null ? null : manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accelerometer == null) return;
        settled = false;
        pushes = 0;
        if (manager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME)) sensors = manager;
    }

    @Override public void onSensorChanged(SensorEvent event) {
        float strength = 0f, against = 0f;
        for (int axis = 0; axis < 3; axis++) {
            still[axis] = settled ? CALM * still[axis] + (1f - CALM) * event.values[axis] : event.values[axis];
            float push = event.values[axis] - still[axis];
            strength += push * push;
            against += push * last[axis];
        }
        settled = true;
        long now = event.timestamp / 1_000_000L;
        if (strength < PUSH * PUSH || now - pushedAt < APART_MS || now - doneAt < REST_MS) return;
        if (pushes == 0 || now - firstAt > WITHIN_MS) { pushes = 0; firstAt = now; } else if (against >= 0f) return;
        for (int axis = 0; axis < 3; axis++) last[axis] = event.values[axis] - still[axis];
        pushedAt = now;
        if (++pushes < PUSHES) return;
        pushes = 0;
        doneAt = now;
        shaken.run();
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) { }
}
