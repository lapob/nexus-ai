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
    /** Canali di funzioni tolte (sezione Immagini, modelli di prova): eliminati al primo avvio dopo l'aggiornamento. */
    private static final String[] RETIRED_CHANNELS = { "nexus_image_ready", "nexus_image_progress", "nexus_models" };
    /** Nuovo dispositivo collegato al server: avviso di sicurezza, senza nome né indirizzo. */
    static final String CHANNEL_SECURITY = "nexus_security";
    static final String KIND_DEVICE = "device-paired";
    static final String KIND_DEVICE_REQUEST = "device-request";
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
    /** Scorciatoie dell'icona: nexusnxs-control://open/section/{home|system|apps|services|notifications}. */
    static final String LINK_SECTION_PREFIX = "nexusnxs-control://open/section/";

    /** Un'app del PC messa sulla Home del telefono: nexusnxs-control://open/section/app/{id}. */
    static final String APP_PATH = "app/";

    static final String SHORTCUT_WAKE = "scorciatoia:accendi-pc", SHORTCUT_AI_STOP = "scorciatoia:spegni-ai", SHORTCUT_AI = "scorciatoia:ai", SHORTCUT_APP = "scorciatoia:app:";

    /** Sezione della dashboard per un link di scorciatoia; vuota se il link non è una scorciatoia nota. */
    static String sectionForLink(android.net.Uri data) {
        if (data == null) return "";
        String value = data.toString();
        if (!value.startsWith(LINK_SECTION_PREFIX)) return "";
        String place = value.substring(LINK_SECTION_PREFIX.length());
        if (place.matches(APP_PATH + "[a-z0-9-]{1,80}")) return SHORTCUT_APP + place.substring(APP_PATH.length());
        switch (place) {
            // Scorciatoie dell'icona: comandi che chiedono sempre lo sblocco del telefono dentro l'app.
            case "wake": return SHORTCUT_WAKE;
            case "ai-stop": return SHORTCUT_AI_STOP;
            case "ai": return SHORTCUT_AI;
            case "home": return "Panoramica";
            case "system": return "Sistema";
            case "apps": return "App";
            case "services": return "Nucleo";
            case "notifications": return "Notifiche";
            default: return "";
        }
    }
    private static final int NOTIFICATION_CONTROL_UPDATE = 3111;
    /** Esiti del backup cifrato: i dettagli sono nel Nucleo. */
    static final String CHANNEL_BACKUP = "nexus_backup";
    static final String KIND_BACKUP_FAILED = "backup-failed";
    static final String KIND_BACKUP_RESTORED = "backup-restored";
    static final String KIND_RESTORE_TEST_OK = "restore-test-ok";
    static final String KIND_RESTORE_TEST_FAILED = "restore-test-failed";
    private static final int NOTIFICATION_BACKUP = 3112;
    /** Il PC si è riacceso mentre Control era chiuso: apre la Panoramica. */
    static final String CHANNEL_PC = "nexus_pc_state";
    /** Un'unità del PC sta finendo lo spazio: apre Sistema, dove l'unità è segnata. */
    static final String KIND_DISK_LOW = "disk-low";
    static final String CHANNEL_DISK = "nexus_disk_space";
    /** Un modello installato ha vinto l'esame: la proposta è nel Nucleo. */
    static final String KIND_MODEL_EXAM = "model-exam";
    private static final int NOTIFICATION_MODEL_EXAM = 3116;
    /** Una regola «se succede, allora» è scattata: quale, si vede nel Nucleo. */
    static final String KIND_RULE = "rule-fired";
    private static final int NOTIFICATION_RULE = 3118;
    /** Il PC o il server si sono fermati da soli: apre la scatola nera nel centro notifiche. */
    static final String KIND_BLACK_BOX = "black-box";
    /** Dopo un aggiornamento una parte del server non risponde: quale, si legge nel centro notifiche. */
    static final String KIND_UPDATE_TROUBLE = "update-trouble";
    private static final int NOTIFICATION_UPDATE_TROUBLE = 3120;
    /** Un download o un gioco è arrivato sul PC: quale, si vede in Panoramica. */
    static final String KIND_ARRIVAL = "arrival-done";
    static final String CHANNEL_ARRIVALS = "nexus_arrivals";
    private static final int NOTIFICATION_ARRIVAL = 3119;
    private static final int NOTIFICATION_BLACK_BOX = 3115;
    private static final int NOTIFICATION_DISK_LOW = 3114;
    private static final int NOTIFICATION_PC_ONLINE = 3113;
    private static final long DAY_MS = 24 * 60 * 60_000L;
    private static final String PREFS = "nexus_notification_watch";

    /** Vero mentre l'Activity è in primo piano (stesso processo del JobService). */
    static volatile boolean appInForeground;

    private ConsoleNotifications() { }

    static void ensureChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (String retired : RETIRED_CHANNELS) manager.deleteNotificationChannel(retired);
        channel(manager, CHANNEL_RESPONSE, "Risposte pronte", "Una risposta lunga di NexusNXS è terminata mentre l'app era chiusa", NotificationManager.IMPORTANCE_DEFAULT, true);
        channel(manager, CHANNEL_CONSENT, "Consensi richiesti", "Un'azione di NexusNXS attende la tua conferma", NotificationManager.IMPORTANCE_HIGH, true);
        channel(manager, CHANNEL_SECURITY, "Sicurezza", "Nuovi dispositivi collegati e scadenze di sicurezza del motore AI", NotificationManager.IMPORTANCE_HIGH, true);
        channel(manager, CHANNEL_LOAD, "Carico del server", "GPU o RAM del server oltre il 90% da cinque minuti", NotificationManager.IMPORTANCE_DEFAULT, false);
        channel(manager, CHANNEL_UPDATE, "Aggiornamenti di Control", "Una nuova versione di Control è pronta sul tuo server", NotificationManager.IMPORTANCE_LOW, true);
        channel(manager, CHANNEL_BACKUP, "Backup", "Esito dei backup cifrati e delle prove di ripristino", NotificationManager.IMPORTANCE_LOW, true);
        channel(manager, CHANNEL_PC, "Stato del PC", "Il PC si è riacceso mentre Control era chiuso, oppure si è fermato da solo", NotificationManager.IMPORTANCE_DEFAULT, false);
        channel(manager, CHANNEL_DISK, "Spazio su disco", "Un'unità del PC sta finendo lo spazio libero", NotificationManager.IMPORTANCE_DEFAULT, true);
        channel(manager, CHANNEL_ARRIVALS, "Download e installazioni", "Un download o un gioco è pronto sul PC", NotificationManager.IMPORTANCE_DEFAULT, true);
    }

    private static void channel(NotificationManager manager, String id, String name, String description, int importance, boolean badge) {
        NotificationChannel channel = new NotificationChannel(id, name, importance);
        channel.setDescription(description);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setShowBadge(badge);
        manager.createNotificationChannel(channel);
    }

    /**
     * Un solo modello per tutte le notifiche di Control: stessa icona, stesso colore, testo intero quando si espande e
     * versione generica sulla schermata di blocco. Chi la usa aggiunge solo ciò che la distingue.
     */
    static Notification.Builder base(Context context, String channel, int id, String link, String title, String text, String publicText) {
        ensureChannels(context);
        Notification publicVersion = new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setColor(local.nexus.console.ui.NexusUi.ACCENT)
            .setContentTitle("NexusNXS")
            .setContentText(publicText)
            .build();
        return new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_control_monochrome)
            .setColor(local.nexus.console.ui.NexusUi.ACCENT)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(opens(context, id, link))
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true);
    }

    private static PendingIntent opens(Context context, int request, String link) {
        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse(link))
            .setClass(context, NativeMainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, request, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Pubblica per il tempo indicato: un avviso vecchio non resta nella tendina, lo storico è in Notifiche. */
    private static boolean post(Context context, int id, Notification.Builder notification, long timeoutMs) {
        context.getSystemService(NotificationManager.class).notify(id, notification.setTimeoutAfter(timeoutMs).build());
        return true;
    }

    /** Disco quasi pieno: testo generico, l'unità e lo spazio rimasto si vedono in Sistema › Archiviazione. */
    static boolean showDiskLow(Context context) {
        return canPost(context) && post(context, NOTIFICATION_DISK_LOW, base(context, CHANNEL_DISK, NOTIFICATION_DISK_LOW, LINK_SYSTEM,
            "Disco del PC quasi pieno", "Un'unità sta finendo lo spazio libero. Tocca per vedere quale.", "Avviso del server"), DAY_MS);
    }

    static boolean showModelExam(Context context) {
        return canPost(context) && post(context, NOTIFICATION_MODEL_EXAM, base(context, CHANNEL_PC, NOTIFICATION_MODEL_EXAM, LINK_SECTION_PREFIX + "services",
            "Trovato un modello migliore", "Ha vinto l'esame sulle tue richieste. Tocca per vedere i voti.", "Avviso del server"), DAY_MS);
    }

    static boolean showRule(Context context) {
        return canPost(context) && post(context, NOTIFICATION_RULE, base(context, CHANNEL_PC, NOTIFICATION_RULE, LINK_SECTION_PREFIX + "services",
            "Una regola è scattata", "Il PC ha superato una soglia che hai scelto. Tocca per vedere quale.", "Avviso del server"), DAY_MS);
    }

    static boolean showArrival(Context context) {
        return canPost(context) && post(context, NOTIFICATION_ARRIVAL, base(context, CHANNEL_ARRIVALS, NOTIFICATION_ARRIVAL, LINK_SECTION_PREFIX + "home",
            "Pronto sul PC", "Un download o un'installazione è finito. Tocca per vedere quale.", "Avviso del server").setOnlyAlertOnce(false), 6 * 60 * 60_000L);
    }

    static boolean showUpdateTrouble(Context context) {
        return canPost(context) && post(context, NOTIFICATION_UPDATE_TROUBLE, base(context, CHANNEL_PC, NOTIFICATION_UPDATE_TROUBLE, LINK_SECTION_PREFIX + "notifications",
            "Aggiornamento da controllare", "Una parte del server non risponde dopo l'aggiornamento. Tocca per vedere quale.", "Avviso del server"), DAY_MS);
    }

    static boolean showBlackBox(Context context) {
        return canPost(context) && post(context, NOTIFICATION_BLACK_BOX, base(context, CHANNEL_PC, NOTIFICATION_BLACK_BOX, LINK_SECTION_PREFIX + "notifications",
            "Arresto improvviso", "Il PC o il server si sono fermati da soli. Tocca per vedere la causa e i minuti prima.", "Avviso del server"), DAY_MS);
    }

    /** «PC acceso»: l'ora dell'avvio di Windows e lo stato del motore AI; tocca per aprire la Panoramica. */
    static boolean showPcOnline(Context context, long bootAt, long offlineMs, boolean aiPaused) {
        String text = "Acceso alle " + Formats.clock(bootAt)
            + (offlineMs >= 60_000L ? " dopo " + PcPower.span(offlineMs) + " spento" : "") + ", server pronto. "
            + (aiPaused ? "Il motore AI resta spento finché non lo accendi." : "Il motore AI è attivo.");
        return canPost(context) && post(context, NOTIFICATION_PC_ONLINE, base(context, CHANNEL_PC, NOTIFICATION_PC_ONLINE, LINK_SECTION_PREFIX + "home",
            "PC acceso", text, "Avviso del server"), 2 * 60 * 60_000L);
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
        Notification.Builder builder = base(context, CHANNEL_UPDATE, NOTIFICATION_CONTROL_UPDATE, LINK_UPDATE, "Aggiornamento di Control pronto",
            first.isEmpty() ? "Dal tuo server. Tocca per vedere le novità e installare." : first, "Aggiornamento disponibile")
            .setCategory(Notification.CATEGORY_RECOMMENDATION)
            .addAction(new Notification.Action.Builder(null, "Aggiorna ora", opens(context, NOTIFICATION_CONTROL_UPDATE + 1, LINK_UPDATE_INSTALL)).build());
        if (preview.length() > 0) builder.setStyle(new Notification.BigTextStyle().bigText(preview).setSummaryText("Novità"));
        return post(context, NOTIFICATION_CONTROL_UPDATE, builder, DAY_MS);
    }

    /** Android chiude Control mentre la sostituisce: a cose fatte lo dice e un tocco la riapre. */
    static boolean showControlUpdated(Context context) {
        return canPost(context) && post(context, NOTIFICATION_CONTROL_UPDATE, base(context, CHANNEL_UPDATE, NOTIFICATION_CONTROL_UPDATE + 2, LINK_SECTION_PREFIX + "home",
            "Control è aggiornata", "Tocca per riaprirla e vedere le novità.", "Aggiornamento completato"), 60 * 60_000L);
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

    /** Avvisi del backup: titolo e testo generici, i dettagli si vedono aprendo il Nucleo. */
    static boolean showBackup(Context context, String title, String text) {
        return canPost(context) && post(context, NOTIFICATION_BACKUP, base(context, CHANNEL_BACKUP, NOTIFICATION_BACKUP, LINK_SECTION_PREFIX + "services",
            title, text, "Avviso del server"), DAY_MS);
    }

    /** Carico alto prolungato: testo generico, il processo responsabile si vede in Sistema. */
    static boolean showHighLoad(Context context) {
        return canPost(context) && post(context, NOTIFICATION_HIGH_LOAD, base(context, CHANNEL_LOAD, NOTIFICATION_HIGH_LOAD, LINK_LOAD,
            "Server sotto carico", "GPU o RAM oltre il 90% da 5 minuti. Tocca per vedere chi pesa.", "Avviso del server"), 30 * 60_000L);
    }

    static void cancelHighLoad(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_HIGH_LOAD);
    }

    /** Avviso di nuovo dispositivo: tocca per aprire Sistema e verificare i dispositivi autorizzati. */
    static boolean showDevicePaired(Context context) {
        return canPost(context) && post(context, NOTIFICATION_DEVICE, base(context, CHANNEL_SECURITY, NOTIFICATION_DEVICE, LINK_DEVICES,
            "Nuovo dispositivo collegato", "Se non sei stato tu, tocca e revoca l'accesso da Sistema.", "Avviso di sicurezza").setOnlyAlertOnce(false), 60 * 60_000L);
    }

    /** Un dispositivo aspetta il sì: tre minuti, poi la richiesta scade. */
    static boolean showDeviceRequest(Context context) {
        return canPost(context) && post(context, NOTIFICATION_DEVICE, base(context, CHANNEL_SECURITY, NOTIFICATION_DEVICE, LINK_DEVICES,
            "Un dispositivo vuole entrare", "Tocca per confrontare il numero e decidere.", "Avviso di sicurezza").setOnlyAlertOnce(false), 3 * 60_000L);
    }

    /** Scadenza di sicurezza del runtime: testo generico, i dettagli restano in Sistema. */
    static boolean showRuntimeSecurity(Context context) {
        return canPost(context) && post(context, NOTIFICATION_RUNTIME_SECURITY, base(context, CHANNEL_SECURITY, NOTIFICATION_RUNTIME_SECURITY, LINK_SYSTEM,
            "Motore AI da aggiornare", "Un'eccezione di sicurezza scade: aggiorna Ollama prima che la chat si fermi. Tocca per i dettagli.", "Avviso di sicurezza"), 12 * 60 * 60_000L);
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
        if (KIND_CONSENT.equals(kind)) return post(context, NOTIFICATION_CONSENT, base(context, CHANNEL_CONSENT, NOTIFICATION_CONSENT, LINK_CONSENT,
            "Consenso richiesto", "Un'azione di NexusNXS attende la tua conferma.", "Conferma richiesta")
            .setCategory(Notification.CATEGORY_REMINDER).setOnlyAlertOnce(false), 10 * 60_000L);
        return KIND_RESPONSE.equals(kind) && post(context, NOTIFICATION_RESPONSE, base(context, CHANNEL_RESPONSE, NOTIFICATION_RESPONSE, LINK_RESPONSE,
            "Risposta pronta", "NexusNXS ha completato la risposta.", "Nuova risposta"), 30 * 60_000L);
    }

    /** Toglie dalla tendina le notifiche informative di Control; un consenso in attesa resta. */
    static void clearHistory(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (int id : new int[] { NOTIFICATION_RESPONSE, NOTIFICATION_DEVICE, NOTIFICATION_RUNTIME_SECURITY, NOTIFICATION_HIGH_LOAD, NOTIFICATION_CONTROL_UPDATE, NOTIFICATION_BACKUP, NOTIFICATION_DISK_LOW, NOTIFICATION_PC_ONLINE, NOTIFICATION_ARRIVAL }) {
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
        boolean responseShown = false, consentShown = false, deviceShown = false, runtimeShown = false, loadShown = false, updateShown = false, backupShown = false, diskShown = false, boxShown = false, examShown = false, ruleShown = false, arrivalShown = false, troubleShown = false;
        if (events != null) {
            for (int index = 0; index < events.length(); index++) {
                JSONObject event = events.optJSONObject(index);
                if (event == null) continue;
                if (sameInstance && event.optLong("cursor", 0L) <= known) continue;
                String kind = event.optString("kind", "");
                // Ogni evento nuovo entra nella giornata del server, anche quando non diventa una notifica.
                ServerDay.record(context, kind, event.optLong("createdAt", 0L) - skew);
                if (KIND_DEVICE_REQUEST.equals(kind) && !deviceShown) {
                    deviceShown = showDeviceRequest(context);
                    if (deviceShown) shown++;
                } else if (KIND_DEVICE.equals(kind) && !deviceShown) {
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
                } else if ((KIND_BACKUP_FAILED.equals(kind) || KIND_BACKUP_RESTORED.equals(kind)
                    || KIND_RESTORE_TEST_OK.equals(kind) || KIND_RESTORE_TEST_FAILED.equals(kind)) && !backupShown) {
                    // Anche in primo piano: la scheda è nel Nucleo, l'utente può essere altrove.
                    backupShown = KIND_RESTORE_TEST_OK.equals(kind)
                            ? showBackup(context, "Prova di ripristino riuscita", "L'ultimo backup si ripristina per intero: i dati sono al sicuro.")
                        : KIND_RESTORE_TEST_FAILED.equals(kind)
                            ? showBackup(context, "Prova di ripristino non riuscita", "L'ultimo backup non si ripristina. Tocca per fare un backup nuovo.")
                        : KIND_BACKUP_RESTORED.equals(kind)
                            ? showBackup(context, "Backup ripristinato", "Chat, memoria e impostazioni sono tornate al backup scelto.")
                            : showBackup(context, "Backup non riuscito", "Il backup cifrato non è stato completato. Tocca per riprovare.");
                    if (backupShown) shown++;
                } else if (KIND_DISK_LOW.equals(kind) && !diskShown) {
                    // Anche in primo piano: l'unità interessata si vede in Sistema › Archiviazione.
                    diskShown = showDiskLow(context);
                    if (diskShown) shown++;
                } else if (KIND_MODEL_EXAM.equals(kind) && !examShown) {
                    examShown = showModelExam(context);
                    if (examShown) shown++;
                } else if (KIND_RULE.equals(kind) && !ruleShown) {
                    ruleShown = showRule(context);
                    if (ruleShown) shown++;
                } else if (KIND_ARRIVAL.equals(kind) && !arrivalShown) {
                    arrivalShown = showArrival(context);
                    if (arrivalShown) shown++;
                } else if (KIND_UPDATE_TROUBLE.equals(kind) && !troubleShown) {
                    troubleShown = showUpdateTrouble(context);
                    if (troubleShown) shown++;
                } else if (KIND_BLACK_BOX.equals(kind) && !boxShown) {
                    boxShown = showBlackBox(context);
                    if (boxShown) shown++;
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
