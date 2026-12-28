package local.nexus.console;

import local.nexus.motion.NexusSystemBars;

import android.os.Bundle;

/** L’assistente sul telefono: nasce dal segno della voce tra «Riavvia» e «Spegni», o dal tasto rapido se lo si sceglie in Android. */
public final class AssistantActivity extends AssistantStage {
    @Override String preferences() { return "NativeMainActivity"; }
    @Override boolean round() { return false; }
    @Override Class<? extends android.app.Activity> control() { return NativeMainActivity.class; }

    @Override protected void onCreate(Bundle saved) {
        if (android.os.Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);
        NexusSystemBars.applyFrosted(getWindow());
        super.onCreate(saved);
    }
}