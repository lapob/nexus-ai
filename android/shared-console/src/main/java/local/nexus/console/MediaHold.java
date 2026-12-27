package local.nexus.console;

import android.os.SystemClock;

/**
 * Il tasto centrale vive solo se c'è qualcosa da fermare o da riprendere. Un programma senza nome, messo in pausa da qui,
 * tace come se non ci fosse: per qualche minuto il tasto resta acceso, così lo si può far ripartire.
 */
public final class MediaHold {
    private static final long KEEP_MS = 10 * 60_000L;
    private long pausedAt;

    public void toggled(boolean wasPlaying) { pausedAt = wasPlaying ? SystemClock.elapsedRealtime() : 0; }

    /** Vero se il tasto ha un effetto, sapendo se adesso si sente qualcosa. */
    public boolean answers(boolean sounding) { return sounding || pausedAt > 0 && SystemClock.elapsedRealtime() - pausedAt < KEEP_MS; }
}
