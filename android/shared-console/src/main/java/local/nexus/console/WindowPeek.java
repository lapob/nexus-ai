package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.WindowView;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.util.Base64;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;

/**
 * Guarda una sola finestra del PC finché la vista è davvero sullo schermo: un'immagine firmata ogni pochi secondi, tenuta
 * solo in memoria.
 */
final class WindowPeek {
    private static final long EVERY_MS = 5_000L, ASLEEP_MS = 700L;
    private static final ExecutorService DECODER = Executors.newSingleThreadExecutor(task -> {
        Thread thread = new Thread(task, "finestra-pc");
        thread.setDaemon(true);
        return thread;
    });

    private final ConsoleSession session;
    private final Handler main;
    private final WindowView view;
    private final BooleanSupplier awake;
    private final boolean small;
    private final Runnable next = this::look;
    private String id = "", label = "";
    private int turn;

    /** {@code small}: immagine leggera, per lo schermo dell'orologio. */
    WindowPeek(ConsoleSession session, Handler main, WindowView view, boolean small, BooleanSupplier awake) {
        this.session = session;
        this.main = main;
        this.view = view;
        this.small = small;
        this.awake = awake;
    }

    void open(String app, String name) {
        close();
        id = app;
        label = name;
        look();
    }

    void close() { id = ""; turn++; main.removeCallbacks(next); }

    private void look() {
        main.removeCallbacks(next);
        if (id.isEmpty()) return;
        if (!awake.getAsBoolean()) { main.postDelayed(next, ASLEEP_MS); return; }
        int asked = turn;
        session.requestWithProof("window-preview", "/api/presence/preview", json("applicationId", id, "small", small), result -> received(asked, result), true, () -> failed(asked, "offline"));
    }

    private void received(int asked, JSONObject result) {
        if (asked != turn) return;
        if (!result.optBoolean("ok")) { failed(asked, result.optString("reason")); return; }
        String picture = result.optString("jpeg");
        DECODER.execute(() -> {
            Bitmap decoded = null;
            try { byte[] bytes = Base64.decode(picture, Base64.DEFAULT); decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.length); } catch (Exception ignored) { }
            Bitmap ready = decoded;
            main.post(() -> {
                if (asked != turn) return;
                if (ready == null) { failed(asked, "offline"); return; }
                view.show(ready, "Finestra di " + label + " sul PC. Tocca per avvicinarla");
                main.postDelayed(next, EVERY_MS);
            });
        });
    }

    private void failed(int asked, String reason) {
        if (asked != turn) return;
        view.say(words(reason));
        main.postDelayed(next, EVERY_MS);
    }

    private static String words(String reason) {
        switch (reason) {
            case "minimized": return "È ridotta a icona. Portala davanti per vederla.";
            case "hidden": return "Questo programma non si lascia guardare.";
            case "busy": return "Il programma non risponde.";
            case "closed": return "Nessuna finestra aperta.";
            default: return "Il PC non ha risposto. Riprovo.";
        }
    }
}
