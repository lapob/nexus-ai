package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Spegnimento a tempo: si sceglie tra quanto, il PC conta da solo e avvisa un minuto prima. */
final class WatchTimer extends WatchList {
    interface Choice { void after(int minutes); void cancel(); }

    private static final int[] MINUTES = { 15, 30, 45, 60, 90, 120, 180 };
    private static final long LAST_CHANCE_MS = 8_000L;
    private final Choice choice;

    WatchTimer(NexusUi ui, int size, Choice choice) {
        super(ui, size, "Spegni il PC tra");
        this.choice = choice;
    }

    void open(JSONObject snapshot) {
        List<Row> rows = new ArrayList<>();
        String planned = planned(snapshot);
        if (!planned.isEmpty()) rows.add(new Row("Non spegnere").glyph("stop").detail(planned.replaceFirst("^.*alle", "Timer alle")).chosen(true).action("Tocca per fermare il timer", choice::cancel));
        for (int minutes : MINUTES)
            rows.add(new Row(length(minutes)).glyph("timer").detail("Alle " + Formats.clock(System.currentTimeMillis() + minutes * 60_000L)).action("", () -> choice.after(minutes)));
        show(rows);
        rewind();
    }

    /** «Si spegne alle 23:30»; vuoto se non c'è un timer. L'ora è quella del PC portata su questo orologio. */
    static String planned(JSONObject snapshot) {
        JSONObject pending = PcPower.pending(snapshot);
        long left = PcPower.serverLeft(snapshot, pending);
        // Nell'ultimo minuto conta Windows: finché c'è tempo per fermarlo, l'ora resta visibile.
        if (pending == null || "idle".equals(pending.optString("mode")) || left < LAST_CHANCE_MS) return "";
        return ("restart".equals(pending.optString("action")) ? "Si riavvia alle " : "Si spegne alle ")
            + Formats.clock(System.currentTimeMillis() + left);
    }

    static String length(int minutes) {
        if (minutes < 60) return minutes + " minuti";
        String hours = minutes / 60 == 1 ? "1 ora" : minutes / 60 + " ore";
        return minutes % 60 == 0 ? hours : hours + " e mezza";
    }
}