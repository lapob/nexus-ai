package local.nexus.console;

import android.content.SharedPreferences;

/** Riquadro «App del PC»: apre direttamente l'elenco delle app da aprire e chiudere. */
public final class AppsTile extends ControlTile {
    @Override protected String link() { return ConsoleNotifications.LINK_SECTION_PREFIX + "apps"; }

    @Override protected void show(SharedPreferences seen, long at, boolean online) {
        present("App del PC", R.drawable.ic_tile_apps, online, at == 0L ? "Apri Control" : online ? "Apri e chiudi" : "PC spento", 0L);
    }
}
