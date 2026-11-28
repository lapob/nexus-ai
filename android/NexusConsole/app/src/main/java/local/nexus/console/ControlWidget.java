package local.nexus.console;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.File;
import java.util.Locale;

/**
 * Widget della schermata home: stato del server (online, CPU, GPU, RAM) e l'ultima immagine creata.
 * Non fa rete: mostra l'ultimo stato che Control ha visto, con l'ora, e un tocco apre l'app. I valori
 * restano nelle preferenze private dell'app; nessun nome di macchina, solo "Server".
 */
public final class ControlWidget extends AppWidgetProvider {
    private static final String PREFS = "nexus_widget";
    private static final long MIN_INTERVAL_MS = 60_000L;

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
    }

    /** Dalla telemetria in primo piano: al massimo un aggiornamento al minuto. */
    static void recordSnapshot(Context context, JSONObject snapshot) {
        if (snapshot == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (now - prefs.getLong("at", 0L) < MIN_INTERVAL_MS) return;
        JSONObject cpu = snapshot.optJSONObject("cpu"), memory = snapshot.optJSONObject("memory"), activity = snapshot.optJSONObject("activity");
        prefs.edit()
            .putLong("at", now)
            .putBoolean("online", true)
            .putInt("cpu", cpu == null ? -1 : (int) Math.round(cpu.optDouble("percent", -1)))
            .putInt("gpu", activity == null ? -1 : (int) Math.round(activity.optDouble("gpuPercent", -1)))
            .putInt("ram", memory == null ? -1 : (int) Math.round(memory.optDouble("percent", -1)))
            .apply();
        refreshAll(context);
    }

    /** Server perso (varco offline): il widget lo dice invece di mostrare numeri vecchi come attuali. */
    static void recordOffline(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("online", false)) return;
        prefs.edit().putBoolean("online", false).putLong("at", System.currentTimeMillis()).apply();
        refreshAll(context);
    }

    /** Nuova immagine salvata in galleria. */
    static void recordImage(Context context, File image) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("image", image == null ? "" : image.getName()).apply();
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
        String time = at == 0L ? "" : android.text.format.DateFormat.getTimeFormat(context).format(new java.util.Date(at));
        Bitmap image = latestImage(context, prefs.getString("image", ""));

        Intent launch = new Intent(context, NativeMainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, 4101, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent images = new Intent(NativeMainActivity.ACTION_CREATE_IMAGE).setClass(context, NativeMainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent create = PendingIntent.getActivity(context, 4102, images, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_control);
            views.setTextViewText(R.id.widget_status, status);
            views.setTextColor(R.id.widget_status, online ? 0xFF78ECE9 : 0xFFAEBBBC);
            views.setTextViewText(R.id.widget_detail, detail);
            views.setViewVisibility(R.id.widget_detail, detail.isEmpty() ? View.GONE : View.VISIBLE);
            views.setTextViewText(R.id.widget_time, time);
            if (image != null) {
                views.setImageViewBitmap(R.id.widget_image, image);
                views.setViewVisibility(R.id.widget_image, View.VISIBLE);
            } else views.setViewVisibility(R.id.widget_image, View.GONE);
            views.setOnClickPendingIntent(R.id.widget_root, open);
            views.setOnClickPendingIntent(R.id.widget_create, create);
            manager.updateAppWidget(id, views);
        }
    }

    private static String value(int percent) { return percent < 0 ? "—" : percent + "%"; }

    /** Miniatura piccola (≈ 256 px): le RemoteViews hanno un limite di memoria per i bitmap. */
    private static Bitmap latestImage(Context context, String name) {
        File directory = new File(context.getFilesDir(), "images");
        File file = name == null || !name.matches("img-\\d+\\.png") ? null : new File(directory, name);
        if (file == null || !file.isFile()) {
            File[] files = directory.listFiles((dir, candidate) -> candidate.matches("img-\\d+\\.png"));
            if (files == null || files.length == 0) return null;
            java.util.Arrays.sort(files, (a, b) -> b.getName().compareTo(a.getName()));
            file = files[0];
        }
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (options.inSampleSize * 2) >= 256) options.inSampleSize *= 2;
        return BitmapFactory.decodeFile(file.getAbsolutePath(), options);
    }
}
