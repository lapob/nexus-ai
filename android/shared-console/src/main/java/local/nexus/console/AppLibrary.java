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
 * quando cambia. Sul dispositivo restano un indice piccolo e un file per icona, già pronta da disegnare: all'apertura
 * si vedono subito quelle vere. Finché una non è pronta la lastra resta vuota, mai con un segno al posto suo.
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
        /** Icone che esistono ma non sono ancora in memoria. */
        final java.util.Set<String> later = new java.util.HashSet<>(), loading = new java.util.HashSet<>();
    }

    private static final long RETRY_MS = 20_000L;
    private static final int MAX_SIDE = 256;
    private final ConsoleSession session;
    private final Handler main;
    private final File folder;
    /** Icone da preparare subito: il telefono tutte, l'orologio solo le più usate e le altre mentre si scorre. */
    private final java.util.function.Predicate<String> wanted;
    private Content content = new Content();
    private boolean restored, loading, unreachable;
    private long retryAt;

    AppLibrary(ConsoleSession session, Handler main, android.content.Context context, java.util.function.Predicate<String> wanted) {
        this.wanted = wanted;
        this.session = session;
        this.main = main;
        // Non nella cache: Android la svuota quando vuole, e le icone andrebbero riscaricate.
        folder = new File(context.getFilesDir(), "app-library");
        new File(context.getCacheDir(), "app-library.json").delete();
    }

    Map<String, Item> items() { return content.items; }

    AppPlateDrawable.Icon icon(String id) { return content.icons.get(id); }

    /** Come {@link #icon(String)}, ma se l'icona non è pronta la prepara fuori dall'interfaccia e poi chiama {@code ready}. */
    AppPlateDrawable.Icon icon(String id, Runnable ready) {
        Content from = content;
        if (from.later.remove(id)) {
            from.loading.add(id);
            DECODER.execute(() -> {
                AppPlateDrawable.Icon icon = load(id);
                main.post(() -> { from.loading.remove(id); if (icon != null) from.icons.put(id, icon); if (from == content) ready.run(); });
            });
        }
        return from.icons.get(id);
    }

    private static final java.util.concurrent.ExecutorService DECODER = java.util.concurrent.Executors.newSingleThreadExecutor(task -> new Thread(task, "nexus-app-icons"));

    String revision() { return content.revision; }

    /** Segno disegnato da Control, solo per ciò che sul PC non ha un'icona; vuoto finché quella vera sta arrivando. */
    String glyph(String id) {
        if (content.revision.isEmpty() ? !unreachable : content.later.contains(id) || content.loading.contains(id)) return "";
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
                Content saved = read(new JSONObject(new String(Files.readAllBytes(new File(folder, "index.json").toPath()), StandardCharsets.UTF_8)));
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
            keep(result);
            Content next = read(result);
            main.post(() -> { loading = unreachable = false; publish(next, changed); });
        }), true, () -> { loading = false; unreachable = true; changed.run(); });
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
            String id = entry.optString("id");
            AppPlateDrawable.Icon icon = wanted.test(id) ? load(id) : null;
            if (icon != null) next.icons.put(id, icon); else if (!wanted.test(id)) next.later.add(id);
        }
        return next;
    }

    // #region Icone sul dispositivo

    private File picture(String id, String kind) { return new File(folder, id.replaceAll("[^A-Za-z0-9-]", "_") + "-" + Integer.toHexString(id.hashCode()) + kind); }

    /** Un file per icona e, per ultimo, l'indice: un'interruzione a metà lascia valida la raccolta di prima. */
    private void keep(JSONObject source) {
        JSONArray icons = source.optJSONArray("icons");
        if (source.optString("revision").isEmpty() || icons == null || !folder.isDirectory() && !folder.mkdirs()) return;
        try {
            java.util.Set<String> kept = new java.util.HashSet<>(java.util.Set.of("index.json"));
            JSONArray names = new JSONArray();
            for (int index = 0; index < icons.length(); index++) {
                JSONObject entry = icons.optJSONObject(index);
                if (entry == null) continue;
                String id = entry.optString("id");
                byte[] png = Base64.decode(entry.optString("png"), Base64.DEFAULT);
                File original = picture(id, ".png"), ready = picture(id, ".icon");
                if (!original.exists() || !java.util.Arrays.equals(Files.readAllBytes(original.toPath()), png)) { ready.delete(); write(original, png); }
                kept.add(original.getName());
                kept.add(ready.getName());
                names.put(new JSONObject().put("id", id));
            }
            JSONObject compact = new JSONObject().put("revision", source.optString("revision")).put("applications", source.optJSONArray("applications")).put("icons", names);
            write(new File(folder, "index.json"), compact.toString().getBytes(StandardCharsets.UTF_8));
            File[] all = folder.listFiles();
            if (all != null) for (File file : all) if (!kept.contains(file.getName())) file.delete();
        } catch (Exception full) { /* senza spazio si va avanti con ciò che c'è: alla prossima apertura si riscarica */ }
    }

    private static void write(File target, byte[] bytes) throws java.io.IOException {
        File draft = new File(target.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(draft)) { out.write(bytes); }
        if (!draft.renameTo(target)) throw new java.io.IOException("scrittura non riuscita");
    }

    /** L'icona già pronta; la prima volta si prepara dall'originale (ritaglio, colore, centro) e si mette da parte. */
    private AppPlateDrawable.Icon load(String id) {
        File ready = picture(id, ".icon");
        try { return AppPlateDrawable.Icon.read(Files.readAllBytes(ready.toPath())); } catch (Exception missing) { }
        try {
            Bitmap bitmap = decode(Files.readAllBytes(picture(id, ".png").toPath()));
            if (bitmap == null) return null;
            AppPlateDrawable.Icon icon = new AppPlateDrawable.Icon(bitmap);
            write(ready, icon.bytes());
            return icon;
        } catch (Exception missing) { return null; }
    }

    private static Bitmap decode(byte[] bytes) {
        try {
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, size);
            if (size.outWidth < 1 || size.outWidth > MAX_SIDE || size.outHeight < 1 || size.outHeight > MAX_SIDE) return null;
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException ignored) { return null; }
    }

    // #endregion

    private static void work(Runnable task) { new Thread(task, "nexus-app-library").start(); }
}
