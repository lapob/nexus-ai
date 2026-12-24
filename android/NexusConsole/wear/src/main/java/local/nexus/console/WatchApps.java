package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.Collator;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Tutte le app e i giochi del PC, in un elenco che segue la curva del quadrante: prima le aperte con la memoria che usano
 * e il tasto per chiuderle, poi le più usate da qui, i giochi e gli altri programmi. Un'app aperta da qui resta anche al
 * suo posto, così la riga appena toccata non scappa. Un tocco apre l'app o la porta davanti; chiudere ne chiede due.
 */
final class WatchApps {
    private static final String USES = "watch-app-uses";
    /** «Chiudi tutte» non tocca ciò che serve a lavorare e a restare collegati al PC, come sul telefono. */
    private static final List<String> KEEP_OPEN = List.of("nexusnxs", "claude", "supremo");
    private static final String[][] CORE = { { "nexusnxs", "NexusNXS", "fullApp", "full-app" }, { "claude", "Claude", "claude", "claude" } };
    private static final String ALL = "*", TOP = "^";
    private static final long REFRESH_MS = 4_000L, NOTE_MS = 2_600L, STILL_MS = 2_200L, ASK_MS = 4_000L, VERIFY_MS = 650L;
    /** Il PC accetta dodici comandi al minuto da un dispositivo: gli altri aspettano, invece di essere rifiutati. */
    private static final int PARALLEL = 4, PER_MINUTE = 11, FAVOURITES = 4, VERIFY = 4;

    private static final int TITLE = 0, SECTION = 1, APP = 2, EVERY = 3, END = 4, KINDS = 5;
    private static final class Row {
        final int kind;
        final String id;
        Row(int kind, String id) { this.kind = kind; this.id = id; }
        @Override public String toString() { return kind + id; }
    }

    private static final class App {
        String label;
        boolean open, background, starting, closable;
        int memory;
    }

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final AppLibrary library;
    private final int size;
    private final ListView list;
    private final TextView empty;
    private final Rows adapter = new Rows();
    private final Map<String, App> apps = new HashMap<>();
    private List<Row> rows = new ArrayList<>();
    private String front = "", outcome = "", asking = "";
    /** Comandi dati e non ancora confermati dal PC: vero se si apre. */
    private final Map<String, Boolean> pending = new HashMap<>();
    private final Map<String, String> troubles = new HashMap<>();
    private final Set<String> landing = new HashSet<>();
    /** Le più usate si scelgono entrando: aprire un'app non rimescola l'elenco. */
    private List<String> often = new ArrayList<>();
    private final Set<String> openedHere = new HashSet<>();
    private final ArrayDeque<Runnable> waiting = new ArrayDeque<>();
    private final ArrayDeque<Long> started = new ArrayDeque<>();
    private int running;
    private boolean active, reading, known, available = true;
    private long touchedAt = -STILL_MS;

    WatchApps(NexusUi ui, ConsoleSession session, Handler main, FrameLayout page, int size) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.size = size;
        library = new AppLibrary(session, main, ui.context().getCacheDir(), id -> uses().contains(id));
        list = new ListView(ui.context());
        list.setDivider(null);
        list.setSelector(android.R.color.transparent);
        list.setVerticalScrollBarEnabled(false);
        list.setOverScrollMode(View.OVER_SCROLL_NEVER);
        list.setVerticalFadingEdgeEnabled(true);
        list.setFadingEdgeLength(Math.round(size * .13f));
        list.setItemsCanFocus(true);
        list.setAdapter(adapter);
        list.setOnScrollListener(new AbsListView.OnScrollListener() {
            @Override public void onScrollStateChanged(AbsListView view, int state) { if (state != SCROLL_STATE_IDLE) touchedAt = SystemClock.uptimeMillis(); }
            @Override public void onScroll(AbsListView view, int first, int visible, int total) { curve(); }
        });
        page.addView(list, new FrameLayout.LayoutParams(size, size));
        empty = text(13, NexusUi.MUTED);
        empty.setMaxLines(3);
        WatchPages.place(page, empty, size, .5f, .5f, .66f);
        arrange();
    }

    AbsListView list() { return list; }

    private TextView text(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    private SharedPreferences uses() { return ui.context().getSharedPreferences(USES, Context.MODE_PRIVATE); }

    // #region Stato dal PC

    /** Si arriva sulla pagina: si riparte dalla cima, con le app aperte. Un attimo senza rete invece non sposta nulla. */
    void enter() {
        SharedPreferences uses = uses();
        often = new ArrayList<>(uses.getAll().keySet());
        often.sort((a, b) -> uses.getInt(b, 0) - uses.getInt(a, 0));
        openedHere.clear();
        asking = "";
        touchedAt = -STILL_MS;
        library.restore(this::arrange);
        arrange();
        list.setSelection(0);
    }

    /** Lo stato si legge solo mentre la pagina è davanti. */
    void setActive(boolean value) {
        main.removeCallbacks(refresh);
        active = value;
        if (value) refresh.run();
    }

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (!active) return;
            main.postDelayed(this, REFRESH_MS);
            if (reading) return;
            reading = true;
            session.request("GET", "/api/presence/status", null, true, value -> { reading = false; read(value); }, true, () -> reading = false);
        }
    };

    private void read(JSONObject value) {
        known = true;
        available = value.optBoolean("available");
        front = available ? value.optString("foregroundApplicationId") : "";
        apps.clear();
        JSONArray applications = available ? value.optJSONArray("applications") : null;
        for (int index = 0; applications != null && index < applications.length(); index++) {
            JSONObject entry = applications.optJSONObject(index);
            String id = entry == null ? "" : entry.optString("id");
            if (id.isEmpty() || !entry.optBoolean("available") || "server-console".equals(id)) continue;
            App app = new App();
            app.label = entry.optString("label", id);
            app.open = "open".equals(entry.optString("state"));
            app.background = entry.optBoolean("background");
            app.starting = entry.optBoolean("starting");
            app.closable = entry.optBoolean("canClose");
            app.memory = entry.optInt("memoryMb");
            apps.put(id, app);
        }
        if (available) for (String[] own : CORE) {
            App app = new App();
            app.label = own[1];
            app.open = "open".equals(value.optString(own[2]));
            app.closable = true;
            if ("claude".equals(own[0])) app.memory = value.optInt("claudeMemoryMb");
            apps.put(own[0], app);
        }
        library.sync(value.optString("libraryRevision"), this::arrange);
        arrange();
    }

    // #endregion

    // #region Elenco

    private final Runnable settle = this::arrange;

    private App app(String id) {
        App app = apps.get(id);
        if (app != null) return app;
        AppLibrary.Item item = library.items().get(id);
        app = new App();
        app.label = item == null ? id : item.label;
        return app;
    }

    private void arrange() {
        main.removeCallbacks(settle);
        long still = touchedAt + STILL_MS - SystemClock.uptimeMillis();
        if (still > 0L && rows.size() > 2) main.postDelayed(settle, still);
        else {
            List<Row> next = known && !available ? new ArrayList<>() : build();
            if (!next.toString().equals(rows.toString())) replace(next);
        }
        empty.setText(!available ? "Accedi a Windows sul PC: da qui apri e chiudi le sue app" : rows.size() < 3 ? "Leggo le app del PC…" : "");
        list.setVisibility(available ? View.VISIBLE : View.INVISIBLE);
        redraw();
    }

    /** Se sopra entra o esce una riga, quelle davanti agli occhi restano dove sono. */
    private void replace(List<Row> next) {
        int first = list.getFirstVisiblePosition(), index = first == 0 ? 0 : list.getChildCount() / 2, at = first + index;
        View child = list.getChildAt(index);
        String kept = first > 0 && child != null && at < rows.size() ? rows.get(at).toString() : "";
        int copies = 0;
        for (int row = at; !kept.isEmpty() && row < rows.size(); row++) if (rows.get(row).toString().equals(kept)) copies++;
        rows = next;
        adapter.notifyDataSetChanged();
        // Un'app aperta compare due volte: si conta dal fondo, dove l'elenco non cambia.
        for (int row = next.size() - 1; copies > 0 && row >= 0; row--)
            if (next.get(row).toString().equals(kept) && --copies == 0) list.setSelectionFromTop(row, child.getTop());
    }

    private List<Row> build() {
        Set<String> ids = new HashSet<>(apps.keySet());
        ids.addAll(library.items().keySet());
        List<String> open = new ArrayList<>(), rest = new ArrayList<>(ids), games = new ArrayList<>(), best = new ArrayList<>();
        for (String id : ids) if (app(id).open) open.add(id);
        for (String id : open) if (!openedHere.contains(id)) rest.remove(id);
        for (String id : often) if (best.size() < FAVOURITES && rest.remove(id)) best.add(id);
        Collator names = Collator.getInstance(Locale.ITALIAN);
        java.util.Comparator<String> alphabet = (a, b) -> names.compare(app(a).label, app(b).label);
        open.sort(alphabet);
        rest.sort(alphabet);
        if (open.remove(front)) open.add(0, front);
        for (String id : new ArrayList<>(rest)) {
            AppLibrary.Item item = library.items().get(id);
            if (item != null && item.game) { rest.remove(id); games.add(id); }
        }
        List<Row> result = new ArrayList<>();
        result.add(new Row(TITLE, ""));
        for (String id : open) result.add(new Row(APP, id));
        if (closable(open).size() > 1) result.add(new Row(EVERY, ALL));
        section(result, "Più usate", best);
        section(result, "Giochi", games);
        section(result, "Programmi", rest);
        if (result.size() > 8) result.add(new Row(EVERY, TOP));
        result.add(new Row(END, ""));
        return result;
    }

    private static void section(List<Row> into, String name, List<String> ids) {
        if (ids.isEmpty()) return;
        into.add(new Row(SECTION, name));
        for (String id : ids) into.add(new Row(APP, id));
    }

    private List<String> closable(Collection<String> ids) {
        List<String> result = new ArrayList<>();
        for (String id : ids) if (app(id).open && app(id).closable && !KEEP_OPEN.contains(id)) result.add(id);
        return result;
    }

    /** Aggiorna le sole righe visibili, sul posto: scorrimento e tocchi non se ne accorgono. */
    private void redraw() {
        for (int index = 0; index < list.getChildCount(); index++) {
            int at = list.getFirstVisiblePosition() + index;
            if (at < rows.size() && list.getChildAt(index).getTag() instanceof Holder) ((Holder) list.getChildAt(index).getTag()).show(rows.get(at));
        }
    }

    /** Verso l'alto e il basso le righe si stringono e sfumano: restano sempre dentro il tondo. */
    private void curve() {
        for (int index = 0; index < list.getChildCount(); index++) {
            View child = list.getChildAt(index);
            float away = Math.min(1f, Math.abs((child.getTop() + child.getBottom()) / 2f - size / 2f) / (size / 2f)), bend = away * away;
            child.setScaleX(1f - .24f * bend);
            child.setScaleY(1f - .24f * bend);
            child.setAlpha(1f - .5f * bend * away);
        }
    }

    private final class Rows extends BaseAdapter {
        @Override public int getCount() { return rows.size(); }
        @Override public Row getItem(int position) { return rows.get(position); }
        @Override public long getItemId(int position) { return position; }
        @Override public int getViewTypeCount() { return KINDS; }
        @Override public int getItemViewType(int position) { return rows.get(position).kind; }
        @Override public boolean areAllItemsEnabled() { return false; }
        @Override public boolean isEnabled(int position) { return false; }
        @Override public View getView(int position, View old, ViewGroup parent) {
            Row row = rows.get(position);
            Holder holder = old == null ? new Holder(row.kind) : (Holder) old.getTag();
            holder.show(row);
            return holder.root;
        }
    }

    private final class Holder {
        final FrameLayout root = new FrameLayout(ui.context());
        final int kind;
        LinearLayout card;
        ImageView icon;
        TextView name, detail;
        WatchKey close;
        String look = "", id = "";

        Holder(int kind) {
            this.kind = kind;
            root.setTag(this);
            if (kind == END) { root.setMinimumHeight(Math.round(size * .3f)); return; }
            LinearLayout words = new LinearLayout(ui.context());
            words.setOrientation(LinearLayout.VERTICAL);
            words.setGravity(Gravity.CENTER_VERTICAL);
            name = text(kind == SECTION ? 12 : 14, kind == SECTION ? NexusUi.MUTED : NexusUi.TEXT);
            if (kind != SECTION) ui.bold(name);
            words.addView(name, new LinearLayout.LayoutParams(-1, -2));
            if (kind == TITLE || kind == APP) {
                detail = text(12, NexusUi.MUTED);
                words.addView(detail, new LinearLayout.LayoutParams(-1, -2));
            }
            if (kind == TITLE || kind == SECTION) {
                name.setAccessibilityHeading(true);
                if (detail != null) detail.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
                words.setPadding(0, kind == TITLE ? Math.round(size * .075f) : ui.dp(10), 0, ui.dp(5));
                root.addView(words, new FrameLayout.LayoutParams(Math.round(size * .62f), -2, Gravity.CENTER));
                return;
            }
            card = ui.card();
            card.setOrientation(LinearLayout.HORIZONTAL);
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.setPadding(ui.dp(6), 0, ui.dp(5), 0);
            card.setBackground(ui.pressable(card.getBackground(), NexusUi.lighten(NexusUi.SURFACE, 6), 22, false));
            if (kind == APP) {
                name.setGravity(Gravity.START);
                detail.setGravity(Gravity.START);
                icon = new ImageView(ui.context());
                icon.setScaleType(ImageView.ScaleType.FIT_CENTER);
                icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                card.addView(icon, new LinearLayout.LayoutParams(ui.dp(38), ui.dp(38)));
                LinearLayout.LayoutParams middle = new LinearLayout.LayoutParams(0, -2, 1);
                middle.setMargins(ui.dp(9), 0, ui.dp(4), 0);
                card.addView(words, middle);
                close = new WatchKey(ui, ui.dp(42));
                close.setOnClickListener(view -> askClose(id));
                card.addView(close);
                words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            } else card.addView(words, new LinearLayout.LayoutParams(-1, -2));
            card.setFocusable(true);
            card.setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); if (TOP.equals(id)) list.smoothScrollToPositionFromTop(0, 0, 420); else if (kind == EVERY) askClose(ALL); else choose(id); });
            FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(Math.round(size * .81f), ui.dp(kind == EVERY ? 44 : 52), Gravity.CENTER);
            place.setMargins(0, ui.dp(3), 0, ui.dp(3));
            root.addView(card, place);
        }

        void show(Row row) {
            id = row.id;
            if (kind == TITLE) {
                set(name, "App del PC");
                int open = 0;
                for (App app : apps.values()) if (app.open) open++;
                set(detail, !outcome.isEmpty() ? outcome : !known ? "Leggo…" : open == 0 ? "Nessuna aperta" : open == 1 ? "1 aperta" : open + " aperte");
            } else if (kind == SECTION) set(name, id);
            else if (kind == EVERY) {
                boolean sure = ALL.equals(id) && ALL.equals(asking);
                set(name, TOP.equals(id) ? "Torna in cima" : sure ? "Tocca per confermare" : "Chiudi tutte");
                name.setTextColor(sure ? NexusUi.DANGER_TEXT : NexusUi.MUTED);
            } else if (kind == APP) showApp();
        }

        private void showApp() {
            App app = app(id);
            Boolean moving = pending.get(id);
            boolean sure = id.equals(asking), trouble = troubles.containsKey(id);
            AppPlateDrawable.Icon picture = library.icon(id, WatchApps.this::redraw);
            String next = id + app.open + moving + (picture != null) + library.revision();
            if (!next.equals(look)) {
                look = next;
                AppPlateDrawable plate = new AppPlateDrawable(ui, library.glyph(id), picture,
                    moving != null ? AppPlateDrawable.WAITING : app.open ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED);
                if (moving == null && landing.remove(id)) plate.land();
                icon.setImageDrawable(plate);
            }
            String state = moving != null ? moving ? app.open ? "La porto davanti…" : "Apro…" : "Chiudo…"
                : sure ? "Chiudere?" : trouble ? troubles.get(id)
                : app.starting ? "In avvio…" : app.open ? id.equals(front) ? "Davanti" + ram(app, ", ") : app.memory > 0 ? ram(app, "") : "Aperta"
                : app.background ? "In background" : "";
            set(name, app.label);
            set(detail, state);
            detail.setVisibility(state.isEmpty() ? View.GONE : View.VISIBLE);
            detail.setTextColor(sure || trouble && moving == null ? NexusUi.DANGER_TEXT : id.equals(front) && app.open ? NexusUi.ACCENT : NexusUi.MUTED);
            boolean closes = app.open && app.closable;
            close.setVisibility(closes ? View.VISIBLE : View.GONE);
            if (closes) {
                close.set("close-app", sure ? "Conferma: chiudi " + app.label : "Chiudi " + app.label, sure, false);
                close.setEnabled(moving == null);
            }
            card.setContentDescription(app.label + (state.isEmpty() ? "" : ", " + state) + (app.open ? ". Tocca per portarla davanti" : ". Tocca per aprirla"));
        }
    }

    private static String ram(App app, String before) {
        return app.memory <= 0 ? "" : before + (app.memory >= 1024 ? String.format(Locale.ITALIAN, "%.1f GB", app.memory / 1024f) : app.memory + " MB");
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion

    // #region Comandi

    private void choose(String id) {
        touchedAt = SystemClock.uptimeMillis();
        if (!asking.isEmpty()) { asking = ""; redraw(); return; }
        if (pending.containsKey(id)) return;
        if (!app(id).open) openedHere.add(id);
        if (!app(id).open) uses().edit().putInt(id, uses().getInt(id, 0) + 1).apply();
        command(id, true);
    }

    private final Runnable forget = () -> { asking = ""; redraw(); };

    /** Una finestra può avere lavoro non salvato: il primo tocco chiede, il secondo chiude. */
    private void askClose(String id) {
        touchedAt = SystemClock.uptimeMillis();
        main.removeCallbacks(forget);
        if (!id.equals(asking)) {
            asking = id;
            main.postDelayed(forget, ASK_MS);
            redraw();
            return;
        }
        asking = "";
        if (ALL.equals(id)) for (String each : closable(new ArrayList<>(apps.keySet()))) command(each, false);
        else command(id, false);
    }

    private void command(String id, boolean opening) {
        if (pending.containsKey(id)) return;
        pending.put(id, opening);
        troubles.remove(id);
        waiting.add(() -> send(id, opening));
        next();
        redraw();
    }

    private final Runnable resume = this::next;

    private void next() {
        main.removeCallbacks(resume);
        long now = SystemClock.elapsedRealtime();
        while (!started.isEmpty() && now - started.peek() > 61_000L) started.poll();
        while (running < PARALLEL && !waiting.isEmpty()) {
            if (started.size() >= PER_MINUTE) { main.postDelayed(resume, 61_100L - (now - started.peek())); return; }
            started.add(now);
            running++;
            waiting.poll().run();
        }
    }

    /** Stesso comando firmato di Control sul telefono: piano, biglietto, esecuzione. */
    private void send(String id, boolean opening) {
        String verb = opening ? "open-" : "close-", own = "";
        for (String[] core : CORE) if (core[0].equals(id)) own = core[3];
        JSONObject command = own.isEmpty() ? json("action", verb + "application", "applicationId", id) : json("action", verb + own);
        Runnable unsure = () -> verify(id, opening, VERIFY);
        session.requestCommandWithProof("presence-plan", "/api/presence/plan", command, plan -> {
            if (!plan.optBoolean("changed", true)) { done(id, opening, ""); return; }
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { unsure.run(); return; }
            session.requestCommandWithProof("presence-execute", "/api/presence/execute",
                json("ticketId", proposal.optString("id"), "approved", true), result -> done(id, opening, ""), unsure);
        }, unsure);
    }

    /** Risposta persa o finestra lenta: prima di dire che non è riuscito si guarda lo stato vero, più di una volta. */
    private void verify(String id, boolean opening, int left) {
        String trouble = opening ? "Non ancora comparsa" : "Forse chiede di salvare";
        main.postDelayed(() -> session.request("GET", "/api/presence/status", null, true, value -> {
            read(value);
            if (app(id).open == opening) done(id, opening, "");
            else if (left > 1) verify(id, opening, left - 1);
            else done(id, opening, trouble);
        }, true, () -> done(id, opening, "Il PC non risponde")), VERIFY_MS);
    }

    private final Runnable quiet = () -> { outcome = ""; redraw(); };

    private void done(String id, boolean opening, String trouble) {
        pending.remove(id);
        running = Math.max(0, running - 1);
        App app = apps.computeIfAbsent(id, this::app);
        if (trouble.isEmpty()) {
            app.open = opening;
            if (opening) { landing.add(id); front = id; } else if (id.equals(front)) front = "";
            outcome = app.label + (opening ? ", aperta" : ", chiusa");
            main.removeCallbacks(quiet);
            main.postDelayed(quiet, NOTE_MS);
        } else troubles.put(id, trouble);
        next();
        arrange();
        if (active) { main.removeCallbacks(refresh); main.postDelayed(refresh, 700L); }
    }

    // #endregion
}
