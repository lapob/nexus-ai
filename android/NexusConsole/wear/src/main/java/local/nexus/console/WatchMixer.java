package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** I canali di Voicemeeter: se ne sceglie uno e la corona, l'anello e il muto della pagina audio regolano quello. */
final class WatchMixer extends WatchList {
    interface Choice { void pick(String id); }

    private final Choice choice;
    private JSONObject mixer;
    private String chosen = "", signature = "";
    private int volume;
    private boolean muted;

    WatchMixer(NexusUi ui, int size, Choice choice) {
        super(ui, size, "Voicemeeter");
        this.choice = choice;
    }

    void open(String id) { chosen = id; draw(); rewind(); }

    void set(JSONObject value, int level, boolean silent) {
        String now = value + "|" + level + silent;
        if (now.equals(signature)) return;
        signature = now;
        mixer = value;
        volume = level;
        muted = silent;
        draw();
    }

    private void draw() {
        List<Row> rows = new ArrayList<>();
        rows.add(row("", "Tutto", muted ? "Muto" : volume + "%"));
        for (String group : new String[] { "strips", "buses" }) for (JSONObject one : MixerChannels.list(mixer, group)) {
            String level = one.optBoolean("muted") ? "Muto" : MixerChannels.percent(one.optDouble("gain")) + "%", tag = one.optString("tag");
            rows.add(row(one.optString("id"), MixerChannels.name(one), one.optBoolean("live") ? "In ascolto, " + level : tag.isEmpty() ? level : tag + ", " + level));
        }
        show(rows);
    }

    private Row row(String id, String name, String detail) { return new Row(name).detail(detail).chosen(id.equals(chosen)).action("Regola " + name, () -> choice.pick(id)); }
}