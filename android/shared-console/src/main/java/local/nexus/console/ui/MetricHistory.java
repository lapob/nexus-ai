package local.nexus.console.ui;

import android.os.SystemClock;

import java.util.HashMap;
import java.util.Map;

/**
 * Ultimo minuto dei sensori, un valore al secondo per grafico. Vive fuori dalle viste: quando la dashboard si
 * ricostruisce (rotazione, cambio sezione, nuovo collegamento) i grafici ripartono dallo storico, non da zero.
 */
public final class MetricHistory {
    public static final int CAPACITY = 60;
    private static final long MIN_GAP_MS = 900L;
    private static final Map<String, Series> SERIES = new HashMap<>();

    private MetricHistory() { }

    private static final class Series {
        final float[] values = new float[CAPACITY];
        int count;
        long lastAt;
    }

    /** Registra un valore; false se ne è già arrivato uno meno di un secondo fa (flussi doppi, ricostruzioni). */
    public static synchronized boolean record(String label, float value) {
        Series series = SERIES.get(label);
        if (series == null) { series = new Series(); SERIES.put(label, series); }
        long now = SystemClock.elapsedRealtime();
        if (series.count > 0 && now - series.lastAt < MIN_GAP_MS) return false;
        if (series.count < CAPACITY) series.values[series.count++] = value;
        else {
            System.arraycopy(series.values, 1, series.values, 0, CAPACITY - 1);
            series.values[CAPACITY - 1] = value;
        }
        series.lastAt = now;
        return true;
    }

    /** Dopo una pausa i valori vecchi non sono più «l'ultimo minuto». */
    public static synchronized void forget() { SERIES.clear(); }

    /** Valore più alto dell'ultimo minuto; 0 se non c'è ancora storia. */
    public static synchronized float peak(String label) {
        Series series = SERIES.get(label);
        float peak = 0f;
        for (int index = 0; series != null && index < series.count; index++) peak = Math.max(peak, series.values[index]);
        return peak;
    }

    /** Copia dei valori in ordine, dal più vecchio al più recente; vuota se il grafico non ha ancora storia. */
    public static synchronized float[] values(String label) {
        Series series = SERIES.get(label);
        if (series == null) return new float[0];
        float[] copy = new float[series.count];
        System.arraycopy(series.values, 0, copy, 0, series.count);
        return copy;
    }
}
