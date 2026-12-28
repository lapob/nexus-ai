package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.ArrayList;
import java.util.List;

/** Da quale pagina parte Control: vale all'apertura e quando si rientra dal tasto dell'orologio. */
final class WatchStart extends WatchList {
    /** Si ricorda il nome, così l'ordine delle pagine può cambiare. */
    private static final String KEY = "opensOn";
    /** Le versioni di prima ricordavano il posto: ecco che cosa c'era in ciascuno. */
    private static final String[] PAST_KEYS = { "firstPage", "startPage" };
    private static final String[][] PAST = { { "Nucleo", "Valori", "Audio", "Computer", "App" }, { "Nucleo", "Valori", "Audio", "Nucleo", "Computer", "App" } };
    private final Runnable done;

    WatchStart(NexusUi ui, int size, Runnable done) {
        super(ui, size, "Si apre su");
        this.done = done;
    }

    void open() {
        int now = page(ui.context());
        List<Row> rows = new ArrayList<>();
        for (int index = 0; index < WatchMenu.PAGES.length; index++) {
            int page = index;
            rows.add(new Row(WatchMenu.PAGES[index][0]).glyph(WatchMenu.PAGES[index][1]).chosen(index == now)
                .action(index == now ? "Scelta" : "", () -> { prefs(ui.context()).edit().putString(KEY, WatchMenu.PAGES[page][0]).apply(); done.run(); }));
        }
        show(rows);
        if (now > 1) center(now); else rewind();
    }

    static int page(Context context) {
        String name = prefs(context).getString(KEY, "");
        for (int past = 0; past < PAST.length && name.isEmpty(); past++) {
            int place = prefs(context).getInt(PAST_KEYS[past], -1);
            if (place >= 0 && place < PAST[past].length) name = PAST[past][place];
        }
        // Valori e comandi del PC ora stanno insieme.
        if (name.equals("Valori") || name.equals("Computer")) name = WatchMenu.PAGES[WatchPages.PC][0];
        for (int page = 0; page < WatchMenu.PAGES.length; page++) if (WatchMenu.PAGES[page][0].equals(name)) return page;
        return WatchPages.PC;
    }

    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(WatchActivity.PREFERENCES, Context.MODE_PRIVATE); }
}