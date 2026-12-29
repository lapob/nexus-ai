package local.nexus.console;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Bundle;
import android.os.Handler;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * L’assistente parla: la voce è quella del PC, una frase dopo l'altra, e mentre una suona la successiva è già in arrivo. Se il PC
 * non può parlare (AI spenta) parla il dispositivo con la sua voce italiana.
 */
final class AssistantVoice {
    interface Listener {
        void onLevel(float level);
        /** La frase che si sente adesso, e a che punto è (da 0 a 1). */
        void onSaying(String sentence, float progress);
        /** Ha detto tutto. */
        void onSilent();
    }

    private static final AudioAttributes SPEECH = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();

    private final Context context;
    private final AssistantLink link;
    private final Handler main;
    private final Listener listener;
    private final AudioManager audio;
    private final AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(SPEECH).build();
    private final ExecutorService asks = Executors.newSingleThreadExecutor(), plays = Executors.newSingleThreadExecutor();
    private volatile int turn;
    private volatile boolean phoneOnly, held, cut, soft, quietly;
    /** Forza del suono che sta uscendo adesso, 0 se tace. */
    private volatile float strength;
    /** La voce del telefono non dice quanto è forte: basta sapere che c'è. */
    private static final float PHONE_STRENGTH = 2_600f, SOFT = .28f, QUIET = .35f;
    /** Ultime frasi dette: servono a riconoscere la propria voce se rientra dal microfono. */
    private final java.util.ArrayDeque<String> lately = new java.util.ArrayDeque<>();
    private TextToSpeech phone;
    private boolean phoneReady;
    private int waiting;

    AssistantVoice(Context context, AssistantLink link, Handler main, Listener listener) {
        this.context = context.getApplicationContext();
        this.link = link;
        this.main = main;
        this.listener = listener;
        audio = context.getSystemService(AudioManager.class);
    }

    /** Se il PC può parlare adesso: altrimenti non gli si chiede nemmeno. */
    void setPcSpeaks(boolean speaks) {
        phoneOnly = !speaks;
        if (!speaks) wakePhone();
    }

    /** A chi sussurra si risponde sottovoce: la voce del PC lo fa da sé, quella del dispositivo si abbassa. */
    void setSoft(boolean value) { quietly = value; }

    boolean speaking() { return waiting > 0; }
    float strength() { return strength; }

    /** Tace all'istante, ma ricorda dov'era: {@link #goOn} riprende da lì. */
    void hold() {
        held = true;
        if (phoneReady && phone.isSpeaking()) { cut = true; phone.stop(); }
    }

    /** Si abbassa mentre qualcuno dice qualcosa: se era solo un cenno, continua. */
    void soften() { if (phoneReady && phone.isSpeaking()) hold(); else soft = true; }

    void goOn() { held = soft = false; }

    /** L'ultima cosa detta era una domanda. */
    boolean asked() { synchronized (lately) { return !lately.isEmpty() && lately.peekLast().trim().endsWith("?"); } }

    /** Vero se quelle parole le stava dicendo lui. */
    boolean saidIt(String heard) {
        java.util.Set<String> mine;
        synchronized (lately) { mine = new java.util.HashSet<>(words(String.join(" ", lately))); }
        java.util.List<String> theirs = words(heard);
        int same = 0;
        for (String word : theirs) if (mine.contains(word)) same++;
        return same >= Math.max(1, theirs.size() * .7f);
    }

    private void remember(String sentence) {
        synchronized (lately) {
            lately.add(sentence);
            if (lately.size() > 4) lately.poll();
        }
    }

    private static java.util.List<String> words(String text) {
        java.util.List<String> found = new java.util.ArrayList<>();
        for (String word : text.toLowerCase(Locale.ITALIAN).split("[^\\p{L}\\p{N}]+")) if (!word.isEmpty()) found.add(word);
        return found;
    }

    /** Fermo finché chi lo ha interrotto non ha finito. */
    private void pause(int mine) throws InterruptedException { while (held && mine == turn) Thread.sleep(16); }

    /** Accoda una frase. */
    void say(String sentence) {
        if (sentence.trim().isEmpty()) return;
        int mine = turn;
        if (waiting++ == 0) audio.requestAudioFocus(focus);
        try {
            AssistantSound sound = new AssistantSound();
            asks.execute(() -> { try { if (!phoneOnly && mine == turn) link.voice(sentence, sound, () -> mine == turn); } finally { sound.end(); } });
            plays.execute(() -> {
                boolean pc = false;
                try { pc = sound.starts(); } catch (InterruptedException closing) { Thread.currentThread().interrupt(); }
                if (mine == turn) {
                    remember(sentence);
                    if (pc) play(mine, sound, sentence);
                    else if (!speakHere(mine, sentence)) read(mine, sentence);
                }
                main.post(() -> { if (mine == turn && --waiting == 0) quiet(); });
            });
        } catch (RejectedExecutionException closing) { waiting = 0; }
    }

    void stop() {
        turn++;
        waiting = 0;
        held = cut = soft = false;
        if (phoneReady) phone.stop();
        audio.abandonAudioFocusRequest(focus);
    }

    private void quiet() {
        audio.abandonAudioFocusRequest(focus);
        listener.onSilent();
    }

    private void tell(int mine, String sentence, float progress) { main.post(() -> { if (mine == turn) listener.onSaying(sentence, progress); }); }

    /** Nessuna voce disponibile: le parole restano il tempo di leggerle. */
    private void read(int mine, String sentence) {
        long whole = Math.min(9_000L, 900L + 55L * sentence.length());
        try {
            for (long spent = 0L; spent < whole && mine == turn; spent += 100L) { pause(mine); tell(mine, sentence, spent / (float) whole); Thread.sleep(100L); }
        } catch (InterruptedException closing) { Thread.currentThread().interrupt(); }
    }

    private void play(int mine, AssistantSound sound, String sentence) {
        int rate = sound.rate(), channels = sound.channels(), at = 0;
        int mask = channels == 1 ? AudioFormat.CHANNEL_OUT_MONO : AudioFormat.CHANNEL_OUT_STEREO, block = rate * channels * 2 / 25 / 4 * 4;
        AudioTrack track = new AudioTrack.Builder().setAudioAttributes(SPEECH)
            .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(mask).build())
            .setBufferSizeInBytes(Math.max(AudioTrack.getMinBufferSize(rate, mask, AudioFormat.ENCODING_PCM_16BIT), block * 3)).build();
        try {
            pause(mine);
            track.play();
            byte[] piece = new byte[block];
            for (int size; mine == turn && (size = sound.take(at, piece)) > 0; at += size) {
                rest(mine, track);
                double sum = 0;
                for (int index = 0; index + 1 < size; index += 2) { double value = (short) (piece[index] & 0xff | piece[index + 1] << 8); sum += value * value; }
                float volume = soft ? SOFT : 1f;
                track.setVolume(volume);
                float loud = (float) Math.sqrt(sum / Math.max(1, size / 2)) * volume, level = Math.min(1f, loud / 5_200f);
                strength = loud;
                if (track.write(piece, 0, size) < 0) break;
                main.post(() -> { if (mine == turn) listener.onLevel(level); });
                tell(mine, sentence, sound.share(at, sentence.length()));
            }
            if (mine != turn) { track.pause(); track.flush(); return; }
            track.stop();
            // La coda del suono è ancora nel dispositivo.
            int frames = at / (2 * channels);
            for (int wait = 0; wait < 60 && mine == turn && track.getPlaybackHeadPosition() < frames && track.getPlaybackHeadPosition() > 0; wait++) { rest(mine, track); Thread.sleep(12); }
        } catch (InterruptedException closing) { Thread.currentThread().interrupt(); }
        finally { strength = 0f; track.release(); }
    }

    private void rest(int mine, AudioTrack track) throws InterruptedException {
        if (!held) return;
        track.pause();
        strength = 0f;
        pause(mine);
        if (mine == turn) track.play();
    }

    // #region La voce del telefono

    private void wakePhone() {
        if (phone != null) return;
        phone = new TextToSpeech(context, status -> {
            if (status != TextToSpeech.SUCCESS) return;
            // Senza una voce italiana si legge: l'accento sbagliato non si capirebbe.
            if (phone.setLanguage(Locale.ITALIAN) < TextToSpeech.LANG_AVAILABLE) return;
            phone.setAudioAttributes(SPEECH);
            phoneReady = true;
        });
    }

    /** false se questo dispositivo non ha una voce. */
    private boolean speakHere(int mine, String sentence) {
        main.post(this::wakePhone);
        try {
            for (int wait = 0; wait < 40 && !phoneReady && mine == turn; wait++) Thread.sleep(50);
            if (mine != turn) return true;
            if (!phoneReady) return false;
            pause(mine);
            if (mine != turn) return true;
            strength = PHONE_STRENGTH;
            java.util.concurrent.CountDownLatch said = new java.util.concurrent.CountDownLatch(1);
            phone.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { beat(0); }
                @Override public void onRangeStart(String id, int start, int end, int frame) { beat(start); }
                private void beat(int at) {
                    main.post(() -> { if (mine == turn) listener.onLevel(at % 2 == 0 ? .42f : .68f); });
                    tell(mine, sentence, at / (float) Math.max(1, sentence.length()));
                }
                @Override public void onDone(String id) { said.countDown(); }
                @SuppressWarnings("deprecation") @Override public void onError(String id) { said.countDown(); }
                @Override public void onStop(String id, boolean interrupted) { said.countDown(); }
            });
            String plain = sentence.replaceAll("[*_`#|~]+", "").replaceAll("https?://\\S+", "");
            Bundle how = new Bundle();
            how.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, quietly ? QUIET : 1f);
            if (phone.speak(plain, TextToSpeech.QUEUE_FLUSH, how, "assistant") != TextToSpeech.SUCCESS) return false;
            said.await(40, java.util.concurrent.TimeUnit.SECONDS);
            strength = 0f;
            // Zittito a metà e poi lasciato proseguire: ridice la frase da capo.
            if (cut && mine == turn) { pause(mine); cut = false; return speakHere(mine, sentence); }
        } catch (InterruptedException closing) { Thread.currentThread().interrupt(); }
        finally { strength = 0f; }
        return true;
    }

    // #endregion

    void shutdown() {
        stop();
        asks.shutdownNow();
        plays.shutdownNow();
        if (phone != null) phone.shutdown();
    }
}