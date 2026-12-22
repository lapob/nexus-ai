package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.SystemClock;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Icone originali dei programmi, lette dal PC una volta per avvio e tenute nella cache del telefono: alla prossima
 * apertura ci sono già dal primo fotogramma. Senza icona resta il segno disegnato da Control.
 */
final class AppIcons {
    private static final long RETRY_MS = 60_000L;
    private static final int MAX_SIDE = 256;
    private final ConsoleSession session;
    private final Handler main;
    private final File folder;
    private final Map<String, AppPlateDrawable.Icon> icons = new HashMap<>();
    private boolean restored, fetched;
    private long retryAt;

    AppIcons(ConsoleSession session, Handler main, File cache) {
        this.session = session;
        this.main = main;
        folder = new File(cache, "app-icons");
    }

    AppPlateDrawable.Icon get(String id) { return icons.get(id); }

    void load(Runnable changed) {
        if (!restored) {
            restored = true;
            work(() -> {
                Map<String, AppPlateDrawable.Icon> found = new HashMap<>();
                File[] files = folder.listFiles((parent, name) -> name.endsWith(".png"));
                if (files != null) for (File file : files) {
                    Bitmap bitmap = BitmapFactory.decodeFile(file.getPath());
                    if (bitmap != null) found.put(file.getName().replace(".png", ""), new AppPlateDrawable.Icon(bitmap));
                }
                // Se intanto è arrivata la risposta del PC, vale quella.
                main.post(() -> { if (!fetched) publish(found, changed); });
            });
        }
        long now = SystemClock.elapsedRealtime();
        if (fetched || now < retryAt || !session.signedIn()) return;
        retryAt = now + RETRY_MS;
        session.request("GET", "/api/presence/icons", null, true, result -> work(() -> {
            Map<String, AppPlateDrawable.Icon> found = receive(result.optJSONArray("icons"));
            if (!found.isEmpty()) main.post(() -> { fetched = true; publish(found, changed); });
        }), true, () -> { });
    }

    private void publish(Map<String, AppPlateDrawable.Icon> found, Runnable changed) {
        if (found.isEmpty()) return;
        icons.putAll(found);
        changed.run();
    }

    private Map<String, AppPlateDrawable.Icon> receive(JSONArray list) {
        Map<String, AppPlateDrawable.Icon> found = new HashMap<>();
        boolean writable = folder.isDirectory() || folder.mkdirs();
        if (list != null) for (int index = 0; index < list.length(); index++) {
            JSONObject entry = list.optJSONObject(index);
            String id = entry == null ? "" : entry.optString("id");
            // L'identificatore diventa un nome di file: solo lettere minuscole e trattini.
            if (!id.matches("[a-z-]{2,40}")) continue;
            try {
                byte[] png = Base64.decode(entry.optString("png"), Base64.DEFAULT);
                BitmapFactory.Options size = new BitmapFactory.Options();
                size.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(png, 0, png.length, size);
                if (size.outWidth < 1 || size.outWidth > MAX_SIDE || size.outHeight < 1 || size.outHeight > MAX_SIDE) continue;
                Bitmap bitmap = BitmapFactory.decodeByteArray(png, 0, png.length);
                if (bitmap == null) continue;
                found.put(id, new AppPlateDrawable.Icon(bitmap));
                if (writable) try (FileOutputStream out = new FileOutputStream(new File(folder, id + ".png"))) { out.write(png); }
            } catch (Exception ignored) { }
        }
        return found;
    }

    private static void work(Runnable task) { new Thread(task, "nexus-app-icons").start(); }
}
