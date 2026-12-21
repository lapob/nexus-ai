package local.nexus.console;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Ascolto degli eventi server con l'app in background, senza servizi
 * persistenti né FCM. Un job JobScheduler tiene un long-poll autenticato:
 * la prima sessione dopo l'uscita dall'app dura pochi minuti (le generazioni
 * lunghe finiscono lì), poi le riprese si diradano con backoff fino a 30 min.
 * Doze e Battery Saver possono ritardare le riprese: è un compromesso voluto.
 */
public final class NotificationWatchJob extends JobService {
    static final int JOB_ID = 4201;
    private static final long WAIT_MS = 50_000L;
    private static final long FIRST_SESSION_MS = 8 * 60_000L;
    private static final long[] BACKOFF_MS = { 0L, 60_000L, 2 * 60_000L, 5 * 60_000L, 10 * 60_000L, 15 * 60_000L, 30 * 60_000L };

    private volatile boolean stopped;
    private volatile HttpURLConnection active;

    /** Avvia l'ascolto dopo l'uscita dall'app; senza permesso o sessione non pianifica nulla. */
    static void start(Context context) {
        if (!ConsoleNotifications.canPost(context)) return;
        ConsoleNotifications.markBackground(context);
        schedule(context, 3_000L);
    }

    /** Control aperto e connesso: il ritorno del PC si vede già, nessun «PC acceso» in sospeso. */
    static void markReachable(Context context) {
        SharedPreferences prefs = ConsoleNotifications.prefs(context);
        if (prefs.contains("pcLostAt")) prefs.edit().remove("pcLostAt").apply();
    }

    static void cancel(Context context) {
        context.getSystemService(JobScheduler.class).cancel(JOB_ID);
    }

    private static void schedule(Context context, long delayMs) {
        long latency = Math.max(0L, delayMs);
        JobInfo.Builder builder = new JobInfo.Builder(JOB_ID, new ComponentName(context, NotificationWatchJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setMinimumLatency(latency)
            // Senza scadenza Android 15+ applica la "flessibilità" e può rinviare
            // il job di molti minuti: la scadenza limita il ritardo, non lo anticipa.
            .setOverrideDeadline(latency + Math.max(30_000L, latency / 4))
            .setBackoffCriteria(60_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .setPersisted(false);
        // Solo la sessione subito dopo l'uscita dall'app è "attesa" dall'utente.
        if (android.os.Build.VERSION.SDK_INT >= 33) builder.setPriority(latency <= 5_000L ? JobInfo.PRIORITY_HIGH : JobInfo.PRIORITY_DEFAULT);
        context.getSystemService(JobScheduler.class).schedule(builder.build());
    }

    @Override public boolean onStartJob(JobParameters params) {
        // «Chiedi a NexusNXS» dalla notifica: stesso JobService, job separato e non persistente.
        if (params.getJobId() == ControlAsk.JOB_ID) {
            Context context = getApplicationContext();
            new Thread(() -> { ControlAsk.answer(context, params.getExtras()); jobFinished(params, false); }, "nexus-ask").start();
            return true;
        }
        if (ConsoleNotifications.appInForeground) return false;
        stopped = false;
        new Thread(() -> run(params), "nexus-notification-watch").start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (params.getJobId() == ControlAsk.JOB_ID) {
            ControlAsk.showError(getApplicationContext(), "Android ha interrotto la richiesta: riprova.");
            return false;
        }
        stopped = true;
        HttpURLConnection connection = active;
        if (connection != null) connection.disconnect();
        // Il sistema ripianifica con il backoff dichiarato.
        return !ConsoleNotifications.appInForeground;
    }

    private void run(JobParameters params) {
        Context context = getApplicationContext();
        SharedPreferences prefs = ConsoleNotifications.prefs(context);
        int step = prefs.getInt("backoffStep", 0);
        long budget = step == 0 ? FIRST_SESSION_MS : WAIT_MS + 5_000L;
        long deadline = System.currentTimeMillis() + budget;
        boolean keepWatching = true;
        boolean delivered = false;
        boolean unreachable = false;
        String token = new SecureTokenStore(context).read();
        if (token.isEmpty()) keepWatching = false;
        while (keepWatching && !stopped && !ConsoleNotifications.appInForeground && System.currentTimeMillis() < deadline) {
            // Contatto perso in precedenza: prima di mettersi in ascolto si verifica subito se il PC si è
            // riacceso (altrimenti l'avviso arriverebbe solo alla fine della prima attesa lunga).
            if (prefs.getLong("pcLostAt", 0L) > 0L) checkPcBack(context, token);
            long remaining = deadline - System.currentTimeMillis();
            int outcome = poll(context, token, Math.max(1_000L, Math.min(WAIT_MS, remaining - 2_000L)));
            if (outcome == POLL_UNAUTHORIZED) keepWatching = false;
            else if (outcome == POLL_FAILED) { unreachable = true; break; }
            else if (outcome == POLL_DELIVERED) delivered = true;
        }
        if (stopped) return;
        long lostAt = prefs.getLong("pcLostAt", 0L);
        if (unreachable && lostAt == 0L) prefs.edit().putLong("pcLostAt", lostAt = System.currentTimeMillis()).apply();
        jobFinished(params, false);
        if (!keepWatching || ConsoleNotifications.appInForeground) return;
        int next = delivered ? 1 : Math.min(step + 1, BACKOFF_MS.length - 1);
        // PC irraggiungibile: controlli più fitti per accorgersi presto della riaccensione (una connessione di
        // pochi secondi ogni 2 min per 2 ore, poi ogni 5 min fino a 12 ore; oltre si torna al ritmo normale).
        if (unreachable && lostAt > 0L) {
            long lostFor = System.currentTimeMillis() - lostAt;
            if (lostFor < 2 * 60 * 60_000L) next = Math.min(next, 2);
            else if (lostFor < 12 * 60 * 60_000L) next = Math.min(next, 3);
        }
        prefs.edit().putInt("backoffStep", next).apply();
        schedule(context, BACKOFF_MS[next]);
    }

    /**
     * Il server risponde di nuovo: notifica «PC acceso» solo se Windows è ripartito dopo la perdita del contatto
     * (uptime del PC), così un telefono tornato in rete o un server riavviato non fanno scattare l'avviso.
     */
    /** Quanto è rimasto spento, dal registro accensioni del server (voce di questo avvio); 0 se non c'è. */
    static long offlineFor(JSONObject snapshot, long bootAt) {
        JSONObject power = snapshot.optJSONObject("power");
        org.json.JSONArray history = power == null ? null : power.optJSONArray("history");
        JSONObject latest = history == null ? null : history.optJSONObject(0);
        if (latest == null || Math.abs(latest.optLong("onAt") - bootAt) > 10 * 60_000L) return 0L;
        return Math.max(0L, latest.optLong("offlineMs"));
    }

    static void checkPcBack(Context context, String token) {
        SharedPreferences prefs = ConsoleNotifications.prefs(context);
        long lostAt = prefs.getLong("pcLostAt", 0L);
        if (lostAt <= 0L) return;
        for (String candidate : candidates(context)) {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(candidate + "/api/system/telemetry").openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(4_000);
                connection.setReadTimeout(10_000);
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("Authorization", "Bearer " + token);
                if (connection.getResponseCode() != 200) continue;
                StringBuilder text = new StringBuilder();
                try (InputStream stream = connection.getInputStream();
                     BufferedReader input = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line; while ((line = input.readLine()) != null && text.length() < 512 * 1024) text.append(line);
                }
                JSONObject snapshot = new JSONObject(text.toString());
                long uptime = snapshot.optLong("uptimeSeconds", -1L);
                prefs.edit().remove("pcLostAt").apply();
                if (uptime < 0L) return;
                long bootAt = System.currentTimeMillis() - uptime * 1000L;
                // Margine di un minuto per l'orologio del telefono e per l'istante in cui il contatto si è perso.
                if (bootAt < lostAt - 60_000L) return;
                JSONObject service = snapshot.optJSONObject("nexusService");
                ConsoleNotifications.showPcOnline(context, bootAt, offlineFor(snapshot, bootAt), Formats.aiPaused(service));
                return;
            } catch (Exception ignored) {
                // Candidato non raggiungibile: si prova il successivo.
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
    }

    private static final int POLL_EMPTY = 0, POLL_DELIVERED = 1, POLL_FAILED = 2, POLL_UNAUTHORIZED = 3;

    private int poll(Context context, String token, long waitMs) {
        StringBuilder query = new StringBuilder("/api/notifications/events?wait=").append(waitMs);
        long cursor = ConsoleNotifications.cursor(context);
        String instance = ConsoleNotifications.instance(context);
        if (cursor >= 0 && !instance.isEmpty()) query.append("&since=").append(cursor).append("&instance=").append(instance);
        for (String candidate : candidates(context)) {
            if (stopped) return POLL_FAILED;
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(candidate + query).openConnection();
                active = connection;
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(4_000);
                connection.setReadTimeout((int) waitMs + 15_000);
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("Authorization", "Bearer " + token);
                int status = connection.getResponseCode();
                if (status == 401 || status == 403) return POLL_UNAUTHORIZED;
                if (status != 200) continue;
                StringBuilder text = new StringBuilder();
                try (InputStream stream = connection.getInputStream();
                     BufferedReader input = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line; while ((line = input.readLine()) != null) text.append(line);
                }
                JSONObject result = new JSONObject(text.toString());
                int shown = ConsoleNotifications.deliver(context, result, false);
                if (ConsoleNotifications.takeUpdatePreview()) showUpdatePreview(context, candidate, token);
                return shown > 0 ? POLL_DELIVERED : POLL_EMPTY;
            } catch (Exception ignored) {
                // Candidato non raggiungibile: si prova il successivo.
            } finally {
                if (connection != null) connection.disconnect();
                active = null;
            }
        }
        return POLL_FAILED;
    }

    /**
     * Novità dell'aggiornamento nella notifica: stessa richiesta autenticata della scheda in Panoramica,
     * solo testo (al massimo cinque righe). Se il server non risponde la notifica resta generica.
     */
    private void showUpdatePreview(Context context, String candidate, String token) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(candidate + "/api/console/control-update?current="
                + android.net.Uri.encode(BuildConfig.VERSION_NAME)).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4_000);
            connection.setReadTimeout(10_000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            if (connection.getResponseCode() != 200) return;
            StringBuilder text = new StringBuilder();
            try (InputStream stream = connection.getInputStream();
                 BufferedReader input = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line; while ((line = input.readLine()) != null && text.length() < 64 * 1024) text.append(line);
            }
            JSONObject result = new JSONObject(text.toString());
            org.json.JSONArray notes = result.optBoolean("available") ? result.optJSONArray("notes") : null;
            if (notes == null || notes.length() == 0) return;
            List<String> lines = new ArrayList<>();
            for (int index = 0; index < notes.length() && lines.size() < 5; index++) {
                String note = notes.optString(index, "").trim();
                if (!note.isEmpty()) lines.add(note);
            }
            if (!lines.isEmpty() && !stopped) ConsoleNotifications.showControlUpdate(context, lines);
        } catch (Exception ignored) {
            // Facoltativo: la notifica generica resta valida.
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    static List<String> candidates(Context context) {
        String saved = context.getSharedPreferences("NativeMainActivity", Context.MODE_PRIVATE).getString("serverUrl", "");
        String primary = BuildConfig.NEXUS_URL.replaceAll("/console$", "");
        String fallback = BuildConfig.NEXUS_FALLBACK_URL.replaceAll("/$", "");
        String lan = BuildConfig.NEXUS_LAN_URL.replaceAll("/$", "");
        List<String> configured = new ArrayList<>();
        if (!primary.isEmpty()) configured.add(primary);
        if (!fallback.isEmpty() && !configured.contains(fallback)) configured.add(fallback);
        if (!lan.isEmpty() && !configured.contains(lan)) configured.add(lan);
        List<String> result = new ArrayList<>();
        if (configured.contains(saved)) result.add(saved);
        for (String candidate : configured) if (!result.contains(candidate)) result.add(candidate);
        return result;
    }
}
