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
 * Unica eccezione: «Chiedi a NexusNXS» (ControlAsk), dove la risposta è il contenuto che hai chiesto tu.
 */
final class ConsoleNotifications {
    static final String CHANNEL_RESPONSE = "nexus_response_ready";
    static final String CHANNEL_CONSENT = "nexus_consent_required";
    static final String KIND_RESPONSE = "response-ready";
    static final String KIND_CONSENT = "consent-required";
    static final String LINK_RESPONSE = "nexusnxs-control://open/response";
    static final String LINK_CONSENT = "nexusnxs-control://open/consent";
    private static final int NOTIFICATION_RESPONSE = 3104;
    private static final int NOTIFICATION_CONSENT = 3105;
    /** Canali della sezione Immagini, rimossa in Control 1.33.6: eliminati al primo avvio dopo l'aggiornamento. */
    private static final String[] RETIRED_CHANNELS = { "nexus_image_ready", "nexus_image_progress" };
    /** Nuovo dispositivo collegato al server: avviso di sicurezza, senza nome né indirizzo. */
    static final String CHANNEL_SECURITY = "nexus_security";
    static final String KIND_DEVICE = "device-paired";
    static final String LINK_DEVICES = "nexusnxs-control://open/devices";
    private static final int NOTIFICATION_DEVICE = 3108;
    /** Eccezione di sicurezza del runtime AI in scadenza o scaduta: apre Sistema › Runtime AI. */
    static final String KIND_RUNTIME_SECURITY = "runtime-security";
    static final String LINK_SYSTEM = "nexusnxs-control://open/system";
    private static final int NOTIFICATION_RUNTIME_SECURITY = 3109;
    /** GPU o RAM del server oltre il 90% da cinque minuti: apre Sistema, dove si vede il processo più pesante. */
    static final String CHANNEL_LOAD = "nexus_server_load";
    static final String KIND_HIGH_LOAD = "high-load";
    static final String LINK_LOAD = "nexusnxs-control://open/load";
    private static final int NOTIFICATION_HIGH_LOAD = 3110;
    /** Nuova versione di Control sul server: apre la Panoramica, dove la scheda Aggiornamento mostra versione e novità. */
    static final String CHANNEL_UPDATE = "nexus_control_update";
    static final String KIND_CONTROL_UPDATE = "control-update";
    static final String LINK_UPDATE = "nexusnxs-control://open/update";
    /** Pulsante «Aggiorna ora» della notifica: apre Control e avvia subito l'installazione verificata. */
    static final String LINK_UPDATE_INSTALL = "nexusnxs-control://open/update/install";
    /** Scorciatoie dell'icona: nexusnxs-control://open/section/{home|system|apps|services}. */
    static final String LINK_SECTION_PREFIX = "nexusnxs-control://open/section/";

    static final String SHORTCUT_WAKE = "scorciatoia:accendi-pc", SHORTCUT_AI_STOP = "scorciatoia:spegni-ai";

    /** Sezione della dashboard per un link di scorciatoia; vuota se il link non è una scorciatoia nota. */
    static String sectionForLink(android.net.Uri data) {
        if (data == null) return "";
        String value = data.toString();
        if (!value.startsWith(LINK_SECTION_PREFIX)) return "";
        switch (value.substring(LINK_SECTION_PREFIX.length())) {
            // Scorciatoie dell'icona: comandi che chiedono sempre lo sblocco del telefono dentro l'app.
            case "wake": return SHORTCUT_WAKE;
            case "ai-stop": return SHORTCUT_AI_STOP;
            case "home": return "Panoramica";
            case "system": return "Sistema";
            case "apps": return "App";
            case "services": return "Servizi";
            default: return "";
        }
    }
    private static final int NOTIFICATION_CONTROL_UPDATE = 3111;
    /** Pulizia dei modelli di prova: avviso il giorno prima ed esito. Nessun nome: i dettagli sono in Servizi. */
    static final String CHANNEL_MODELS = "nexus_models";
    static final String KIND_MODELS_EXPIRING = "models-expiring";
    static final String KIND_MODELS_REMOVED = "models-removed";
    static final String KIND_MODEL_DOWNLOADED = "model-downloaded";
    static final String KIND_BACKUP_FAILED = "backup-failed";
    static final String KIND_BACKUP_RESTORED = "backup-restored";
    static final String KIND_RESTORE_TEST_OK = "restore-test-ok";
    static final String KIND_RESTORE_TEST_FAILED = "restore-test-failed";
    private static final int NOTIFICATION_MODELS = 3112;
    /** Il PC si è riacceso mentre Control era chiuso: apre la Panoramica. */
    static final String CHANNEL_PC = "nexus_pc_state";
    /** Un'unità del PC sta finendo lo spazio: apre Sistema, dove l'unità è segnata. */
    static final String KIND_DISK_LOW = "disk-low";
    static final String CHANNEL_DISK = "nexus_disk_space";
    private static final int NOTIFICATION_DISK_LOW = 3114;
    private static final int NOTIFICATION_PC_ONLINE = 3113;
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
        manager.createNotificationChannel(response);
        manager.createNotificationChannel(consent);
        for (String retired : RETIRED_CHANNELS) manager.deleteNotificationChannel(retired);
        NotificationChannel security = new NotificationChannel(CHANNEL_SECURITY, "Sicurezza", NotificationManager.IMPORTANCE_HIGH);
        security.setDescription("Nuovi dispositivi collegati e scadenze di sicurezza del runtime AI");
        security.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        security.setShowBadge(true);
        manager.createNotificationChannel(security);
        NotificationChannel load = new NotificationChannel(CHANNEL_LOAD, "Carico del server", NotificationManager.IMPORTANCE_DEFAULT);
        load.setDescription("GPU o RAM del server oltre il 90% da cinque minuti");
        load.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        load.setShowBadge(false);
        manager.createNotificationChannel(load);
        NotificationChannel update = new NotificationChannel(CHANNEL_UPDATE, "Aggiornamenti di Control", NotificationManager.IMPORTANCE_LOW);
        update.setDescription("Una nuova versione di Control è pronta sul tuo server");
        update.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        update.setShowBadge(true);
        manager.createNotificationChannel(update);
        NotificationChannel models = new NotificationChannel(CHANNEL_MODELS, "Spazio modelli", NotificationManager.IMPORTANCE_LOW);
        models.setDescription("Modelli AI di prova non usati da 7 giorni: avviso prima della pulizia ed esito");
        models.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        models.setShowBadge(true);
        manager.createNotificationChannel(models);
        NotificationChannel pc = new NotificationChannel(CHANNEL_PC, "PC acceso", NotificationManager.IMPORTANCE_DEFAULT);
        pc.setDescription("Il PC si è riacceso e il server è pronto mentre Control era chiuso");
        pc.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        pc.setShowBadge(false);
        manager.createNotificationChannel(pc);
        NotificationChannel disk = new NotificationChannel(CHANNEL_DISK, "Spazio su disco", NotificationManager.IMPORTANCE_DEFAULT);
        disk.setDescription("Un'unità del PC sta finendo lo spazio libero");
        disk.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        disk.setShowBadge(true);
        manager.createNotificationChannel(disk);
    }

    /** Disco quasi pieno: testo generico, l'unità e lo spazio rimasto si vedono in Sistema › Archiviazione. */
    static boolean showDiskLow(Context context) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_SYSTEM))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_DISK)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Avviso del server")
            .build();
        Notification value = new Notification.Builder(context, CHANNEL_DISK)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("Disco del PC quasi pieno")
            .setContentText("Un'unità sta finendo lo spazio libero. Tocca per vedere quale.")
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_DISK_LOW, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(24 * 60 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_DISK_LOW, value);
        return true;
    }

    /** «PC acceso»: l'ora dell'avvio di Windows e lo stato del motore AI; tocca per aprire la Panoramica. */
    static boolean showPcOnline(Context context, long bootAt, long offlineMs, boolean aiPaused) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_SECTION_PREFIX + "home"))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_PC)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Avviso del server")
            .build();
        String text = "Acceso alle " + Formats.clock(bootAt)
            + (offlineMs >= 60_000L ? " dopo " + PcPower.span(offlineMs) + " spento" : "") + ", server pronto. "
            + (aiPaused ? "Il motore AI resta spento finché non lo accendi." : "Il motore AI è attivo.");
        Notification value = new Notification.Builder(context, CHANNEL_PC)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("PC acceso")
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_PC_ONLINE, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(2 * 60 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_PC_ONLINE, value);
        return true;
    }

    static void cancelPcOnline(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_PC_ONLINE);
    }

    /** Aggiornamento pronto: testo generico; la versione resta nella scheda della Panoramica. */
    static boolean showControlUpdate(Context context) { return showControlUpdate(context, null); }

    /**
     * Con le novità (testo pubblico del codice di Control, al massimo cinque righe) la notifica le mostra
     * espansa; sulla schermata di blocco resta il testo generico. «Aggiorna ora» apre Control e installa
     * subito: impronta SHA-256 e firma restano verificate come dalla scheda.
     */
    static boolean showControlUpdate(Context context, java.util.List<String> notes) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_UPDATE))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Intent installNow = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_UPDATE_INSTALL))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_UPDATE)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Aggiornamento disponibile")
            .build();
        StringBuilder preview = new StringBuilder();
        String first = "";
        for (int index = 0; notes != null && index < notes.size() && index < 5; index++) {
            String note = notes.get(index) == null ? "" : notes.get(index).trim();
            if (note.isEmpty()) continue;
            if (note.length() > 160) note = note.substring(0, 160);
            if (first.isEmpty()) first = note;
            if (preview.length() > 0) preview.append('\n');
            preview.append("• ").append(note);
        }
        Notification.Builder builder = new Notification.Builder(context, CHANNEL_UPDATE)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("Aggiornamento di Control pronto")
            .setContentText(first.isEmpty() ? "Dal tuo server. Tocca per vedere le novità e installare." : first)
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_CONTROL_UPDATE, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .addAction(new Notification.Action.Builder(null, "Aggiorna ora",
                PendingIntent.getActivity(context, NOTIFICATION_CONTROL_UPDATE + 1, installNow, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        if (preview.length() > 0) builder.setStyle(new Notification.BigTextStyle().bigText(preview).setSummaryText("Novità"));
        Notification value = builder
            .setCategory(Notification.CATEGORY_RECOMMENDATION)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(24 * 60 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_CONTROL_UPDATE, value);
        return true;
    }

    /** La notifica d'aggiornamento è appena comparsa senza novità: il job in background le chiede al server. */
    private static volatile boolean updatePreviewWanted;

    static boolean takeUpdatePreview() {
        boolean wanted = updatePreviewWanted;
        updatePreviewWanted = false;
        return wanted;
    }

    static void cancelControlUpdate(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_CONTROL_UPDATE);
    }

    /** Pulizia dei modelli di prova: testo generico; nomi, dimensioni e «Tieni» sono in Servizi › Spazio modelli. */
    static boolean showModels(Context context, boolean removed) {
        return showModels(context, removed ? "Spazio liberato sul PC" : "Modelli di prova in scadenza",
            removed ? "Eliminati i modelli di prova non usati da 8 giorni." : "Tra 24 ore si eliminano i modelli non usati da 7 giorni. Tocca per tenerli.");
    }

    /** Avvisi di Servizi (modelli e backup): titolo e testo generici, i dettagli si vedono aprendo la sezione. */
    static boolean showModels(Context context, String title, String text) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_SECTION_PREFIX + "services"))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_MODELS)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Avviso del server")
            .build();
        Notification value = new Notification.Builder(context, CHANNEL_MODELS)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_MODELS, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(24 * 60 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_MODELS, value);
        return true;
    }

    /** Carico alto prolungato: testo generico, il processo responsabile si vede in Sistema. */
    static boolean showHighLoad(Context context) {
        if (!canPost(context)) return false;
        ensureChannels(context);
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK_LOAD))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification publicVersion = new Notification.Builder(context, CHANNEL_LOAD)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText("Avviso del server")
            .build();
        Notification value = new Notification.Builder(context, CHANNEL_LOAD)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("Server sotto carico")
            .setContentText("GPU o RAM oltre il 90% da 5 minuti. Tocca per vedere chi pesa.")
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_HIGH_LOAD, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(30 * 60_000L)
            .build();
        context.getSystemService(NotificationManager.class).notify(NOTIFICATION_HIGH_LOAD, value);
        return true;
    }

    static void cancelHighLoad(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_HIGH_LOAD);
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

    static boolean canPost(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    /** Pubblica la notifica per un tipo noto; ignora tipi o link sconosciuti. */
    static boolean show(Context context, String kind) {
        if (!canPost(context)) return false;
        boolean consent = KIND_CONSENT.equals(kind);
        if (!consent && !KIND_RESPONSE.equals(kind)) return false;
        String channel = consent ? CHANNEL_CONSENT : CHANNEL_RESPONSE;
        String title = consent ? "Consenso richiesto" : "Risposta pronta";
        String text = consent ? "Un'azione di NexusNXS attende la tua conferma." : "NexusNXS ha completato la risposta.";
        int id = consent ? NOTIFICATION_CONSENT : NOTIFICATION_RESPONSE;
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(consent ? LINK_CONSENT : LINK_RESPONSE))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification publicVersion = new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setContentTitle("NexusNXS")
            .setContentText(consent ? "Conferma richiesta" : "Nuova risposta")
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

    /** Toglie dalla tendina le notifiche informative di Control; un consenso in attesa resta. */
    static void clearHistory(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (int id : new int[] { NOTIFICATION_RESPONSE, NOTIFICATION_DEVICE, NOTIFICATION_RUNTIME_SECURITY, NOTIFICATION_HIGH_LOAD, NOTIFICATION_CONTROL_UPDATE, NOTIFICATION_MODELS }) {
            manager.cancel(id);
        }
    }

    static void cancelResponse(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_RESPONSE);
    }

    static void cancelConsent(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_CONSENT);
    }

    static boolean isKnownLink(Uri data) {
        if (data == null) return false;
        String value = data.toString();
        return LINK_RESPONSE.equals(value) || LINK_CONSENT.equals(value) || LINK_DEVICES.equals(value) || LINK_SYSTEM.equals(value) || LINK_LOAD.equals(value) || LINK_UPDATE.equals(value) || LINK_UPDATE_INSTALL.equals(value);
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
        boolean responseShown = false, consentShown = false, deviceShown = false, runtimeShown = false, loadShown = false, updateShown = false, modelsShown = false, diskShown = false;
        if (events != null) {
            for (int index = 0; index < events.length(); index++) {
                JSONObject event = events.optJSONObject(index);
                if (event == null) continue;
                if (sameInstance && event.optLong("cursor", 0L) <= known) continue;
                String kind = event.optString("kind", "");
                // Ogni evento nuovo entra nella giornata del server, anche quando non diventa una notifica.
                ServerDay.record(context, kind, event.optLong("createdAt", 0L) - skew);
                if (KIND_DEVICE.equals(kind) && !deviceShown) {
                    // Anche in primo piano: è un avviso di sicurezza, non un promemoria.
                    deviceShown = showDevicePaired(context);
                    if (deviceShown) shown++;
                } else if (KIND_RUNTIME_SECURITY.equals(kind) && !runtimeShown) {
                    // Come il nuovo dispositivo: avviso di sicurezza, anche in primo piano.
                    runtimeShown = showRuntimeSecurity(context);
                    if (runtimeShown) shown++;
                } else if (KIND_HIGH_LOAD.equals(kind) && !loadShown) {
                    // Anche in primo piano: l'utente può non essere sulla sezione Sistema.
                    loadShown = showHighLoad(context);
                    if (loadShown) shown++;
                } else if (KIND_CONTROL_UPDATE.equals(kind) && !updateShown) {
                    // Anche in primo piano: la scheda è solo in Panoramica, l'utente può essere altrove.
                    updateShown = showControlUpdate(context);
                    // In background le novità arrivano subito dopo (vedi NotificationWatchJob); in primo piano c'è la scheda.
                    if (updateShown) { shown++; updatePreviewWanted = !foreground; }
                } else if ((KIND_MODELS_EXPIRING.equals(kind) || KIND_MODELS_REMOVED.equals(kind)) && !modelsShown) {
                    // Anche in primo piano: la scheda è in Servizi, l'utente può essere altrove.
                    modelsShown = showModels(context, KIND_MODELS_REMOVED.equals(kind));
                    if (modelsShown) shown++;
                } else if ((KIND_MODEL_DOWNLOADED.equals(kind) || KIND_BACKUP_FAILED.equals(kind) || KIND_BACKUP_RESTORED.equals(kind)
                    || KIND_RESTORE_TEST_OK.equals(kind) || KIND_RESTORE_TEST_FAILED.equals(kind)) && !modelsShown) {
                    modelsShown = KIND_MODEL_DOWNLOADED.equals(kind)
                        ? showModels(context, "Modello scaricato", "Il nuovo modello è sul PC e pronto da usare.")
                        : KIND_RESTORE_TEST_OK.equals(kind)
                            ? showModels(context, "Prova di ripristino riuscita", "L'ultimo backup si ripristina per intero: i dati sono al sicuro.")
                        : KIND_RESTORE_TEST_FAILED.equals(kind)
                            ? showModels(context, "Prova di ripristino non riuscita", "L'ultimo backup non si ripristina. Tocca per fare un backup nuovo.")
                        : KIND_BACKUP_RESTORED.equals(kind)
                            ? showModels(context, "Backup ripristinato", "Chat, memoria e impostazioni sono tornate al backup scelto.")
                            : showModels(context, "Backup non riuscito", "Il backup cifrato non è stato completato. Tocca per riprovare.");
                    if (modelsShown) shown++;
                } else if (KIND_DISK_LOW.equals(kind) && !diskShown) {
                    // Anche in primo piano: l'unità interessata si vede in Sistema › Archiviazione.
                    diskShown = showDiskLow(context);
                    if (diskShown) shown++;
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
