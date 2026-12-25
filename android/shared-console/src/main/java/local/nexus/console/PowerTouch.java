package local.nexus.console;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * Ogni parte si riconosce al tatto, senza guardare: AI una spinta lunga, Web due colpi, Immagini tre colpi leggeri. Si
 * sente quando la parte ha finito di accendersi e quando il dito la indica dal nucleo. È una «vibrazione al tocco»: se
 * sul dispositivo è spenta, resta spenta.
 */
final class PowerTouch {
    /** Pausa e durata di ogni colpo in millisecondi, con la sua forza: nell'ordine di {@link PowerPace}. */
    private static final long[][] TIMES = { { 0, 60, 110 }, { 0, 26, 95, 26, 95, 26 }, { 0, 42, 140, 42 } };
    private static final float[][] FORCE = { { 0f, .45f, 1f }, { 0f, .5f, 0f, .6f, 0f, .75f }, { 0f, .85f, 0f, .85f } };
    /** Più parti pronte insieme parlano una alla volta: ciascuna si conta. */
    private static final long TURN_MS = 750L;

    private static final Handler later = new Handler(Looper.getMainLooper());
    private static Vibrator motor;
    private static float strength = 1f;
    private static long freeAt;

    private PowerTouch() { }

    static void open(Context context) { motor = context.getApplicationContext().getSystemService(Vibrator.class); }

    /** Da 0 a 1: l'orologio usa la forza scelta nelle sue impostazioni. Anche leggera, i colpi si contano. */
    static void setStrength(float value) { strength = value; }

    /** La parte si è accesa. */
    static void arrive(int part) {
        long now = SystemClock.uptimeMillis(), at = Math.max(now, freeAt);
        freeAt = at + TURN_MS;
        later.postAtTime(() -> send(motor, signature(part)), at);
    }

    /** Il dito la indica adesso: conta solo l'ultima. */
    static void point(int part) {
        later.removeCallbacksAndMessages(null);
        freeAt = SystemClock.uptimeMillis() + TURN_MS;
        send(motor, signature(part));
    }

    private static VibrationEffect signature(int part) {
        int[] force = new int[FORCE[part].length];
        for (int index = 0; index < force.length; index++) force[index] = Math.round(255 * FORCE[part][index] * (.5f + .5f * strength));
        return VibrationEffect.createWaveform(TIMES[part], force, -1);
    }

    static void send(Vibrator motor, VibrationEffect effect) {
        if (motor == null || !motor.hasVibrator()) return;
        if (Build.VERSION.SDK_INT >= 33) motor.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        else motor.vibrate(effect, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build());
    }
}