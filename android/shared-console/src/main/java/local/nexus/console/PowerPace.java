package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import java.util.Arrays;

/**
 * Quanto ci mette ogni parte ad accendersi, imparato dalle ultime accensioni comandate da qui: serve all'anello per
 * riempirsi al passo giusto. Senza una misura vera non prevede nulla, e la luce resta una scia.
 */
final class PowerPace {
    /** Nello stesso ordine delle luci attorno al nucleo. */
    static final int AI = 0, IMAGES = 1, RESEARCH = 2, COUNT = 3;
    private static final String PREFERENCES = "power-pace";
    private static final int REMEMBERED = 5;
    private static final long LONGEST_MS = 150_000L;
    /** Se nessuno ha guardato per un po', l'istante dell'arrivo non è noto: niente misura, suono o vibrazione. */
    private static final long BLIND_MS = 6_000L;

    private static SharedPreferences memory;
    private static final long[] startedAt = new long[COUNT], lookedAt = new long[COUNT];
    private static final boolean[] wasOn = new boolean[COUNT], fromOff = new boolean[COUNT];
    private static final int[] shown = { -1, -1, -1 };

    private PowerPace() { }

    static void open(Context context) { memory = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE); }

    /** Comando di accensione partito da qui, adesso. Una parte già accesa non riparte. */
    static void begin(int part) { startedAt[part] = wasOn[part] ? 0L : SystemClock.elapsedRealtime(); }

    static void beginAll() { for (int part = 0; part < COUNT; part++) begin(part); }

    static void clear(int part) { startedAt[part] = 0L; }

    static void clearAll() { Arrays.fill(startedAt, 0L); }

    /** A ogni lettura: `on` è ciò che il PC ha misurato, `lamp` ciò che si mostra (vedi {@link PartPower}). */
    static void follow(int part, boolean on, int lamp) {
        long now = SystemClock.elapsedRealtime();
        boolean watched = now - lookedAt[part] < BLIND_MS;
        lookedAt[part] = now;
        if (on && !wasOn[part] && startedAt[part] != 0L && watched) learn(part, now - startedAt[part]);
        wasOn[part] = on;
        if (lamp != shown[part]) {
            if (lamp == PartPower.MOVING) fromOff[part] = shown[part] == PartPower.OFF;
            else if (lamp == PartPower.ON && shown[part] == PartPower.MOVING && fromOff[part] && watched) {
                PowerChime.play(part);
                PowerTouch.arrive(part);
            }
            shown[part] = lamp;
        }
        if (lamp != PartPower.MOVING) startedAt[part] = 0L;
    }

    /** Inizio dell'accensione in corso, 0 se non è partita da qui. */
    static long started(int part) { return startedAt[part]; }

    /** Durata prevista, 0 se non c'è ancora una misura: la mediana, così un avvio insolito non sposta tutto. */
    static long expected(int part) {
        long[] known = known(part);
        if (known.length == 0) return 0L;
        Arrays.sort(known);
        return Math.max(PartPower.SEEN_MS, known[known.length / 2]);
    }

    private static long[] known(int part) {
        String saved = memory == null ? "" : memory.getString("part" + part, "");
        return saved.isEmpty() ? new long[0] : Arrays.stream(saved.split(",")).mapToLong(Long::parseLong).toArray();
    }

    private static void learn(int part, long took) {
        if (memory == null || took <= 0L || took > LONGEST_MS) return;
        long[] known = known(part);
        StringBuilder next = new StringBuilder();
        for (int index = Math.max(0, known.length - REMEMBERED + 1); index < known.length; index++) next.append(known[index]).append(',');
        memory.edit().putString("part" + part, next.append(took).toString()).apply();
    }
}