package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.view.View;

import java.util.ArrayList;
import java.util.List;

/** Tutto Control a un tocco: si tira fuori scorrendo verso destra dal nucleo, o tenendo premuto ovunque. */
final class WatchMenu extends WatchList {
    interface Choice { void page(int page); void settings(View from); void app(String id); boolean canSwitch(); void switcher(); List<Row> favourites(); }

    /** Nello stesso ordine in cui si scorrono (vedi {@link WatchPages}): prima ciò che si comanda, poi ciò che si legge, in fondo l'elenco lungo. */
    static final String[][] PAGES = { { "Nucleo", "nexus" }, { "Audio", "volume" }, { "Computer", "system" },
        { "Valori", "load" }, { "App", "apps" } };

    private final Choice choice;

    WatchMenu(NexusUi ui, int size, Choice choice) {
        super(ui, size, "");
        this.choice = choice;
    }

    private int current;

    void open(int page) {
        current = page;
        refresh();
        if (current > 1) center(current); else rewind();
    }

    /** Le app cambiano mentre il menu è aperto: icone, stato e scelta restano quelli di adesso. */
    void refresh() {
        List<Row> rows = new ArrayList<>();
        for (int index = 0; index < PAGES.length; index++) {
            int page = index;
            rows.add(new Row(PAGES[index][0]).glyph(PAGES[index][1]).chosen(index == current)
                .action(index == current ? "Pagina aperta" : "", () -> choice.page(page)));
        }
        if (choice.canSwitch()) rows.add(new Row("Passa a…").glyph("front").action("", choice::switcher));
        // Le app più usate si aprono da qualunque pagina, senza cercarle nell'elenco.
        rows.addAll(choice.favourites());
        rows.add(new Row("Impostazioni").glyph("tune").action("", () -> choice.settings(view())));
        show(rows);
    }
}