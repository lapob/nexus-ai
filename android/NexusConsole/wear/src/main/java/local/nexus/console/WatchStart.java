package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.ArrayList;
import java.util.List;

/** Da quale pagina parte Control: vale all'apertura e quando si rientra dal tasto dell'orologio. */
final class WatchStart extends WatchList {
    private static final String KEY = "startPage";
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
                .action(index == now ? "Scelta" : "", () -> { prefs(ui.context()).edit().putInt(KEY, page).apply(); done.run(); }));
        }
        show(rows);
        if (now > 1) center(now); else rewind();
    }

    static int page(Context context) { return Math.max(0, Math.min(WatchPages.COUNT - 1, prefs(context).getInt(KEY, WatchPages.CORE))); }

    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(WatchActivity.PREFERENCES, Context.MODE_PRIVATE); }
}