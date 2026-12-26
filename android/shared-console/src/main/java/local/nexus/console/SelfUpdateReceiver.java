package local.nexus.console;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/**
 * Esito di un aggiornamento partito da solo. Non esportato, e vale solo per la sessione aperta da Control. Se Android vuole
 * una conferma non compare nessuna finestra a sorpresa: il pacchetto resta pronto e lo si trova aprendo Control.
 */
public final class SelfUpdateReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        int id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        if (id < 0 || id != SelfUpdate.session(context) || intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE) == PackageInstaller.STATUS_SUCCESS) return;
        SelfUpdate.refuse(context);
        try { context.getPackageManager().getPackageInstaller().abandonSession(id); } catch (Exception gone) { /* già chiusa */ }
    }
}
