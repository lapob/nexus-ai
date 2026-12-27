package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * I canali di Voicemeeter e i programmi che suonano, ognuno nella sua capsula: fin dove arriva il cursore e, sopra, il suono che passa adesso. Se ne
 * sceglie uno e la corona, l'anello e il muto della pagina audio regolano quello.
 */
final class WatchMixer extends WatchList {
    /** La prima voce, il volume di tutto: non ha un canale suo. */
    private static final String ALL = "";

    interface Choice { void pick(String id); }

    private final Choice choice;
    private JSONObject mixer, media;
    private String chosen = ALL, signature = "";
    private int volume;
    private boolean muted;

    WatchMixer(NexusUi ui, int size, Choice choice) {
        super(ui, size, "Audio");
        this.choice = choice;
    }

    void open(String id) { chosen = id; draw(); rewind(); }

    void set(JSONObject value, JSONObject state, int level, boolean silent) {
        String now = value + "|" + (state == null ? "" : state.optJSONArray("programs")) + level + silent;
        if (now.equals(signature)) return;
        signature = now;
        mixer = value;
        media = state;
        volume = level;
        muted = silent;
        draw();
    }

    /** Il suono di adesso, canale per canale; la voce «Tutto» segue l'uscita più forte. */
    void live(JSONObject levels) {
        int loudest = 0;
        for (JSONObject bus : MixerChannels.list(mixer, "buses")) loudest = Math.max(loudest, levels.optInt(bus.optString("id")));
        try { levels.put(ALL, loudest); } catch (JSONException ignored) { }
        glow(levels);
    }

    private void draw() {
        List<Row> rows = new ArrayList<>();
        rows.add(row(ALL, "Tutto", volume, muted));
        channels(rows, "strips");
        for (JSONObject one : MixerChannels.list(media, "programs")) rows.add(row(MixerChannels.PROGRAM + one.optString("id"), one.optString("name"), one.optInt("volume"), one.optBoolean("muted")));
        channels(rows, "buses");
        show(rows);
    }

    private void channels(List<Row> rows, String group) {
        for (JSONObject one : MixerChannels.list(mixer, group)) {
            String tag = one.optString("tag"), name = MixerChannels.name(one);
            rows.add(row(one.optString("id"), tag.isEmpty() ? name : tag + "  " + name, MixerChannels.percent(one.optDouble("gain")), one.optBoolean("muted")));
        }
    }

    private Row row(String id, String name, int level, boolean silent) {
        return new Row(name).detail(level + "%").fader(id, level, silent).chosen(id.equals(chosen)).action((silent ? "Muto. " : "") + "Regola " + name, () -> choice.pick(id));
    }
}
