package local.nexus.console;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

import java.util.Date;

/**
 * Riquadro nelle impostazioni rapide: lo stesso stato del widget (l'ultimo visto da Control, con l'ora),
 * senza rete propria e senza azioni sul server. Acceso = server online all'ultimo contatto; un tocco apre
 * Control, dopo lo sblocco se il telefono è bloccato. Lo stato si rilegge a ogni apertura del pannello.
 */
public final class ControlTile extends TileService {
    @Override public void onStartListening() { render(); }

    @Override public void onClick() {
        if (isLocked()) unlockAndRun(this::open);
        else open();
    }

    // Android 14+ usa solo la variante PendingIntent; quella con Intent resta per Android 8–13, dove l'altra non esiste.
    @SuppressLint("StartActivityAndCollapseDeprecated")
    @SuppressWarnings("deprecation")
    private void open() {
        Intent launch = new Intent(this, NativeMainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 4102, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        } else {
            startActivityAndCollapse(launch);
        }
    }

    private void render() {
        Tile tile = getQsTile();
        if (tile == null) return;
        SharedPreferences prefs = getSharedPreferences(ControlWidget.PREFS, MODE_PRIVATE);
        long at = prefs.getLong("at", 0L);
        boolean online = at != 0L && prefs.getBoolean("online", false);
        String state = at == 0L ? "Apri Control" : online ? "Online" : "Offline";
        String time = at == 0L ? "" : android.text.format.DateFormat.getTimeFormat(this).format(new Date(at));
        tile.setLabel("Server");
        tile.setIcon(Icon.createWithResource(this, R.drawable.ic_control_monochrome));
        tile.setState(online ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        if (Build.VERSION.SDK_INT >= 29) tile.setSubtitle(time.isEmpty() ? state : state + " · " + time);
        if (Build.VERSION.SDK_INT >= 30) tile.setStateDescription(time.isEmpty() ? state : state + ", ultimo contatto alle " + time);
        tile.updateTile();
    }
}
