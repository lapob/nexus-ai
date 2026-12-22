package local.nexus.console;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Widget della schermata home: stato del server (online, CPU, GPU, RAM).
 * Non fa rete: mostra l'ultimo stato che Control ha visto, con l'ora, e un tocco apre l'app. I valori
 * restano nelle preferenze private dell'app; nessun nome di macchina, solo "Server".
 */
public final class ControlWidget extends AppWidgetProvider {
    /** Ultimo stato visto da Control: condiviso con il riquadro delle impostazioni rapide (ControlTile). */
    static final String PREFS = "nexus_widget";
    private static final long MIN_INTERVAL_MS = 60_000L;

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
    }

    /** Dalla telemetria in primo piano: al massimo un aggiornamento al minuto. */
    static void recordSnapshot(Context context, JSONObject snapshot) {
        if (snapshot == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        // Il ritorno online dopo un'interruzione si registra subito, senza attendere l'intervallo minimo.
        boolean back = prefs.getLong("at", 0L) != 0L && !prefs.getBoolean("online", false);
        if (back) ServerDay.record(context, ServerDay.KIND_ONLINE, now);
        else if (now - prefs.getLong("at", 0L) < MIN_INTERVAL_MS) return;
        JSONObject cpu = snapshot.optJSONObject("cpu"), memory = snapshot.optJSONObject("memory"), activity = snapshot.optJSONObject("activity");
        prefs.edit()
            .putLong("at", now)
            .putLong("seenAt", now)
            .putInt("ai", AiPower.state(snapshot))
            .putBoolean("online", true)
            .putInt("cpu", cpu == null ? -1 : (int) Math.round(cpu.optDouble("percent", -1)))
            .putInt("gpu", activity == null ? -1 : (int) Math.round(activity.optDouble("gpuPercent", -1)))
            .putInt("ram", memory == null ? -1 : (int) Math.round(memory.optDouble("percent", -1)))
            .remove("image")
            .apply();
        refreshAll(context);
    }

    /** «Ultimo stato · 5 min fa» con i valori visti allora; vuoto se mai visto o più vecchio di due giorni. */
    static String lastKnown(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long seen = prefs.getLong("seenAt", 0L), age = System.currentTimeMillis() - seen;
        if (seen <= 0L || age < 0L || age > 48 * 3_600_000L) return "";
        int ai = prefs.getInt("ai", AiPower.UNKNOWN);
        return "Ultimo stato · " + Formats.ago(age) + "\n" + String.format(Locale.ITALIAN, "CPU %s · GPU %s · RAM %s",
            value(prefs.getInt("cpu", -1)), value(prefs.getInt("gpu", -1)), value(prefs.getInt("ram", -1)))
            + (ai == AiPower.READY ? " · AI accesa" : ai == AiPower.PAUSED ? " · AI spenta" : "");
    }

    /** Server perso (varco offline): il widget lo dice invece di mostrare numeri vecchi come attuali. */
    static void recordOffline(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("online", false)) return;
        prefs.edit().putBoolean("online", false).putLong("at", System.currentTimeMillis()).apply();
        ServerDay.record(context, ServerDay.KIND_OFFLINE, System.currentTimeMillis());
        refreshAll(context);
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, ControlWidget.class));
        if (ids != null && ids.length > 0) render(context, manager, ids);
    }

    private static void render(Context context, AppWidgetManager manager, int[] ids) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long at = prefs.getLong("at", 0L);
        boolean online = prefs.getBoolean("online", false);
        String status = at == 0L ? "Apri Control" : online ? "Online" : "Offline";
        String detail = at == 0L || !online ? "" : String.format(Locale.ITALIAN, "CPU %s · GPU %s · RAM %s",
            value(prefs.getInt("cpu", -1)), value(prefs.getInt("gpu", -1)), value(prefs.getInt("ram", -1)));
        String time = at == 0L ? "" : Formats.clock(at);

        Intent launch = new Intent(context, NativeMainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, 4101, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_control);
            views.setTextViewText(R.id.widget_status, status);
            views.setTextColor(R.id.widget_status, online ? 0xFF78ECE9 : 0xFFAEBBBC);
            views.setTextViewText(R.id.widget_detail, detail);
            views.setViewVisibility(R.id.widget_detail, detail.isEmpty() ? View.GONE : View.VISIBLE);
            views.setTextViewText(R.id.widget_time, time);
            views.setOnClickPendingIntent(R.id.widget_root, open);
            manager.updateAppWidget(id, views);
        }
    }

    private static String value(int percent) { return percent < 0 ? "—" : percent + "%"; }
}
