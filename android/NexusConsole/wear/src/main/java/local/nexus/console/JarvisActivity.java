package local.nexus.console;

import android.content.Context;

/** Jarvis al polso: stesso nucleo e stessa voce del telefono, nella misura dell'orologio. Pensa il PC; qui si parla e si ascolta. */
public final class JarvisActivity extends JarvisStage {
    @Override String preferences() { return WatchActivity.PREFERENCES; }
    @Override boolean round() { return true; }
    @Override Class<? extends android.app.Activity> control() { return WatchActivity.class; }

    @Override protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        applyOverrideConfiguration(WatchActivity.fitted(base));
    }
}