package local.nexus.console;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

/** Riconosce dove comincia e dove finisce una frase, venti millesimi di secondo alla volta, imparando il fondo della stanza.
 * Mentre l’assistente parla sente anche la sua voce che torna dall'altoparlante: ne impara la forza e la distingue da chi lo interrompe. */
final class AssistantPhrase {
    static final int RATE = 16_000, FRAME = RATE / 50;
    static final int GOING = 0, DONE = 1, NOTHING = 2;
    private static final int FRAME_MS = 20, PATIENCE_MS = 7_000, PAUSE_MS = 950, EARLY_MS = 380, SHORTEST_MS = 260, LEAD_MS = 500, FAR_LEAD_MS = 900, LONGEST_MS = 28_500, ROOM_MS = 160;
    /** Per interromperlo serve una voce più decisa di un colpo di tosse, e prima si ascolta come rimbomba. */
    private static final int OVER_MS = 240, INSISTS_MS = 520, LEARN_MS = 600, ECHO_FRAMES = 25;
    private static final float OVER_ECHO = 1.9f, FAINT = 500f;
    /** Una stanza più rumorosa di così è già una voce: chi parla subito non diventa il fondo. */
    private static final float LOUDEST_ROOM = 650f;
    /** Forza di una voce, e quella di un sussurro: per il sussurro si aspetta un po' di più, o basterebbe un fruscio. */
    private static final float VOICE = 260f, WHISPER = 75f;
    private static final int FAINT_MS = 240;

    private final ByteArrayOutputStream phrase = new ByteArrayOutputStream();
    private final ArrayDeque<byte[]> lead = new ArrayDeque<>();
    private float quiet = 180f, strength;
    private int spoken, silence, waited, learned, beat, pauses, patience = PAUSE_MS;
    private boolean started;
    private final boolean over;
    private final float[] played = new float[ECHO_FRAMES];
    /** Quanto della voce dell’assistente rientra nel microfono. */
    private float echo;
    /** Punto più forte di ciò che si sta dicendo. */
    private float peak;

    AssistantPhrase() { this(false); }

    /** @param over si ascolta sopra la voce dell’assistente. */
    AssistantPhrase(boolean over) { this.over = over; }

    int feed(short[] frame, int count, boolean finish) { return feed(frame, count, finish, 0f); }

    /**
     * @param finish  chi parla ha detto di aver finito
     * @param playing forza di ciò che l’assistente sta dicendo adesso, 0 se tace
     */
    int feed(short[] frame, int count, boolean finish, float playing) {
        ByteBuffer bytes = ByteBuffer.allocate(FRAME * 2).order(ByteOrder.LITTLE_ENDIAN);
        double sum = 0;
        for (int index = 0; index < FRAME; index++) { short value = index < count ? frame[index] : 0; sum += (double) value * value; bytes.putShort(value); }
        strength = (float) Math.sqrt(sum / Math.max(1, count));
        // I primi istanti dicono com'è la stanza: il più quieto fa da fondo.
        if (waited < ROOM_MS) quiet = Math.min(LOUDEST_ROOM, waited == 0 ? strength : Math.min(quiet, strength));
        float loud = 0f;
        if (over) {
            // Il suono ci mette un attimo ad arrivare al microfono: vale il più forte dell'ultimo mezzo secondo.
            played[beat++ % ECHO_FRAMES] = playing;
            for (float value : played) loud = Math.max(loud, value);
        }
        boolean voice = strength > Math.max(over ? 320f : peak >= VOICE ? VOICE : WHISPER, Math.max(quiet * 2.6f, loud * echo * OVER_ECHO));
        if (voice) peak = Math.max(peak, strength); else if (!started && spoken == 0) peak = 0f;
        // Nelle pause si sente solo la stanza: non dice nulla di quanto rimbomba.
        if (loud > FAINT && !started) {
            float returned = (float) Math.sqrt(Math.max(0f, strength * strength - quiet * quiet)) / loud;
            if (learned < LEARN_MS) { learned += FRAME_MS; echo = Math.max(echo, returned); voice = false; }
            else echo += (returned - echo) * (voice ? .008f : returned > echo ? .2f : .004f);
        }
        // Il fondo scende subito e sale piano; sale anche sotto un rumore continuo, che altrimenti sembrerebbe una voce senza fine.
        if (loud == 0f || strength < quiet) quiet += (strength - quiet) * (strength < quiet ? .2f : voice ? .0025f : .03f);
        byte[] piece = bytes.array();
        if (started) {
            phrase.write(piece, 0, piece.length);
            silence = voice ? 0 : silence + FRAME_MS;
            if (voice) { spoken += FRAME_MS; patience = PAUSE_MS; }
            else if (silence == EARLY_MS && spoken >= SHORTEST_MS) pauses++;
            return finish || silence >= patience || phrase.size() / (RATE * 2 / 1000) >= LONGEST_MS ? enough() : GOING;
        }
        lead.add(piece);
        // Un sussurro si riconosce più tardi: si tiene più di ciò che lo precede.
        if (lead.size() * FRAME_MS > (over ? LEAD_MS : FAR_LEAD_MS)) lead.poll();
        spoken = voice ? spoken + FRAME_MS : Math.max(0, spoken - FRAME_MS / 2);
        waited += FRAME_MS;
        if (spoken >= (over ? OVER_MS : peak >= VOICE ? SHORTEST_MS / 2 : FAINT_MS)) { started = true; for (byte[] before : lead) phrase.write(before, 0, before.length); return GOING; }
        return finish || !over && waited > PATIENCE_MS ? NOTHING : GOING;
    }

    /** Qualcuno ha cominciato a parlare. */
    boolean begun() { return started; }

    /** Parla da un po': non era un cenno. */
    boolean insists() { return started && spoken >= INSISTS_MS; }

    /** Numero della pausa in corso, 0 se sta parlando. */
    int pause() { return silence >= EARLY_MS ? pauses : 0; }

    /** Quanto silenzio aspettare in questa pausa: poco se la frase è completa, di più se resta appesa. */
    void linger(int ms) { patience = ms; }

    private int enough() { return spoken >= SHORTEST_MS ? DONE : NOTHING; }

    /** Forza della voce sopra il fondo, tra 0 e 1. */
    float level() { return Math.min(1f, Math.max(0f, (float) (Math.log10(Math.max(1f, strength) / Math.max(60f, quiet)) / 1.5))); }

    /** La frase in WAV, con un attimo di ciò che la precede: la prima consonante non si perde. */
    byte[] wave() {
        byte[] sound = phrase.toByteArray();
        ByteBuffer file = ByteBuffer.allocate(44 + sound.length).order(ByteOrder.LITTLE_ENDIAN);
        file.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + sound.length).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII));
        file.putInt(16).putShort((short) 1).putShort((short) 1).putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16);
        return file.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(sound.length).put(sound).array();
    }
}