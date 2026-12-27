package local.nexus.console;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Handler;

/**
 * Ascolta una frase: si accorge da sé quando si comincia e si finisce di parlare. Il microfono è aperto solo tra
 * {@link #listen} e la fine della frase; l'audio resta in memoria, va al PC e non viene mai salvato.
 */
final class JarvisEars {
    interface Heard {
        /** Forza della voce tra 0 e 1. */
        void onLevel(float level);
        /** La frase, in WAV a 16 kHz. */
        void onPhrase(byte[] wave);
        /** Nessuno ha parlato, o il microfono non si apre. */
        void onNothing(boolean broken);
    }

    private final Handler main;
    private volatile int turn;
    private volatile boolean finish;

    JarvisEars(Handler main) { this.main = main; }

    void listen(Heard heard) {
        int mine = ++turn;
        finish = false;
        new Thread(() -> follow(mine, heard), "nexus-jarvis-ears").start();
    }

    /** Ho finito: ciò che si è detto parte subito. */
    void finish() { finish = true; }

    void stop() { turn++; }

    @SuppressLint("MissingPermission") // Chi ascolta ha già il permesso: lo chiede JarvisStage.
    private void follow(int mine, Heard heard) {
        AudioRecord microphone = null;
        try {
            int room = Math.max(AudioRecord.getMinBufferSize(JarvisPhrase.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), JarvisPhrase.FRAME * 8);
            microphone = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, JarvisPhrase.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, room);
            if (microphone.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("microfono occupato");
            microphone.startRecording();
            record(mine, microphone, heard);
        } catch (RuntimeException unavailable) {
            main.post(() -> { if (mine == turn) heard.onNothing(true); });
        } finally {
            if (microphone != null) { try { microphone.stop(); } catch (IllegalStateException closed) { /* mai partito */ } microphone.release(); }
        }
    }

    private void record(int mine, AudioRecord microphone, Heard heard) {
        short[] frame = new short[JarvisPhrase.FRAME];
        JarvisPhrase phrase = new JarvisPhrase();
        int state = JarvisPhrase.GOING, told = 0;
        while (mine == turn && state == JarvisPhrase.GOING) {
            int count = microphone.read(frame, 0, frame.length);
            if (count <= 0) throw new IllegalStateException("microfono chiuso");
            state = phrase.feed(frame, count, finish);
            if (++told % 2 != 0) continue;
            float level = phrase.level();
            main.post(() -> { if (mine == turn) heard.onLevel(level); });
        }
        if (mine != turn) return;
        byte[] wave = state == JarvisPhrase.DONE ? phrase.wave() : null;
        main.post(() -> { if (mine != turn) return; if (wave != null) heard.onPhrase(wave); else heard.onNothing(false); });
    }
}
