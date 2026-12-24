package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.Context;

import java.util.List;

/** Ciò che si regola di rado, in un posto solo: pagina iniziale, vibrazione, aggiornamenti e la strada che porta al PC. */
final class WatchSettings extends WatchList {
    private final Runnable updates, start;
    private String note = "", link = "";

    WatchSettings(NexusUi ui, int size, Runnable updates, Runnable start) {
        super(ui, size, "Impostazioni");
        this.updates = updates;
        this.start = start;
    }

    void open(ConsoleSession session) {
        link = road(ui.context(), session.connectionCandidates().get(0));
        draw();
        rewind();
    }

    /** Racconto della ricerca di aggiornamenti; vuoto: la versione installata. */
    void setNote(String value) {
        if (value.equals(note)) return;
        note = value;
        draw();
    }

    private void draw() {
        show(List.of(
            new Row("Si apre su").glyph("front").detail(WatchMenu.PAGES[WatchStart.page(ui.context())][0]).action("Tocca per cambiarla", start),
            new Row("Vibrazione").glyph("pulse").detail(capital(WatchTouch.name())).action("Tocca per cambiarla", () -> { WatchTouch.change(ui.context()); draw(); }),
            new Row("Aggiornamenti").glyph("update").detail(note.isEmpty() ? "Versione " + BuildConfig.VERSION_NAME : note).action("Tocca per cercarli", updates),
            new Row("Collegamento").glyph("network").detail(link)));
    }

    /** L'ingresso che ha risposto per ultimo dice da dove si passa. */
    private static String road(Context context, String entry) {
        if (entry.equals(HomeLink.url(context))) return "Wi-Fi di casa";
        return LinkRoute.throughPhone(context) != null ? "Tramite il telefono" : "Rete privata";
    }

    private static String capital(String value) { return Character.toUpperCase(value.charAt(0)) + value.substring(1); }
}