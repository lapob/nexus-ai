package local.nexus.console.ui;

import android.graphics.RenderEffect;
import android.graphics.Shader;

import androidx.annotation.RequiresApi;

/** Il vetro ai bordi, una ricetta sola per telefono e orologio: quanto sfoca, come entra e come si dissolve nel fondo. */
public final class GlassEdge {
    /** Sfocatura a riposo e quanto cresce con ciò che passa sotto; vale su una copia a un quarto di lato. */
    public static final float REST_DP = 2.5f, DEEP_DP = 3f;
    public static final int SHRINK = 4;
    /** Le tappe con cui il vetro entra e quelle con cui il bordo si scioglie nel fondo, a distanze uguali. */
    private static final int[] ENTER = { 0, 40, 128, 215, 255 }, MELT = { 0, 70, 165, 232, 255 };

    private GlassEdge() { }

    public static int[] enter() { return ENTER.clone(); }

    public static int[] melt() { return MELT.clone(); }

    /** Il valore, da 0 a 1, a un punto qualsiasi tra le tappe. */
    public static float at(int[] stops, float part) {
        float place = Math.max(0f, Math.min(1f, part)) * (stops.length - 1);
        int from = Math.min(stops.length - 2, (int) place);
        return (stops[from] + (stops[from + 1] - stops[from]) * (place - from)) / 255f;
    }

    @RequiresApi(31)
    public static RenderEffect blur(float dp, float density) { return RenderEffect.createBlurEffect(dp * density, dp * density, Shader.TileMode.CLAMP); }
}
