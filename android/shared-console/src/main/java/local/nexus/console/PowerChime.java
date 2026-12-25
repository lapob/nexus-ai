package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.SystemClock;

/**
 * Una nota breve quando una parte ha finito di accendersi: insieme formano un accordo. Si calcola sul momento, non c'è
 * nessun file. Tace se il suono è tolto qui o se il dispositivo è in silenzioso o vibrazione.
 */
final class PowerChime {
    private static final String PREFERENCES = "power-chime", KEY = "on";
    private static final int RATE = 44_100, LENGTH_MS = 900;
    /** Do, sol, mi: nell'ordine di {@link PowerPace}. */
    private static final double[] NOTES = { 523.25, 783.99, 659.26 };

    private static SharedPreferences memory;
    private static AudioManager audio;

    private PowerChime() { }

    static void open(Context context) {
        memory = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        audio = context.getApplicationContext().getSystemService(AudioManager.class);
    }

    static boolean on() { return memory != null && memory.getBoolean(KEY, true); }

    /** Toglie o rimette il suono; quando torna si fa sentire. */
    static boolean toggle() {
        boolean next = !on();
        memory.edit().putBoolean(KEY, next).apply();
        if (next) play(PowerPace.AI);
        return next;
    }

    static void play(int part) {
        if (!on() || audio == null || audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
        new Thread(() -> sound(NOTES[part]), "power-chime").start();
    }

    private static void sound(double pitch) {
        short[] wave = wave(pitch);
        AudioTrack track = null;
        try {
            track = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(wave.length * 2).build();
            track.write(wave, 0, wave.length);
            track.play();
            SystemClock.sleep(LENGTH_MS + 200L);
        } catch (IllegalStateException | IllegalArgumentException | UnsupportedOperationException unavailable) {
            // Senza un'uscita audio l'accensione prosegue in silenzio.
        } finally {
            if (track != null) track.release();
        }
    }

    /** Attacco morbido e coda che si spegne, con due armonici leggeri: una campanella di vetro, senza schiocchi. */
    private static short[] wave(double pitch) {
        short[] wave = new short[RATE * LENGTH_MS / 1000];
        for (int index = 0; index < wave.length; index++) {
            double at = index / (double) RATE, turn = 2 * Math.PI * pitch * at;
            double body = Math.sin(turn) * Math.exp(-5.5 * at) + .28 * Math.sin(2 * turn) * Math.exp(-9 * at) + .1 * Math.sin(3 * turn) * Math.exp(-14 * at);
            double edge = Math.min(1, at / .008) * Math.min(1, (wave.length - index) / (RATE * .03));
            wave[index] = (short) Math.round(body * edge * .2 * Short.MAX_VALUE);
        }
        return wave;
    }
}