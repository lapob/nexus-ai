package local.nexus.console;

import android.widget.LinearLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import local.nexus.console.ui.NexusUi;

/** Il volume di ogni programma che adesso ha un suono sul PC, lo stesso del mixer di Windows. */
final class ProgramVolumes {
    private final NexusUi ui;
    private final AudioCommands commands;
    private final Map<String, LevelRow> rows = new TreeMap<>();
    private LinearLayout card;

    ProgramVolumes(NexusUi ui, AudioCommands commands) { this.ui = ui; this.commands = commands; }

    void attach(LinearLayout target) {
        rows.clear();
        card = ui.card();
        card.setTag("audio:programs");
        target.addView(card, ui.wrapBlock());
    }

    boolean busy() { for (LevelRow row : rows.values()) if (row.bar.dragging()) return true; return false; }

    void show(JSONArray programs) {
        List<String> order = new ArrayList<>();
        for (int index = 0; programs != null && index < programs.length(); index++) {
            JSONObject one = programs.optJSONObject(index);
            if (one == null) continue;
            String id = one.optString("id");
            order.add(id);
            LevelRow row = rows.computeIfAbsent(id, key -> row(key, one.optString("name")));
            row.show(one.optInt("volume"), one.optInt("volume") + "%", one.optBoolean("muted"));
        }
        rows.keySet().retainAll(order);
        boolean same = card.getChildCount() == order.size();
        for (int index = 0; same && index < order.size(); index++) same = card.getChildAt(index) == rows.get(order.get(index));
        if (!same) {
            card.removeAllViews();
            for (String id : order) card.addView(rows.get(id), new LinearLayout.LayoutParams(-1, -2));
        }
        card.setVisibility(order.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    private LevelRow row(String id, String name) {
        LevelRow[] made = new LevelRow[1];
        made[0] = new LevelRow(ui, name, "Volume di " + name, (level, settled) -> {
            made[0].bar.setValue(level + "%");
            commands.send("program", ConsoleSession.json("id", id, "volume", level));
        }, muted -> commands.send("program", ConsoleSession.json("id", id, "muted", muted)));
        made[0].bar.setName(name, "");
        return made[0];
    }
}