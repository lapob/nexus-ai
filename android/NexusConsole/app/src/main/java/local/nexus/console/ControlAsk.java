package local.nexus.console;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.PersistableBundle;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * «Chiedi a NexusNXS» dalla tendina: scrivi nella notifica, la domanda va al server con la
 * sessione Console e la risposta torna nella stessa notifica, senza aprire l'app.
 * Eccezione voluta alle notifiche opache: il contenuto compare solo perché l'hai chiesto tu,
 * resta privato sul blocco schermo (versione pubblica generica) e rispondere richiede lo sblocco.
 * Solo testo digitato: nessun microfono, nessun allegato, nessuna azione sul PC.
 */
final class ControlAsk {
    static final String CHANNEL_ASK = "nexus_ask";
    static final String EXTRA_FRESH = "fresh";
    static final String RESULT_KEY = "nexus_question";
    static final int JOB_ID = 4202;
    static final int MAX_CHARS = 2_000;
    private static final int NOTIFICATION_ASK = 3112;

    private ControlAsk() { }

    static void ensureChannel(Context context) {
        NotificationChannel channel = new NotificationChannel(CHANNEL_ASK, "Chiedi a NexusNXS", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Domande scritte dalla notifica e risposte dell'AI del tuo server");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setShowBadge(false);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    /** Azione con campo di testo: «continua» resta nella stessa conversazione, «nuova» ne apre un'altra. */
    static Notification.Action replyAction(Context context, boolean fresh, String label) {
        Intent intent = new Intent(context, AskReceiver.class).putExtra(EXTRA_FRESH, fresh);
        // RemoteInput richiede un PendingIntent modificabile; l'intent è esplicito verso un receiver non esportato.
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent pending = PendingIntent.getBroadcast(context, fresh ? 1 : 0, intent, flags);
        RemoteInput input = new RemoteInput.Builder(RESULT_KEY).setLabel(fresh ? "Nuova domanda…" : "Scrivi a NexusNXS…").build();
        Notification.Action.Builder action = new Notification.Action.Builder(
                Icon.createWithResource(context, R.drawable.ic_control_monochrome), label, pending)
                .addRemoteInput(input)
                .setAllowGeneratedReplies(false);
        if (Build.VERSION.SDK_INT >= 31) action.setAuthenticationRequired(true);
        if (Build.VERSION.SDK_INT >= 28) action.setSemanticAction(Notification.Action.SEMANTIC_ACTION_REPLY);
        return action.build();
    }

    /** Notifica d'ingresso: un campo di testo pronto nella tendina. */
    static boolean showPrompt(Context context) {
        return post(context, "Chiedi a NexusNXS", "Scrivi qui sotto: la risposta arriva in questa notifica.", null, true);
    }

    static void showThinking(Context context, String question) {
        post(context, "NexusNXS sta pensando…", question, null, false);
    }

    static void showAnswer(Context context, String question, String answer) {
        post(context, question, answer, answer, true);
    }

    static void showError(Context context, String message) {
        post(context, "Domanda non inviata", message, null, true);
    }

    private static boolean post(Context context, String title, String text, String bigText, boolean actions) {
        if (!ConsoleNotifications.canPost(context)) return false;
        ensureChannel(context);
        Intent launch = new Intent(context, NativeMainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_ASK)
                .setSmallIcon(R.drawable.ic_control_monochrome)
                .setColor(local.nexus.console.ui.NexusUi.ACCENT)
                .setContentTitle("NexusNXS")
                .setContentText("Chiedi a NexusNXS")
                .build();
        Notification.Builder builder = new Notification.Builder(context, CHANNEL_ASK)
                .setSmallIcon(R.drawable.ic_control_monochrome)
                .setColor(local.nexus.console.ui.NexusUi.ACCENT)
                .setContentTitle(clip(title, 80))
                .setContentText(clip(text, 200))
                .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_ASK, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(publicVersion)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setTimeoutAfter(6 * 60 * 60_000L);
        if (bigText != null) builder.setStyle(new Notification.BigTextStyle().bigText(clip(bigText, 6_000)));
        if (actions) {
            builder.addAction(replyAction(context, false, "Rispondi"));
            builder.addAction(replyAction(context, true, "Nuova domanda"));
        } else builder.setProgress(0, 0, true);
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_ASK, builder.build());
        return true;
    }

    /** La domanda passa a un job (può durare più di un broadcast); nessun dato su disco. */
    static void schedule(Context context, String question, boolean fresh) {
        PersistableBundle extras = new PersistableBundle();
        extras.putString("text", question);
        extras.putBoolean(EXTRA_FRESH, fresh);
        JobInfo.Builder job = new JobInfo.Builder(JOB_ID, new ComponentName(context, NotificationWatchJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setOverrideDeadline(0)
                .setExtras(extras)
                .setPersisted(false);
        if (Build.VERSION.SDK_INT >= 28) job.setImportantWhileForeground(true);
        context.getSystemService(JobScheduler.class).schedule(job.build());
    }

    /** Eseguito dal job: chiede al server e aggiorna la notifica con risposta o errore leggibile. */
    static void answer(Context context, PersistableBundle extras) {
        String question = clip(extras.getString("text", "").trim(), MAX_CHARS);
        if (question.isEmpty()) return;
        String token = new SecureTokenStore(context).read();
        if (token.isEmpty()) { showError(context, "Apri Control e accedi al server, poi riprova."); return; }
        JSONObject body = new JSONObject();
        try { body.put("text", question); body.put("fresh", extras.getBoolean(EXTRA_FRESH, false)); }
        catch (Exception ignored) { return; }
        int lastStatus = 0;
        for (String candidate : NotificationWatchJob.candidates(context)) {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(candidate + "/api/console/ask").openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(5_000);
                connection.setReadTimeout(240_000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("Authorization", "Bearer " + token);
                try (OutputStream output = connection.getOutputStream()) { output.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
                lastStatus = connection.getResponseCode();
                if (lastStatus == 401 || lastStatus == 403) { showError(context, "Sessione scaduta: apri Control per accedere di nuovo."); return; }
                InputStream stream = lastStatus >= 400 ? connection.getErrorStream() : connection.getInputStream();
                JSONObject result = new JSONObject(read(stream));
                if (lastStatus == 200) {
                    String answer = result.optString("answer").trim();
                    showAnswer(context, question, answer.isEmpty() ? "Nessuna risposta: riprova con altre parole." : answer);
                    return;
                }
                showError(context, clip(result.optString("error", "Il server non ha risposto."), 200));
                return;
            } catch (Exception ignored) {
                // Indirizzo non raggiungibile: si prova il successivo.
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        showError(context, lastStatus == 0 ? "Server non raggiungibile: controlla la connessione e riprova." : "Il server non ha risposto.");
    }

    private static String read(InputStream stream) throws Exception {
        if (stream == null) return "{}";
        StringBuilder text = new StringBuilder();
        try (BufferedReader input = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line; while ((line = input.readLine()) != null && text.length() < 64_000) text.append(line).append('\n');
        }
        return text.toString();
    }

    static String clip(String value, int max) {
        String text = value == null ? "" : value;
        return text.length() <= max ? text : text.substring(0, max - 1) + "…";
    }
}
