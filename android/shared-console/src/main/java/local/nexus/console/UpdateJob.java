package local.nexus.console;

import android.annotation.SuppressLint;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

/**
 * Cerca una versione nuova anche con Control chiusa: una richiesta minuscola ogni tre ore, quando c'è rete e la batteria non è
 * scarica. Se la trova la scarica e la installa mentre nessuno la usa. Nessun servizio resta acceso.
 */
public final class UpdateJob extends JobService {
    private static final int LOOK = 4310, INSTALL = 4311;
    private static final long EVERY_MS = 3 * 60 * 60_000L;

    // Il telefono non chiede quel permesso: lì `lasts` è falso, e il controllo vero è due righe sopra.
    @SuppressLint("MissingPermission")
    static void keepLooking(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(LOOK) != null) return;
        // L'orologio la riprende da sé dopo un riavvio; il telefono, che si apre spesso, alla prima apertura.
        boolean lasts = context.checkSelfPermission(android.Manifest.permission.RECEIVE_BOOT_COMPLETED) == PackageManager.PERMISSION_GRANTED;
        jobs.schedule(new JobInfo.Builder(LOOK, new ComponentName(context, UpdateJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setRequiresBatteryNotLow(true).setPeriodic(EVERY_MS).setPersisted(lasts).build());
    }

    static void installSoon(Context context) {
        context.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(INSTALL, new ComponentName(context, UpdateJob.class))
            .setMinimumLatency(SelfUpdate.CALM_MS + 5_000L).setOverrideDeadline(SelfUpdate.CALM_MS * 4).build());
    }

    @Override public boolean onStartJob(JobParameters params) {
        Context context = getApplicationContext();
        new Thread(() -> {
            boolean ready = params.getJobId() == INSTALL || SelfUpdate.look(context) == SelfUpdate.READY;
            // Se è in uso ci pensa la prossima uscita da Control.
            if (ready) SelfUpdate.installAlone(context);
            jobFinished(params, false);
        }, "nexus-self-update").start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return false; }
}
