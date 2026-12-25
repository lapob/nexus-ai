package local.nexus.console;

import java.util.ArrayList;
import java.util.List;

/**
 * Più strade portano al PC e non si sa quale sia aperta: si provano insieme e vince la prima che risponde. L'ultima buona
 * parte per prima, con un piccolo vantaggio: se funziona ancora, le altre non si muovono nemmeno. Se una strada cade
 * prima del suo tempo, la successiva parte subito.
 */
final class RoadRace {
    interface Attempt<T> { T go(String road) throws Exception; }
    interface Won<T> { void by(String road, T value); }

    private RoadRace() { }

    /** Una sola tra {@code won} e {@code lost}, una volta sola, da un thread di lavoro. */
    static <T> void run(List<String> roads, long headStartMs, long limitMs, Attempt<T> attempt, Won<T> won, Runnable lost) {
        List<String> all = new ArrayList<>(roads);
        Race<T> race = new Race<>();
        worker(() -> {
            long end = System.nanoTime() + limitMs * 1_000_000L;
            synchronized (race) {
                for (int index = 0; index < all.size() && race.winner == null; index++) {
                    String road = all.get(index);
                    worker(() -> race.finish(road, attempt));
                    boolean last = index == all.size() - 1;
                    long until = last ? end : Math.min(end, System.nanoTime() + headStartMs * 1_000_000L);
                    // Ultima partita: si aspetta la prima risposta, o che siano cadute tutte.
                    while (race.winner == null && race.fallen <= index) {
                        long left = (until - System.nanoTime()) / 1_000_000L;
                        if (left <= 0L) break;
                        try { race.wait(left); } catch (InterruptedException stopped) { break; }
                    }
                }
                race.over = true;
            }
            if (race.winner == null) lost.run(); else won.by(race.winner, race.value);
        });
    }

    private static void worker(Runnable task) {
        Thread thread = new Thread(task, "nexus-road");
        thread.setDaemon(true);
        thread.start();
    }

    private static final class Race<T> {
        private String winner;
        private T value;
        private int fallen;
        private boolean over;

        void finish(String road, Attempt<T> attempt) {
            T found = null;
            boolean arrived = false;
            try { found = attempt.go(road); arrived = true; } catch (Exception closed) { /* strada chiusa: tocca alle altre */ }
            synchronized (this) {
                if (arrived && !over && winner == null) { winner = road; value = found; }
                if (!arrived) fallen++;
                notifyAll();
            }
        }
    }
}