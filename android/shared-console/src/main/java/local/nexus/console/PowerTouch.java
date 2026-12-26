package local.nexus.console;

import android.annotation.TargetApi;
import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.VibrationEffect.Composition;
import android.os.Vibrator;

import java.util.ArrayList;
import java.util.List;

/**
 * Ogni parte si riconosce al tatto, senza guardare: AI un'onda che sale e si posa, Web due battiti, Immagini tre tocchi
 * che crescono. Mentre il dito sceglie la stessa cosa si sente in piccolo, come uno scatto di ghiera. I motori che sanno
 * comporre usano i loro tocchi puliti; gli altri onde arrotondate, mai colpi secchi. È una «vibrazione al tocco»: se sul
 * dispositivo è spenta, resta spenta.
 */
final class PowerTouch {
    /** Battiti di ogni parte, nell'ordine di {@link PowerPace}: pausa prima, durata (ms) e forza. */
    private static final float[][][] BEATS = {
        { { 0, 190, .75f } },
        { { 0, 40, .4f }, { 75, 40, .55f }, { 75, 50, .75f } },
        { { 0, 60, .55f }, { 120, 80, .8f } },
    };
    /** Più parti pronte insieme parlano una alla volta: ciascuna si conta. */
    private static final long TURN_MS = 750L;
    private static final int GRAIN_MS = 10;

    private static final Handler later = new Handler(Looper.getMainLooper());
    private static Vibrator motor;
    private static boolean rich;
    private static float strength = 1f;
    private static long freeAt;

    private PowerTouch() { }

    static void open(Context context) {
        motor = context.getApplicationContext().getSystemService(Vibrator.class);
        rich = Build.VERSION.SDK_INT >= 30 && motor != null && motor.areAllPrimitivesSupported(Composition.PRIMITIVE_QUICK_RISE, Composition.PRIMITIVE_QUICK_FALL,
            Composition.PRIMITIVE_CLICK, Composition.PRIMITIVE_TICK);
    }

    /** Da 0 a 1: l'orologio usa la forza scelta nelle sue impostazioni. Anche leggera, i battiti si contano. */
    static void setStrength(float value) { strength = .5f + .5f * value; }

    /** La parte si è accesa. */
    static void arrive(int part) {
        long now = SystemClock.uptimeMillis(), at = Math.max(now, freeAt);
        freeAt = at + TURN_MS;
        later.postAtTime(() -> send(motor, rich ? signature(part) : waves(BEATS[part], 1f, 1f)), at);
    }

    /** Il dito la indica adesso: conta solo l'ultima. */
    static void point(int part) { now(rich ? detent(BEATS[part].length) : waves(BEATS[part], .5f, .7f)); }

    /** Scelta fatta: una spinta che segue la luce fino alla parte. */
    static void choose() {
        now(rich ? push() : waves(new float[][] { { 0, 90, .5f }, { 40, 40, .9f } }, 1f, 1f));
    }

    @TargetApi(30)
    private static VibrationEffect push() {
        return VibrationEffect.startComposition().addPrimitive(Composition.PRIMITIVE_QUICK_RISE, .4f * strength).addPrimitive(Composition.PRIMITIVE_CLICK, .8f * strength).compose();
    }

    private static void now(VibrationEffect effect) {
        later.removeCallbacksAndMessages(null);
        freeAt = SystemClock.uptimeMillis() + TURN_MS;
        send(motor, effect);
    }

    @TargetApi(30)
    private static VibrationEffect signature(int part) {
        Composition touch = VibrationEffect.startComposition();
        if (BEATS[part].length == 1) return touch.addPrimitive(Composition.PRIMITIVE_QUICK_RISE, .6f * strength).addPrimitive(Composition.PRIMITIVE_QUICK_FALL, .7f * strength).compose();
        for (float[] beat : BEATS[part]) touch.addPrimitive(BEATS[part].length == 2 ? Composition.PRIMITIVE_CLICK : Composition.PRIMITIVE_TICK, Math.min(1f, beat[2] * 1.2f) * strength, Math.round(beat[0]));
        return touch.compose();
    }

    @TargetApi(30)
    private static VibrationEffect detent(int beats) {
        Composition touch = VibrationEffect.startComposition();
        if (beats == 1) return touch.addPrimitive(Composition.PRIMITIVE_CLICK, .45f * strength).compose();
        for (int beat = 0; beat < beats; beat++) touch.addPrimitive(Composition.PRIMITIVE_TICK, (.4f + .15f * beat) * strength, beat == 0 ? 0 : 45);
        return touch.compose();
    }

    /** Ogni battito sale e scende con una curva a campana, a passi di pochi millesimi. */
    private static VibrationEffect waves(float[][] beats, float length, float force) {
        List<Integer> amplitudes = new ArrayList<>();
        for (float[] beat : beats) {
            for (int gap = Math.round(beat[0] * length / GRAIN_MS); gap > 0; gap--) amplitudes.add(0);
            int grains = Math.max(2, Math.round(beat[1] * length / GRAIN_MS));
            for (int grain = 0; grain < grains; grain++) amplitudes.add(Math.max(1, (int) Math.round(255 * beat[2] * force * strength * Math.sin(Math.PI * (grain + .5) / grains))));
        }
        long[] times = new long[amplitudes.size()];
        java.util.Arrays.fill(times, GRAIN_MS);
        return VibrationEffect.createWaveform(times, amplitudes.stream().mapToInt(Integer::intValue).toArray(), -1);
    }

    static void send(Vibrator motor, VibrationEffect effect) {
        if (motor == null || !motor.hasVibrator()) return;
        if (Build.VERSION.SDK_INT >= 33) motor.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        else motor.vibrate(effect, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build());
    }
}