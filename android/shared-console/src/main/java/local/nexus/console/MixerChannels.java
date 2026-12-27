package local.nexus.console;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** I canali di Voicemeeter come li manda il PC: ingressi («s…») e uscite («b…»), con il livello in decibel. */
final class MixerChannels {
    static final double FLOOR = -60d, CEILING = 12d;

    private MixerChannels() { }

    /** Il mixer se è lui a decidere ciò che si sente, altrimenti null. */
    static JSONObject master(JSONObject media) {
        JSONObject mixer = media == null ? null : media.optJSONObject("mixer");
        return mixer != null && mixer.optBoolean("master") ? mixer : null;
    }

    static List<JSONObject> list(JSONObject mixer, String group) {
        List<JSONObject> found = new ArrayList<>();
        JSONArray all = mixer == null ? null : mixer.optJSONArray(group);
        for (int index = 0; all != null && index < all.length(); index++) if (all.optJSONObject(index) != null) found.add(all.optJSONObject(index));
        return found;
    }

    static JSONObject find(JSONObject mixer, String id) {
        for (String group : new String[] { "strips", "buses" }) for (JSONObject one : list(mixer, group)) if (id.equals(one.optString("id"))) return one;
        return null;
    }

    /** Un programma scelto come canale: il suo volume è già in percentuale. */
    static final String PROGRAM = "p:";

    static JSONObject program(JSONObject media, String tuned) {
        for (JSONObject one : list(media, "programs")) if (tuned.equals(PROGRAM + one.optString("id"))) return one;
        return null;
    }

    static String name(JSONObject channel) { return Formats.audioOutput(channel.optString("name")); }

    static String decibels(double gain) { return gain <= FLOOR ? "−∞" : String.format(Locale.ITALIAN, "%.1f dB", gain).replace('-', '−'); }

    /** Tutta la corsa del mixer su una barra da 0 a 100; vicino a zero ci si ferma a zero. */
    static int bar(double gain) { return (int) Math.round((gain - FLOOR) / (CEILING - FLOOR) * 100d); }

    static double fromBar(int level) {
        double gain = Math.round((FLOOR + level / 100d * (CEILING - FLOOR)) * 10d) / 10d;
        return Math.abs(gain) < .5d ? 0d : gain;
    }

    private static final String[] TONES = { "Bassi", "Medi", "Alti" };

    static float[] tones(JSONObject eq) {
        JSONArray gains = eq.optJSONArray("gains");
        float[] all = new float[gains == null ? 0 : gains.length()];
        for (int band = 0; band < all.length; band++) all[band] = (float) gains.optDouble(band, 0d);
        return all;
    }

    /** Il nome di ogni banda: la sua frequenza, o il tono se il canale ne ha solo tre. */
    static String[] toneNames(JSONObject eq) {
        JSONArray gains = eq.optJSONArray("gains"), bands = eq.optJSONArray("bands");
        String[] all = new String[gains == null ? 0 : gains.length()];
        for (int band = 0; band < all.length; band++) {
            int hertz = bands == null ? 0 : bands.optInt(band);
            all[band] = hertz <= 0 ? TONES[Math.min(band, 2)] : hertz < 1_000 ? String.valueOf(hertz) : String.format(Locale.ITALIAN, hertz % 1_000 < 50 ? "%.0fk" : "%.1fk", hertz / 1_000d);
        }
        return all;
    }

    /** La scala del volume generale: 100 è il livello naturale, senza spinta. */
    static int percent(double gain) { return (int) Math.max(0, Math.min(100, Math.round((gain - FLOOR) / .6d))); }

    static double fromPercent(int percent) { return Math.round((percent * .6d + FLOOR) * 10d) / 10d; }
}