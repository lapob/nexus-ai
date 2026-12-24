package local.nexus.console;

import android.content.Context;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * La vibrazione dell'orologio, con la forza scelta da chi lo porta. Ogni gesto ha il suo segno; passa sempre come
 * «vibrazione al tocco», quindi se nell'orologio è spenta resta spenta.
 */
final class WatchTouch {
    /** Un'app o una pagina che passa, un valore che scorre, un tasto, la fine dell'elenco, riuscito, non riuscito. */
    static final int STEP = 0, FINE = 1, PRESS = 2, EDGE = 3, DONE = 4, REFUSED = 5;
    static final String[] NAMES = { "leggera", "media", "forte" };
    private static final String KEY = "touchStrength";
    private static final float[] POWER = { .45f, .75f, 1f };

    private static Vibrator motor;
    private static boolean rich;
    private static int strength = 1;

    private WatchTouch() { }

    static void open(Context context) {
        motor = context.getSystemService(Vibrator.class);
        rich = motor.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK, VibrationEffect.Composition.PRIMITIVE_TICK);
        strength = Math.max(0, Math.min(NAMES.length - 1, context.getSharedPreferences(WatchActivity.PREFERENCES, Context.MODE_PRIVATE).getInt(KEY, 1)));
    }

    static String name() { return NAMES[strength]; }

    /** Passa alla forza seguente e la fa sentire. */
    static void change(Context context) {
        strength = (strength + 1) % NAMES.length;
        context.getSharedPreferences(WatchActivity.PREFERENCES, Context.MODE_PRIVATE).edit().putInt(KEY, strength).apply();
        feel(DONE);
    }

    static void feel(int kind) {
        if (motor == null || !motor.hasVibrator()) return;
        VibrationEffect effect = rich ? composed(kind, POWER[strength]) : simple(kind);
        if (Build.VERSION.SDK_INT >= 33) motor.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        else motor.vibrate(effect, new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build());
    }

    private static VibrationEffect composed(int kind, float power) {
        int click = VibrationEffect.Composition.PRIMITIVE_CLICK, tick = VibrationEffect.Composition.PRIMITIVE_TICK;
        VibrationEffect.Composition result = VibrationEffect.startComposition();
        switch (kind) {
            case FINE: return result.addPrimitive(tick, power * .7f).compose();
            case STEP: return result.addPrimitive(click, power * .65f).compose();
            case DONE: return result.addPrimitive(tick, power).addPrimitive(click, power, 70).compose();
            case REFUSED: return result.addPrimitive(click, power).addPrimitive(click, power, 90).addPrimitive(click, power, 90).compose();
            default: return result.addPrimitive(click, power).compose();
        }
    }

    /** Motori che non sanno comporre: gli effetti pronti di Android, un gradino più su o più giù. */
    private static VibrationEffect simple(int kind) {
        if (kind == DONE || kind == REFUSED) return VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK);
        int step = strength + (kind == FINE ? -1 : kind == STEP ? 0 : 1);
        return VibrationEffect.createPredefined(step <= 0 ? VibrationEffect.EFFECT_TICK : step == 1 ? VibrationEffect.EFFECT_CLICK : VibrationEffect.EFFECT_HEAVY_CLICK);
    }
}
