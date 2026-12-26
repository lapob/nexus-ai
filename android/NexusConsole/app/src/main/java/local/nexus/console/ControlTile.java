package local.nexus.console;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/**
 * Riquadro nelle impostazioni rapide: lo stesso stato del widget (l'ultimo visto da Control, con l'ora),
 * senza rete propria e senza azioni sul server. Acceso = server online all'ultimo contatto; un tocco apre
 * Control, dopo lo sblocco se il telefono è bloccato. Lo stato si rilegge a ogni apertura del pannello.
 */
public class ControlTile extends TileService {
    /** Dove porta il tocco dentro Control; null: dove si era. */
    protected String link() { return null; }

    @Override public void onStartListening() { render(); }

    @Override public void onClick() {
        if (isLocked()) unlockAndRun(this::open);
        else open();
    }

    // Android 14+ usa solo la variante PendingIntent; quella con Intent resta per Android 8–13, dove l'altra non esiste.
    @SuppressLint("StartActivityAndCollapseDeprecated")
    @SuppressWarnings("deprecation")
    private void open() {
        Intent launch = new Intent(this, NativeMainActivity.class);
        if (link() != null) launch.setAction(Intent.ACTION_VIEW).setData(android.net.Uri.parse(link()));
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 4102 + getClass().getSimpleName().length(), launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        } else {
            startActivityAndCollapse(launch);
        }
    }

    private void render() {
        SharedPreferences prefs = getSharedPreferences(ControlWidget.PREFS, MODE_PRIVATE);
        long at = prefs.getLong("at", 0L);
        show(prefs, at, at != 0L && prefs.getBoolean("online", false));
    }

    protected void show(SharedPreferences seen, long at, boolean online) {
        present("Server", R.drawable.ic_control_monochrome, online, at == 0L ? "Apri Control" : online ? "Online" : "Offline", at);
    }

    /** Acceso o spento lo dice il riquadro stesso; {@code state} resta ai lettori di schermo. {@code at}: ora dell'ultimo contatto, 0 per non dirla. */
    protected final void present(String label, int icon, boolean lit, String state, long at) {
        Tile tile = getQsTile();
        if (tile == null) return;
        String time = at == 0L ? "" : Formats.clock(at);
        tile.setLabel(label);
        tile.setIcon(Icon.createWithResource(this, icon));
        tile.setState(lit ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        if (Build.VERSION.SDK_INT >= 29) tile.setSubtitle(time.isEmpty() ? state : time);
        if (Build.VERSION.SDK_INT >= 30) tile.setStateDescription(time.isEmpty() ? state : state + ", ultimo contatto alle " + time);
        tile.updateTile();
    }
}
