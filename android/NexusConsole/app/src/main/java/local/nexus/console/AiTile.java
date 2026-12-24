package local.nexus.console;

import android.content.SharedPreferences;

/** Riquadro «Motore AI»: l'ultimo stato visto, e un tocco porta dentro Control ad accenderlo o spegnerlo, dopo lo sblocco. */
public final class AiTile extends ControlTile {
    @Override protected String link() { return ConsoleNotifications.LINK_SECTION_PREFIX + "ai"; }

    @Override protected void show(SharedPreferences seen, long at, boolean online) {
        int ai = seen.getInt("ai", AiPower.UNKNOWN);
        boolean on = online && AiPower.canStop(ai);
        present("Motore AI", R.drawable.ic_tile_ai, on, at == 0L ? "Apri Control" : !online ? "PC spento" : on ? "Acceso" : AiPower.canStart(ai) ? "Spento" : "Da verificare", at);
    }
}
