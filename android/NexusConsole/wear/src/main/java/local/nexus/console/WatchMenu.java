package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import java.util.ArrayList;
import java.util.List;

/** Tutto Control a un tocco: si apre dal tasto sotto il nucleo o tenendo premuto in qualsiasi pagina. */
final class WatchMenu extends WatchList {
    interface Choice { void page(int page); void settings(android.view.View from); }

    /** Nello stesso ordine in cui si scorrono: vedi {@link WatchPages}. */
    private static final String[][] PAGES = { { "Nucleo", "nexus" }, { "Valori", "load" }, { "Audio", "volume" },
        { "Accensione", "power" }, { "Computer", "system" }, { "App", "apps" } };

    private final Choice choice;

    WatchMenu(NexusUi ui, int size, Choice choice) {
        super(ui, size, "Control");
        this.choice = choice;
    }

    void open(int current) {
        List<Row> rows = new ArrayList<>();
        for (int index = 0; index < PAGES.length; index++) {
            int page = index;
            rows.add(new Row(PAGES[index][0]).glyph(PAGES[index][1]).chosen(index == current).action(index == current ? "Pagina aperta" : "", () -> choice.page(page)));
        }
        rows.add(new Row("Impostazioni").glyph("tune").action("", () -> choice.settings(view())));
        show(rows);
        if (current > 1) center(current); else rewind();
    }
}