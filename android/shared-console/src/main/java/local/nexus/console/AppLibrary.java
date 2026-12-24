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
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Programmi e giochi del PC con le loro icone originali. Il PC dice a che revisione è la raccolta: si scarica solo
 * quando cambia e resta nella cache, così alla prossima apertura è già completa dal primo fotogramma.
 */
final class AppLibrary {
    static final class Item {
        final String label;
        final boolean game;

        Item(String label, boolean game) { this.label = label; this.game = game; }
    }

    private static final class Content {
        String revision = "";
        final Map<String, Item> items = new LinkedHashMap<>();
        final Map<String, AppPlateDrawable.Icon> icons = new HashMap<>();
        /** Icone non ancora preparate: si leggono quando la loro riga compare. */
        final Map<String, String> later = new HashMap<>();
    }

    private static final long RETRY_MS = 20_000L;
    private static final int MAX_SIDE = 256;
    private final ConsoleSession session;
    private final Handler main;
    private final File file;
    /** Icone da preparare subito: il telefono tutte, l'orologio solo le più usate e le altre mentre si scorre. */
    private final java.util.function.Predicate<String> wanted;
    private Content content = new Content();
    private boolean restored, loading;
    private long retryAt;

    AppLibrary(ConsoleSession session, Handler main, File cache, java.util.function.Predicate<String> wanted) {
        this.wanted = wanted;
        this.session = session;
        this.main = main;
        file = new File(cache, "app-library.json");
    }

    Map<String, Item> items() { return content.items; }

    AppPlateDrawable.Icon icon(String id) { return content.icons.get(id); }

    /** Come {@link #icon(String)}, ma se l'icona non è pronta la prepara fuori dall'interfaccia e poi chiama {@code ready}. */
    AppPlateDrawable.Icon icon(String id, Runnable ready) {
        Content from = content;
        String png = from.later.remove(id);
        if (png != null) DECODER.execute(() -> {
            Bitmap bitmap = decode(png);
            if (bitmap == null) return;
            AppPlateDrawable.Icon icon = new AppPlateDrawable.Icon(bitmap);
            main.post(() -> { from.icons.put(id, icon); if (from == content) ready.run(); });
        });
        return from.icons.get(id);
    }

    private static final java.util.concurrent.ExecutorService DECODER = java.util.concurrent.Executors.newSingleThreadExecutor(task -> new Thread(task, "nexus-app-icons"));

    String revision() { return content.revision; }

    /** Segno disegnato da Control, finché l'icona vera non è arrivata. */
    String glyph(String id) {
        switch (id) {
            case "nexusnxs": return "nexus";
            case "notepad": return "note";
            case "vscode": return "code";
            case "amd-software": return "gpu";
            case "claude": case "brave": case "chrome": case "vlc": case "obs": case "terminal": case "supremo": return id;
            case "server-console": return "system";
            default:
                Item item = content.items.get(id);
                return item != null && item.game ? "game" : "apps";
        }
    }

    /** La raccolta dell'ultima volta, letta dalla cache fuori dal thread dell'interfaccia. */
    void restore(Runnable changed) {
        if (restored) return;
        restored = true;
        work(() -> {
            try {
                Content saved = read(new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8)));
                main.post(() -> { if (content.revision.isEmpty()) publish(saved, changed); });
            } catch (Exception ignored) { }
        });
    }

    void sync(String revision, Runnable changed) {
        long now = SystemClock.elapsedRealtime();
        if (revision.isEmpty() || revision.equals(content.revision) || loading || now < retryAt) return;
        loading = true;
        retryAt = now + RETRY_MS;
        session.request("GET", "/api/presence/library", null, true, result -> work(() -> {
            Content next = read(result);
            main.post(() -> { loading = false; publish(next, changed); });
            if (next.revision.isEmpty()) return;
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(result.toString().getBytes(StandardCharsets.UTF_8)); }
            catch (Exception ignored) { }
        }), true, () -> loading = false);
    }

    private void publish(Content next, Runnable changed) {
        if (next.revision.isEmpty()) return;
        content = next;
        changed.run();
    }

    private Content read(JSONObject source) {
        Content next = new Content();
        next.revision = source.optString("revision");
        JSONArray applications = source.optJSONArray("applications"), icons = source.optJSONArray("icons");
        if (applications != null) for (int index = 0; index < applications.length(); index++) {
            JSONObject entry = applications.optJSONObject(index);
            if (entry == null || entry.optString("id").isEmpty()) continue;
            next.items.put(entry.optString("id"), new Item(entry.optString("label"), "game".equals(entry.optString("kind"))));
        }
        if (icons != null) for (int index = 0; index < icons.length(); index++) {
            JSONObject entry = icons.optJSONObject(index);
            if (entry == null) continue;
            if (!wanted.test(entry.optString("id"))) { next.later.put(entry.optString("id"), entry.optString("png")); continue; }
            Bitmap bitmap = decode(entry.optString("png"));
            if (bitmap != null) next.icons.put(entry.optString("id"), new AppPlateDrawable.Icon(bitmap));
        }
        return next;
    }

    private static Bitmap decode(String png) {
        try {
            byte[] bytes = Base64.decode(png, Base64.DEFAULT);
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, size);
            if (size.outWidth < 1 || size.outWidth > MAX_SIDE || size.outHeight < 1 || size.outHeight > MAX_SIDE) return null;
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException ignored) { return null; }
    }

    private static void work(Runnable task) { new Thread(task, "nexus-app-library").start(); }
}
