package local.nexus.console;

import java.util.Arrays;

/** Una frase detta dal PC che sta ancora arrivando: chi la riceve la riempie, chi la suona la svuota senza aspettarne la fine. */
final class AssistantSound {
    private static final int RESERVE_MS = 280;

    private byte[] samples = new byte[96_000];
    private int size, rate, channels;
    private boolean ended;

    synchronized void begin(int rate, int channels) { this.rate = rate; this.channels = channels; notifyAll(); }

    synchronized void add(byte[] block, int count) {
        if (size + count > samples.length) samples = Arrays.copyOf(samples, Math.max(samples.length * 2, size + count));
        System.arraycopy(block, 0, samples, size, count);
        size += count;
        notifyAll();
    }

    synchronized void end() { ended = true; notifyAll(); }

    /** Aspetta il primo suono; false se non arriverà. */
    synchronized boolean starts() throws InterruptedException {
        while (size == 0 && !ended) wait(500L);
        return size > 0 && rate >= 8_000 && rate <= 48_000 && channels >= 1 && channels <= 2;
    }

    synchronized int rate() { return rate; }
    synchronized int channels() { return channels; }

    /** Copia da {@code at}; 0 se non c'è altro. Se la rete rallenta ne mette da parte un po': meglio una pausa sola che tanti singhiozzi. */
    synchronized int take(int at, byte[] block) throws InterruptedException {
        if (size - at < block.length) { int reserve = Math.max(block.length, rate * channels * 2 * RESERVE_MS / 1_000); while (size - at < reserve && !ended) wait(500L); }
        int count = Math.max(0, Math.min(block.length, size - at)) / (2 * channels) * (2 * channels);
        System.arraycopy(samples, at, block, 0, count);
        return count;
    }

    /** A che punto è la frase: finché non è arrivata tutta la lunghezza si stima dal testo. */
    synchronized float share(int at, int letters) {
        long whole = ended ? size : Math.max(size, letters * (long) rate * 2 * channels / 15);
        return whole == 0 ? 0f : Math.min(1f, at / (float) whole);
    }
}