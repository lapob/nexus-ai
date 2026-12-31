package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import java.util.Arrays;

/**
 * Quanto ci mette ogni parte ad accendersi e a spegnersi, imparato dalle ultime volte comandate da qui: serve all'anello
 * per riempirsi e svuotarsi al passo giusto. Senza una misura vera non prevede nulla, e la luce resta una scia.
 */
final class PowerPace {
    /** Nello stesso ordine delle luci attorno al nucleo. */
    static final int AI = 0, IMAGES = 1, RESEARCH = 2, COUNT = 3;
    private static final String PREFERENCES = "power-pace";
    private static final int REMEMBERED = 5;
    private static final long LONGEST_MS = 150_000L;
    /** Se nessuno ha guardato per un po', l'istante dell'arrivo non è noto: niente misura e niente vibrazione. */
    private static final long BLIND_MS = 6_000L, PROMISE_MS = 20_000L;

    private static SharedPreferences memory;
    private static final long[] startedAt = new long[COUNT], lookedAt = new long[COUNT], promisedUntil = new long[COUNT];
    /** Ciò che si sta contando è uno spegnimento. */
    private static final boolean[] down = new boolean[COUNT];
    private static final boolean[] wasOn = new boolean[COUNT], fromOff = new boolean[COUNT];
    private static final int[] shown = { -1, -1, -1 };

    private PowerPace() { }

    static void open(Context context) { memory = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE); }

    /** Comando di accensione partito da qui, adesso. Una parte già accesa non riparte; una che sta già salendo non ricomincia. */
    static void begin(int part) { count(part, false); }

    static void beginAll() { for (int part = 0; part < COUNT; part++) begin(part); }

    /** Lo stesso per lo spegnimento. */
    static void end(int part) { count(part, true); }

    static void endAll() { for (int part = 0; part < COUNT; part++) end(part); }

    private static void count(int part, boolean off) {
        if (startedAt[part] != 0L && down[part] == off) return;
        down[part] = off;
        startedAt[part] = wasOn[part] == off ? SystemClock.elapsedRealtime() : 0L;
    }

    /** L'accensione parte tra un attimo, dopo un altro comando: la luce conta già dal tocco. */
    static void promise(int part) {
        begin(part);
        if (startedAt[part] != 0L) promisedUntil[part] = SystemClock.elapsedRealtime() + PROMISE_MS;
    }

    /** Il comando che doveva precederla non è riuscito. */
    static void unpromise() { for (int part = 0; part < COUNT; part++) if (promisedUntil[part] != 0L) clear(part); }

    static void clear(int part) { startedAt[part] = promisedUntil[part] = 0L; }

    static void clearAll() { for (int part = 0; part < COUNT; part++) clear(part); }

    /** A ogni lettura: `on` è ciò che il PC ha misurato, `lamp` ciò che si mostra (vedi {@link PartPower}). */
    static void follow(int part, boolean on, int lamp) {
        long now = SystemClock.elapsedRealtime();
        boolean watched = now - lookedAt[part] < BLIND_MS;
        lookedAt[part] = now;
        if (on && !wasOn[part] && !down[part] && startedAt[part] != 0L && watched) learn(part, now - startedAt[part]);
        wasOn[part] = on;
        if (lamp != shown[part]) {
            // «Spenta» si dice solo a cose fatte: è lì che finisce il conto.
            if (lamp == PartPower.OFF && shown[part] == PartPower.MOVING && down[part] && startedAt[part] != 0L && watched) learn(part, now - startedAt[part]);
            if (lamp == PartPower.MOVING) fromOff[part] = shown[part] == PartPower.OFF;
            else if (lamp == PartPower.ON && shown[part] == PartPower.MOVING && fromOff[part] && watched) PowerTouch.arrive(part);
            shown[part] = lamp;
        }
        if (lamp == PartPower.MOVING) promisedUntil[part] = 0L;
        else if (now > promisedUntil[part]) clear(part);
    }

    /** Inizio del cambio in corso, 0 se non è partita da qui. */
    static long started(int part) { return startedAt[part]; }

    /** Durata prevista, 0 se non c'è ancora una misura: la mediana, così un avvio insolito non sposta tutto. */
    static long expected(int part) {
        long[] known = known(part);
        // Accendersi non si prevede senza una misura; spegnersi è breve, e l'anello può svuotarsi già dalla prima volta.
        if (known.length == 0) return down[part] ? PartPower.SEEN_MS : 0L;
        Arrays.sort(known);
        return Math.max(PartPower.SEEN_MS, known[known.length / 2]);
    }

    private static String key(int part) { return (down[part] ? "off" : "part") + part; }

    private static long[] known(int part) {
        String saved = memory == null ? "" : memory.getString(key(part), "");
        return saved.isEmpty() ? new long[0] : Arrays.stream(saved.split(",")).mapToLong(Long::parseLong).toArray();
    }

    private static void learn(int part, long took) {
        if (memory == null || took <= 0L || took > LONGEST_MS) return;
        long[] known = known(part);
        StringBuilder next = new StringBuilder();
        for (int index = Math.max(0, known.length - REMEMBERED + 1); index < known.length; index++) next.append(known[index]).append(',');
        memory.edit().putString(key(part), next.append(took).toString()).apply();
    }
}