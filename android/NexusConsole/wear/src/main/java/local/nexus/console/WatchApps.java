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
 * suo posto, così la riga appena toccata non scappa. La riga al centro è il fuoco: si ferma lì, ogni passaggio si sente
 * al polso e il suo colore accende lo sfondo. Un tocco apre l'app o la porta davanti; chiudere ne chiede due. Tenendo
 * premuta una riga si aprono le sue azioni, toccando un titolo si salta a un'altra sezione.
 */
final class WatchApps {
    private static final String USES = "watch-app-uses", PINS = "watch-app-pins";
    /** «Chiudi tutte» non tocca ciò che serve a lavorare e a restare collegati al PC, come sul telefono. */
    private static final List<String> KEEP_OPEN = List.of("nexusnxs", "claude", "supremo");
    private static final String[][] CORE = { { "nexusnxs", "NexusNXS", "fullApp", "full-app" }, { "claude", "Claude", "claude", "claude" } };
    private static final String ALL = "*", INDEX = "#", DESK = "desk";
    private static final long REFRESH_MS = 4_000L, NOTE_MS = 2_600L, STILL_MS = 2_200L, ASK_MS = 4_000L, VERIFY_MS = 650L;
    /** Il PC accetta dodici comandi al minuto da un dispositivo: gli altri aspettano, invece di essere rifiutati. */
    private static final int PARALLEL = 4, PER_MINUTE = 11, FAVOURITES = 4, VERIFY = 4;

    /** Chi disegna attorno all'elenco: strada fatta in pixel, punto tra 0 e 1, colore dell'app al centro. */
    interface Follower { void onMove(float distance, float place, int tone); }

    /** Fogli aperti da qui sopra l'elenco. */
    interface Sheets { void open(WatchSheet sheet, float x, float y); void close(); void menu(); }
    private Sheets sheets;
    void setSheets(Sheets value) { sheets = value; }

    private static final long TICK_GAP_MS = 45L, REST_MS = 260L;
    private static final int TITLE = 0, SECTION = 1, APP = 2, EVERY = 3, END = 4, KINDS = 5;
    private static final class Row {
        final int kind;
        final String id;
        Row(int kind, String id) { this.kind = kind; this.id = id; }
        @Override public String toString() { return kind + id; }
    }

    private static final class App {
        String label;
        boolean open, background, starting, closable, tucked;
        int memory;
        List<String> programs = new ArrayList<>();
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
    /** Fra i comandi in corso, quelli che riducono a icona. */
    private final Set<String> tucking = new HashSet<>();
    /** Il PC di adesso conosce questi comandi; e le finestre scese tutte insieme possono tornare su. */
    private boolean tuckable, sweepable, swept;
    private int monitors, watched = -1;

    private boolean tucks(String id) { return tuckable && available && !"supremo".equals(id) && app(id).open && !app(id).tucked && !app(id).starting && !pending.containsKey(id); }
    /** Le più usate si scelgono entrando: aprire un'app non rimescola l'elenco. */
    private List<String> often = new ArrayList<>();
    private final Set<String> openedHere = new HashSet<>();
    private final ArrayDeque<Runnable> waiting = new ArrayDeque<>();
    private final ArrayDeque<Long> started = new ArrayDeque<>();
    private int running;
    private boolean active, reading, known, signedOut, available = true;
    private long touchedAt = -STILL_MS;

    WatchApps(NexusUi ui, ConsoleSession session, Handler main, FrameLayout page, int size) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.size = size;
        library = new AppLibrary(session, main, ui.context(), id -> uses().contains(id) || pins().contains(id));
        list = new ListView(ui.context()) {
            @Override public void scrollListBy(int step) {
                rolledAt = SystemClock.uptimeMillis();
                main.removeCallbacks(rest);
                main.postDelayed(rest, REST_MS);
                super.scrollListBy(step);
            }

            /** Il dito ha sempre la precedenza sull'aggancio al centro: senza fermarlo prima, Android perderebbe il gesto. */
            @Override public boolean dispatchTouchEvent(android.view.MotionEvent event) {
                int action = event.getActionMasked();
                if (action == android.view.MotionEvent.ACTION_DOWN) {
                    touching = true;
                    main.removeCallbacks(rest);
                    if (settling) { settling = false; smoothScrollBy(0, 0); }
                } else if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) {
                    touching = false;
                    main.removeCallbacks(rest);
                    main.postDelayed(rest, REST_MS);
                }
                return super.dispatchTouchEvent(event);
            }
        };
        list.setDivider(null);
        list.setSelector(android.R.color.transparent);
        list.setVerticalScrollBarEnabled(false);
        list.setOverScrollMode(View.OVER_SCROLL_NEVER);
        list.setItemsCanFocus(true);
        list.setAdapter(adapter);
        list.setOnScrollListener(new AbsListView.OnScrollListener() {
            @Override public void onScrollStateChanged(AbsListView view, int state) {
                sliding = state != SCROLL_STATE_IDLE;
                main.removeCallbacks(rest);
                if (sliding) touchedAt = SystemClock.uptimeMillis(); else { settling = false; main.post(rest); }
            }
            @Override public void onScroll(AbsListView view, int first, int visible, int total) { curve(); }
        });
        page.addView(list, new FrameLayout.LayoutParams(size, size));
        empty = text(13, NexusUi.MUTED);
        empty.setMaxLines(3);
        WatchPages.place(page, empty, size, .5f, .5f, .66f);
        arrange();
        // Subito, non entrando nella pagina: anche il menu e la scelta con la corona mostrano le icone vere.
        library.restore(this::arrange);
    }

    AbsListView list() { return list; }

    private Follower follower = (distance, place, tone) -> { };
    void follow(Follower value) { follower = value; }

    // #region Per la scelta con la corona

    private Runnable watcher = () -> { };
    void watch(Runnable value) { watcher = value; }

    boolean ready() { return known; }

    /** Le app aperte: prima quella davanti, poi in ordine alfabetico come nell'elenco. */
    List<String> opened() {
        List<String> open = new ArrayList<>();
        for (Map.Entry<String, App> entry : apps.entrySet()) if (entry.getValue().open) open.add(entry.getKey());
        Collator names = Collator.getInstance(Locale.ITALIAN);
        open.sort((a, b) -> names.compare(app(a).label, app(b).label));
        if (open.remove(front)) open.add(0, front);
        return open;
    }

    String label(String id) { return app(id).label; }
    String glyph(String id) { return library.glyph(id); }
    AppPlateDrawable.Icon picture(String id) { return library.icon(id, this::redraw); }
    boolean waiting(String id) { return pending.containsKey(id); }

    /** L'app aperta di quel programma, se si può chiudere; altrimenti vuoto. */
    String closable(HeavyPrograms.Program program) {
        Map<String, String> names = new HashMap<>();
        Map<String, List<String>> keys = new HashMap<>();
        for (String id : closable(new ArrayList<>(apps.keySet()))) { names.put(id, app(id).label); keys.put(id, app(id).programs); }
        return HeavyPrograms.owner(program, names, keys);
    }

    boolean asked() { return !asking.isEmpty(); }

    /** Solo ciò che riguarda la chiusura: il resto lo dice chi mostra la riga. */
    String closing(String id) { return id.equals(asking) || pending.containsKey(id) || troubles.containsKey(id) ? state(id) : ""; }

    void bring(String id) { asking = ""; choose(id); }

    String state(String id) {
        App app = app(id);
        Boolean moving = pending.get(id);
        return moving != null ? moving ? app.open ? "La porto davanti…" : "Apro…" : tucking.contains(id) ? "La riduco…" : "Chiudo…"
            : id.equals(asking) ? "Chiudere?" : troubles.containsKey(id) ? troubles.get(id)
            : app.starting ? "In avvio…" : app.open ? app.memory > 0 ? ram(app) : "" : "";
    }

    /** Ciò che sullo schermo si capisce dalla luce, a voce. */
    String spoken(String id) {
        App app = app(id);
        String state = state(id), place = !app.open ? app.background ? "In background" : "" : app.tucked ? "Ridotta a icona" : id.equals(front) ? "Davanti" : "Aperta";
        return state.isEmpty() ? place : place.isEmpty() ? state : place + ", " + state;
    }

    int tone(String id) {
        return id.equals(asking) || troubles.containsKey(id) && !pending.containsKey(id) ? NexusUi.DANGER_TEXT : id.equals(front) && app(id).open ? NexusUi.ACCENT : NexusUi.MUTED;
    }

    // #endregion

    // #region Fuoco

    private boolean sliding, touching, settling, atEdge;
    private long rolledAt, tickedAt;
    private String focused = "";
    private int focusTone = NexusUi.ACCENT;
    private float arrival = 1f;
    /** Filo di luce del colore dell'app, uno solo: passa di scheda in scheda. */
    private final android.graphics.drawable.GradientDrawable halo = new android.graphics.drawable.GradientDrawable();
    private View lit;
    private int haloTone;
    private android.animation.ValueAnimator arriving;

    /** Riga da fermare al centro; null in cima e in fondo, dove l'elenco è già al suo posto. */
    private View middle() {
        View best = null;
        float nearest = Float.MAX_VALUE;
        for (int index = 0; index < list.getChildCount(); index++) {
            View child = list.getChildAt(index);
            if (!(child.getTag() instanceof Holder) || ((Holder) child.getTag()).card == null) continue;
            float away = Math.abs((child.getTop() + child.getBottom()) / 2f - size / 2f);
            if (away < nearest) { nearest = away; best = child; }
        }
        return best;
    }

    /** Finito il movimento, la riga più vicina si posa al centro. */
    private final Runnable rest = this::settleMiddle;

    private void settleMiddle() {
        View child = middle();
        if (sliding || touching || child == null || !list.canScrollVertically(-1) || !list.canScrollVertically(1)) return;
        int away = Math.round((child.getTop() + child.getBottom()) / 2f - size / 2f);
        if (Math.abs(away) <= ui.dp(1)) return;
        settling = true;
        list.smoothScrollBy(away, ui.motion().enabled() ? 240 : 0);
    }

    /** Ogni app che passa dal centro è uno scatto; arrivare in cima o in fondo è un colpo più pieno. */
    private void feel(View child) {
        String next = child == null ? "" : list.getPositionForView(child) + "";
        long now = SystemClock.uptimeMillis();
        boolean moved = sliding || now - rolledAt < 200L, edge = !list.canScrollVertically(-1) || !list.canScrollVertically(1);
        if (moved && edge && !atEdge) { WatchTouch.feel(WatchTouch.EDGE); tickedAt = now; }
        else if (moved && !next.equals(focused) && now - tickedAt >= TICK_GAP_MS) { WatchTouch.feel(WatchTouch.STEP); tickedAt = now; }
        atEdge = edge;
        focused = next;
    }

    /** Entrando le righe salgono una dopo l'altra. */
    private void arrive() {
        if (arriving != null) arriving.cancel();
        if (!ui.motion().enabled()) { arrival = 1f; return; }
        arriving = android.animation.ValueAnimator.ofFloat(0f, 1f);
        arriving.setDuration(ui.motion().duration(620));
        arriving.setInterpolator(ui.motion().emphasized());
        arriving.addUpdateListener(animation -> { arrival = (float) animation.getAnimatedValue(); curve(); });
        arriving.start();
    }

    // #endregion

    private TextView text(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    private SharedPreferences pins() { return ui.context().getSharedPreferences(PINS, Context.MODE_PRIVATE); }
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
        arrange();
        list.setSelection(0);
        arrive();
    }

    /** Una lettura sola appena il PC risponde: la pagina si apre già piena e il menu sa quante app sono aperte. */
    void prepare() { if (!known && !reading) look(); }

    private void look() {
        reading = true;
        session.request("GET", "/api/presence/status", null, true, value -> { reading = false; read(value); }, true, () -> reading = false);
    }

    String count() {
        int open = 0;
        for (App app : apps.values()) if (app.open) open++;
        return open == 0 ? "" : open == 1 ? "1 aperta" : open + " aperte";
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
            main.postDelayed(this, ui.motion().pace(REFRESH_MS));
            if (!reading) look();
        }
    };

    private void read(JSONObject value) {
        known = true;
        available = value.optBoolean("available");
        signedOut = !available && !value.optBoolean("signedIn", true);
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
            app.programs = HeavyPrograms.keys(entry);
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
        tuckable = available && value.optJSONArray("allowedActions") != null && value.optJSONArray("allowedActions").toString().contains("\"minimize-application\"");
        sweepable = available && value.optJSONArray("allowedActions") != null && value.optJSONArray("allowedActions").toString().contains("\"minimize-all\"");
        swept = available && value.optBoolean("swept");
        monitors = available ? value.optInt("monitors") : 0;
        watched = value.optInt("activeMonitor", -1);
        JSONArray low = available ? value.optJSONArray("minimized") : null;
        for (int index = 0; low != null && index < low.length(); index++) if (apps.containsKey(low.optString(index))) apps.get(low.optString(index)).tucked = true;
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
        empty.setText(known && !available ? signedOut ? "Accesso a Windows\nda fare" : "Non disponibile" : rows.size() < 3 ? "Leggo le app del PC…" : "");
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
        Map<String, List<Float>> before = places();
        rows = next;
        adapter.notifyDataSetChanged();
        // Un'app aperta compare due volte: si conta dal fondo, dove l'elenco non cambia.
        for (int row = next.size() - 1; copies > 0 && row >= 0; row--)
            if (next.get(row).toString().equals(kept) && --copies == 0) list.setSelectionFromTop(row, child.getTop());
        glide(before);
    }

    /** Quanto manca alla posa: chi cambia posto ci scivola, chi arriva prende luce. */
    private float moved = 1f;
    private android.animation.ValueAnimator moving;

    private Map<String, List<Float>> places() {
        Map<String, List<Float>> result = new HashMap<>();
        for (int index = 0; index < list.getChildCount(); index++) {
            View child = list.getChildAt(index);
            int at = list.getFirstVisiblePosition() + index;
            if (at < rows.size() && child.getTag() instanceof Holder)
                result.computeIfAbsent(rows.get(at).toString(), key -> new ArrayList<>()).add(child.getTop() + ((Holder) child.getTag()).slide * (1f - moved));
        }
        return result;
    }

    private void glide(Map<String, List<Float>> before) {
        if (moving != null) moving.cancel();
        moved = 1f;
        if (!active || !list.isShown() || !ui.motion().enabled() || before.isEmpty() || arrival < 1f) return;
        list.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                list.getViewTreeObserver().removeOnPreDrawListener(this);
                Map<String, List<Holder>> now = new HashMap<>();
                for (int index = 0; index < list.getChildCount(); index++) {
                    int at = list.getFirstVisiblePosition() + index;
                    if (at >= rows.size() || !(list.getChildAt(index).getTag() instanceof Holder)) continue;
                    Holder holder = (Holder) list.getChildAt(index).getTag();
                    holder.slide = 0f;
                    holder.fresh = true;
                    now.computeIfAbsent(rows.get(at).toString(), key -> new ArrayList<>()).add(holder);
                }
                // La stessa app può comparire due volte: ogni posto di prima prende la riga nuova più vicina.
                for (Map.Entry<String, List<Float>> old : before.entrySet()) for (float top : old.getValue()) {
                    Holder nearest = null;
                    for (Holder holder : now.getOrDefault(old.getKey(), new ArrayList<>()))
                        if (holder.fresh && (nearest == null || Math.abs(holder.root.getTop() - top) < Math.abs(nearest.root.getTop() - top))) nearest = holder;
                    // Chi va lontano attraverserebbe le altre righe: si spegne qui e si riaccende là.
                    if (nearest == null || Math.abs(nearest.root.getTop() - top) > ui.dp(90)) continue;
                    nearest.fresh = false;
                    nearest.slide = top - nearest.root.getTop();
                }
                moving = android.animation.ValueAnimator.ofFloat(0f, 1f);
                moving.setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.SECTION_SWAP));
                moving.setInterpolator(ui.motion().emphasized());
                moving.addUpdateListener(animation -> { moved = (float) animation.getAnimatedValue(); curve(); });
                moved = 0f;
                curve();
                moving.start();
                return true;
            }
        });
    }

    private List<Row> build() {
        Set<String> ids = new HashSet<>(apps.keySet());
        ids.addAll(library.items().keySet());
        List<String> open = new ArrayList<>(), rest = new ArrayList<>(ids), games = new ArrayList<>(), best = new ArrayList<>(), pinned = new ArrayList<>();
        for (String id : ids) if (app(id).open) open.add(id);
        for (String id : open) if (!openedHere.contains(id)) rest.remove(id);
        for (String id : pins().getAll().keySet()) if (rest.remove(id)) pinned.add(id);
        for (String id : often) if (best.size() < FAVOURITES && rest.remove(id)) best.add(id);
        Collator names = Collator.getInstance(Locale.ITALIAN);
        java.util.Comparator<String> alphabet = (a, b) -> names.compare(app(a).label, app(b).label);
        open.sort(alphabet);
        rest.sort(alphabet);
        pinned.sort(alphabet);
        if (open.remove(front)) open.add(0, front);
        for (String id : new ArrayList<>(rest)) {
            AppLibrary.Item item = library.items().get(id);
            if (item != null && item.game) { rest.remove(id); games.add(id); }
        }
        List<Row> result = new ArrayList<>();
        result.add(new Row(TITLE, ""));
        for (String id : open) result.add(new Row(APP, id));
        if (sweepable && (swept || onDesk())) result.add(new Row(EVERY, DESK));
        if (closable(open).size() > 1) result.add(new Row(EVERY, ALL));
        if (ids.size() > 12) result.add(new Row(EVERY, INDEX));
        section(result, "Fissate", pinned);
        section(result, "Più usate", best);
        section(result, "Giochi", games);
        section(result, "Programmi", rest);
        result.add(new Row(END, ""));
        return result;
    }

    private boolean onDesk() {
        for (App app : apps.values()) if (app.open && !app.tucked) return true;
        return false;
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
        // Un'icona appena arrivata porta con sé anche il suo colore.
        curve();
        watcher.run();
    }

    /** Verso l'alto e il basso le righe si stringono e sfumano: restano sempre dentro il tondo. */
    private void curve() {
        for (int index = 0; index < list.getChildCount(); index++) {
            View child = list.getChildAt(index);
            Holder holder = child.getTag() instanceof Holder ? (Holder) child.getTag() : null;
            float shift = holder == null ? 0f : holder.slide * (1f - moved), away = Math.min(1f, Math.abs((child.getTop() + child.getBottom()) / 2f + shift - size / 2f) / (size / 2f)), bend = away * away;
            float near = Math.max(0f, 1f - away * 2.6f), scale = 1f - .24f * bend + .035f * near;
            float risen = Math.max(0f, Math.min(1f, arrival * 1.7f - index * .14f));
            float born = holder != null && holder.fresh ? moved : 1f;
            child.setScaleX(scale * (.9f + .1f * born));
            child.setScaleY(scale * (.9f + .1f * born));
            child.setAlpha((.8f + .2f * near - .42f * bend * away) * risen * born);
            child.setTranslationY((1f - risen) * ui.dp(44) + shift);
            if (holder == null || holder.closer == null) continue;
            float front = Math.min(1f, near * 2f);
            holder.closer.setVisibility(front > .02f ? View.VISIBLE : View.INVISIBLE);
            holder.closer.setAlpha(front);
            holder.closer.setScaleX(.7f + .3f * front);
            holder.closer.setScaleY(.7f + .3f * front);
        }
        View child = middle();
        feel(child);
        if (list.getChildCount() == 0) return;
        if (child != null) {
            AppPlateDrawable.Icon icon = library.icon(((Holder) child.getTag()).id);
            if (icon != null) focusTone = icon.tint();
            View card = ((Holder) child.getTag()).card;
            if (card != lit) {
                if (lit != null) lit.setForeground(null);
                card.setForeground(halo);
                lit = card;
            }
            if (haloTone != focusTone) {
                haloTone = focusTone;
                halo.setCornerRadius(ui.dp(22));
                halo.setStroke(Math.max(2, ui.dp(1)), local.nexus.console.ui.ControlCoreView.blend(focusTone, android.graphics.Color.WHITE, .22f));
            }
            float off = Math.abs((child.getTop() + child.getBottom()) / 2f - size / 2f) / ui.dp(40);
            halo.setAlpha(Math.round(190 * Math.max(0f, 1f - off)));
        }
        float row = ui.dp(58), distance = list.getFirstVisiblePosition() * row - list.getChildAt(0).getTop(), whole = Math.max(1f, rows.size() * row - size);
        follower.onMove(distance, !list.canScrollVertically(1) && list.canScrollVertically(-1) ? 1f : Math.max(0f, Math.min(1f, distance / whole)), focusTone);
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
            holder.slide = 0f;
            holder.fresh = false;
            holder.show(row);
            return holder.root;
        }
    }

    /** La scheda cede appena sotto il dito. */
    private android.animation.StateListAnimator press(View view) {
        android.animation.StateListAnimator result = new android.animation.StateListAnimator();
        if (!ui.motion().enabled()) return result;
        result.addState(new int[] { android.R.attr.state_pressed }, scale(view, .955f, local.nexus.motion.NexusMotion.PRESS));
        result.addState(new int[0], scale(view, 1f, local.nexus.motion.NexusMotion.RELEASE));
        return result;
    }

    private android.animation.Animator scale(View view, float to, int base) {
        android.animation.ObjectAnimator result = android.animation.ObjectAnimator.ofPropertyValuesHolder(view,
            android.animation.PropertyValuesHolder.ofFloat(View.SCALE_X, to), android.animation.PropertyValuesHolder.ofFloat(View.SCALE_Y, to));
        result.setDuration(ui.motion().duration(base));
        return result;
    }

    private final class Holder {
        final FrameLayout root = new FrameLayout(ui.context());
        final int kind;
        local.nexus.console.ui.ScreensDrawable screens;
        LinearLayout card;
        ImageView icon;
        TextView name, detail;
        WatchKey close;
        /** Il tasto per chiudere compare solo sulla riga al centro: le altre restano pulite. */
        FrameLayout closer;
        String look = "", id = "", shownId = "";
        /** Strada che manca alla riga per arrivare al suo posto, e se è appena comparsa. */
        float slide;
        boolean fresh;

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
                LinearLayout.LayoutParams line = new LinearLayout.LayoutParams(kind == TITLE ? -2 : -1, -2);
                line.gravity = kind == TITLE ? Gravity.CENTER_HORIZONTAL : Gravity.NO_GRAVITY;
                words.addView(detail, line);
            }
            if (kind == TITLE || kind == SECTION) {
                name.setAccessibilityHeading(true);
                if (detail != null) detail.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
                words.setPadding(0, kind == TITLE ? Math.round(size * .075f) : ui.dp(10), 0, ui.dp(5));
                root.addView(words, new FrameLayout.LayoutParams(Math.round(size * .62f), -2, Gravity.CENTER));
                words.setOnClickListener(view -> { if (rows.size() > 12) { WatchTouch.feel(WatchTouch.PRESS); openIndex(view); } });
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
                closer = new FrameLayout(ui.context());
                closer.addView(close);
                card.addView(closer);
                words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            } else card.addView(words, new LinearLayout.LayoutParams(-1, -2));
            card.setFocusable(true);
            card.setStateListAnimator(press(card));
            card.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); if (INDEX.equals(id)) openIndex(view); else if (DESK.equals(id)) { asking = ""; command(DESK, swept); } else if (kind == EVERY) askClose(ALL); else choose(id); });
            FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(Math.round(size * .81f), ui.dp(kind == EVERY ? 44 : 52), Gravity.CENTER);
            place.setMargins(0, ui.dp(3), 0, ui.dp(3));
            root.addView(card, place);
        }

        void show(Row row) {
            id = row.id;
            if (kind == TITLE) {
                name.setVisibility(View.GONE);
                ui.motion().reword(detail, !outcome.isEmpty() ? outcome : !known ? "Leggo…" : count());
                showScreens();
            } else if (kind == SECTION) set(name, id);
            else if (kind == EVERY) {
                boolean sure = ALL.equals(id) && ALL.equals(asking);
                ui.motion().reword(name, INDEX.equals(id) ? "Vai a…" : DESK.equals(id) ? pending.containsKey(DESK) != swept ? "Riporta su" : "Riduci tutte" : sure ? "Conferma" : "Chiudi tutte");
                name.setTextColor(sure ? NexusUi.DANGER_TEXT : NexusUi.MUTED);
            } else if (kind == APP) showApp();
        }

        /** Accanto al conto, i monitor del PC: la luce sta su quello dove si lavora. */
        private void showScreens() {
            boolean seen = monitors > 1 && watched >= 0;
            if (screens == null) screens = new local.nexus.console.ui.ScreensDrawable(ui, 1.1f);
            if (seen && screens.show(monitors, watched) || seen != (detail.getCompoundDrawablesRelative()[0] != null)) {
                detail.setCompoundDrawablePadding(ui.dp(7));
                detail.setCompoundDrawablesRelativeWithIntrinsicBounds(seen ? screens : null, null, null, null);
            }
            detail.setContentDescription(seen ? count() + ". Stai lavorando sul monitor " + (watched + 1) + " di " + monitors : null);
        }

        /** Con il tasto per chiudere accanto, un nome lungo si stringe un poco prima di essere tagliato. */
        private void fit(String label, boolean closes) {
            float room = size * .81f - ui.dp(6 + 5 + 38 + 9 + 4 + (closes ? 42 : 6)), sp = 14f;
            name.setTextSize(sp);
            while (sp > 12f && name.getPaint().measureText(label) > room) name.setTextSize(sp -= .5f);
        }

        /** Quando sotto il nome compare o sparisce una riga, il nome le fa posto scivolando. */
        private void line(boolean shows, boolean same) {
            boolean was = detail.getVisibility() == View.VISIBLE;
            if (was == shows && same) return;
            detail.setVisibility(shows ? View.VISIBLE : View.GONE);
            name.animate().cancel();
            name.setTranslationY(0f);
            if (was == shows || !same || !ui.motion().enabled() || !root.isShown()) return;
            name.setTranslationY((shows ? .5f : -.5f) * detail.getLineHeight());
            name.animate().translationY(0f).setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.CONTENT_SWAP)).setInterpolator(ui.motion().emphasized()).start();
            if (!shows) return;
            detail.setAlpha(0f);
            detail.animate().alpha(1f).setStartDelay(0L).setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.CONTENT_SWAP)).start();
        }

        private void showApp() {
            App app = app(id);
            Boolean moving = pending.get(id);
            boolean sure = id.equals(asking);
            AppPlateDrawable.Icon picture = library.icon(id, WatchApps.this::redraw);
            icon.setAlpha(app.tucked || tucking.contains(id) ? .5f : 1f);
            String next = id + app.open + moving + (picture != null) + library.revision();
            if (!next.equals(look)) {
                look = next;
                int now = moving != null ? AppPlateDrawable.WAITING : app.open ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED;
                AppPlateDrawable plate = (AppPlateDrawable) icon.getDrawable();
                // Stessa app: l'anello nasce e si chiude sulla lastra che c'è; un'altra app ha la sua.
                if (plate != null && id.equals(shownId) && plate.shows(library.glyph(id), picture)) plate.become(now);
                else icon.setImageDrawable(new AppPlateDrawable(ui, library.glyph(id), picture, now));
            }
            String state = state(id);
            set(name, app.label);
            int tone = tone(id);
            // Senza una seconda riga, quella davanti si riconosce dal nome.
            name.setTextColor(state.isEmpty() && tone == NexusUi.ACCENT ? tone : NexusUi.TEXT);
            boolean same = id.equals(shownId), closes = app.open && app.closable;
            fit(app.label, closes);
            if (same && detail.getVisibility() == View.VISIBLE && !state.isEmpty()) ui.motion().reword(detail, state, tone); else { ui.motion().say(detail, state); detail.setTextColor(tone); }
            shownId = id;
            line(!state.isEmpty(), same);
            if (same) ui.reveal(close, closes); else { close.animate().cancel(); close.setAlpha(1f); close.setScaleX(1f); close.setScaleY(1f); close.setVisibility(closes ? View.VISIBLE : View.GONE); }
            if (closes) {
                close.set("close-app", sure ? "Conferma: chiudi " + app.label : "Chiudi " + app.label, sure, false);
                close.setEnabled(moving == null);
            }
            card.setContentDescription(app.label + (spoken(id).isEmpty() ? "" : ", " + spoken(id)) + (app.open ? ". Tocca per portarla davanti" : ". Tocca per aprirla"));
        }
    }

    private static String ram(App app) {
        return app.memory >= 1024 ? String.format(Locale.ITALIAN, "%.1f GB", app.memory / 1024f) : app.memory + " MB";
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion

    // #region Azioni e salti

    /** Dito tenuto su un'app: ciò che si può fare con lei. Falso se lì non c'è un'app. */
    boolean held(float x, float y) {
        int at = list.pointToPosition(Math.round(x), Math.round(y));
        if (at < 0 || at >= rows.size() || rows.get(at).kind != APP || list.getVisibility() != View.VISIBLE) return false;
        String id = rows.get(at).id;
        App app = app(id);
        boolean pinned = pins().contains(id);
        touchedAt = SystemClock.uptimeMillis();
        List<WatchList.Row> actions = new ArrayList<>();
        // Portarla davanti lo fa già un tocco: tenendola premuta, se è sulla scrivania, si riduce a icona.
        if (tucks(id)) actions.add(new WatchList.Row("Riduci").glyph("tuck").action("", () -> { sheets.close(); asking = ""; tucking.add(id); command(id, false); }));
        else actions.add(new WatchList.Row(app.open ? "Porta davanti" : "Apri").glyph("front").action("", () -> { sheets.close(); asking = ""; choose(id); }));
        if (app.open) actions.add(new WatchList.Row("Guarda").glyph("look").action("", () ->
            sheets.open(new WatchLook(ui, session, main, size, id, app.label, () -> active, () -> { sheets.close(); asking = ""; choose(id); }), size / 2f, size / 2f)));
        // Chi arriva fin qui ha già scelto l'app e poi il comando: è la seconda conferma.
        if (app.open && app.closable) actions.add(new WatchList.Row("Chiudi").glyph("close-app").action("", () -> { sheets.close(); asking = ""; command(id, false); }));
        actions.add(new WatchList.Row(pinned ? "Togli dall'alto" : "Fissa in alto").glyph("pin").chosen(pinned).action("", () -> {
            if (pinned) pins().edit().remove(id).apply(); else pins().edit().putBoolean(id, true).apply();
            touchedAt = -STILL_MS;
            sheets.close();
            arrange();
        }));
        actions.add(new WatchList.Row("Menu").glyph("dashboard").action("", () -> sheets.menu()));
        WatchList sheet = new WatchList(ui, size, app.label);
        sheet.show(actions);
        sheets.open(sheet, x, y);
        return true;
    }

    private static final int GROUP = 9;

    /** Sezioni dell'elenco; i programmi, che sono tanti, si dividono per iniziale. */
    private void openIndex(View from) {
        List<WatchList.Row> places = new ArrayList<>();
        places.add(place("Aperte", "pulse", count(), 0));
        for (int at = 0; at < rows.size(); at++) {
            if (rows.get(at).kind != SECTION) continue;
            String name = rows.get(at).id;
            int end = at + 1;
            while (end < rows.size() && rows.get(end).kind == APP) end++;
            int first = at + 1;
            if (!"Programmi".equals(name) || end - first <= GROUP) {
                places.add(place(name, "Giochi".equals(name) ? "game" : "Fissate".equals(name) ? "pin" : "Più usate".equals(name) ? "load" : "apps", (end - first) + ("Giochi".equals(name) ? end - first == 1 ? " gioco" : " giochi" : " app"), at));
                continue;
            }
            while (first < end) {
                int last = Math.min(end, first + GROUP) - 1;
                // Una lettera non si spezza tra due voci.
                while (last + 1 < end && initial(last + 1).equals(initial(last))) last++;
                String from1 = initial(first), to = initial(last);
                places.add(place(from1.equals(to) ? from1 : from1 + " – " + to, "apps", app(rows.get(first).id).label, first == at + 1 ? at : first));
                first = last + 1;
            }
        }
        WatchList sheet = new WatchList(ui, size, "Vai a");
        sheet.show(places);
        int[] spot = new int[2], home = new int[2];
        from.getLocationInWindow(spot);
        list.getLocationInWindow(home);
        sheets.open(sheet, size / 2f, spot[1] - home[1] + from.getHeight() / 2f);
    }

    private void say(String words, boolean good) {
        outcome = words;
        main.removeCallbacks(quiet);
        main.postDelayed(quiet, NOTE_MS);
        if (active) WatchTouch.feel(good ? WatchTouch.DONE : WatchTouch.REFUSED);
        redraw();
        if (active) { main.removeCallbacks(refresh); main.postDelayed(refresh, 700L); }
    }

    private String initial(int at) {
        String label = java.text.Normalizer.normalize(app(rows.get(at).id).label.trim(), java.text.Normalizer.Form.NFD);
        char first = label.isEmpty() ? '0' : Character.toUpperCase(label.charAt(0));
        return Character.isLetter(first) ? String.valueOf(first) : "0";
    }

    private WatchList.Row place(String name, String glyph, String detail, int at) {
        String target = rows.get(at).toString();
        return new WatchList.Row(name).glyph(glyph).detail(detail).action("", () -> {
            sheets.close();
            // Nel frattempo l'elenco può essere cambiato: conta la riga, non il numero.
            for (int now = rows.size() - 1; now >= 0; now--) if (rows.get(now).toString().equals(target)) {
                list.setSelectionFromTop(now, now == 0 ? 0 : Math.round(size * (rows.get(now).kind == SECTION ? .22f : .38f)));
                break;
            }
            touchedAt = SystemClock.uptimeMillis();
            arrive();
        });
    }

    // #endregion

    // #region Comandi

    /** Le fissate e le più aperte da qui, per il menu: si aprono da qualunque pagina. */
    List<WatchList.Row> shortcuts(int most, java.util.function.Consumer<String> chosen) {
        List<WatchList.Row> result = new ArrayList<>();
        if (known && !available) return result;
        SharedPreferences uses = uses();
        List<String> ids = new ArrayList<>(uses.getAll().keySet());
        ids.removeIf(id -> !apps.containsKey(id) && !library.items().containsKey(id));
        ids.sort((a, b) -> uses.getInt(b, 0) - uses.getInt(a, 0));
        // Chi è fissato in alto è già una scelta: viene prima.
        List<String> pinned = new ArrayList<>(pins().getAll().keySet());
        pinned.removeIf(id -> !apps.containsKey(id) && !library.items().containsKey(id));
        ids.removeAll(pinned);
        ids.addAll(0, pinned);
        for (String id : ids.subList(0, Math.min(most, ids.size()))) {
            App app = app(id);
            result.add(new WatchList.Row(app.label).glyph(library.glyph(id)).picture(picture(id), app.open)
                .action(app.open ? "Aperta" : "", () -> chosen.accept(id)));
        }
        return result;
    }

    /** Dal menu: la pagina delle app è già davanti e racconta com'è andata. */
    void launch(String id) {
        list.setSelection(0);
        asking = "";
        choose(id);
    }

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
    void askClose(String id) {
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
        JSONObject command = DESK.equals(id) ? json("action", opening ? "restore-all" : "minimize-all") : tucking.contains(id) ? json("action", "minimize-application", "applicationId", id) : own.isEmpty() ? json("action", verb + "application", "applicationId", id) : json("action", verb + own);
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
        String trouble = DESK.equals(id) ? "Non è riuscito" : tucking.contains(id) ? "Non si riduce" : opening ? "Non ancora comparsa" : "Forse chiede di salvare";
        main.postDelayed(() -> session.request("GET", "/api/presence/status", null, true, value -> {
            read(value);
            if (DESK.equals(id) ? swept != opening : tucking.contains(id) ? app(id).tucked : app(id).open == opening) done(id, opening, "");
            else if (left > 1) verify(id, opening, left - 1);
            else done(id, opening, trouble);
        }, true, () -> done(id, opening, "Il PC non risponde")), VERIFY_MS);
    }

    private final Runnable quiet = () -> { outcome = ""; redraw(); };

    private void done(String id, boolean opening, String trouble) {
        pending.remove(id);
        running = Math.max(0, running - 1);
        App app = DESK.equals(id) ? null : apps.computeIfAbsent(id, this::app);
        if (app == null) {
            if (trouble.isEmpty()) { swept = !opening; for (Map.Entry<String, App> each : apps.entrySet()) if (each.getValue().open && !"supremo".equals(each.getKey())) each.getValue().tucked = !opening; if (!opening) front = ""; }
            else { outcome = trouble; main.removeCallbacks(quiet); main.postDelayed(quiet, NOTE_MS); }
        } else if (tucking.remove(id)) {
            if (trouble.isEmpty()) { app.tucked = true; if (id.equals(front)) front = ""; } else troubles.put(id, trouble);
        } else if (trouble.isEmpty()) {
            app.tucked = false;
            app.open = opening;
            if (opening) { front = id; } else if (id.equals(front)) front = "";
            outcome = app.label + (opening ? ", aperta" : ", chiusa");
            main.removeCallbacks(quiet);
            main.postDelayed(quiet, NOTE_MS);
        } else troubles.put(id, trouble);
        if (active) WatchTouch.feel(trouble.isEmpty() ? WatchTouch.DONE : WatchTouch.REFUSED);
        next();
        arrange();
        if (active) { main.removeCallbacks(refresh); main.postDelayed(refresh, 700L); }
    }

    // #endregion
}
