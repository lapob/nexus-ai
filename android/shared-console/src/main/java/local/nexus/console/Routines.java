package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PlateClusterDrawable;

import android.os.Handler;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Percorsi del PC: si registrano facendo e si ripetono con un tocco. I passi stanno sul PC, che li esegue da solo:
 * qui si legge l'elenco, si dà il via con un comando firmato e si segue l'avanzamento. Uguale su telefono e orologio.
 */
final class Routines {
    static final class Routine {
        final String id, name;
        /** App aperte, chiuse o spostate, nell'ordine dei passi. */
        final List<String> apps = new ArrayList<>();
        final int steps;

        Routine(JSONObject from) {
            id = from.optString("id");
            name = from.optString("name");
            JSONArray list = from.optJSONArray("steps");
            steps = list == null ? 0 : list.length();
            for (int index = 0; index < steps; index++) {
                JSONObject step = list.optJSONObject(index);
                String app = step == null ? "" : step.optString("app");
                if (!app.isEmpty() && !apps.contains(app)) apps.add(app);
            }
        }
    }

    interface Host {
        /** La schermata che mostra i percorsi è davanti. */
        boolean watching();
        void changed();
        /** Un percorso avviato da qui è finito: vuoto se tutto è riuscito, altrimenti che cosa manca. */
        void finished(Routine routine, String trouble);
        void refused(String message);
    }

    private static final long LIVE_MS = 900L, IDLE_MS = 20_000L;
    private final ConsoleSession session;
    private final Handler main;
    private final Host host;
    private List<Routine> list = new ArrayList<>();
    private Routine recording;
    private String running = "", started = "";
    private int done, total;
    private long lastAt = -1L;
    private boolean available, inFlight, sending;

    Routines(ConsoleSession session, Handler main, Host host) {
        this.session = session;
        this.main = main;
        this.host = host;
    }

    boolean available() { return available; }
    List<Routine> list() { return list; }
    /** Quello che si sta registrando da questo dispositivo, o null. */
    Routine recording() { return recording; }
    boolean running(String id) { return id.equals(running) || id.equals(started); }
    boolean busy() { return sending || !running.isEmpty() || !started.isEmpty(); }

    String progress() { return total > 0 && !running.isEmpty() ? Math.min(done + 1, total) + " di " + total : "Parte…"; }

    private final Runnable poll = this::refresh;

    void resume() { main.removeCallbacks(poll); main.post(poll); }
    void pause() { main.removeCallbacks(poll); }

    private void again() {
        main.removeCallbacks(poll);
        if (host.watching()) main.postDelayed(poll, recording != null || busy() ? LIVE_MS : IDLE_MS);
    }

    private void refresh() {
        main.removeCallbacks(poll);
        if (inFlight || sending || !session.signedIn()) { again(); return; }
        inFlight = true;
        session.request("GET", "/api/routines", null, true, value -> { inFlight = false; if (!sending) read(value); again(); }, true, () -> { inFlight = false; again(); });
    }

    private void read(JSONObject value) {
        available = value.optBoolean("available");
        List<Routine> next = new ArrayList<>();
        JSONArray routines = value.optJSONArray("routines");
        for (int index = 0; routines != null && index < routines.length(); index++) if (routines.optJSONObject(index) != null) next.add(new Routine(routines.optJSONObject(index)));
        list = next;
        JSONObject live = value.optJSONObject("recording"), run = value.optJSONObject("running"), last = value.optJSONObject("last");
        recording = live == null ? null : new Routine(live);
        running = run == null ? "" : run.optString("id");
        done = run == null ? 0 : run.optInt("done");
        total = run == null ? 0 : run.optInt("total");
        long at = last == null ? 0L : last.optLong("at");
        String mine = started;
        if (!mine.isEmpty() && running.isEmpty() && lastAt >= 0L && at != lastAt && mine.equals(last == null ? "" : last.optString("id"))) {
            started = "";
            JSONArray failed = last.optJSONArray("failed");
            StringBuilder names = new StringBuilder();
            for (int index = 0; failed != null && index < failed.length(); index++) names.append(index == 0 ? "" : ", ").append(failed.optString(index));
            for (Routine routine : list) if (routine.id.equals(mine)) host.finished(routine, names.toString());
        }
        if (started.isEmpty()) lastAt = at;
        host.changed();
    }

    // #region Comandi

    void record() { send("record", "", "Registrazione non partita. Riprova."); }
    void cancel() { send("cancel", "", "Comando non riuscito. Riprova."); }
    void save() { send("save", "", "Percorso non salvato. Riprova."); }
    void remove(String id) { send("remove", id, "Percorso non tolto. Riprova."); }

    void run(String id) {
        if (busy()) return;
        started = id;
        done = total = 0;
        send("run", id, "Il percorso non è partito. Riprova.");
        host.changed();
    }

    private void send(String op, String id, String trouble) {
        if (sending) return;
        sending = true;
        session.requestWithProof("routine", "/api/routines", id.isEmpty() ? json("op", op) : json("op", op, "id", id), value -> {
            sending = false;
            read(value);
            again();
        }, true, () -> {
            sending = false;
            if ("run".equals(op)) started = "";
            host.refused(trouble);
            host.changed();
            again();
        });
    }

    // #endregion

    /** Le icone delle app del percorso raccolte in una; senza app, il segno dell'audio. */
    static PlateClusterDrawable plate(NexusUi ui, Routine routine, AppLibrary library, Runnable ready, boolean moving) {
        List<AppPlateDrawable> plates = new ArrayList<>();
        int state = moving ? AppPlateDrawable.WAITING : AppPlateDrawable.CLOSED;
        for (String app : routine.apps.subList(0, Math.min(PlateClusterDrawable.MOST, routine.apps.size()))) plates.add(new AppPlateDrawable(ui, library.glyph(app), library.icon(app, ready), state));
        if (plates.isEmpty()) plates.add(new AppPlateDrawable(ui, "volume", null, state));
        return new PlateClusterDrawable(plates);
    }
}
