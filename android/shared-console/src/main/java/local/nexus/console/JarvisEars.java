package local.nexus.console;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Handler;

/**
 * Ascolta una frase: si accorge da sé quando si comincia e si finisce di parlare, anche sopra la voce di Jarvis. Il microfono è
 * aperto solo tra {@link #listen} o {@link #overhear} e la fine della frase; l'audio resta in memoria, va al PC e non viene mai salvato.
 */
final class JarvisEars {
    interface Heard {
        /** Forza della voce tra 0 e 1. */
        void onLevel(float level);
        /** Qualcuno parla sopra Jarvis. */
        void onCutIn();
        /** La frase, in WAV a 16 kHz. */
        void onPhrase(byte[] wave);
        /** Nessuno ha parlato, o il microfono non si apre. */
        void onNothing(boolean broken);
    }

    /** Quanto è forte in questo istante ciò che esce dall'altoparlante. */
    interface Playing { float strength(); }

    private final Handler main;
    private volatile int turn;
    private volatile boolean finish;

    JarvisEars(Handler main) { this.main = main; }

    void listen(Heard heard) { open(heard, null); }

    /** Tiene l'orecchio aperto mentre Jarvis parla: si fa sentire solo se qualcuno lo interrompe. */
    void overhear(Heard heard, Playing playing) { open(heard, playing); }

    private void open(Heard heard, Playing playing) {
        int mine = ++turn;
        finish = false;
        new Thread(() -> follow(mine, heard, playing), "nexus-jarvis-ears").start();
    }

    /** Ho finito: ciò che si è detto parte subito. */
    void finish() { finish = true; }

    void stop() { turn++; }

    @SuppressLint("MissingPermission") // Chi ascolta ha già il permesso: lo chiede JarvisStage.
    private void follow(int mine, Heard heard, Playing playing) {
        AudioRecord microphone = null;
        AcousticEchoCanceler echo = null;
        try {
            int room = Math.max(AudioRecord.getMinBufferSize(JarvisPhrase.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), JarvisPhrase.FRAME * 8);
            microphone = new AudioRecord(playing == null ? MediaRecorder.AudioSource.VOICE_RECOGNITION : MediaRecorder.AudioSource.VOICE_COMMUNICATION, JarvisPhrase.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, room);
            if (microphone.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("microfono occupato");
            if (playing != null && AcousticEchoCanceler.isAvailable()) {
                echo = AcousticEchoCanceler.create(microphone.getAudioSessionId());
                if (echo != null) echo.setEnabled(true);
            }
            microphone.startRecording();
            record(mine, microphone, heard, playing);
        } catch (RuntimeException unavailable) {
            main.post(() -> { if (mine == turn) heard.onNothing(true); });
        } finally {
            if (microphone != null) { try { microphone.stop(); } catch (IllegalStateException closed) { /* mai partito */ } microphone.release(); }
            if (echo != null) echo.release();
        }
    }

    private void record(int mine, AudioRecord microphone, Heard heard, Playing playing) {
        short[] frame = new short[JarvisPhrase.FRAME];
        JarvisPhrase phrase = new JarvisPhrase(playing != null);
        boolean silent = playing != null;
        int state = JarvisPhrase.GOING, told = 0;
        while (mine == turn && state == JarvisPhrase.GOING) {
            int count = microphone.read(frame, 0, frame.length);
            if (count <= 0) throw new IllegalStateException("microfono chiuso");
            state = phrase.feed(frame, count, finish, playing == null ? 0f : playing.strength());
            if (silent && !phrase.begun()) continue;
            if (silent) { silent = false; main.post(() -> { if (mine == turn) heard.onCutIn(); }); }
            if (++told % 2 != 0) continue;
            float level = phrase.level();
            main.post(() -> { if (mine == turn) heard.onLevel(level); });
        }
        if (mine != turn) return;
        byte[] wave = state == JarvisPhrase.DONE ? phrase.wave() : null;
        main.post(() -> { if (mine != turn) return; if (wave != null) heard.onPhrase(wave); else heard.onNothing(false); });
    }
}
