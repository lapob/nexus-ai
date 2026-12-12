package local.nexus.console;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Canali e notifiche opache per gli eventi del server NexusNXS.
 * Titolo e testo sono sempre generici: nessun contenuto di chat o azione
 * arriva sul telefono, solo il tipo di evento e un deep link interno.
 */
final class ConsoleNotifications {
    static final String CHANNEL_RESPONSE = "nexus_response_ready";
    static final String CHANNEL_CONSENT = "nexus_consent_required";
    static final String KIND_RESPONSE = "response-ready";
    static final String KIND_CONSENT = "consent-required";
    static final String LINK_RESPONSE = "nexusnxs-control://open/response";
    static final String LINK_CONSENT = "nexusnxs-control://open/consent";
    /** Immagine terminata mentre Control era in background (tipica dell'ingrandimento 2K). Evento locale. */
    static final String CHANNEL_IMAGE = "nexus_image_ready";
    static final String KIND_IMAGE = "image-ready";
    static final String LINK_IMAGE = "nexusnxs-control://open/images";
    private static final int NOTIFICATION_RESPONSE = 3104;
    private static final int NOTIFICATION_CONSENT = 3105;
    private static final int NOTIFICATION_IMAGE = 3106;
    /** Immagine in corso con l'app in background: silenziosa, con il tempo che scorre. */
    static final String CHANNEL_IMAGE_PROGRESS = "nexus_image_progress";
    private static final int NOTIFICATION_IMAGE_PROGRESS = 3107;
    /** Nuovo dispositivo collegato al server: avviso di sicurezza, senza nome né indirizzo. */
    static final String CHANNEL_SECURITY = "nexus_security";
    static final String KIND_DEVICE = "device-paired";
    static final String LINK_DEVICES = "nexusnxs-control://open/devices";
    private static final int NOTIFICATION_DEVICE = 3108;
    /** Eccezione di sicurezza del runtime AI in scadenza o scaduta: apre Sistema › Runtime AI. */
    static final String KIND_RUNTIME_SECURITY = "runtime-security";
    static final String LINK_SYSTEM = "nexusnxs-control://open/system";
    private static final int NOTIFICATION_RUNTIME_SECURITY = 3109;
    private static final String PREFS = "nexus_notification_watch";

    /** Vero mentre l'Activity è in primo piano (stesso processo del JobService). */
    static volatile boolean appInForeground;

    private ConsoleNotifications() { }

    static void ensureChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel response = new NotificationChannel(CHANNEL_RESPONSE, "Risposte pronte", NotificationManager.IMPORTANCE_DEFAULT);
        response.setDescription("Una risposta lunga di NexusNXS è terminata mentre l'app era chiusa");
        response.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        response.setShowBadge(true);
        NotificationChannel consent = new NotificationChannel(CHANNEL_CONSENT, "Consensi richiesti", NotificationManager.IMPORTANCE_HIGH);
        consent.setDescription("Un'azione di NexusNXS attende la tua conferma");
        consent.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        consent.setShowBadge(true);
        NotificationChannel image = new NotificationChannel(CHANNEL_IMAGE, "Immagini pronte", NotificationManager.IMPORTANCE_DEFAULT);
        image.setDescription("Un'immagine o un ingrandimento 2K è pronto mentre l'app era chiusa");
        image.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        image.setShowBadge(true);
        manager.createNotificationChannel(response);
        manager.createNotificationChannel(consent);
        manager.createNotificationChannel(image);
        NotificationChannel progress = new NotificationChannel(CHANNEL_IMAGE_PROGRESS, "Immagini in corso", NotificationManager.IMPORTANCE_LOW);
        progress.setDescription("Avanzamento di un'immagine mentre l'app è in background");
        progress.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        progress.setShowBadge(false);
        manager.createNotificationChannel(progress);
        NotificationChannel security = new NotificationChannel(CHANNEL_SECURITY, "Sicurezza", NotificationManager.IMPORTANCE_HIGH);
        security.setDescription("Nuovi dispositivi collegati e scadenze di sicurezza del runtime AI");
        security.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        security.setShowBadge(true);
        manager.createNotificationChannel(security);
    }

    /** Avviso di nuovo dispositivo: tocca per aprire Sistema e verificare i dispositivi autorizzati. */
    static boolean showDevicePaired(Context context) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_DEVICES))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_SECURITY)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Avviso di sicurezza")
            .build();
        Notification value = new Notification.Builder(context, CHANNEL_SECURITY)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("Nuovo dispositivo collegato")
            .setContentText("Se non sei stato tu, revoca l'accesso dal server.")
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_DEVICE, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setAutoCancel(true)
            .setTimeoutAfter(60 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_DEVICE, value);
        return true;
    }

    /** Scadenza di sicurezza del runtime: testo generico, i dettagli restano in Sistema. */
    static boolean showRuntimeSecurity(Context context) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_SYSTEM))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_SECURITY)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Avviso di sicurezza")
            .build();
        Notification value = new Notification.Builder(context, CHANNEL_SECURITY)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("Runtime AI da aggiornare")
            .setContentText("Un'eccezione di sicurezza scade: aggiorna Ollama prima che la chat si fermi.")
            .setStyle(new Notification.BigTextStyle().bigText("Un'eccezione di sicurezza del runtime AI scade o è scaduta. Aggiorna Ollama sul server prima che il gate lo blocchi e la chat pubblica si fermi. Tocca per i dettagli in Sistema."))
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_RUNTIME_SECURITY, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(12 * 60 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_RUNTIME_SECURITY, value);
        return true;
    }

    static void cancelRuntimeSecurity(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_RUNTIME_SECURITY);
    }

    static void cancelDevicePaired(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_DEVICE);
    }

    private static PendingIntent openImages(Context context, int id) {
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_IMAGE))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Lavoro in corso: titolo generico (nessuna descrizione dell'immagine), cronometro dall'inizio, nessun suono. */
    static boolean showImageProgress(Context context, String label, long startedAt) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Notification value = new Notification.Builder(context, CHANNEL_IMAGE_PROGRESS)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle(label == null || label.isEmpty() ? "Immagine in corso" : label + "…")
            .setContentText("NexusNXS sta disegnando sul server.")
            .setProgress(0, 0, true)
            .setWhen(startedAt)
            .setUsesChronometer(true)
            .setShowWhen(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(openImages(context, NOTIFICATION_IMAGE_PROGRESS))
            .setTimeoutAfter(5 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_IMAGE_PROGRESS, value);
        return true;
    }

    static void cancelImageProgress(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_IMAGE_PROGRESS);
    }

    /**
     * Immagine pronta con anteprima grande. L'immagine è del proprietario e resta sul telefono; sulla
     * schermata di blocco compare solo la versione pubblica generica, senza anteprima.
     */
    static boolean showImage(Context context, android.graphics.Bitmap preview) {
        if (preview == null) return show(context, KIND_IMAGE);
        if (!canPost(context)) return false;
        Notification publicVersion = new Notification.Builder(context, CHANNEL_IMAGE)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Nuova immagine")
            .build();
        Notification value = new Notification.Builder(context, CHANNEL_IMAGE)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("Immagine pronta")
            .setContentText("Tocca per vederla nella galleria di Control.")
            .setLargeIcon(preview)
            .setStyle(new Notification.BigPictureStyle().bigPicture(preview).bigLargeIcon((android.graphics.drawable.Icon) null))
            .setContentIntent(openImages(context, NOTIFICATION_IMAGE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(30 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_IMAGE, value);
        return true;
    }

    static boolean canPost(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    /** Pubblica la notifica per un tipo noto; ignora tipi o link sconosciuti. */
    static boolean show(Context context, String kind) {
        if (!canPost(context)) return false;
        boolean consent = KIND_CONSENT.equals(kind);
        boolean image = KIND_IMAGE.equals(kind);
        if (!consent && !image && !KIND_RESPONSE.equals(kind)) return false;
        String channel = consent ? CHANNEL_CONSENT : image ? CHANNEL_IMAGE : CHANNEL_RESPONSE;
        String title = consent ? "Consenso richiesto" : image ? "Immagine pronta" : "Risposta pronta";
        String text = consent ? "Un'azione di NexusNXS attende la tua conferma." : image ? "Tocca per vederla nella galleria di Control." : "NexusNXS ha completato la risposta.";
        int id = consent ? NOTIFICATION_CONSENT : image ? NOTIFICATION_IMAGE : NOTIFICATION_RESPONSE;
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(consent ? LINK_CONSENT : image ? LINK_IMAGE : LINK_RESPONSE))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification publicVersion = new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText(consent ? "Conferma richiesta" : image ? "Nuova immagine" : "Nuova risposta")
            .build();
        Notification value = new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(contentIntent)
            .setCategory(consent ? Notification.CATEGORY_REMINDER : Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(!consent)
            .setAutoCancel(true)
            .setTimeoutAfter(consent ? 10 * 60_000L : 30 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(id, value);
        return true;
    }

    static void cancelResponse(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_RESPONSE);
    }

    static void cancelConsent(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_CONSENT);
    }

    static void cancelImage(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_IMAGE);
    }

    static boolean isKnownLink(Uri data) {
        if (data == null) return false;
        String value = data.toString();
        return LINK_RESPONSE.equals(value) || LINK_CONSENT.equals(value) || LINK_IMAGE.equals(value) || LINK_DEVICES.equals(value) || LINK_SYSTEM.equals(value);
    }

    // Cursore condiviso tra Activity e JobService.

    static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String instance(Context context) { return prefs(context).getString("instance", ""); }

    static long cursor(Context context) { return prefs(context).getLong("cursor", -1L); }

    static synchronized void rememberCursor(Context context, String instance, long cursor) {
        if (instance == null || instance.isEmpty() || cursor < 0) return;
        SharedPreferences preferences = prefs(context);
        String current = preferences.getString("instance", "");
        long known = preferences.getLong("cursor", -1L);
        if (instance.equals(current) && cursor <= known) return;
        preferences.edit().putString("instance", instance).putLong("cursor", cursor).apply();
    }

    static void markBackground(Context context) {
        prefs(context).edit().putLong("backgroundSince", System.currentTimeMillis()).putInt("backoffStep", 0).apply();
    }

    /**
     * Applica un risultato del server: avanza il cursore e notifica.
     * In primo piano solo il consenso merita un avviso; la risposta pronta
     * viene notificata soltanto se è terminata dopo che l'app è andata in background.
     */
    static int deliver(Context context, JSONObject result, boolean foreground) {
        if (result == null) return 0;
        String instance = result.optString("instance", "");
        JSONArray events = result.optJSONArray("events");
        long serverTime = result.optLong("serverTime", 0L);
        long skew = serverTime > 0 ? serverTime - System.currentTimeMillis() : 0L;
        long backgroundSince = prefs(context).getLong("backgroundSince", 0L);
        boolean sameInstance = instance.equals(instance(context));
        long known = sameInstance ? cursor(context) : -1L;
        int shown = 0;
        boolean responseShown = false, consentShown = false, deviceShown = false, runtimeShown = false;
        if (events != null) {
            for (int index = 0; index < events.length(); index++) {
                JSONObject event = events.optJSONObject(index);
                if (event == null) continue;
                if (sameInstance && event.optLong("cursor", 0L) <= known) continue;
                String kind = event.optString("kind", "");
                if (KIND_DEVICE.equals(kind) && !deviceShown) {
                    // Anche in primo piano: è un avviso di sicurezza, non un promemoria.
                    deviceShown = showDevicePaired(context);
                    if (deviceShown) shown++;
                } else if (KIND_RUNTIME_SECURITY.equals(kind) && !runtimeShown) {
                    // Come il nuovo dispositivo: avviso di sicurezza, anche in primo piano.
                    runtimeShown = showRuntimeSecurity(context);
                    if (runtimeShown) shown++;
                } else if (KIND_CONSENT.equals(kind) && !consentShown) {
                    consentShown = show(context, KIND_CONSENT);
                    if (consentShown) shown++;
                } else if (KIND_RESPONSE.equals(kind) && !foreground && !responseShown) {
                    long finishedLocally = event.optLong("createdAt", 0L) - skew;
                    if (finishedLocally >= backgroundSince) {
                        responseShown = show(context, KIND_RESPONSE);
                        if (responseShown) shown++;
                    }
                }
            }
        }
        // Consenso deciso, annullato o scaduto sul computer: la notifica non
        // deve restare a indicare un'azione che non attende più nessuno.
        // Server meno recenti non inviano il campo: in quel caso non si tocca nulla.
        if (!consentShown && result.has("consentActive") && !result.optBoolean("consentActive", true)) cancelConsent(context);
        rememberCursor(context, instance, result.optLong("cursor", -1L));
        return shown;
    }
}
