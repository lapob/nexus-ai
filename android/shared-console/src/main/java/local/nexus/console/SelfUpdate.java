package local.nexus.console;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Aggiornamento che arriva da solo, su telefono e orologio: si cerca e si scarica dal proprio PC anche con Control chiusa, il
 * pacchetto verificato resta su disco e, se Android lo permette, si installa mentre nessuno la usa. L'impronta si controlla
 * quando arriva e di nuovo quando si rilegge; la firma la controlla Android.
 */
final class SelfUpdate {
    static final class Kept {
        final String version, sha;
        final byte[] bytes, profile;
        Kept(String version, String sha, byte[] bytes, byte[] profile) { this.version = version; this.sha = sha; this.bytes = bytes; this.profile = profile; }
    }

    static final int NOTHING = 0, READY = 1, FAILED = 2;
    private static final String PREFS = "self-update", VERSION = "version", SHA = "sha", REFUSED = "refused", SESSION = "session";
    /** Appena posata non si tocca: chi l'ha chiusa può riaprirla subito. */
    static final long CALM_MS = 90_000L;
    private static volatile boolean open;
    private static volatile long leftAt;

    private SelfUpdate() { }

    static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    private static File file(Context context, String name) { return new File(context.getNoBackupFilesDir(), "update-" + name); }

    // #region Uso

    static void opened() { open = true; }

    static void left(Context context) {
        open = false;
        leftAt = SystemClock.elapsedRealtime();
        UpdateJob.keepLooking(context);
        if (!prefs(context).getString(VERSION, "").isEmpty()) UpdateJob.installSoon(context);
    }

    private static boolean inUse() { return open || leftAt > 0L && SystemClock.elapsedRealtime() - leftAt < CALM_MS; }

    // #endregion

    // #region Pacchetto

    static synchronized void keep(Context context, Kept update) {
        try {
            drop(context);
            Files.write(file(context, "apk").toPath(), update.bytes);
            if (update.profile != null) Files.write(file(context, "profile").toPath(), update.profile);
            prefs(context).edit().putString(VERSION, update.version).putString(SHA, update.sha).commit();
        } catch (IOException full) { drop(context); }
    }

    /** Il pacchetto già pronto, riverificato; null se manca, è rovinato o è già la versione installata. Mai sul filo dell'interfaccia. */
    static synchronized Kept kept(Context context) {
        String version = prefs(context).getString(VERSION, ""), sha = prefs(context).getString(SHA, "");
        if (version.isEmpty()) return null;
        try {
            byte[] bytes = Files.readAllBytes(file(context, "apk").toPath());
            File profile = file(context, "profile");
            if (!version.equals(plain(BuildConfig.VERSION_NAME)) && sha.equals(sha256(bytes)))
                return new Kept(version, sha, bytes, profile.exists() ? Files.readAllBytes(profile.toPath()) : null);
        } catch (Exception broken) { /* si riscarica */ }
        drop(context);
        return null;
    }

    static synchronized void drop(Context context) {
        prefs(context).edit().remove(VERSION).remove(SHA).commit();
        file(context, "apk").delete();
        file(context, "profile").delete();
    }

    private static String plain(String version) { return version.replaceAll("-.*$", ""); }

    static String sha256(byte[] bytes) throws Exception {
        StringBuilder value = new StringBuilder(64);
        for (byte item : MessageDigest.getInstance("SHA-256").digest(bytes)) value.append(String.format(Locale.ROOT, "%02x", item));
        return value.toString();
    }

    /** Pacchetto giusto o null: versione e impronta devono essere quelle annunciate. */
    static Kept verified(JSONObject delivery, String version, String expected) {
        try {
            byte[] bytes = Base64.decode(delivery.optString("data"), Base64.DEFAULT);
            if (version.equals(delivery.optString("versionName")) && expected.equals(sha256(bytes))) return new Kept(version, expected, bytes, CompileProfile.of(delivery));
        } catch (Exception ignored) { /* pacchetto non valido */ }
        return null;
    }

    // #endregion

    // #region Ricerca

    /** Una ricerca completa, con la credenziale e le strade dell'app. READY: su disco c'è una versione nuova. */
    static int look(Context context) {
        String token = new SecureTokenStore(context).read();
        if (token.isEmpty()) return NOTHING;
        String app = context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_WATCH) ? "app=wear&" : "";
        for (String road : LinkRoute.candidates(context, context.getSharedPreferences(serverPrefs(context), Context.MODE_PRIVATE).getString("serverUrl", ""))) {
            try {
                JSONObject news = get(context, road + "/api/console/control-update?" + app + "current=" + Uri.encode(BuildConfig.VERSION_NAME), token);
                String version = news.optString("latestVersion"), sha = news.optString("sha256").toLowerCase(Locale.ROOT);
                if (!news.optBoolean("available") || !sha.matches("[a-f0-9]{64}")) { drop(context); return NOTHING; }
                Kept ready = kept(context);
                if (ready != null && sha.equals(ready.sha)) return READY;
                Kept fresh = verified(get(context, road + "/api/console/control-update/package?" + app + "version=" + Uri.encode(version), token), version, sha);
                if (fresh == null) return FAILED;
                keep(context, fresh);
                return READY;
            } catch (Exception unreachable) { /* strada successiva */ }
        }
        return FAILED;
    }

    private static String serverPrefs(Context context) {
        return context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_WATCH) ? "local.nexus.console.WatchActivity" : "NativeMainActivity";
    }

    private static JSONObject get(Context context, String url, String token) throws Exception {
        HttpURLConnection connection = LinkRoute.open(context, url);
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setReadTimeout(60_000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            if (connection.getResponseCode() != 200) throw new IOException("HTTP");
            StringBuilder text = new StringBuilder();
            char[] part = new char[32 * 1024];
            try (InputStream stream = connection.getInputStream(); BufferedReader input = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                for (int read; (read = input.read(part)) > 0; ) text.append(part, 0, read);
            }
            return new JSONObject(text.toString());
        } finally { connection.disconnect(); }
    }

    // #endregion

    // #region Installazione

    /** Android accetta senza chiedere nulla solo se è stata Control a installare sé stessa; un rifiuto vale per quella versione. */
    static boolean automatic(Context context, String version) {
        PackageManager packages = context.getPackageManager();
        if (Build.VERSION.SDK_INT < 31 || !packages.canRequestPackageInstalls() || version.equals(prefs(context).getString(REFUSED, ""))) return false;
        try { return context.getPackageName().equals(packages.getInstallSourceInfo(context.getPackageName()).getInstallingPackageName()); }
        catch (Exception unknown) { return false; }
    }

    /** Solo se nessuno la sta usando e Android non deve chiedere nulla. */
    static void installAlone(Context context) {
        Kept update = kept(context);
        if (update == null || inUse() || !automatic(context, update.version)) return;
        try { commit(context, update, new Intent(context, SelfUpdateReceiver.class), prefs(context), SESSION); }
        catch (Exception refused) { refuse(context); }
    }

    /** Consegna ad Android nella sessione di Control; la risposta arriva solo a chi è indicato, dentro l'app. */
    static void commit(Context context, Kept update, Intent answer, SharedPreferences prefs, String sessionKey) throws Exception {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(params);
        prefs.edit().putInt(sessionKey, id).commit();
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (OutputStream out = session.openWrite("control.apk", 0, update.bytes.length)) {
                out.write(update.bytes);
                session.fsync(out);
            }
            CompileProfile.write(session, "control", update.profile, update.version, prefs);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(context, id, answer, flags).getIntentSender());
        }
    }

    static int session(Context context) { return prefs(context).getInt(SESSION, -1); }

    static void refuse(Context context) { prefs(context).edit().putString(REFUSED, prefs(context).getString(VERSION, "")).apply(); }

    // #endregion
}
