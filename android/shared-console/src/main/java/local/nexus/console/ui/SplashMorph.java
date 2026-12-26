package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.annotation.TargetApi;
import android.app.Activity;
import android.os.Build;
import android.view.View;
import android.view.animation.AccelerateInterpolator;
import android.window.SplashScreenView;

import java.time.Duration;
import java.time.Instant;

/**
 * Android 12+: dal segno d'avvio all'app senza stacchi. Il segno finisce di disegnarsi, si condensa in una scintilla nel
 * punto esatto del nucleo e da lì il nucleo sboccia. Intanto l'app è già al lavoro sotto: l'attesa non allunga il
 * collegamento. Con animazioni ridotte lascia subito il posto.
 */
public final class SplashMorph {
    public interface Scene {
        /** Il nucleo che riceve la scintilla; null se a schermo ci sono già i dati. */
        View core();
        /** La scena si scopre: con il nucleo quando la scintilla è arrivata, altrimenti subito. */
        void reveal(boolean core);
    }

    private static final float SPARK = .06f;

    private SplashMorph() { }

    public static void attach(Activity activity, Motion motion, Scene scene) {
        if (Build.VERSION.SDK_INT >= 31) listen(activity, motion, scene);
    }

    @TargetApi(31)
    private static void listen(Activity activity, Motion motion, Scene scene) {
        activity.getSplashScreen().setOnExitAnimationListener(splash -> {
            if (!motion.enabled()) { splash.remove(); return; }
            splash.postDelayed(() -> gather(splash, motion, scene), left(splash));
        });
    }

    /** Quanto manca al segno per essere intero. */
    @TargetApi(31)
    private static long left(SplashScreenView splash) {
        Instant start = splash.getIconAnimationStart();
        Duration lasting = splash.getIconAnimationDuration();
        if (start == null || lasting == null) return 0L;
        return Math.max(0L, Math.min(lasting.toMillis(), Duration.between(Instant.now(), start.plus(lasting)).toMillis()));
    }

    @TargetApi(31)
    private static void gather(SplashScreenView splash, Motion motion, Scene scene) {
        long time = motion.duration(NexusMotion.CONTENT_SWAP);
        View icon = splash.getIconView(), found = scene.core(), core = found != null && found.isLaidOut() ? found : null;
        if (icon != null) {
            float dx = 0f, dy = 0f;
            if (core != null) {
                int[] from = new int[2], to = new int[2];
                icon.getLocationInWindow(from);
                core.getLocationInWindow(to);
                dx = to[0] + core.getWidth() / 2f - from[0] - icon.getWidth() / 2f;
                dy = to[1] + core.getHeight() / 2f - from[1] - icon.getHeight() / 2f;
            }
            icon.animate().translationX(dx).translationY(dy).scaleX(SPARK).scaleY(SPARK).rotation(90f).setDuration(time).setInterpolator(new AccelerateInterpolator(1.6f)).start();
        }
        if (core == null) scene.reveal(false);
        else {
            core.setAlpha(0f);
            // Un timer, non la fine dell'animazione: se il sistema la interrompe, il nucleo resterebbe invisibile.
            core.postDelayed(() -> { core.setAlpha(1f); scene.reveal(true); }, time);
        }
        splash.animate().alpha(0f).setStartDelay(core == null ? time / 3 : time).setDuration(motion.duration(NexusMotion.QUICK)).setInterpolator(motion.standard()).withEndAction(splash::remove).start();
    }
}