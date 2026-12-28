package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Chi pesa di più sul PC, dal polso: i programmi aperti si chiudono da qui, con due tocchi. */
final class WatchStrain extends WatchList {
    private static final int MOST = 4;
    private final WatchApps apps;
    private List<HeavyPrograms.Program> shown = new ArrayList<>();

    WatchStrain(NexusUi ui, int size, WatchApps apps) {
        super(ui, size, "");
        this.apps = apps;
    }

    void open(JSONObject snapshot) {
        shown = HeavyPrograms.of(snapshot, MOST, false);
        draw();
        rewind();
    }

    /** Mentre si conferma le righe stanno ferme. */
    void update(JSONObject snapshot) {
        if (!apps.asked()) shown = HeavyPrograms.of(snapshot, MOST, true);
        draw();
    }

    void draw() {
        List<Row> rows = new ArrayList<>();
        for (HeavyPrograms.Program program : shown) {
            String id = apps.closable(program), state = id.isEmpty() ? "" : apps.closing(id);
            Row row = new Row(program.name).glyph(id.isEmpty() ? "load" : "close-app").ring(program.percent).detail(state.isEmpty() ? program.value : state);
            rows.add(id.isEmpty() ? row : row.action("Tocca due volte per chiuderlo", () -> apps.askClose(id)));
        }
        if (rows.isEmpty()) rows.add(new Row("Leggo i programmi…"));
        show(rows);
    }
}
