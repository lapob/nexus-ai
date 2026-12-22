package local.nexus.console;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.PackageManager;

/**
 * Avvisi locali di sicurezza, server e alimentazione. Le notifiche delle
 * conversazioni e dei consensi passano invece da ConsoleNotifications.
 */
final class OperationalAlerts {
    private static final String NOTIFICATION_CHANNEL = "nexus_console_alerts";
    private static final int NOTIFICATION_SECURITY = 3101;
    private static final int NOTIFICATION_SERVER = 3102;
    private static final int NOTIFICATION_POWER = 3103;
    private final Activity activity;

    OperationalAlerts(Activity activity) {
        this.activity = activity;
    }

    void prepareNotifications() {
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        manager.deleteNotificationChannel("nexus_console");
        NotificationChannel channel = new NotificationChannel(NOTIFICATION_CHANNEL, "Avvisi operativi", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Sicurezza e operazioni richieste da NexusNXS Control");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
        ConsoleNotifications.ensureChannels(activity);
        if (android.os.Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            activity.requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 88);
    }

    /** Azzera dalla tendina gli avvisi di sicurezza, server e alimentazione già mostrati. */
    static void clearAll(android.content.Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (int id : new int[] { NOTIFICATION_SECURITY, NOTIFICATION_SERVER, NOTIFICATION_POWER }) manager.cancel(id);
    }

    private static int idFor(String kind) {
        return "security".equals(kind) ? NOTIFICATION_SECURITY : "server".equals(kind) ? NOTIFICATION_SERVER : NOTIFICATION_POWER;
    }

    /** Toglie dalla tendina un avviso che non vale più (es. nessun evento critico nelle ultime 24 ore). */
    void cancel(String kind) {
        activity.getSystemService(NotificationManager.class).cancel(idFor(kind));
    }

    void notifyUser(String kind, String message) {
        if (android.os.Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        String clean = message.length() > 120 ? message.substring(0, 120) + "…" : message;
        String title = "security".equals(kind) ? "Sicurezza NexusNXS" : "server".equals(kind) ? "Server NexusNXS" : "Alimentazione PC";
        int notificationId = idFor(kind);
        // Stesso modello delle altre notifiche. La sicurezza apre Sistema, dove si revocano i dispositivi; il resto la Panoramica.
        boolean security = "security".equals(kind);
        Notification value = ConsoleNotifications.base(activity, NOTIFICATION_CHANNEL, notificationId,
                security ? ConsoleNotifications.LINK_SYSTEM : ConsoleNotifications.LINK_SECTION_PREFIX + "home", title, clean, security ? "Avviso di sicurezza" : "Avviso del server")
            .setCategory(security ? Notification.CATEGORY_ERROR : Notification.CATEGORY_STATUS)
            // Un avviso non resta in tendina per sempre: dopo un giorno il registro in Sistema basta.
            .setTimeoutAfter(24 * 60 * 60_000L)
            .build();
        activity.getSystemService(NotificationManager.class).notify(notificationId, value);
    }
}
