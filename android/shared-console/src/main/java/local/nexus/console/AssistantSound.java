package local.nexus.console;

import java.util.Arrays;

/** Una frase detta dal PC che sta ancora arrivando: chi la riceve la riempie, chi la suona la svuota senza aspettarne la fine. */
final class AssistantSound {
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

    /** Copia da {@code at}: aspetta che il blocco sia pieno o che la frase sia finita. 0 se non c'è altro. */
    synchronized int take(int at, byte[] block) throws InterruptedException {
        while (size - at < block.length && !ended) wait(500L);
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