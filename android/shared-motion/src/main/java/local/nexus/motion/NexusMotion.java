package local.nexus.motion;

/**
 * Grammatica di movimento unica per tutti i client Android NexusNXS.
 *
 * Durate, curve e profilo adattivo sono definiti solo qui: telefono e orologio si muovono allo stesso modo.
 */
public final class NexusMotion {
    private NexusMotion() {}

    public static final int ENTER = 300;
    public static final int EXIT = 200;
    public static final int QUICK = 170;
    public static final int FADE_DELAY = 12;
    public static final int CURSOR_PULSE = 520;
    public static final int CONTENT_SWAP = 330;
    public static final int MATERIALIZE = 430;
    public static final int AMBIENT_PULSE = 950;
    public static final int PRESS = 85;
    public static final int RELEASE = 180;
    /** Ritardo tra un blocco e il successivo nell'entrata a cascata di una schermata. */
    public static final int CASCADE_STEP = 34;
    /** Distanza verticale dell'entrata a cascata (dp). */
    public static final int CASCADE_TRAVEL_DP = 12;
    /** Entrata a onda: scala iniziale di ciascun blocco (si "posa" sul piano). */
    public static final float WAVE_START_SCALE = .965f;
    /** Massimo numero di blocchi che partecipano all'onda: oltre, compaiono insieme. */
    public static final int WAVE_LIMIT = 10;
    /** Cambio sezione: scorrimento laterale breve nella direzione della scheda scelta. */
    public static final int SECTION_SWAP = 360;
    public static final int SECTION_TRAVEL_DP = 22;
    /** Gesto Indietro completato: la pagina esce e quella sotto viene avanti. */
    public static final int BACK_COMMIT = 420;
    /** Assestamento a molla: la gran parte del movimento avviene nel primo terzo. */
    public static final int SPRING = 560;
    /** Un livello che si riempie fino al valore nuovo. */
    public static final int LEVEL = 760;
    /** Due battiti di luce su un valore che sale in fretta. */
    public static final int BEATS = 1700;
    /** Il picco appena passato resta segnato, poi si perde; e l'onda con cui lo sfondo si distende quando il PC smette di faticare. */
    public static final int CREST_HOLD = 2600, RELIEF = 2400;
    /** Ritorno in cima: durata da vicino, e quella che nessuna pagina supera. */
    public static final int RISE = 340, RISE_MAX = 780;

    /** La molla di tutta l'app: quanto frena (1 = nessun rimbalzo) e quanto tira, per durata intera. */
    static final double SPRING_DAMPING = .82, SPRING_SPEED = 9.5;

    /**
     * Molla smorzata da 0 a 1: supera la meta di circa l'1% e si posa. Una formula, non una simulazione: stesso
     * movimento a 60, 90 e 120 Hz.
     */
    public static float spring(float t) {
        if (t <= 0f) return 0f;
        if (t >= 1f) return 1f;
        double damping = SPRING_DAMPING, speed = SPRING_SPEED, wave = speed * Math.sqrt(1 - damping * damping);
        return (float) (1 - Math.exp(-damping * speed * t) * (Math.cos(wave * t) + damping * speed / wave * Math.sin(wave * t)));
    }

    /**
     * Ritardo del blocco {@code index} nell'onda: il passo si accorcia man mano,
     * cosi l'onda accelera e una lista lunga non sembra mai lenta.
     */
    public static long waveDelay(int index, long stepMs) {
        return Math.round(stepMs * Math.pow(Math.max(0, index), .82));
    }

    public static final float STANDARD_X1 = .20f;
    public static final float STANDARD_Y1 = 0f;
    public static final float STANDARD_X2 = .20f;
    public static final float STANDARD_Y2 = 1f;
    public static final float EMPHASIZED_X1 = .20f;
    public static final float EMPHASIZED_Y1 = 0f;
    public static final float EMPHASIZED_X2 = 0f;
    public static final float EMPHASIZED_Y2 = 1f;

    public static final float CONTENT_START_SCALE = .987f;
    public static final int CONTENT_TRAVEL_DP = 16;

    /** Uno schermo più veloce mostra più fotogrammi dello stesso movimento, non un movimento più corto: contano solo memoria e risparmio. */
    public static float profileScale(boolean lowRam, boolean powerSave) { return lowRam || powerSave ? .72f : 1f; }

    public static long duration(int baseMs, float profileScale, boolean enabled) {
        return enabled ? Math.max(60L, Math.round(baseMs * profileScale)) : 0L;
    }
}
