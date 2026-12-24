package local.nexus.console;

import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.util.Base64;

import org.json.JSONObject;

import java.io.OutputStream;

/**
 * Profilo di compilazione che arriva con l'aggiornamento: Android prepara il codice già durante l'installazione, così
 * la prima apertura è veloce come le successive. È solo un aiuto: si prova una volta per versione, e se Android
 * rifiutasse quel tentativo il successivo parte senza.
 */
final class CompileProfile {
    private static final String TRIED = "profileTried";

    private CompileProfile() { }

    static byte[] of(JSONObject delivery) {
        try { return Base64.decode(delivery.optString("profile"), Base64.DEFAULT); } catch (IllegalArgumentException broken) { return new byte[0]; }
    }

    /** Accanto a `name`.apk, nella stessa sessione d'installazione. */
    static void write(PackageInstaller.Session session, String name, byte[] profile, String version, SharedPreferences prefs) throws java.io.IOException {
        if (Build.VERSION.SDK_INT < 31 || profile == null || profile.length == 0 || version.equals(prefs.getString(TRIED, ""))) return;
        prefs.edit().putString(TRIED, version).commit();
        try (OutputStream out = session.openWrite(name + ".dm", 0, profile.length)) {
            out.write(profile);
            session.fsync(out);
        }
    }
}
