package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.GlideSlot;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PageScrollView;
import local.nexus.console.ui.PlateFlight;
import local.nexus.console.ui.TileGrid;
import local.nexus.console.ui.WindowView;
import local.nexus.motion.NexusMotion;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Handler;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Controllo delle app sul PC dalla sezione App: programmi e giochi installati con ricerca,
 * app aperte con RAM, primo piano, apertura/chiusura firmate con la chiave hardware (presence-plan →
 * presence-execute), verifica dell'esito quando la risposta non arriva e
 * chiusura dell'app in primo piano. Più comandi insieme: ogni app ha il suo stato, le altre restano toccabili.
 */
final class DesktopApps {
    interface Host {
        /** L'app si solleva sotto il dito; falso se nessun dito la tiene. */
        boolean lift(LiftedMark.Cargo cargo);
        /** Activity in primo piano con la dashboard come schermata corrente. */
        boolean onDashboard();
        /** Conteggio delle app aperte cambiato: aggiornare il riepilogo del nucleo. */
        /** Sblocco del telefono (biometria o PIN di sistema) prima di un comando rapido. */
        void confirmThen(Runnable action);
        /** Ricerca aperta: i comandi del PC in basso lasciano il posto ai risultati. */
        void onSearching(boolean searching);
    }

    private static final long PRESENCE_REFRESH_MS = 2_500L;
    /** Le due app con comandi propri; le altre arrivano dal catalogo autorizzato del server, con nome e icona. */
    private static final String[][] CORE_APPS = { { "nexusnxs", "NexusNXS" }, { "claude", "Claude" } };
    /** Prima risposta non ancora arrivata: gli stessi nomi, in verifica. */
    private static final String[][] EXPECTED = {
        { "brave", "Brave" }, { "terminal", "Terminale" }, { "supremo", "Supremo" }, { "notepad", "Note" }, { "server-console", "Console server" }
    };
    private static final String MOVE = "move-application", PAIR = "pair-applications", TUCK = "minimize-application", CLEAR = "minimize-all", REFILL = "restore-all";
    /** Il comando che riguarda tutta la scrivania, tra quelli in corso. */
    private static final String DESK = "desk";
    private static final String SERVER_CONSOLE = "server-console";
    /** «Chiudi tutte» non tocca ciò che serve a lavorare e a restare collegati al PC. */
    private static final List<String> KEEP_OPEN = List.of("nexusnxs", "claude", "supremo", SERVER_CONSOLE);
    private static final String USES = "apps-uses";
    private static final long CONFIRM_MS = 4_000L;
    private static final int VERIFY_ATTEMPTS = 4;
    /** Programmi mostrati prima di «Mostra tutti»: giochi e app usate stanno già sopra. */
    private static final int PREVIEW = 6;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Host host;
    private final Handler main;
    private final AppLibrary library;
    private final Map<String, String> installedLabels = new HashMap<>();
    private final java.util.Set<String> background = new java.util.HashSet<>(), starting = new java.util.HashSet<>();
    private LinearLayout rendered, browse, openCard, openEmpty, openFoot;
    private TileGrid openRows, closedGrid, gamesGrid, programsGrid, restGrid;
    private CloseAll closeAll;
    private Button desk;
    private String deskGlyph = "";
    private FoldView fold;
    private Button more;
    private AppSearch search;
    private boolean expanded;
    private TextView closedHeading, gamesHeading, programsHeading;
    private TextView openHeading;
    private long totalMemoryMb;
    private List<String> byHabit = new ArrayList<>();
    private String layoutSignature = "";
    private final Map<String, String> labels = new LinkedHashMap<>();
    private final Map<String, Integer> memory = new HashMap<>();
    /** I programmi di ogni app aperta, per riconoscere chi pesa. */
    private final Map<String, List<String>> programs = new HashMap<>();
    private String foregroundId = "";
    private boolean desktopUnavailable;
    /** Il PC dice che nessuno è ancora entrato in Windows. */
    private boolean signedOut;
    private Boolean nexusAppOpen;
    private Boolean claudeAppOpen;
    private final Map<String, Boolean> applicationStates = new HashMap<>();
    private final Map<String, Boolean> applicationAvailability = new HashMap<>();
    private final Map<String, Boolean> applicationAdminReady = new HashMap<>();
    /** Comandi in corso o in coda: id dell'app, vero se si apre. */
    private final Map<String, Boolean> pending = new LinkedHashMap<>();
    /** Comandi già dati che aspettano un posto: il PC ne avvia pochi insieme, così partono tutti in fretta. */
    private final java.util.ArrayDeque<Runnable> waiting = new java.util.ArrayDeque<>();
    private int running;
    private static final int PARALLEL = 4;
    /** App appena aperte da qui, con l'ora: la finestra può metterci qualche secondo, e intanto la riga non sparisce. */
    private final Map<String, Long> opened = new HashMap<>();
    private static final long APPEARS_MS = 20_000L;
    /** Una lettura partita prima dell'ultimo comando racconta il PC di prima: si butta. */
    private long lastCommandAt;
    /** Esiti del gruppo di comandi in corso: si dicono insieme, una volta sola. */
    private int openedCount, closedCount;
    private String lastDone = "";
    private final List<String> troubles = new ArrayList<>();
    private boolean foregroundCommandLookupInFlight;
    private boolean presenceStatusInFlight;
    private long lastPresenceStatusAt;

    DesktopApps(NexusUi ui, ConsoleSession session, Handler main, Host host) {
        this.main = main;
        this.ui = ui;
        this.session = session;
        this.host = host;
        library = new AppLibrary(session, main, ui.context(), id -> true);
    }

    private void toast(String message) {
        Notice.show(ui.context(), message);
    }

    // #region Sezione App

    /** Le app aperte in alto, con «Mostra» e «Chiudi»; sotto, quelle da aprire con un tocco. */
    void renderApplicationsPanel(LinearLayout panel, JSONObject snapshot, List<Runnable> steps) {
        JSONObject ram = snapshot.optJSONObject("memory");
        totalMemoryMb = ram == null ? 0 : ram.optLong("totalBytes") / (1024 * 1024);
        // L'ordine per abitudine si decide entrando: le tessere non si scambiano di posto sotto il dito.
        if (!panel.isShown() || byHabit.isEmpty()) readHabits();
        if (rendered == panel && panel.getChildCount() > 0) {
            // Pagina già pronta: si aggiorna sul posto, così la ricerca e la tastiera non si chiudono da sole.
            layoutApplications();
            return;
        }
        rendered = panel;
        panel.removeAllViews();
        // La ricerca sta in cima e non si sposta mai: finché è accesa, il suo elenco prende il posto di tutto il resto.
        search = new AppSearch(ui, searchHost);
        browse = new LinearLayout(ui.context());
        browse.setOrientation(LinearLayout.VERTICAL);
        search.addTo(panel, browse);
        openCard = ui.group(browse, "Aperte sul PC");
        openHeading = browse.findViewWithTag("group:Aperte sul PC");
        openHeading.setPadding(0, ui.dp(4), 0, ui.dp(9));
        openCard.setTag("apps:open");
        endGlance();
        openViews.clear();
        tiles.clear();
        lastOpen = new ArrayList<>();
        sweeping = ordered = false;
        openRows = new TileGrid(ui, 0, ui.dp(1), true);
        openCard.setClipChildren(false);
        ((GlideSlot) ui.slot(openCard)).addView(openRows, new LinearLayout.LayoutParams(-1, -2));
        openEmpty = new LinearLayout(ui.context());
        openEmpty.setOrientation(LinearLayout.VERTICAL);
        openCard.addView(openEmpty, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout foot = openFoot = new LinearLayout(ui.context());
        foot.setClipChildren(false);
        foot.setBaselineAligned(false);
        LinearLayout.LayoutParams under = ui.wrapBlock();
        under.topMargin = ui.dp(10);
        openCard.addView(foot, under);
        closeAll = new CloseAll(foot);
        desk = ui.symbol("desk-clear", NexusUi.TEXT, false);
        desk.setTag("app-desk");
        desk.setOnClickListener(view -> clearDesk());
        foot.addView(desk, new LinearLayout.LayoutParams(0, -1, 1));
        deskGlyph = "";
        openCard.addView(new ShakeSense(ui.context(), this::shaken));
        // Solo aria tra le aperte e le altre: il nome resta per chi ascolta.
        closedHeading = heading("");
        closedHeading.setTextSize(0);
        closedHeading.setContentDescription("Da aprire");
        closedGrid = grid(closedHeading);
        gamesHeading = heading("Giochi");
        gamesGrid = grid(gamesHeading);
        programsHeading = heading("Programmi");
        programsGrid = grid(programsHeading);
        fold = new FoldView(ui, expanded);
        restGrid = new TileGrid(ui, ui.dp(8), ui.dp(12), false);
        fold.body().addView(restGrid, ui.wrapBlock());
        browse.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        more = ui.action("", "apps", NexusUi.MUTED, false, false);
        more.setTag("apps-more");
        more.setOnClickListener(view -> toggleMore());
        LinearLayout.LayoutParams params = ui.wrapBlock();
        params.topMargin = ui.dp(10);
        browse.addView(more, params);
        layoutSignature = "";
        steps.add(this::layoutApplications);
        steps.add(() -> library.restore(this::onLibrary));
    }

    private void readHabits() {
        SharedPreferences uses = uses();
        byHabit = new ArrayList<>(uses.getAll().keySet());
        byHabit.sort((a, b) -> Integer.compare(uses.getInt(b, 0), uses.getInt(a, 0)));
    }

    private TileGrid grid(TextView heading) {
        browse.addView(heading);
        TileGrid grid = new TileGrid(ui, ui.dp(8), ui.dp(12), false);
        ui.slot(browse).addView(grid, ui.wrapBlock());
        return grid;
    }

    /** Arrivano nomi e icone: la firma cambia da sola con la revisione, le viste restano quelle. */
    private void onLibrary() { layoutApplications(); }

    private TextView heading(String text) {
        TextView heading = ui.eyebrow(text);
        heading.setPadding(0, ui.dp(20), 0, ui.dp(3));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        return heading;
    }

    /** Gesto Indietro o cambio sezione: la ricerca si chiude; vero se era aperta. */
    boolean leaveSearch() { return search != null && search.close(); }

    boolean searching() { return search != null && search.active(); }

    void leanSearch(float progress) { if (search != null) search.lean(progress); }

    void settleSearch() { if (search != null) search.settle(); }

    private final AppSearch.Host searchHost = new AppSearch.Host() {
        @Override public Map<String, String> candidates() {
            Map<String, String> all = applications();
            all.keySet().removeIf(id -> !Boolean.TRUE.equals(knownState(id)) && Boolean.FALSE.equals(knownAvailability(id)));
            return all;
        }
        @Override public int habit(String id) { return DesktopApps.this.habit(id); }
        @Override public String state(String id) {
            return library.revision() + knownState(id) + noteOf(id) + id.equals(foregroundId) + pending(id) + desktopUnavailable + statusOf(id);
        }
        @Override public View resultRow(View known, String id, String label, CharSequence shown, boolean best) {
            AppRow row = known instanceof AppRow ? (AppRow) known : new AppRow(ui, id, true, actions);
            AppRow.Look look = look(id, label);
            look.shown = shown;
            look.best = best;
            row.dress(look);
            return row;
        }
        @Override public void choose(String id, String label) { openOrShow(id, label, !Boolean.TRUE.equals(knownState(id))); }
        @Override public void onSearching(boolean searching) { host.onSearching(searching); }
    };

    private Map<String, String> applications() {
        Map<String, String> result = new LinkedHashMap<>();
        for (String[] application : CORE_APPS) result.put(application[0], application[1]);
        if (labels.isEmpty()) for (String[] application : EXPECTED) result.put(application[0], application[1]);
        else result.putAll(labels);
        result.putAll(installedLabels);
        for (Map.Entry<String, AppLibrary.Item> item : library.items().entrySet()) result.put(item.getKey(), item.getValue().label);
        return result;
    }

    /**
     * Righe e tessere sono le stesse finché l'app esiste: qui si decide solo chi sta dove. Chi cambia posto ci scivola,
     * chi non c'entra non si muove; RAM, stato e icona si aggiornano sulla vista che c'è già.
     */
    private List<String> lastOpen = new ArrayList<>(), lastClosed = new ArrayList<>(), lastGames = new ArrayList<>(), lastPrograms = new ArrayList<>();
    private boolean sweeping, ordered;

    private void layoutApplications() {
        if (openCard == null) return;
        Map<String, String> applications = applications();
        boolean seen = openCard.isShown();
        if (!seen) readHabits();
        List<String> open = new ArrayList<>(), closed = new ArrayList<>(), games = new ArrayList<>(), programs = new ArrayList<>();
        for (String id : applications.keySet()) {
            if (Boolean.TRUE.equals(knownState(id)) || arriving(id)) {
                open.add(id);
                // La sua tessera resta dov'è, accesa: mentre si guarda la pagina nessun'altra cambia posto.
                if (seen && ordered && lastClosed.contains(id)) closed.add(id);
            }
            // Della raccolta sale qui solo ciò che si apre spesso da Control.
            else if (installed(id)) { if (habit(id) != Integer.MAX_VALUE) closed.add(id); }
            // Un'app non installata su questo PC non occupa posto.
            else if (!Boolean.FALSE.equals(knownAvailability(id))) closed.add(id);
        }
        // Entrando, prima quella davanti; poi ognuna tiene il suo posto e chi arriva si mette in fondo.
        if (!seen && open.remove(foregroundId)) open.add(0, foregroundId);
        if (seen) open = inPlace(lastOpen, open);
        closed.sort((a, b) -> Integer.compare(habit(a), habit(b)));
        for (Map.Entry<String, AppLibrary.Item> item : library.items().entrySet())
            if (!closed.contains(item.getKey()) && (!open.contains(item.getKey()) || seen && ordered && (lastGames.contains(item.getKey()) || lastPrograms.contains(item.getKey())))) (item.getValue().game ? games : programs).add(item.getKey());
        // Finché il PC non ha detto quali app ha l'ordine è provvisorio: non vale la pena conservarlo.
        if (seen && ordered) {
            closed = TileGrid.steady(lastClosed, closed);
            games = TileGrid.steady(lastGames, games);
            // Le prime e quelle ripiegate si riordinano da sole: un buco tra le prime lo riempie una vicina, non l'ultima di tutte.
            List<String> head = TileGrid.steady(part(lastPrograms, true), part(programs, true)), rest = new ArrayList<>(programs), folded = part(lastPrograms, false);
            rest.removeAll(head);
            programs = head;
            programs.addAll(TileGrid.steady(folded, rest));
        }
        if (search.active()) search.update();
        search.setTotal(library.items().isEmpty() ? 0 : library.items().size() + labels.size());
        refresh(applications);
        // Un'app chiusa esce dall'elenco prima che gli altri salgano a prenderne il posto.
        if (sweeping) return;
        android.content.res.Configuration window = ui.context().getResources().getConfiguration();
        String next = library.revision() + open + "|" + closed + "|" + games + "|" + programs + "|" + desktopUnavailable + signedOut + "|" + (claudeAppOpen == null) + "|" + window.screenWidthDp + "|" + window.fontScale;
        if (next.equals(layoutSignature)) return;
        boolean animate = !layoutSignature.isEmpty() && seen && ui.motion().enabled();
        if (!open.contains(glanced)) endGlance();
        List<View> gone = new ArrayList<>();
        for (String id : lastOpen) if (!open.contains(id)) {
            AppRow row = openViews.remove(id);
            if (row == null) continue;
            gone.add(row);
            if (animate) goHome(id, row);
        }
        List<String> arrived = new ArrayList<>(open);
        arrived.removeAll(lastOpen);
        lastOpen = open;
        if (animate && !gone.isEmpty()) {
            sweeping = true;
            local.nexus.console.ui.Sweep.out(ui, gone, () -> { sweeping = false; layoutApplications(); land(); });
            return;
        }
        lastClosed = closed;
        lastGames = games;
        lastPrograms = programs;
        layoutSignature = next;
        ordered = claudeAppOpen != null && !library.items().isEmpty();
        place(applications, arrived, animate);
    }

    /** Chi c'era resta nel suo ordine, chi è uscito lascia il posto, chi arriva si aggiunge in fondo. */
    private static List<String> inPlace(List<String> before, List<String> now) {
        List<String> next = new ArrayList<>(before);
        next.retainAll(now);
        for (String id : now) if (!next.contains(id)) next.add(id);
        return next;
    }

    /** Comando dato, finestra non ancora comparsa. */
    private boolean arriving(String id) { return Boolean.TRUE.equals(pending.get(id)) && !Boolean.TRUE.equals(knownState(id)); }

    private static List<String> part(List<String> ids, boolean first) {
        int cut = Math.min(PREVIEW, ids.size());
        return new ArrayList<>(first ? ids.subList(0, cut) : ids.subList(cut, ids.size()));
    }

    /** Ognuno al suo posto, poi un solo movimento per tutti. */
    private void place(Map<String, String> applications, List<String> arrived, boolean animate) {
        Map<String, int[]> from = new HashMap<>();
        if (animate) for (String id : arrived) {
            Button tile = tiles.get(id);
            if (tile != null && tile.isShown() && tile.getCompoundDrawables()[0] != null) from.put(id, plateCentre(tile));
        }
        // La tessera toccata resta sotto il dito: l'elenco delle aperte cresce verso l'alto.
        PageScrollView page = from.isEmpty() ? null : page();
        if (page != null) page.hold(tiles.get(from.keySet().iterator().next()), ui.motion().duration(NexusMotion.CONTENT_SWAP) + 200L);
        summarize();
        List<View> rows = new ArrayList<>();
        for (String id : lastOpen) rows.add(openRow(id, applications.getOrDefault(id, id)));
        if (openRows.show(rows, 1, animate)) ((GlideSlot) openRows.getParent()).follow();
        nothingOpen();
        List<String> closable = new ArrayList<>(lastOpen);
        closable.removeAll(KEEP_OPEN);
        closable.removeIf(this::arriving);
        closeAll.offer(closable);
        closedHeading.setVisibility(lastClosed.isEmpty() ? View.GONE : View.VISIBLE);
        fill(closedGrid, lastClosed, applications, animate);
        layoutCollection(applications, animate);
        tiles.keySet().removeIf(id -> tiles.get(id).getParent() == null);
        land();
        if (!from.isEmpty()) openRows.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                openRows.getViewTreeObserver().removeOnPreDrawListener(this);
                for (Map.Entry<String, int[]> start : from.entrySet()) {
                    AppRow row = openViews.get(start.getKey());
                    AppPlateDrawable.Icon icon = library.icon(start.getKey());
                    if (row == null || row.getParent() == null) continue;
                    AppPlateDrawable plate = new AppPlateDrawable(ui, library.glyph(start.getKey()), icon, AppPlateDrawable.WAITING);
                    if (!pending(start.getKey())) plate.become(AppPlateDrawable.OPEN);
                    PlateFlight.fly(ui, rendered, plate, icon == null ? NexusUi.ACCENT : icon.tint(), start.getValue(), row.icon);
                }
                return true;
            }
        });
    }

    /** Icone di app appena chiuse, sollevate in attesa che le tessere abbiano il loro posto. */
    private final Map<String, PlateFlight> homing = new HashMap<>();

    /** Chiusa: l'icona torna nella sua tessera, anche se la tessera nasce adesso. */
    private void goHome(String id, AppRow row) {
        AppPlateDrawable.Icon icon = library.icon(id);
        AppPlateDrawable plate = new AppPlateDrawable(ui, library.glyph(id), icon, AppPlateDrawable.OPEN);
        plate.become(AppPlateDrawable.CLOSED);
        PlateFlight flight = PlateFlight.rise(ui, rendered, plate, icon == null ? NexusUi.ACCENT : icon.tint(), row.icon);
        if (flight != null) homing.put(id, flight);
    }

    private void land() {
        if (homing.isEmpty()) return;
        Map<String, PlateFlight> flights = new HashMap<>(homing);
        homing.clear();
        // Le tessere nuove prendono il loro posto con la prossima misura.
        rendered.post(() -> { for (Map.Entry<String, PlateFlight> flight : flights.entrySet()) flight.getValue().land(tiles.get(flight.getKey())); });
    }

    private static int[] plateCentre(Button tile) {
        int[] at = new int[2];
        tile.getLocationInWindow(at);
        at[0] += tile.getPaddingLeft() + tile.getCompoundDrawables()[0].getBounds().width() / 2;
        at[1] += tile.getHeight() / 2;
        return at;
    }

    private PageScrollView page() {
        for (android.view.ViewParent parent = openCard.getParent(); parent != null; parent = parent.getParent()) if (parent instanceof PageScrollView) return (PageScrollView) parent;
        return null;
    }

    private final Map<String, AppRow> openViews = new HashMap<>();
    private final Map<String, Button> tiles = new HashMap<>();
    /** Aspetto con cui ogni tessera è stata vestita: si tocca solo quella che cambia. */
    private final Map<Button, String> dressed = new java.util.WeakHashMap<>();

    /** Stato e numeri nuovi sulle viste che ci sono già. */
    private void refresh(Map<String, String> applications) {
        // Una riga che sta uscendo tiene le sue ultime parole.
        for (Map.Entry<String, AppRow> row : openViews.entrySet()) if (Boolean.TRUE.equals(knownState(row.getKey())) || pending(row.getKey())) row.getValue().dress(look(row.getKey(), applications.getOrDefault(row.getKey(), row.getKey())));
        for (Map.Entry<String, Button> tile : tiles.entrySet()) dress(tile.getValue(), tile.getKey(), applications.getOrDefault(tile.getKey(), tile.getKey()));
        closeAll.setEnabled(pending.isEmpty());
        dressDesk();
        summarize();
    }

    private AppRow openRow(String id, String label) {
        AppRow row = openViews.computeIfAbsent(id, key -> new AppRow(ui, key, false, actions));
        row.dress(look(id, label));
        return row;
    }

    private final AppRow.Actions actions = new AppRow.Actions() {
        @Override public void open(String id) { openOrShow(id, name(id), true); }
        @Override public void show(String id) { openOrShow(id, name(id), false); }
        @Override public void close(String id) { DesktopApps.this.close(id, name(id)); }
        @Override public void look(String id) { glance(id); }
        @Override public void move(String id) { DesktopApps.this.move(id); }
        @Override public void tuck(String id) { DesktopApps.this.tuck(id); }
        @Override public void prepare(View view) { prepareOnTouch(view); }
        @Override public boolean lift(String id) { return !pending(id) && host.lift(cargo(id)); }
    };

    /** La sola app di cui si sta guardando la finestra. */
    private String glanced = "";
    private WindowPeek peek;

    private void glance(String id) {
        boolean opens = !id.equals(glanced);
        endGlance();
        AppRow row = openViews.get(id);
        if (!opens || row == null) return;
        glanced = id;
        WindowView view = row.glance();
        peek = new WindowPeek(session, main, view, false, () -> host.onDashboard() && view.isShown());
        peek.open(id, name(id));
        refresh(applications());
    }

    private void endGlance() {
        if (glanced.isEmpty()) return;
        peek.close();
        AppRow row = openViews.get(glanced);
        if (row != null) row.hideGlance();
        glanced = "";
    }

    private String name(String id) { return applications().getOrDefault(id, id); }

    private AppRow.Look look(String id, String label) {
        AppRow.Look look = new AppRow.Look();
        look.label = label;
        look.shown = label;
        look.glyph = library.glyph(id);
        look.icon = library.icon(id);
        look.open = Boolean.TRUE.equals(knownState(id));
        look.pending = pending(id);
        look.arriving = arriving(id);
        look.tucked = look.open && !rising.contains(id) && (tucked.contains(id) || tucking.contains(id));
        look.front = look.open && !look.tucked && id.equals(foregroundId);
        look.tucks = tucks(id);
        look.unavailable = desktopUnavailable;
        look.monitors = monitors;
        look.place = placeOf(id);
        look.share = totalMemoryMb > 0 ? memory.getOrDefault(id, 0) / (float) totalMemoryMb : 0f;
        String note = noteOf(id);
        AppLibrary.Item item = library.items().get(id);
        // A dire che è RAM c'è il filo sotto; quella davanti si riconosce dalla luce.
        look.spoken = look.open ? statusOf(id) : note.isEmpty() ? item != null && item.game ? "Gioco" : "Programma" : note;
        int megabytes = memory.getOrDefault(id, 0);
        look.status = tucking.contains(id) ? "" : look.pending || moving.containsKey(id) ? note : look.open && starting.contains(id) ? look.spoken : !look.open ? look.spoken : megabytes > 0 ? ram(megabytes).replace(" di RAM", "") : "";
        return look;
    }

    private String emptyWords = "";

    /** Nessuna finestra aperta, PC chiuso o prima lettura: una riga lo dice al posto dell'elenco. */
    private void nothingOpen() {
        String title = desktopUnavailable ? signedOut ? "Accesso a Windows da fare" : "Non disponibile" : claudeAppOpen == null ? "Verifica in corso" : "Nessuna app aperta";
        openEmpty.setVisibility(lastOpen.isEmpty() ? View.VISIBLE : View.GONE);
        // Senza tasti sotto non resta nemmeno la loro aria: la riga sta al centro della scheda.
        openFoot.setVisibility(lastOpen.isEmpty() && !swept && !pending(DESK) ? View.GONE : View.VISIBLE);
        if (title.equals(emptyWords) && openEmpty.getChildCount() > 0) return;
        emptyWords = title;
        openEmpty.removeAllViews();
        openEmpty.addView(InboxSection.row(ui, "apps", NexusUi.MUTED, title, "", null, ""));
    }

    private void fill(TileGrid grid, List<String> ids, Map<String, String> applications, boolean animate) {
        List<View> views = new ArrayList<>();
        for (String id : ids) views.add(applicationTile(id, applications.getOrDefault(id, id)));
        grid.setVisibility(ids.isEmpty() ? View.GONE : View.VISIBLE);
        if (grid.show(views, columns(), animate) && grid.getParent() instanceof GlideSlot) ((GlideSlot) grid.getParent()).follow();
    }

    private int columns() {
        android.content.res.Configuration window = ui.context().getResources().getConfiguration();
        if (window.screenWidthDp < 360 || window.fontScale >= 1.25f) return 1;
        return window.screenWidthDp >= 840 ? 4 : window.screenWidthDp >= 600 ? 3 : 2;
    }

    /** Raccolta completa: giochi, poi programmi. */
    private void layoutCollection(Map<String, String> applications, boolean animate) {
        gamesHeading.setVisibility(lastGames.isEmpty() ? View.GONE : View.VISIBLE);
        fill(gamesGrid, lastGames, applications, animate);
        programsHeading.setVisibility(lastPrograms.isEmpty() ? View.GONE : View.VISIBLE);
        boolean folds = lastPrograms.size() > PREVIEW + 2;
        fill(programsGrid, folds ? lastPrograms.subList(0, PREVIEW) : lastPrograms, applications, animate);
        more.setVisibility(folds ? View.VISIBLE : View.GONE);
        if (!folds) fold.setVisibility(View.GONE); else if (fold.isOpen()) fold.setVisibility(View.VISIBLE);
        moreWords();
        // Le altre si preparano alla prima apertura e poi restano.
        if (folds && (expanded || restGrid.getChildCount() > 0)) fillRest(applications, animate);
        else restGrid.show(new ArrayList<>(), columns(), false);
    }

    private void fillRest(Map<String, String> applications, boolean animate) { fill(restGrid, lastPrograms.subList(PREVIEW, lastPrograms.size()), applications, animate); }

    private void moreWords() {
        String words = expanded ? "Mostra meno" : "Mostra tutti i " + lastPrograms.size();
        if (!words.contentEquals(more.getText())) more.setText(words);
    }

    private void toggleMore() {
        if (restGrid.getChildCount() == 0) fillRest(applications(), false);
        expanded = !expanded;
        moreWords();
        // Il fotogramma dopo: prima si misurano le tessere nuove, poi parte il movimento.
        fold.postOnAnimation(() -> fold.setOpen(expanded));
    }

    private boolean installed(String id) { return id.startsWith("pc-"); }

    private SharedPreferences uses() { return ui.context().getSharedPreferences(USES, Context.MODE_PRIVATE); }

    /** Posto in griglia: prima le app che si aprono più spesso da qui, poi l'ordine del catalogo. */
    private int habit(String id) {
        int place = byHabit.indexOf(id);
        return place < 0 ? Integer.MAX_VALUE : place;
    }

    /** Titolo con il totale: quante app e quanta RAM, senza aprire altro. */
    private void summarize() {
        String title = "", detail = "";
        int megabytes = 0;
        for (String id : lastOpen) megabytes += memory.getOrDefault(id, 0);
        if (!lastOpen.isEmpty()) { title = lastOpen.size() + " app"; detail = megabytes > 0 ? "   " + ram(megabytes).replace(" di RAM", "") : ""; }
        if (openHeading == null) return;
        showScreens();
        if ((title + detail).contentEquals(openHeading.getText())) return;
        openHeading.setText(ui.counted(title, detail.trim()));
    }

    private local.nexus.console.ui.ScreensDrawable screens;
    private int screensSaid = -1;

    /** Accanto al titolo, i monitor del PC: la luce sta su quello dove si lavora e ci scivola quando si cambia. */
    private void showScreens() {
        boolean seen = monitors > 1 && watched >= 0 && !desktopUnavailable;
        android.graphics.drawable.Drawable now = openHeading.getCompoundDrawablesRelative()[2];
        if (screens == null || seen && now == null) screens = new local.nexus.console.ui.ScreensDrawable(ui, 1.35f);
        if (seen && screens.show(monitors, watched) || seen != (now != null)) openHeading.setCompoundDrawablesRelativeWithIntrinsicBounds(null, null, seen ? screens : null, null);
        int said = seen ? watched : -1;
        if (said == screensSaid && openHeading.getContentDescription() != null) return;
        screensSaid = said;
        openHeading.setContentDescription(seen ? "Aperte sul PC. Stai lavorando sul monitor " + (watched + 1) + " di " + monitors : "Aperte sul PC");
    }

    private static String ram(int megabytes) {
        return megabytes >= 1000 ? String.format(Locale.ITALY, "%.1f GB di RAM", megabytes / 1024f) : megabytes + " MB di RAM";
    }

    /** Due tocchi: il primo chiede conferma sullo stesso pulsante, il secondo chiude una app alla volta. */
    private final class CloseAll {
        private final Button button;
        private List<String> ids = new ArrayList<>();
        private final Runnable calm = this::rest;

        CloseAll(LinearLayout foot) {
            button = ui.action("", "close-app", NexusUi.MUTED, false, false);
            button.setTag("app-close-all");
            button.setOnClickListener(view -> press());
            foot.addView(button, new LinearLayout.LayoutParams(0, -2, 1));
        }

        private void press() {
            if (!button.isSelected()) {
                button.setSelected(true);
                ui.motion().reword(button, "Conferma");
                button.postDelayed(calm, CONFIRM_MS);
                return;
            }
            rest();
            for (String id : ids) close(id, name(id));
        }

        private void rest() {
            button.removeCallbacks(calm);
            button.setSelected(false);
            ui.motion().reword(button, String.valueOf(ids.size()));
        }

        void offer(List<String> closable) {
            // Cambia l'elenco: una conferma a metà varrebbe per app diverse da quelle lette.
            boolean changed = !closable.equals(ids);
            ids = closable;
            button.setVisibility(ids.size() > 1 ? View.VISIBLE : View.GONE);
            if (!changed) return;
            rest();
            button.setContentDescription("Chiudi " + ids.size() + " app sul PC, lascia aperte NexusNXS, Claude, Supremo e la console");
        }

        void setEnabled(boolean enabled) { button.setEnabled(enabled); }

        boolean shown() { return button.getVisibility() == View.VISIBLE; }
    }

    private boolean pending(String id) { return pending.containsKey(id); }

    /** Cosa dire di un'app chiusa, oltre al nome: di solito niente. */
    private String noteOf(String id) {
        return moving.containsKey(id) ? "La sposto…" : tucking.contains(id) ? "La riduco…" : pending(id) ? Boolean.TRUE.equals(pending.get(id)) ? "Apertura…" : "Chiusura…" : Boolean.TRUE.equals(knownState(id)) ? "Aperta" : desktopUnavailable ? "" : knownState(id) == null ? "" : background.contains(id) ? "In background"
            : "supremo".equals(id) && !Boolean.TRUE.equals(applicationAdminReady.get(id)) ? "Configura UAC sul PC" : "";
    }

    /** L'icona da portare in giro: una copia, la sua resta sulla pagina. */
    private AppPlateDrawable plateOf(String id) {
        return new AppPlateDrawable(ui, library.glyph(id), library.icon(id), Boolean.TRUE.equals(knownState(id)) ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED);
    }

    /**
     * App chiusa: tutta la tessera la apre. Tenendola premuta si solleva: portata sul segno si apre sul PC, lasciata dov'è
     * torna al suo posto.
     */
    private Button applicationTile(String id, String label) {
        Button known = tiles.get(id);
        if (known != null) { dress(known, id, label); return known; }
        Button tile = ui.button("", false, false);
        tile.setTag("app-tile:" + id);
        tile.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        tile.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        tile.setMinHeight(ui.dp(64));
        tile.setTextSize(14);
        tile.setMaxLines(4);
        tile.setCompoundDrawablePadding(ui.dp(12));
        tile.setTextColor(Color.rgb(205, 224, 224));
        dress(tile, id, label);
        keepWordsWhole(tile, label);
        prepareOnTouch(tile);
        tile.setOnClickListener(view -> openOrShow(id, name(id), !Boolean.TRUE.equals(knownState(id))));
        tile.setOnLongClickListener(view -> host.lift(cargo(id)));
        tiles.put(id, tile);
        return tile;
    }

    /** L'app aperta per ultima dal segno, e quando: per poco se ne può portare un'altra accanto a lei. */
    private String launched = "";
    private long launchedAt;
    private static final long BESIDE_MS = 25_000L;
    /** Le due da affiancare appena sono entrambe aperte: prima quella che c'era già. */
    private String[] couple;

    private LiftedMark.Cargo cargo(String id) {
        boolean open = Boolean.TRUE.equals(knownState(id));
        String first = launched;
        boolean pairs = !first.isEmpty() && !first.equals(id) && android.os.SystemClock.uptimeMillis() - launchedAt < BESIDE_MS && !SERVER_CONSOLE.equals(first)
            && (pending(first) || Boolean.TRUE.equals(knownState(first)));
        // Già sulla scrivania: riaprirla non direbbe nulla, sul segno si riduce a icona.
        boolean lowers = !pairs && tucks(id);
        LiftedMark.Cargo cargo = new LiftedMark.Cargo(plateOf(id), lowers ? () -> tuck(id) : () -> {
            launched = pairs ? "" : id;
            launchedAt = android.os.SystemClock.uptimeMillis();
            couple = pairs ? new String[] { first, id } : null;
            openOrShow(id, name(id), !open);
        });
        cargo.lowers = lowers;
        if (open) cargo.close = () -> close(id, name(id));
        if (pairs) cargo.beside = plateOf(first);
        return cargo;
    }

    /** Aperte tutte e due: il PC le mette fianco a fianco. */
    private void joinCouple() {
        String[] two = couple;
        if (two == null) return;
        if (android.os.SystemClock.uptimeMillis() - launchedAt > BESIDE_MS) { couple = null; return; }
        for (String id : two) if (pending(id) || starting.contains(id) || !Boolean.TRUE.equals(knownState(id))) return;
        controlDesktopApp(PAIR, two[1], "", name(two[1]) + " accanto a " + name(two[0]));
    }

    /** Nome, nota e icona di una tessera secondo lo stato di adesso. */
    private void dress(Button tile, String id, String label) {
        boolean pending = pending(id);
        String note = noteOf(id);
        AppPlateDrawable.Icon icon = library.icon(id);
        AppPlateDrawable plate = tile.getCompoundDrawables()[0] instanceof AppPlateDrawable ? (AppPlateDrawable) tile.getCompoundDrawables()[0] : null;
        int state = pending ? AppPlateDrawable.WAITING : Boolean.TRUE.equals(knownState(id)) ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED;
        if (plate != null && plate.shows(library.glyph(id), icon)) plate.become(state);
        else tile.setCompoundDrawables(new AppPlateDrawable(ui, library.glyph(id), icon, state), null, null, null);
        String next = label + "|" + note + "|" + pending + "|" + desktopUnavailable;
        if (next.equals(dressed.put(tile, next))) return;
        // Il numero finale va a capo con la parola prima: «Counter-Strike 2» non lascia un «2» da solo.
        String name = label.replaceAll("-(\\S+) (\\d)$", "-\u200B$1\u00A0$2").replaceAll(" (\\d)$", "\u00A0$1");
        SpannableString styled = new SpannableString(note.isEmpty() ? name : name + "\n" + note);
        if (!note.isEmpty()) {
            styled.setSpan(new RelativeSizeSpan(.82f), name.length() + 1, styled.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            styled.setSpan(new ForegroundColorSpan(pending ? NexusUi.ACCENT : NexusUi.MUTED), name.length() + 1, styled.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        tile.setText(styled);
        // Si ferma solo la tessera toccata: le altre si aprono anche mentre questa parte.
        tile.setEnabled(!pending && !desktopUnavailable);
        float rest = desktopUnavailable && !pending ? .5f : 1f;
        TileGrid.rest(tile, rest);
        // Quella che si sta aprendo resta accesa: è lei che lavora.
        tile.setAlpha(rest);
        ui.glow(tile, pending);
        tile.setContentDescription(label + ", " + (note.isEmpty() ? desktopUnavailable ? "non disponibile" : "chiusa" : note.toLowerCase(Locale.ROOT)) + (tile.isEnabled() ? (state == AppPlateDrawable.OPEN ? ", tocca per portarla davanti" : ", tocca per aprire") : ""));
    }

    /** Con testo o zoom grandi il nome si stringe quanto basta: mai una parola spezzata a metà. */
    private static void keepWordsWhole(Button tile, String label) {
        tile.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int room = right - left - tile.getCompoundPaddingLeft() - tile.getCompoundPaddingRight();
            if (room <= 0 || right - left == oldRight - oldLeft) return;
            float longest = 0f;
            for (String word : label.split("[ -]")) longest = Math.max(longest, tile.getPaint().measureText(word));
            if (longest <= room) return;
            float size = tile.getTextSize() * Math.max(.7f, (room - 1) / longest);
            tile.post(() -> tile.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, size));
        });
    }

    /** La sfida firmata parte quando il dito si appoggia: al rilascio il comando ha già un passaggio in meno. */
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    private void prepareOnTouch(View view) {
        view.setOnTouchListener((target, event) -> {
            if (event.getActionMasked() == android.view.MotionEvent.ACTION_DOWN && target.isEnabled()) session.prefetchProof("presence-plan");
            return false;
        });
    }

    private String statusOf(String id) {
        if (moving.containsKey(id)) return "La sposto…";
        if (tucking.contains(id)) return "La riduco…";
        if (pending(id)) return Boolean.TRUE.equals(pending.get(id)) ? "La porto davanti…" : "Chiusura…";
        if (Boolean.FALSE.equals(knownState(id))) return "Chiusa";
        if (starting.contains(id)) return "In avvio…";
        // Che è aperta lo dice già il titolo del riquadro: qui restano la RAM e, se serve, il primo piano.
        int megabytes = memory.getOrDefault(id, 0);
        String status = tucked.contains(id) ? "Ridotta a icona" + (megabytes > 0 ? ", " + ram(megabytes) : "") : id.equals(foregroundId) ? "In primo piano" + (megabytes > 0 ? ", " + ram(megabytes) : "") : megabytes > 0 ? ram(megabytes) : "Aperta";
        if ("supremo".equals(id) && !Boolean.TRUE.equals(applicationAdminReady.get(id))) status += ", UAC limitato";
        if (SERVER_CONSOLE.equals(id)) status += ", chiuderla non ferma il server";
        return status;
    }

    private void openOrShow(String id, String label, boolean closed) {
        if (pending(id)) return;
        if (closed) uses().edit().putInt(id, uses().getInt(id, 0) + 1).apply();
        if ("nexusnxs".equals(id)) openNexusNxs();
        else if ("claude".equals(id)) openClaude();
        else if (installed(id)) controlDesktopApp("open-application", id, label + " è già in primo piano", label + (closed ? ": avvio riuscito" : " in primo piano sul PC"));
        else controlDesktopApp("open-application", id, label + " è già in primo piano", label + (closed ? " aperta sul PC" : " in primo piano sul PC"));
    }

    private void close(String id, String label) {
        if (pending(id)) return;
        if ("nexusnxs".equals(id)) closeNexusNxs();
        else if ("claude".equals(id)) closeClaude();
        else if (installed(id)) controlDesktopApp("close-application", id, label + ": già chiuso", label + ": chiuso sul PC");
        else controlDesktopApp("close-application", id, label + " è già chiusa", label + " chiusa sul PC");
    }

    /** L'app aperta di quel programma, se si può chiudere senza toccare ciò che tiene in piedi il collegamento; altrimenti vuoto. */
    String closable(HeavyPrograms.Program program) {
        Map<String, String> open = new HashMap<>();
        for (String id : applications().keySet()) if (!KEEP_OPEN.contains(id) && Boolean.TRUE.equals(knownState(id))) open.put(id, name(id));
        return HeavyPrograms.owner(program, open, programs);
    }

    boolean leaving(String id) { return !tucking.contains(id) && Boolean.FALSE.equals(pending.get(id)); }

    void shut(String id) { close(id, name(id)); }

    /** Ridotte a icona secondo il PC, e quelle che ci stanno andando adesso. */
    private final java.util.Set<String> tucked = new java.util.HashSet<>(), tucking = new java.util.HashSet<>();
    /** Il PC di adesso conosce questo comando. */
    private boolean tuckable;

    private boolean tucks(String id) {
        return tuckable && !desktopUnavailable && !"supremo".equals(id) && Boolean.TRUE.equals(knownState(id)) && !starting.contains(id) && !tucked.contains(id) && !pending(id);
    }

    /** L'icona si abbassa subito; se il PC non conferma torna com'era. */
    private void tuck(String id) {
        if (!tucks(id)) return;
        tucking.add(id);
        controlDesktopApp(TUCK, id, "", name(id));
    }

    /** Le finestre scese tutte insieme possono tornare su; quelle che ci stanno andando adesso, nell'uno e nell'altro verso. */
    private boolean swept, sweepable;
    private final java.util.Set<String> lowered = new java.util.HashSet<>(), rising = new java.util.HashSet<>();

    /** Libera la scrivania del PC, o rimette le finestre com'erano: le icone si muovono tutte insieme, subito. */
    private void clearDesk() {
        if (!sweepable || desktopUnavailable || pending(DESK)) return;
        if (swept) rising.addAll(lowered);
        else {
            lowered.clear();
            for (String id : lastOpen) if (tucks(id)) lowered.add(id);
            if (lowered.isEmpty()) return;
            tucking.addAll(lowered);
        }
        controlDesktopApp(swept ? REFILL : CLEAR, "", DESK);
    }

    private void shaken() {
        if (!host.onDashboard() || searching() || !pending.isEmpty() || !sweepable || desktopUnavailable) return;
        desk.performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 30 ? android.view.HapticFeedbackConstants.CONFIRM : android.view.HapticFeedbackConstants.LONG_PRESS);
        clearDesk();
    }

    private void deskDone(String action, boolean good) {
        if (good) {
            swept = CLEAR.equals(action);
            if (swept) { tucked.addAll(lowered); foregroundId = ""; } else { tucked.removeAll(lowered); lowered.clear(); }
        }
        tucking.removeAll(lowered);
        rising.clear();
    }

    private void dressDesk() {
        boolean back = pending(DESK) != swept, some = swept || pending(DESK);
        for (String id : lastOpen) some |= tucks(id);
        desk.setVisibility(sweepable && some ? View.VISIBLE : View.GONE);
        desk.setEnabled(!pending(DESK));
        // Da solo occupa la riga; accanto a «Chiudi» è un tasto quadrato.
        LinearLayout.LayoutParams place = (LinearLayout.LayoutParams) desk.getLayoutParams();
        boolean beside = closeAll.shown();
        if (beside != (place.weight == 0f)) {
            place.width = beside ? ui.dp(60) : 0;
            place.weight = beside ? 0f : 1f;
            place.leftMargin = beside ? ui.dp(8) : 0;
            desk.setLayoutParams(place);
        }
        String glyph = back ? "desk-back" : "desk-clear";
        if (glyph.equals(deskGlyph)) return;
        deskGlyph = glyph;
        ui.dressSymbol(desk, glyph, back ? NexusUi.ACCENT : NexusUi.TEXT, false);
        desk.setContentDescription(back ? "Riporta su le finestre del PC" : "Riduci a icona tutte le finestre del PC");
    }

    /** Monitor accesi sul PC, quello su cui si lavora e quello di ogni app aperta. */
    private int monitors, watched = -1;
    private final Map<String, Integer> places = new HashMap<>();
    /** App in viaggio verso il monitor accanto: da quale è partita. */
    private final Map<String, Integer> moving = new HashMap<>();

    private int placeOf(String id) {
        Integer from = moving.get(id);
        return from == null ? places.getOrDefault(id, -1) : nextTo(from);
    }

    private int nextTo(int place) { return monitors > 1 ? (place + 1) % monitors : place; }

    /** La luce passa subito sul monitor di arrivo; se il PC non conferma torna dov'era. */
    private void move(String id) {
        int from = placeOf(id);
        if (monitors < 2 || from < 0 || pending(id)) return;
        moving.put(id, from);
        AppRow row = openViews.get(id);
        if (row != null) row.hop(nextTo(from) > from);
        String label = name(id);
        controlDesktopApp(MOVE, id, "", label + " sull'altro monitor");
    }

    private Boolean knownState(String id) {
        if (installed(id)) return Boolean.TRUE.equals(applicationStates.get(id));
        return "nexusnxs".equals(id) ? nexusAppOpen : "claude".equals(id) ? claudeAppOpen : applicationStates.get(id);
    }

    private Boolean knownAvailability(String id) {
        return "nexusnxs".equals(id) || "claude".equals(id) ? Boolean.TRUE : applicationAvailability.get(id);
    }

    // #endregion

    // #region Comandi rapidi della Panoramica

    /** Apre la chat NexusNXS sul PC; il comando resta firmato con la chiave hardware come dalla sezione App. */
    void quickOpenChat() { host.confirmThen(this::openNexusNxs); }

    /** Apre (o riporta in primo piano) il Terminale autorizzato sul PC. */
    void quickOpenTerminal() {
        host.confirmThen(() -> controlDesktopApp("open-application", "terminal", "Terminale è già aperto", "Terminale aperto sul PC"));
    }

    /** Chiude l'app autorizzata in primo piano sul PC, ad esempio quella che blocca GPU o RAM. */
    void quickCloseForeground() { host.confirmThen(this::closeForegroundApplication); }

    // #endregion

    // #region Comandi

    private void openNexusNxs() {
        controlDesktopApp("open-full-app", "NexusNXS è già aperto", "NexusNXS aperto sul PC");
    }

    private void closeNexusNxs() {
        controlDesktopApp("close-full-app", "NexusNXS è già chiuso", "NexusNXS chiuso sul PC");
    }

    private void openClaude() {
        controlDesktopApp("open-claude", "Claude è già aperto", "Claude aperto sul PC");
    }

    private void closeClaude() {
        controlDesktopApp("close-claude", "Claude è già chiuso", "Claude chiuso sul PC");
    }

    private void closeForegroundApplication() {
        if (foregroundCommandLookupInFlight) {
            toast("Comando già in corso");
            return;
        }
        foregroundCommandLookupInFlight = true;
        session.request("GET", "/api/presence/status", null, true, result -> {
            foregroundCommandLookupInFlight = false;
            String applicationId = result.optString("foregroundApplicationId");
            String label = foregroundApplicationLabel(result, applicationId);
            if (applicationId.isEmpty() || label.isEmpty()) {
                toast("Il programma in primo piano non si può chiudere da qui.");
                return;
            }
            controlDesktopApp("close-application", applicationId, label + " è già chiusa", label + " chiusa sul PC");
        }, true, () -> {
            foregroundCommandLookupInFlight = false;
            toast("Non riesco a leggere il programma in primo piano. Riprova.");
        });
    }

    /** Solo un'app del catalogo, disponibile e aperta, può essere chiusa in primo piano. */
    private String foregroundApplicationLabel(JSONObject status, String applicationId) {
        if (applicationId == null || applicationId.isEmpty()) return "";
        JSONArray applications = status.optJSONArray("applications");
        if (applications == null) return "";
        for (int index = 0; index < applications.length(); index++) {
            JSONObject application = applications.optJSONObject(index);
            if (application != null && applicationId.equals(application.optString("id"))
                && application.optBoolean("available") && "open".equals(application.optString("state"))) {
                return application.optString("label", applicationId);
            }
        }
        return "";
    }

    private void controlDesktopApp(String action, String unchanged, String completed) {
        controlDesktopApp(action, "", unchanged, completed);
    }

    private void controlDesktopApp(String action, String applicationId, String unchanged, String completed) {
        String id = applicationId.isEmpty() ? applicationIdForAction(action) : applicationId;
        if (pending(id)) {
            toast("Comando già in corso");
            return;
        }
        pending.put(id, action.startsWith("open-") || PAIR.equals(action));
        applyDesktopControlState();
        waiting.add(() -> runDesktopCommand(action, applicationId, unchanged, completed));
        runWaiting();
    }

    /** Il PC accetta 12 comandi al minuto da un telefono: oltre, i successivi aspettano invece di essere rifiutati. */
    private static final int PER_MINUTE = 11;
    private final java.util.ArrayDeque<Long> started = new java.util.ArrayDeque<>();
    private final Runnable resumeWaiting = this::runWaiting;

    private void runWaiting() {
        main.removeCallbacks(resumeWaiting);
        long now = android.os.SystemClock.elapsedRealtime();
        while (!started.isEmpty() && now - started.peek() > 61_000L) started.poll();
        while (running < PARALLEL && !waiting.isEmpty()) {
            if (started.size() >= PER_MINUTE) { main.postDelayed(resumeWaiting, 61_100L - (now - started.peek())); return; }
            started.add(now);
            running++;
            waiting.poll().run();
        }
    }

    private void runDesktopCommand(String action, String applicationId, String unchanged, String completed) {
        Runnable recover = () -> verifyDesktopCommandOutcome(action, applicationId, completed);
        String[] two = PAIR.equals(action) ? couple : null;
        if (two != null) couple = null;
        JSONObject command = applicationId.isEmpty() ? json("action", action) : two != null ? json("action", action, "applicationId", applicationId, "besideId", two[0]) : json("action", action, "applicationId", applicationId);
        session.requestCommandWithProof("presence-plan", "/api/presence/plan", command, plan -> {
            if (!plan.optBoolean("changed", true)) {
                finishDesktopCommand(action, applicationId, unchanged, "");
                return;
            }
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null || proposal.optString("id").isEmpty()) {
                finishDesktopCommand(action, applicationId, "", "");
                return;
            }
            session.requestCommandWithProof("presence-execute", "/api/presence/execute",
                json("ticketId", proposal.optString("id"), "approved", true), result -> {
                    finishDesktopCommand(action, applicationId, completed, "");
                    refreshDesktopControlStatus(true);
                }, recover);
        }, recover);
    }

    /** Risposta persa: si verifica lo stato reale prima di dichiarare l'esito. */
    private void verifyDesktopCommandOutcome(String action, String applicationId, String completed) {
        verifyDesktopCommandOutcome(action, applicationId, completed, VERIFY_ATTEMPTS);
    }

    /** Il PC rilegge le finestre a intervalli: prima di dire «non confermato» si guarda più di una volta. */
    private void verifyDesktopCommandOutcome(String action, String applicationId, String completed, int attempts) {
        if (!host.onDashboard()) { finishDesktopCommand(action, applicationId, "", ""); return; }
        main.postDelayed(() -> session.request("GET", "/api/presence/status", null, true, result -> {
            boolean confirmed = desktopCommandMatches(result, action, applicationId);
            if (!confirmed && attempts > 1) {
                verifyDesktopCommandOutcome(action, applicationId, completed, attempts - 1);
                return;
            }
            applyPresenceStatus(result);
            if (confirmed) {
                finishDesktopCommand(action, applicationId, completed, "");
                return;
            }
            // Il nome sta sempre davanti e la frase non dipende dal suo genere («Chrome», «Impostazioni»).
            String name = commandLabel(action, applicationId);
            finishDesktopCommand(action, applicationId, "", CLEAR.equals(action) ? "Le finestre del PC non si sono ridotte." : REFILL.equals(action) ? "Le finestre del PC non sono tornate su." : TUCK.equals(action) ? name + ": la finestra non si è ridotta a icona." : MOVE.equals(action) ? name + ": la finestra non si è spostata sul PC." : PAIR.equals(action) ? name + ": le due finestre non si sono affiancate." : action.startsWith("open-") ? name + ": la finestra non è ancora comparsa sul PC. Attendi qualche secondo."
                : name + ": la finestra è ancora sul PC, forse chiede di salvare.");
            if (action.startsWith("open-")) refreshDesktopControlStatus(true);
        }, true, () -> finishDesktopCommand(action, applicationId, "",
            commandLabel(action, applicationId) + ": il PC non ha risposto. Controlla se il comando è riuscito.")), 650);
    }

    private String commandLabel(String action, String applicationId) {
        if (action.endsWith("full-app")) return "NexusNXS";
        if (action.endsWith("claude")) return "Claude";
        if (action.endsWith("-all")) return "Le finestre";
        if (TUCK.equals(action) || MOVE.equals(action) || PAIR.equals(action)) return name(applicationId);
        String label = (installed(applicationId) ? installedLabels : labels).get(applicationId);
        return label == null || label.isEmpty() ? "Programma" : label;
    }

    private boolean desktopCommandMatches(JSONObject result, String action, String applicationId) {
        // Dove stanno le finestre il PC non lo racconta: senza la sua conferma non si dà per fatto.
        if (!result.optBoolean("available", false) || PAIR.equals(action)) return false;
        if (MOVE.equals(action)) {
            JSONObject seen = result.optJSONObject("places");
            return seen != null && moving.containsKey(applicationId) && seen.optInt(applicationId, -1) == placeOf(applicationId);
        }
        if (TUCK.equals(action)) return tuckedIn(result).contains(applicationId);
        if (DESK.equals(applicationIdForAction(action))) return result.optBoolean("swept") == CLEAR.equals(action);
        boolean expectedOpen = action.startsWith("open-");
        if (action.endsWith("full-app")) return expectedOpen == "open".equals(result.optString("fullApp"));
        if (action.endsWith("claude")) return expectedOpen == "open".equals(result.optString("claude"));
        JSONArray applications = result.optJSONArray("applications");
        if (applications == null) return false;
        for (int index = 0; index < applications.length(); index++) {
            JSONObject application = applications.optJSONObject(index);
            if (application != null && applicationId.equals(application.optString("id"))) {
                return expectedOpen == "open".equals(application.optString("state"));
            }
        }
        return false;
    }

    private static java.util.Set<String> tuckedIn(JSONObject status) {
        java.util.Set<String> ids = new java.util.HashSet<>();
        JSONArray seen = status.optJSONArray("minimized");
        for (int index = 0; seen != null && index < seen.length(); index++) ids.add(seen.optString(index));
        return ids;
    }

    private String applicationIdForAction(String action) {
        if (action.endsWith("full-app")) return "nexusnxs";
        if (action.endsWith("claude")) return "claude";
        return action.endsWith("-all") ? DESK : "";
    }

    /** Un comando è finito: parte il prossimo in coda; quando non ne restano, l'esito di tutti in una frase sola. */
    private void finishDesktopCommand(String action, String applicationId, String done, String trouble) {
        String id = applicationId.isEmpty() ? applicationIdForAction(action) : applicationId;
        boolean opening = Boolean.TRUE.equals(pending.remove(id));
        lastCommandAt = android.os.SystemClock.uptimeMillis();
        // Uno spostamento lo racconta già la luce sul monitor: nessuna frase, a meno che non sia riuscito.
        boolean whole = DESK.equals(id), low = !whole && tucking.remove(id), moved = whole || low || moving.containsKey(id);
        if (whole) deskDone(action, !done.isEmpty());
        else if (low && !done.isEmpty()) { tucked.add(id); if (id.equals(foregroundId)) foregroundId = ""; }
        else if (moved && !done.isEmpty()) places.put(id, placeOf(id));
        else if (!done.isEmpty()) tucked.remove(id);
        moving.remove(id);
        if (!moved && !done.isEmpty()) {
            // Le righe e i loro stati cambiano adesso, tutti insieme: la lettura dal PC conferma dopo.
            if (opening) opened.put(id, lastCommandAt); else opened.remove(id);
            setKnown(id, opening);
            if (opening) foregroundId = id;
        }
        running = Math.max(0, running - 1);
        if (!moved && !done.isEmpty()) {
            lastDone = done;
            if (opening) openedCount++; else closedCount++;
        }
        if (!trouble.isEmpty()) troubles.add(trouble);
        runWaiting();
        applyDesktopControlState();
        joinCouple();
        if (!pending.isEmpty()) return;
        String summary = openedCount + closedCount == 1 ? lastDone : summary();
        if (!troubles.isEmpty()) summary = troubles.size() == 1 ? troubles.get(0) : troubles.size() + " app non confermate dal PC: controlla l'elenco tra qualche secondo.";
        openedCount = closedCount = 0;
        troubles.clear();
        if (!summary.isEmpty()) toast(summary);
    }

    private String summary() {
        String opened = openedCount == 0 ? "" : openedCount == 1 ? "1 app aperta" : openedCount + " app aperte";
        String closed = closedCount == 0 ? "" : closedCount == 1 ? "1 app chiusa" : closedCount + " app chiuse";
        return opened.isEmpty() && closed.isEmpty() ? "" : opened + (opened.isEmpty() || closed.isEmpty() ? "" : ", ") + closed + " sul PC";
    }

    // #endregion

    // #region Stato dal PC

    void refreshDesktopControlStatus(boolean force) {
        long now = System.currentTimeMillis();
        if (presenceStatusInFlight || !session.signedIn() || !host.onDashboard()) return;
        if (!force && now - lastPresenceStatusAt < PRESENCE_REFRESH_MS) return;
        presenceStatusInFlight = true;
        long asked = android.os.SystemClock.uptimeMillis();
        session.request("GET", "/api/presence/status", null, true, result -> {
            presenceStatusInFlight = false;
            lastPresenceStatusAt = System.currentTimeMillis();
            if (!host.onDashboard()) return;
            if (asked < lastCommandAt) { refreshDesktopControlStatus(true); return; }
            applyPresenceStatus(result);
        }, true, () -> presenceStatusInFlight = false);
    }

    private void applyPresenceStatus(JSONObject result) {
        applicationStates.clear();
        applicationAvailability.clear();
        applicationAdminReady.clear();
        memory.clear();
        programs.clear();
        labels.clear();
        installedLabels.clear();
        background.clear();
        starting.clear();
        places.clear();
        tucked.clear();
        tucked.addAll(tuckedIn(result));
        tuckable = result.optJSONArray("allowedActions") != null && result.optJSONArray("allowedActions").toString().contains("\"" + TUCK + "\"");
        sweepable = result.optJSONArray("allowedActions") != null && result.optJSONArray("allowedActions").toString().contains("\"" + CLEAR + "\"");
        swept = result.optBoolean("swept");
        monitors = result.optInt("monitors");
        watched = result.optInt("activeMonitor", -1);
        JSONObject seen = result.optJSONObject("places");
        if (seen != null) for (java.util.Iterator<String> ids = seen.keys(); ids.hasNext();) { String id = ids.next(); places.put(id, seen.optInt(id, -1)); }
        desktopUnavailable = !result.optBoolean("available", false);
        signedOut = desktopUnavailable && !result.optBoolean("signedIn", true);
        foregroundId = desktopUnavailable ? "" : result.optString("foregroundApplicationId");
        if (!result.optBoolean("available", false)) {
            nexusAppOpen = null;
            claudeAppOpen = null;
        } else {
            nexusAppOpen = stateValue(result.optString("fullApp"));
            claudeAppOpen = stateValue(result.optString("claude"));
            if (result.optInt("claudeMemoryMb") > 0) memory.put("claude", result.optInt("claudeMemoryMb"));
            JSONArray applications = result.optJSONArray("applications");
            if (applications != null) for (int index = 0; index < applications.length(); index++) {
                JSONObject application = applications.optJSONObject(index);
                if (application == null) continue;
                String id = application.optString("id");
                if (id.isEmpty()) continue;
                applicationStates.put(id, "open".equals(application.optString("state")));
                applicationAvailability.put(id, application.optBoolean("available"));
                (installed(id) ? installedLabels : labels).put(id, application.optString("label", id));
                if (application.optBoolean("background")) background.add(id);
                if (application.optBoolean("starting")) starting.add(id);
                if (application.optInt("memoryMb") > 0) memory.put(id, application.optInt("memoryMb"));
                programs.put(id, HeavyPrograms.keys(application));
                if ("supremo".equals(id)) applicationAdminReady.put(id, application.optBoolean("adminReady"));
            }
        }
        if (!desktopUnavailable) keepArrivals();
        library.sync(result.optString("libraryRevision"), this::onLibrary);
        applyDesktopControlState();
        joinCouple();
    }

    /** L'app aperta da qui la cui finestra il PC non vede ancora resta tra le aperte, «In avvio…». */
    private void keepArrivals() {
        long now = android.os.SystemClock.uptimeMillis();
        opened.entrySet().removeIf(entry -> now - entry.getValue() > APPEARS_MS || Boolean.TRUE.equals(knownState(entry.getKey())));
        for (String id : opened.keySet()) { setKnown(id, true); starting.add(id); }
    }

    private void setKnown(String id, boolean open) {
        if ("nexusnxs".equals(id)) nexusAppOpen = open;
        else if ("claude".equals(id)) claudeAppOpen = open;
        else applicationStates.put(id, open);
    }

    private Boolean stateValue(String value) {
        if ("open".equals(value)) return Boolean.TRUE;
        if ("closed".equals(value)) return Boolean.FALSE;
        return null;
    }

    void applyDesktopControlState() {
        layoutApplications();
    }

    // #endregion
}
