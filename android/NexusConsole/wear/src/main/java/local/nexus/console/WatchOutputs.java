package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Da dove esce l'audio del PC: prima l'uscita in uso, poi cuffie e casse vere, uscite virtuali in fondo. Un tocco e cambia. */
final class WatchOutputs extends WatchList {
    interface Choice { void use(String id); }

    private final Choice choice;
    private final List<JSONObject> items = new ArrayList<>();
    private String signature = "", wanted = "";

    WatchOutputs(NexusUi ui, int size, Choice choice) {
        super(ui, size, "Dove si sente");
        this.choice = choice;
    }

    void open() {
        wanted = "";
        draw();
        rewind();
    }

    void set(JSONArray outputs) {
        String now = String.valueOf(outputs);
        if (now.equals(signature)) return;
        signature = now;
        wanted = "";
        items.clear();
        List<JSONObject> virtual = new ArrayList<>();
        for (int index = 0; outputs != null && index < outputs.length(); index++) {
            JSONObject item = outputs.optJSONObject(index);
            if (item == null) continue;
            if (item.optBoolean("current")) items.add(0, item);
            else if (Formats.virtualOutput(item.optString("name"))) virtual.add(item); else items.add(item);
        }
        items.addAll(virtual);
        draw();
    }

    private void draw() {
        List<Row> rows = new ArrayList<>();
        // Se ne suonano due, toccarne una lascia solo lei.
        boolean both = wanted.isEmpty() && items.size() > 1 && items.get(1).optBoolean("current");
        for (JSONObject item : items) {
            String id = item.optString("id");
            boolean current = wanted.isEmpty() ? item.optBoolean("current") : wanted.equals(id);
            rows.add(new Row(Formats.audioOutput(item.optString("name"))).chosen(current)
                .action(current && !both ? "In uso" : "Tocca per usarla", () -> { if (!current || both) { wanted = id; draw(); choice.use(id); } }));
        }
        show(rows);
    }
}