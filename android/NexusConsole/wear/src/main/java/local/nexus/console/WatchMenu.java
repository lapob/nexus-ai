package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.view.View;

import java.util.ArrayList;
import java.util.List;

/** Tutto Control a un tocco, con lo stato di ogni pagina: si apre dal tasto sotto il nucleo o tenendo premuto. */
final class WatchMenu extends WatchList {
    interface Choice { void page(int page); void settings(View from); void app(String id); List<Row> favourites(); }
    interface Summary { String of(int page); }

    /** Nello stesso ordine in cui si scorrono: vedi {@link WatchPages}. */
    static final String[][] PAGES = { { "Nucleo", "nexus" }, { "Valori", "load" }, { "Audio", "volume" },
        { "Accensione", "power" }, { "Computer", "system" }, { "App", "apps" } };

    private final Choice choice;
    private final Summary summary;

    WatchMenu(NexusUi ui, int size, Choice choice, Summary summary) {
        super(ui, size, "Control");
        this.choice = choice;
        this.summary = summary;
    }

    void open(int current) {
        List<Row> rows = new ArrayList<>();
        for (int index = 0; index < PAGES.length; index++) {
            int page = index;
            rows.add(new Row(PAGES[index][0]).glyph(PAGES[index][1]).detail(summary.of(index)).chosen(index == current)
                .action(index == current ? "Pagina aperta" : "", () -> choice.page(page)));
        }
        // Le app più usate si aprono da qualunque pagina, senza cercarle nell'elenco.
        rows.addAll(choice.favourites());
        rows.add(new Row("Impostazioni").glyph("tune").action("", () -> choice.settings(view())));
        show(rows);
        if (current > 1) center(current); else rewind();
    }
}