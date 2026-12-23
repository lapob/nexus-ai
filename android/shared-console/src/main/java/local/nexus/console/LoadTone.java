package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;

import org.json.JSONObject;

/**
 * Quanto lavora il PC, in [0, 1], e la tinta che lo racconta: ciano quando è tranquillo, ambra quando è impegnato,
 * rosso quando è al limite. Una sola scala per l'emblema di Control e il nucleo dell'orologio.
 */
final class LoadTone {
    static final int BUSY = Color.rgb(246, 190, 128);
    private static final float CALM = .5f, WARM = .7f, FULL = .95f;

    private LoadTone() {}

    /** La risorsa più impegnata. La RAM conta solo quando sta per finire: piena a metà è normale. */
    static float of(JSONObject snapshot) {
        float cpu = Formats.number(snapshot, "cpu", "percent") / 100f, gpu = Formats.number(snapshot, "activity", "gpuPercent") / 100f;
        float memory = (Formats.number(snapshot, "memory", "percent") / 100f - .8f) / .2f;
        return Math.max(0f, Math.min(1f, Math.max(Math.max(cpu, gpu), memory)));
    }

    static int color(float load) {
        if (load <= CALM) return NexusUi.ACCENT;
        if (load <= WARM) return ControlCoreView.blend(NexusUi.ACCENT, BUSY, (load - CALM) / (WARM - CALM));
        return ControlCoreView.blend(BUSY, NexusUi.DANGER, Math.min(1f, (load - WARM) / (FULL - WARM)));
    }

    static String words(float load) { return load <= CALM ? "leggero" : load <= WARM ? "medio" : load < FULL ? "alto" : "al limite"; }
}
