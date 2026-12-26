package local.nexus.console;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

/**
 * L'ultimo stato del PC visto da questo dispositivo: Control si apre già sulla sua pagina invece che su una schermata di
 * attesa. Sta nella cartella privata esclusa dai backup, vale mezza giornata e si butta appena il PC non risponde più o
 * l'accesso finisce: in quei casi all'apertura non c'è nulla di vero da mostrare.
 */
final class LastState {
    private static final long KEEP_MS = 12 * 3_600_000L;
    private static final int MAX_BYTES = 512 * 1024;

    private LastState() { }

    private static File file(Context context) { return new File(context.getNoBackupFilesDir(), "last-state.json"); }

    static void keep(Context context, JSONObject snapshot) {
        if (snapshot == null) return;
        String text = snapshot.toString();
        File target = file(context);
        new Thread(() -> {
            synchronized (LastState.class) {
                File part = new File(target.getPath() + ".part");
                try {
                    Files.write(part.toPath(), text.getBytes(StandardCharsets.UTF_8));
                    Files.move(part.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
                } catch (Exception ignored) { part.delete(); }
            }
        }, "nexus-last-state").start();
    }

    /** Null se non c'è, è troppo vecchio o non si legge. */
    static JSONObject read(Context context) {
        File file = file(context);
        long age = System.currentTimeMillis() - file.lastModified();
        if (!file.isFile() || age < 0 || age > KEEP_MS || file.length() > MAX_BYTES) return null;
        try { return new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8)); }
        catch (Exception ignored) { return null; }
    }

    static long at(Context context) { return file(context).lastModified(); }

    static void forget(Context context) { synchronized (LastState.class) { file(context).delete(); } }
}