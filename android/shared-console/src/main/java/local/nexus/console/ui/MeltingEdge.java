package local.nexus.console.ui;

import android.graphics.RenderEffect;
import android.graphics.RuntimeShader;

import androidx.annotation.RequiresApi;

/**
 * La sfocatura dei bordi, una sola per telefono e orologio. Ogni punto ha il suo raggio, che cresce senza gradini verso il
 * bordo: nessuna copia sovrapposta e nessun contorno doppio. Chi la usa dice soltanto dove, con un {@code FIELD}.
 */
@RequiresApi(33)
public final class MeltingEdge {
    /** Quanto lontano un punto arriva a mescolarsi, dove la sfocatura è piena. */
    public static final float REACH_DP = 25f;
    /** Orologio: {@code amount.x} tutt'attorno, {@code amount.y} sopra e sotto un elenco che scorre. */
    public static final String ROUND = "float away(float2 p) { float2 d = p / size * 2. - 1.;"
        + " return max(amount.x * rise((length(d) - .66) / .36), amount.y * rise((length(float2(d.x * .6, d.y)) - .6) / .42)); }";
    /** Telefono: verso l'alto, o verso il basso se {@code amount.y} è negativo; {@code amount.x} quanto, {@code amount.y} in quanto spazio. */
    public static final String BAR = "float away(float2 p) { return amount.x * rise((amount.y > 0. ? size.y - p.y : p.y) / abs(amount.y)); }";

    private static final String HEAD = "uniform shader content; uniform float2 size; uniform float2 amount;"
        + "float rise(float t) { t = clamp(t, 0., 1.); return t * t; }"
        + "float clear(float k) { return 1. - smoothstep(.015, .09, k); }";
    private static final String SHARP = "half4 main(float2 p) { return content.eval(p) * clear(away(p)); }";
    /** Una passata per verso, con il raggio di quel punto; la seconda toglie ciò che è nitido e scioglie l'estremo bordo. */
    private static final String SOFT = "uniform float2 way; uniform float last; uniform float melt;"
        + "half4 main(float2 p) { float k = away(p); if (k < .004) return last < .5 ? content.eval(p) : half4(0.);"
        + " half4 sum = content.eval(p); float total = 1.;"
        + " for (int i = 1; i <= 8; i++) { float t = float(i) / 8.; float w = exp(-2.6 * t * t); float2 o = way * (t * k);"
        + " sum += (content.eval(clamp(p + o, float2(.5), size - .5)) + content.eval(clamp(p - o, float2(.5), size - .5))) * w; total += 2. * w; }"
        + " sum /= total; if (last < .5) return sum;"
        + " return sum * ((1. - clear(k)) * (1. - melt * smoothstep(.55, 1., k))); }";

    private MeltingEdge() { }

    /** Ciò che resta nitido: sommato a {@link #soft} dà la scena intera. */
    public static RenderEffect sharp(String field, float width, float height, float x, float y) {
        return RenderEffect.createRuntimeShaderEffect(shader(field + SHARP, width, height, x, y), "content");
    }

    /** Ciò che perde fuoco. {@code reach} nella misura della copia, {@code melt} quanto l'estremo bordo svanisce. */
    public static RenderEffect soft(String field, float width, float height, float x, float y, float reach, float melt) {
        RenderEffect across = pass(field, width, height, x, y, reach, 0f, 0f, 0f), down = pass(field, width, height, x, y, 0f, reach, 1f, melt);
        return RenderEffect.createChainEffect(down, across);
    }

    private static RenderEffect pass(String field, float width, float height, float x, float y, float right, float low, float last, float melt) {
        RuntimeShader shader = shader(field + SOFT, width, height, x, y);
        shader.setFloatUniform("way", right, low);
        shader.setFloatUniform("last", last);
        shader.setFloatUniform("melt", melt);
        return RenderEffect.createRuntimeShaderEffect(shader, "content");
    }

    private static RuntimeShader shader(String code, float width, float height, float x, float y) {
        RuntimeShader shader = new RuntimeShader(HEAD + code);
        shader.setFloatUniform("size", width, height);
        shader.setFloatUniform("amount", x, y);
        return shader;
    }
}