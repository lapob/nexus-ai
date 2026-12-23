package local.nexus.console;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;

/**
 * Esito dell'installazione di un aggiornamento di Control. Non esportato: lo raggiunge solo il
 * PendingIntent creato da ControlUpdater, e solo per la sessione che Control stesso ha avviato.
 * Se Android chiede conferma (prima installazione dal canale), apre la sua schermata di sistema.
 */
public final class ControlUpdateReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null || !ControlUpdater.ACTION_INSTALL_STATUS.equals(intent.getAction())) return;
        int sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        if (sessionId < 0 || sessionId != ControlUpdater.pendingSession(context)) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status != PackageInstaller.STATUS_SUCCESS && ControlUpdater.refusedAutomatic(context)) {
            // Partito da solo e non accettato in silenzio: nessuna finestra a sorpresa, resta il pulsante Installa.
            ControlUpdater.clearPending(context);
            try { context.getPackageManager().getPackageInstaller().abandonSession(sessionId); } catch (Exception ignored) { }
            ControlUpdater.installationStopped();
            return;
        }
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm == null) return;
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { context.startActivity(confirm); } catch (Exception ignored) { }
            return;
        }
        ControlUpdater.clearPending(context);
        if (status == PackageInstaller.STATUS_SUCCESS) {
            if (ControlUpdater.finishedAlone(context)) return;
            ConsoleNotifications.showControlUpdated(context);
            Toast.makeText(context, "Control è aggiornata", Toast.LENGTH_LONG).show();
        } else if (!ControlUpdater.installationStopped()) {
            // Con Control aperta l'esito si legge nella scheda, con «Riprova»: il messaggio serve solo se è stata chiusa.
            Toast.makeText(context, "Aggiornamento non installato: riprova da Panoramica.", Toast.LENGTH_LONG).show();
        }
    }
}
