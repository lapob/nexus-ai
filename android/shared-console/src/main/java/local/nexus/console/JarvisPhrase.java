package local.nexus.console;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

/** Riconosce dove comincia e dove finisce una frase, venti millesimi di secondo alla volta, imparando il fondo della stanza. */
final class JarvisPhrase {
    static final int RATE = 16_000, FRAME = RATE / 50;
    static final int GOING = 0, DONE = 1, NOTHING = 2;
    private static final int FRAME_MS = 20, PATIENCE_MS = 7_000, PAUSE_MS = 950, SHORTEST_MS = 260, LEAD_MS = 500, LONGEST_MS = 28_500, ROOM_MS = 160;
    /** Una stanza più rumorosa di così è già una voce: chi parla subito non diventa il fondo. */
    private static final float LOUDEST_ROOM = 650f;

    private final ByteArrayOutputStream phrase = new ByteArrayOutputStream();
    private final ArrayDeque<byte[]> lead = new ArrayDeque<>();
    private float quiet = 180f, strength;
    private int spoken, silence, waited;
    private boolean started;

    /** @param finish chi parla ha detto di aver finito. */
    int feed(short[] frame, int count, boolean finish) {
        ByteBuffer bytes = ByteBuffer.allocate(FRAME * 2).order(ByteOrder.LITTLE_ENDIAN);
        double sum = 0;
        for (int index = 0; index < FRAME; index++) { short value = index < count ? frame[index] : 0; sum += (double) value * value; bytes.putShort(value); }
        strength = (float) Math.sqrt(sum / Math.max(1, count));
        // I primi istanti dicono com'è la stanza: il più quieto fa da fondo.
        if (waited < ROOM_MS) quiet = Math.min(LOUDEST_ROOM, waited == 0 ? strength : Math.min(quiet, strength));
        boolean voice = strength > Math.max(260f, quiet * 2.6f);
        // Il fondo scende subito e sale piano; sale anche sotto un rumore continuo, che altrimenti sembrerebbe una voce senza fine.
        quiet += (strength - quiet) * (strength < quiet ? .2f : voice ? .0025f : .03f);
        byte[] piece = bytes.array();
        if (started) {
            phrase.write(piece, 0, piece.length);
            silence = voice ? 0 : silence + FRAME_MS;
            if (voice) spoken += FRAME_MS;
            return finish || silence >= PAUSE_MS || phrase.size() / (RATE * 2 / 1000) >= LONGEST_MS ? enough() : GOING;
        }
        lead.add(piece);
        if (lead.size() * FRAME_MS > LEAD_MS) lead.poll();
        spoken = voice ? spoken + FRAME_MS : Math.max(0, spoken - FRAME_MS / 2);
        waited += FRAME_MS;
        if (spoken >= SHORTEST_MS / 2) { started = true; for (byte[] before : lead) phrase.write(before, 0, before.length); return GOING; }
        return finish || waited > PATIENCE_MS ? NOTHING : GOING;
    }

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