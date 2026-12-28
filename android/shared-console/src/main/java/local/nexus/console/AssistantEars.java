package local.nexus.console;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Handler;

/**
 * Ascolta una frase: si accorge da sé quando si comincia e si finisce di parlare, anche sopra la voce dell’assistente. Il microfono è
 * aperto solo tra {@link #listen} o {@link #overhear} e la fine della frase; l'audio resta in memoria, va al PC e non viene mai salvato.
 */
final class AssistantEars {
    interface Heard {
        /** Forza della voce tra 0 e 1. */
        void onLevel(float level);
        /** Qualcuno parla sopra l’assistente. */
        void onCutIn();
        /** Continua a parlare: vuole la parola. */
        void onInsist();
        /** Una pausa: forse ha finito. Ciò che si è detto fin qui, con il numero della pausa per {@link #linger}. */
        void onPause(byte[] wave, int pause);
        /** La frase, in WAV a 16 kHz; {@code pause} è la pausa in cui è finita, 0 se dopo si è detto altro. */
        void onPhrase(byte[] wave, int pause);
        /** Nessuno ha parlato, o il microfono non si apre. */
        void onNothing(boolean broken);
    }

    /** Quanto è forte in questo istante ciò che esce dall'altoparlante. */
    interface Playing { float strength(); }

    private final Handler main;
    private final java.util.concurrent.atomic.AtomicInteger pauses = new java.util.concurrent.atomic.AtomicInteger();
    private volatile int turn, live = -1, lingering, patience;
    private volatile boolean finish;

    AssistantEars(Handler main) { this.main = main; }

    void listen(Heard heard) { open(heard, null); }

    /** Tiene l'orecchio aperto mentre l’assistente parla: si fa sentire solo se qualcuno lo interrompe. */
    void overhear(Heard heard, Playing playing) { open(heard, playing); }

    private void open(Heard heard, Playing playing) {
        int mine = ++turn;
        live = mine;
        finish = false;
        new Thread(() -> follow(mine, heard, playing), "nexus-assistant-ears").start();
    }

    /** Ho finito: ciò che si è detto parte subito. */
    void finish() { finish = true; }

    void stop() { turn++; }

    /** Il microfono è già aperto. */
    boolean open() { return live == turn; }

    /** Quanto silenzio aspettare ancora in quella pausa. */
    void linger(int pause, int ms) { patience = ms; lingering = pause; }

    @SuppressLint("MissingPermission") // Chi ascolta ha già il permesso: lo chiede AssistantStage.
    private void follow(int mine, Heard heard, Playing playing) {
        AudioRecord microphone = null;
        AcousticEchoCanceler echo = null;
        try {
            int room = Math.max(AudioRecord.getMinBufferSize(AssistantPhrase.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), AssistantPhrase.FRAME * 8);
            microphone = new AudioRecord(playing == null ? MediaRecorder.AudioSource.VOICE_RECOGNITION : MediaRecorder.AudioSource.VOICE_COMMUNICATION, AssistantPhrase.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, room);
            if (microphone.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("microfono occupato");
            if (playing != null && AcousticEchoCanceler.isAvailable()) {
                echo = AcousticEchoCanceler.create(microphone.getAudioSessionId());
                if (echo != null) echo.setEnabled(true);
            }
            microphone.startRecording();
            record(mine, microphone, heard, playing);
        } catch (RuntimeException unavailable) {
            if (mine == turn) live = -1;
            main.post(() -> { if (mine == turn) heard.onNothing(true); });
        } finally {
            if (microphone != null) { try { microphone.stop(); } catch (IllegalStateException closed) { /* mai partito */ } microphone.release(); }
            if (echo != null) echo.release();
        }
    }

    private void record(int mine, AudioRecord microphone, Heard heard, Playing playing) {
        short[] frame = new short[AssistantPhrase.FRAME];
        AssistantPhrase phrase = new AssistantPhrase(playing != null);
        boolean silent = playing != null, insisted = playing == null;
        int state = AssistantPhrase.GOING, told = 0, seen = 0, pause = 0;
        while (mine == turn && state == AssistantPhrase.GOING) {
            int count = microphone.read(frame, 0, frame.length);
            if (count <= 0) throw new IllegalStateException("microfono chiuso");
            state = phrase.feed(frame, count, finish, playing == null ? 0f : playing.strength());
            if (silent && !phrase.begun()) continue;
            if (silent) { silent = false; main.post(() -> { if (mine == turn) heard.onCutIn(); }); }
            if (!insisted && phrase.insists()) { insisted = true; main.post(() -> { if (mine == turn) heard.onInsist(); }); }
            if (state == AssistantPhrase.GOING && phrase.pause() > seen) {
                seen = phrase.pause();
                int now = pause = pauses.incrementAndGet();
                byte[] sofar = phrase.wave();
                main.post(() -> { if (mine == turn) heard.onPause(sofar, now); });
            }
            if (pause != 0 && lingering == pause && phrase.pause() == seen) { lingering = 0; phrase.linger(patience); }
            if (++told % 2 != 0) continue;
            float level = phrase.level();
            main.post(() -> { if (mine == turn) heard.onLevel(level); });
        }
        if (mine != turn) return;
        live = -1;
        byte[] wave = state == AssistantPhrase.DONE ? phrase.wave() : null;
        int ended = seen != 0 && phrase.pause() == seen ? pause : 0;
        main.post(() -> { if (mine != turn) return; if (wave != null) heard.onPhrase(wave, ended); else heard.onNothing(false); });
    }
}
