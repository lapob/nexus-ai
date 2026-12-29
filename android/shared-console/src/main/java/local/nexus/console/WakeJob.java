package local.nexus.console;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/**
 * Acceso il PC e messo via il telefono (o abbassato il polso), l'altro dispositivo deve poterlo sapere lo stesso: finché dura
 * l'accensione, tre minuti al massimo, si continua a dirlo. Finisce appena l'altro lo sa o il PC è pronto.
 */
public final class WakeJob extends JobService {
    private static final int ID = 4_320;
    private final Handler main = new Handler(Looper.getMainLooper());
    private WakeEcho echo;

    static void keep(Context context) {
        if (WakeMemory.since(context) == 0L || HomeLink.echo(context) == null) return;
        JobInfo.Builder job = new JobInfo.Builder(ID, new ComponentName(context, WakeJob.class));
        if (Build.VERSION.SDK_INT >= 31) job.setExpedited(true); else job.setOverrideDeadline(0L);
        context.getSystemService(JobScheduler.class).schedule(job.build());
    }

    static void stop(Context context) { context.getSystemService(JobScheduler.class).cancel(ID); }

    @Override public boolean onStartJob(JobParameters params) {
        long since = WakeMemory.since(this);
        if (since == 0L) return false;
        echo = new WakeEcho(this, main, new WakeEcho.Heard() {
            @Override public void kindled(long earlier) { }
            @Override public void awake() { WakeMemory.clear(WakeJob.this); finish(params); }
            @Override public void shared() { finish(params); }
        });
        echo.open();
        main.postDelayed(() -> finish(params), since + WakeMemory.WINDOW_MS - SystemClock.elapsedRealtime());
        return true;
    }

    private void finish(JobParameters params) {
        if (echo == null) return;
        quiet();
        jobFinished(params, false);
    }

    private void quiet() {
        main.removeCallbacksAndMessages(null);
        if (echo != null) echo.close();
        echo = null;
    }

    @Override public boolean onStopJob(JobParameters params) { quiet(); return false; }
}