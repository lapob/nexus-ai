package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.ShareBarView;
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
        /** Activity in primo piano con la dashboard come schermata corrente. */
        boolean onDashboard();
        void setState(String value);
        /** Conteggio delle app aperte cambiato: aggiornare il riepilogo del nucleo. */
        void onApplicationsChanged();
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
    private final SafeActionHistory history;
    private final Host host;
    private final Handler main;
    private final AppLibrary library;
    private final Map<String, String> installedLabels = new HashMap<>();
    private final java.util.Set<String> background = new java.util.HashSet<>(), starting = new java.util.HashSet<>();
    private LinearLayout rendered, collection;
    private AppSearch search;
    private String collectionSignature = "";
    private boolean expanded;
    /** App appena aperta da qui: la sua icona si posa quando entra nell'elenco. */
    private final java.util.Set<String> landing = new java.util.HashSet<>();
    private LinearLayout openCard;
    private LinearLayout closedGrid;
    private TextView closedHeading;
    private TextView openHeading;
    private long totalMemoryMb;
    private List<String> byHabit = new ArrayList<>();
    private String layoutSignature = "";
    private final Map<String, String> labels = new LinkedHashMap<>();
    private final Map<String, Integer> memory = new HashMap<>();
    private String foregroundId = "";
    private boolean desktopUnavailable;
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
    /** Finché si tocca un'app dopo l'altra le tessere non cambiano posto: si aprirebbe quella sbagliata. */
    private static final long STILL_MS = 2_200L;
    private long lastTapAt;
    private final Runnable settle = this::layoutApplications;
    /** Esiti del gruppo di comandi in corso: si dicono insieme, una volta sola. */
    private int openedCount, closedCount;
    private String lastDone = "";
    private final List<String> troubles = new ArrayList<>();
    private boolean foregroundCommandLookupInFlight;
    private boolean presenceStatusInFlight;
    private long lastPresenceStatusAt;

    DesktopApps(NexusUi ui, ConsoleSession session, SafeActionHistory history, Handler main, Host host) {
        this.main = main;
        this.ui = ui;
        this.session = session;
        this.history = history;
        this.host = host;
        library = new AppLibrary(session, main, ui.context().getCacheDir());
    }

    private void toast(String message) {
        Notice.show(ui.context(), message);
    }

    // #region Sezione App

    /** Le app aperte in alto, con «Mostra» e «Chiudi»; sotto, quelle da aprire con un tocco. */
    void renderApplicationsPanel(LinearLayout panel, JSONObject snapshot) {
        JSONObject ram = snapshot.optJSONObject("memory");
        totalMemoryMb = ram == null ? 0 : ram.optLong("totalBytes") / (1024 * 1024);
        // L'ordine per abitudine si decide entrando: le tessere non si scambiano di posto sotto il dito.
        if (!panel.isShown() || byHabit.isEmpty()) {
            SharedPreferences uses = uses();
            byHabit = new ArrayList<>(uses.getAll().keySet());
            byHabit.sort((a, b) -> Integer.compare(uses.getInt(b, 0), uses.getInt(a, 0)));
        }
        if (rendered == panel && panel.getChildCount() > 0) {
            // Pagina già pronta: si aggiorna sul posto, così la ricerca e la tastiera non si chiudono da sole.
            layoutApplications();
            return;
        }
        rendered = panel;
        panel.removeAllViews();
        // La ricerca sta in cima e non si sposta mai: finché è accesa, il suo elenco prende il posto di tutto il resto.
        search = new AppSearch(ui, searchHost);
        LinearLayout browse = new LinearLayout(ui.context());
        browse.setOrientation(LinearLayout.VERTICAL);
        search.addTo(panel, browse);
        openCard = ui.group(browse, "Aperte sul PC");
        openHeading = browse.findViewWithTag("group:Aperte sul PC");
        openCard.setTag("apps:open");
        closedHeading = heading("Da aprire");
        browse.addView(closedHeading);
        closedGrid = new LinearLayout(ui.context());
        closedGrid.setOrientation(LinearLayout.VERTICAL);
        browse.addView(closedGrid, new LinearLayout.LayoutParams(-1, -2));
        collection = new LinearLayout(ui.context());
        collection.setOrientation(LinearLayout.VERTICAL);
        browse.addView(collection, new LinearLayout.LayoutParams(-1, -2));
        layoutSignature = "";
        collectionSignature = "";
        layoutApplications();
        library.restore(this::onLibrary);
    }

    private void onLibrary() {
        layoutSignature = "";
        layoutApplications();
    }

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
        @Override public View resultRow(String id, String label, CharSequence shown, boolean best) {
            if (!Boolean.TRUE.equals(knownState(id))) return closedRow(id, label, shown, best);
            // Aperte e chiuse stanno nello stesso elenco: stesso margine, stessa altezza.
            View row = openRow(id, label, shown);
            row.setPadding(ui.dp(9), ui.dp(8), ui.dp(3), ui.dp(8));
            row.findViewWithTag("app-share:" + id).setVisibility(View.GONE);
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
     * Ridisegna solo quando un'app cambia posto o stato; RAM e altri dettagli si aggiornano sulla riga esistente,
     * così scorrimento, focus e TalkBack non ripartono a ogni lettura.
     */
    private List<String> lastOpen = new ArrayList<>(), lastClosed = new ArrayList<>();
    private boolean sweeping;

    private void layoutApplications() {
        if (openCard == null) return;
        List<String> open = new ArrayList<>(), closed = new ArrayList<>();
        Map<String, String> applications = applications();
        for (String id : applications.keySet()) {
            if (Boolean.TRUE.equals(knownState(id))) open.add(id);
            // Della raccolta sale qui solo ciò che si apre spesso da Control.
            else if (installed(id)) { if (habit(id) != Integer.MAX_VALUE) closed.add(id); }
            // Un'app non installata su questo PC non occupa posto.
            else if (!Boolean.FALSE.equals(knownAvailability(id))) closed.add(id);
        }
        if (open.remove(foregroundId)) open.add(0, foregroundId);
        closed.sort((a, b) -> Integer.compare(habit(a), habit(b)));
        long still = lastTapAt + STILL_MS - android.os.SystemClock.uptimeMillis();
        main.removeCallbacks(settle);
        if (still > 0L && !layoutSignature.isEmpty()) {
            open = new ArrayList<>(lastOpen);
            closed = new ArrayList<>(lastClosed);
            main.postDelayed(settle, still);
        }
        summarize(open);
        layoutCollection(open, closed);
        search.setTotal(library.items().isEmpty() ? 0 : library.items().size() + labels.size());
        if (search.active()) search.update();
        String next = library.revision() + open + "|" + closed + "|" + foregroundId + "|" + desktopUnavailable + "|" + (claudeAppOpen == null) + "|" + ui.context().getResources().getConfiguration().screenWidthDp;
        if (next.equals(layoutSignature)) {
            for (String id : open) {
                View status = openCard.findViewWithTag("app-status:" + id);
                if (status instanceof TextView && !statusOf(id).contentEquals(((TextView) status).getText())) ((TextView) status).setText(statusOf(id));
                View share = openCard.findViewWithTag("app-share:" + id);
                if (share instanceof ShareBarView) showShare((ShareBarView) share, id);
            }
            redress(open, applications);
            return;
        }
        // Un'app chiusa esce dall'elenco prima che gli altri salgano a prenderne il posto.
        if (sweeping) return;
        List<View> gone = new ArrayList<>();
        for (String id : lastOpen) if (!open.contains(id) && openCard.findViewWithTag("app-open:" + id) != null) gone.add(openCard.findViewWithTag("app-open:" + id));
        lastOpen = open;
        lastClosed = closed;
        if (!gone.isEmpty() && openCard.isShown() && !ui.motion().lowBudget() && ui.motion().enabled()) {
            sweeping = true;
            local.nexus.console.ui.Sweep.out(ui, gone, () -> { sweeping = false; layoutApplications(); });
            return;
        }
        boolean animate = !layoutSignature.isEmpty() && openCard.isShown() && ui.motion().enabled() && !ui.motion().lowBudget();
        layoutSignature = next;
        if (animate) {
            // Si spostano solo i riquadri. Righe e tessere vengono ricreate: con la dissolvenza su tutto, a ogni comando
            // l'elenco intero spariva e riappariva.
            android.transition.Transition move = new android.transition.ChangeBounds();
            for (View block : new View[] {openCard, closedHeading, closedGrid, collection}) if (block != null) move.addTarget(block);
            move.setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP));
            move.setInterpolator(ui.motion().emphasized());
            android.transition.TransitionManager.beginDelayedTransition((android.view.ViewGroup) openCard.getParent(), move);
        }
        Map<String, int[]> places = animate ? tilePlaces() : new java.util.HashMap<>();
        openCard.removeAllViews();
        for (int index = 0; index < open.size(); index++) {
            if (index > 0) openCard.addView(ui.divider());
            View row = openRow(open.get(index), applications.get(open.get(index)));
            openCard.addView(row);
            if (animate && !shownOpen.contains(open.get(index))) local.nexus.console.ui.Sweep.settle(ui, row);
        }
        shownOpen = open;
        shownPending = new java.util.HashSet<>(pending.keySet());
        if (open.isEmpty()) openCard.addView(InboxSection.row(ui, "apps", NexusUi.MUTED,
            desktopUnavailable ? "PC non accessibile" : claudeAppOpen == null ? "Verifica in corso" : "Nessuna app aperta",
            desktopUnavailable ? "Accedi a Windows sul PC per aprire e chiudere le app da qui." : claudeAppOpen == null ? "Leggo le finestre aperte sul PC." : "Tocca un'app qui sotto per aprirla sul PC.", null, ""));
        List<String> closable = new ArrayList<>(open);
        closable.removeAll(KEEP_OPEN);
        if (closable.size() > 1) openCard.addView(closeAllButton(closable));
        closedHeading.setVisibility(closed.isEmpty() ? View.GONE : View.VISIBLE);
        closedGrid.removeAllViews();
        applicationGrid(closedGrid, closed, applications);
        if (animate) glideTiles(places);
    }

    private List<String> shownOpen = new ArrayList<>();

    private java.util.Set<String> shownPending = new java.util.HashSet<>();
    /** Nota mostrata da ogni tessera: quando cambia si rifà solo quella. */
    private final Map<String, String> shownNotes = new java.util.HashMap<>();

    /**
     * Un comando parte o finisce: cambia soltanto l'app toccata. Ricostruendo tutte le tessere, un secondo tocco dato
     * subito dopo cadeva su una vista già tolta e andava perso.
     */
    private void redress(List<String> open, Map<String, String> applications) {
        for (Map.Entry<String, String> shown : new java.util.HashMap<>(shownNotes).entrySet()) {
            if (shown.getValue().equals(noteOf(shown.getKey()))) continue;
            Button tile = ((View) openCard.getParent()).findViewWithTag("app-tile:" + shown.getKey());
            if (tile == null) shownNotes.remove(shown.getKey());
            else dress(tile, shown.getKey(), applications.getOrDefault(shown.getKey(), shown.getKey()));
        }
        if (pending.keySet().equals(shownPending)) return;
        for (String id : open) {
            View row = openCard.findViewWithTag("app-open:" + id);
            if (row == null || pending(id) == shownPending.contains(id)) continue;
            int index = openCard.indexOfChild(row);
            openCard.removeViewAt(index);
            openCard.addView(openRow(id, applications.get(id)), index);
        }
        View closeAll = openCard.findViewWithTag("app-close-all");
        if (closeAll != null) closeAll.setEnabled(pending.isEmpty());
        shownPending = new java.util.HashSet<>(pending.keySet());
    }

    /** Posto di ogni tessera nella griglia, per farla scivolare da lì al posto nuovo. */
    private Map<String, int[]> tilePlaces() {
        Map<String, int[]> places = new java.util.HashMap<>();
        for (int line = 0; line < closedGrid.getChildCount(); line++) {
            LinearLayout row = (LinearLayout) closedGrid.getChildAt(line);
            for (int index = 0; index < row.getChildCount(); index++) {
                View tile = row.getChildAt(index);
                if (tile.getTag() != null) places.put(String.valueOf(tile.getTag()), new int[] {tile.getLeft(), row.getTop()});
            }
        }
        return places;
    }

    private void glideTiles(Map<String, int[]> before) {
        closedGrid.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                closedGrid.getViewTreeObserver().removeOnPreDrawListener(this);
                for (Map.Entry<String, int[]> now : tilePlaces().entrySet()) {
                    View tile = closedGrid.findViewWithTag(now.getKey());
                    int[] from = before.get(now.getKey());
                    if (tile == null) continue;
                    // Chi cambia riga si accende al posto nuovo quando si è liberato: in diagonale le tessere si incrociavano.
                    if (from == null || from[1] != now.getValue()[1]) {
                        tile.setAlpha(0f);
                        tile.animate().alpha(1f).setStartDelay(ui.motion().duration(NexusMotion.EXIT)).setDuration(ui.motion().duration(NexusMotion.ENTER)).start();
                        continue;
                    }
                    int x = from[0] - now.getValue()[0];
                    if (x == 0) continue;
                    ((LinearLayout) tile.getParent()).setClipChildren(false);
                    tile.setTranslationX(x);
                    tile.animate().translationX(0f).setDuration(ui.motion().duration(NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
                }
                return true;
            }
        });
    }

    /** Raccolta completa: giochi, poi programmi. */
    private void layoutCollection(List<String> open, List<String> closed) {
        Map<String, String> applications = applications();
        Map<String, AppLibrary.Item> items = library.items();
        List<String> games = new ArrayList<>(), programs = new ArrayList<>();
        for (Map.Entry<String, AppLibrary.Item> item : items.entrySet()) {
            if (!open.contains(item.getKey()) && !closed.contains(item.getKey())) (item.getValue().game ? games : programs).add(item.getKey());
        }
        int width = ui.context().getResources().getConfiguration().screenWidthDp;
        String next = library.revision() + games + programs + desktopUnavailable + width;
        if (next.equals(collectionSignature)) return;
        collectionSignature = next;
        collection.removeAllViews();
        if (!games.isEmpty()) {
            collection.addView(heading("Giochi"));
            applicationGrid(collection, games, applications);
        }
        if (programs.isEmpty()) return;
        collection.addView(heading("Programmi"));
        if (programs.size() <= PREVIEW + 2) { applicationGrid(collection, programs, applications); return; }
        applicationGrid(collection, programs.subList(0, PREVIEW), applications);
        // Le altre si preparano alla prima apertura e poi restano: aprire e chiudere non ricostruisce nulla.
        List<String> rest = new ArrayList<>(programs.subList(PREVIEW, programs.size()));
        FoldView fold = new FoldView(ui, expanded);
        if (expanded) applicationGrid(fold.body(), rest, applications);
        collection.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        Button more = ui.action(expanded ? "Mostra meno" : "Mostra tutti i " + programs.size(), "apps", NexusUi.MUTED, false, false);
        more.setTag("apps-more");
        more.setOnClickListener(view -> {
            expanded = !expanded;
            if (fold.body().getChildCount() == 0) applicationGrid(fold.body(), rest, applications);
            more.setText(expanded ? "Mostra meno" : "Mostra tutti i " + programs.size());
            // Il fotogramma dopo: prima si misurano le tessere nuove, poi parte il movimento.
            fold.postOnAnimation(() -> fold.setOpen(expanded));
        });
        LinearLayout.LayoutParams params = ui.wrapBlock();
        params.topMargin = ui.dp(10);
        collection.addView(more, params);
    }

    private boolean installed(String id) { return id.startsWith("pc-"); }

    private SharedPreferences uses() { return ui.context().getSharedPreferences(USES, Context.MODE_PRIVATE); }

    /** Posto in griglia: prima le app che si aprono più spesso da qui, poi l'ordine del catalogo. */
    private int habit(String id) {
        int place = byHabit.indexOf(id);
        return place < 0 ? Integer.MAX_VALUE : place;
    }

    /** Titolo con il totale: quante app e quanta RAM, senza aprire altro. */
    private void summarize(List<String> open) {
        String title = "Aperte sul PC", detail = "";
        int megabytes = 0;
        for (String id : open) megabytes += memory.getOrDefault(id, 0);
        if (!open.isEmpty()) detail = "   " + open.size() + " app" + (megabytes > 0 ? ", " + ram(megabytes).replace(" di RAM", "") : "");
        if (openHeading == null || (title + detail).contentEquals(openHeading.getText())) return;
        openHeading.setText(ui.counted(title, detail.trim()));
    }

    private static String ram(int megabytes) {
        return megabytes >= 1000 ? String.format(Locale.ITALY, "%.1f GB di RAM", megabytes / 1024f) : megabytes + " MB di RAM";
    }

    private void showShare(ShareBarView bar, String id) {
        int megabytes = memory.getOrDefault(id, 0);
        bar.setVisibility(megabytes > 0 && totalMemoryMb > 0 ? View.VISIBLE : View.GONE);
        if (totalMemoryMb > 0) bar.setShare(megabytes / (float) totalMemoryMb);
    }

    /** Due tocchi: il primo chiede conferma sullo stesso pulsante, il secondo chiude una app alla volta. */
    private Button closeAllButton(List<String> ids) {
        String rest = "Chiudi " + ids.size() + " app";
        Button button = ui.action(rest, "close-app", NexusUi.MUTED, false, false);
        button.setTag("app-close-all");
        button.setEnabled(pending.isEmpty());
        button.setContentDescription(rest + " sul PC, lascia aperte NexusNXS, Claude, Supremo e la console");
        Runnable calm = () -> { button.setSelected(false); button.setText(rest); };
        button.setOnClickListener(view -> {
            if (!button.isSelected()) {
                button.setSelected(true);
                button.setText("Tocca ancora per chiuderle");
                button.postDelayed(calm, CONFIRM_MS);
                return;
            }
            button.removeCallbacks(calm);
            calm.run();
            for (String id : ids) close(id, applications().getOrDefault(id, id));
        });
        LinearLayout.LayoutParams params = ui.wrapBlock();
        params.topMargin = ui.dp(10);
        button.setLayoutParams(params);
        return button;
    }

    private void applicationGrid(LinearLayout host, List<String> ids, Map<String, String> applications) {
        boolean singleColumn = ui.context().getResources().getConfiguration().screenWidthDp < 360
            || ui.context().getResources().getConfiguration().fontScale >= 1.25f;
        int width = ui.context().getResources().getConfiguration().screenWidthDp;
        int columns = singleColumn ? 1 : width >= 840 ? 4 : width >= 600 ? 3 : 2;
        for (int index = 0; index < ids.size(); index += columns) {
            LinearLayout row = new LinearLayout(ui.context());
            row.setBaselineAligned(false);
            for (int column = 0; column < columns; column++) {
                LinearLayout.LayoutParams params = column == 0 ? new LinearLayout.LayoutParams(0, -1, 1) : ui.spaced(0, -1, 1, 8);
                // Posto vuoto a fine riga: l'ultima tessera resta larga come le altre.
                row.addView(index + column < ids.size() ? applicationTile(ids.get(index + column), applications.get(ids.get(index + column))) : new View(ui.context()), params);
            }
            host.addView(row, ui.wrapBlock());
        }
    }

    private boolean pending(String id) { return pending.containsKey(id); }

    /** Cosa dire di un'app chiusa, oltre al nome: di solito niente. */
    private String noteOf(String id) {
        return pending(id) ? "Apertura…" : Boolean.TRUE.equals(knownState(id)) ? "Aperta" : desktopUnavailable ? "" : knownState(id) == null ? "Stato in verifica…" : background.contains(id) ? "In background"
            : "supremo".equals(id) && !Boolean.TRUE.equals(applicationAdminReady.get(id)) ? "Configura UAC sul PC" : "";
    }

    /** Risultato della ricerca ancora chiuso: tutta la riga lo apre; il migliore dice che basta il tasto della tastiera. */
    private View closedRow(String id, String label, CharSequence shown, boolean best) {
        boolean pending = pending(id);
        String note = noteOf(id);
        LinearLayout row = new LinearLayout(ui.context());
        row.setTag("app-result:" + id);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(ui.dp(64));
        row.setPadding(ui.dp(9), ui.dp(8), ui.dp(12), ui.dp(8));
        row.setBackground(ui.pressable(ui.rounded(best || pending ? Color.rgb(8, 32, 33) : Color.TRANSPARENT, 16, Color.TRANSPARENT), Color.rgb(13, 38, 40), 16, false));
        android.widget.ImageView icon = new android.widget.ImageView(ui.context());
        icon.setImageDrawable(new AppPlateDrawable(ui, applicationGlyph(id), library.icon(id), pending ? AppPlateDrawable.WAITING : AppPlateDrawable.CLOSED));
        LinearLayout.LayoutParams iconSize = new LinearLayout.LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP));
        iconSize.rightMargin = ui.dp(12);
        row.addView(icon, iconSize);
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        TextView name = ui.bold(ui.text("", 15, NexusUi.TEXT));
        name.setText(shown);
        words.addView(name);
        AppLibrary.Item item = library.items().get(id);
        TextView kind = ui.text(note.isEmpty() ? item != null && item.game ? "Gioco" : "Programma" : note, 12, pending ? NexusUi.ACCENT : NexusUi.MUTED);
        kind.setPadding(0, ui.dp(2), 0, 0);
        words.addView(kind);
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        if (!pending) {
            TextView open = ui.text("Apri", 13, best ? NexusUi.ACCENT : NexusUi.MUTED);
            open.setPadding(ui.dp(10), 0, 0, 0);
            row.addView(open);
        }
        row.setEnabled(!pending && !desktopUnavailable);
        row.setAlpha(desktopUnavailable && !pending ? .5f : 1f);
        row.setClickable(true);
        row.setFocusable(true);
        row.setContentDescription(label + ", " + (note.isEmpty() ? desktopUnavailable ? "PC non accessibile" : "chiusa" : note.toLowerCase(Locale.ROOT)) + (row.isEnabled() ? ", tocca per aprire" : ""));
        for (int index = 0; index < row.getChildCount(); index++) row.getChildAt(index).setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        prepareOnTouch(row);
        row.setOnClickListener(view -> { view.performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK); openOrShow(id, label, true); });
        return row;
    }

    /** App chiusa: tutta la tessera la apre. */
    private Button applicationTile(String id, String label) {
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
        tile.setOnClickListener(view -> openOrShow(id, label, true));
        return tile;
    }

    /** Nome, nota e icona di una tessera secondo lo stato di adesso. */
    private void dress(Button tile, String id, String label) {
        boolean pending = pending(id);
        String note = noteOf(id);
        shownNotes.put(id, note);
        // Il numero finale va a capo con la parola prima: «Counter-Strike 2» non lascia un «2» da solo.
        String name = label.replaceAll("-(\\S+) (\\d)$", "-\u200B$1\u00A0$2").replaceAll(" (\\d)$", "\u00A0$1");
        SpannableString styled = new SpannableString(note.isEmpty() ? name : name + "\n" + note);
        if (!note.isEmpty()) {
            styled.setSpan(new RelativeSizeSpan(.82f), label.length() + 1, styled.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            styled.setSpan(new ForegroundColorSpan(pending ? NexusUi.ACCENT : NexusUi.MUTED), label.length() + 1, styled.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        tile.setText(styled);
        tile.setCompoundDrawables(new AppPlateDrawable(ui, applicationGlyph(id), library.icon(id), pending ? AppPlateDrawable.WAITING : AppPlateDrawable.CLOSED), null, null, null);
        // Si ferma solo la tessera toccata: le altre si aprono anche mentre questa parte.
        tile.setEnabled(!pending && !desktopUnavailable);
        tile.setAlpha(desktopUnavailable && !pending ? .5f : 1f);
        ui.glow(tile, pending);
        tile.setContentDescription(label + ", " + (note.isEmpty() ? desktopUnavailable ? "PC non accessibile" : "chiusa" : note.toLowerCase(Locale.ROOT)) + (tile.isEnabled() ? ", tocca per aprire" : ""));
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

    /** App aperta: nome, RAM e due comandi distinti, così un tocco distratto non chiude nulla. */
    private View openRow(String id, String label) { return openRow(id, label, label); }

    private View openRow(String id, String label, CharSequence shown) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setTag("app-open:" + id);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(ui.dp(64));
        row.setPadding(0, ui.dp(6), 0, ui.dp(6));
        boolean waiting = pending(id);
        android.widget.ImageView icon = new android.widget.ImageView(ui.context());
        AppPlateDrawable plate = new AppPlateDrawable(ui, applicationGlyph(id), library.icon(id), waiting ? AppPlateDrawable.WAITING : AppPlateDrawable.OPEN);
        if (!waiting && landing.remove(id)) plate.land();
        icon.setImageDrawable(plate);
        icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams iconSize = new LinearLayout.LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP));
        iconSize.rightMargin = ui.dp(12);
        row.addView(icon, iconSize);
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        TextView name = ui.bold(ui.text("", 15, NexusUi.TEXT));
        name.setText(shown);
        words.addView(name);
        TextView status = ui.text(statusOf(id), 12, id.equals(foregroundId) ? NexusUi.ACCENT : NexusUi.MUTED);
        status.setTag("app-status:" + id);
        status.setPadding(0, ui.dp(2), ui.dp(6), 0);
        words.addView(status);
        ShareBarView share = new ShareBarView(ui.context(), ui.motion());
        share.setTag("app-share:" + id);
        showShare(share, id);
        LinearLayout.LayoutParams shareParams = new LinearLayout.LayoutParams(-1, -2);
        shareParams.setMargins(0, ui.dp(7), ui.dp(10), 0);
        words.addView(share, shareParams);
        if (android.os.Build.VERSION.SDK_INT >= 28) words.setScreenReaderFocusable(true);
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        if (!id.equals(foregroundId)) row.addView(iconButton("front", "Porta " + label + " in primo piano sul PC", "app-show:" + id, () -> openOrShow(id, label, false)), iconParams());
        row.addView(iconButton("close-app", "Chiudi " + label + " sul PC", "app-close:" + id, () -> close(id, label)), iconParams());
        return row;
    }

    private LinearLayout.LayoutParams iconParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48));
        params.leftMargin = ui.dp(6);
        return params;
    }

    private View iconButton(String glyph, String description, String tag, Runnable action) {
        android.widget.ImageView button = new android.widget.ImageView(ui.context());
        button.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, Color.rgb(176, 214, 214), ui.dp(20)));
        button.setScaleType(android.widget.ImageView.ScaleType.CENTER);
        button.setBackground(ui.pressable(ui.withEdgeLight(ui.rounded(Color.rgb(7, 24, 25), 16, Color.argb(26, 132, 190, 192)), 16, false), Color.rgb(13, 38, 40), 16, false));
        button.setTag(tag);
        button.setContentDescription(description);
        button.setTooltipText(description);
        button.setClickable(true);
        button.setFocusable(true);
        button.setEnabled(!pending(tag.substring(tag.indexOf(':') + 1)));
        prepareOnTouch(button);
        button.setOnClickListener(view -> { view.performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK); action.run(); });
        return button;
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
        if (pending(id)) return Boolean.TRUE.equals(pending.get(id)) ? "La porto davanti…" : "Chiusura…";
        if (Boolean.FALSE.equals(knownState(id))) return "Chiusa";
        if (starting.contains(id)) return "In avvio…";
        // Che è aperta lo dice già il titolo del riquadro: qui restano la RAM e, se serve, il primo piano.
        int megabytes = memory.getOrDefault(id, 0);
        String status = id.equals(foregroundId) ? "In primo piano" + (megabytes > 0 ? ", " + ram(megabytes) : "") : megabytes > 0 ? ram(megabytes) : "Aperta";
        if ("supremo".equals(id) && !Boolean.TRUE.equals(applicationAdminReady.get(id))) status += ", UAC limitato";
        if (SERVER_CONSOLE.equals(id)) status += ", chiuderla non ferma il server";
        return status;
    }

    private void openOrShow(String id, String label, boolean closed) {
        if (pending(id)) return;
        lastTapAt = android.os.SystemClock.uptimeMillis();
        if (closed) uses().edit().putInt(id, uses().getInt(id, 0) + 1).apply();
        if ("nexusnxs".equals(id)) openNexusNxs();
        else if ("claude".equals(id)) openClaude();
        else if (installed(id)) controlDesktopApp("open-application", id, (closed ? "Avvio " : "Porto davanti ") + label + "…", label + " è già in primo piano", label + (closed ? ": avvio riuscito" : " in primo piano sul PC"));
        else controlDesktopApp("open-application", id, (closed ? "Apro " : "Porto davanti ") + label + "…", label + " è già in primo piano", label + (closed ? " aperta sul PC" : " in primo piano sul PC"));
    }

    private void close(String id, String label) {
        if (pending(id)) return;
        if ("nexusnxs".equals(id)) closeNexusNxs();
        else if ("claude".equals(id)) closeClaude();
        else if (installed(id)) controlDesktopApp("close-application", id, "Chiudo " + label + "…", label + ": già chiuso", label + ": chiuso sul PC");
        else controlDesktopApp("close-application", id, "Chiudo " + label + "…", label + " è già chiusa", label + " chiusa sul PC");
    }

    private Boolean knownState(String id) {
        if (installed(id)) return Boolean.TRUE.equals(applicationStates.get(id));
        return "nexusnxs".equals(id) ? nexusAppOpen : "claude".equals(id) ? claudeAppOpen : applicationStates.get(id);
    }

    private Boolean knownAvailability(String id) {
        return "nexusnxs".equals(id) || "claude".equals(id) ? Boolean.TRUE : applicationAvailability.get(id);
    }

    private String applicationGlyph(String id) {
        switch (id) {
            case "nexusnxs": return "nexus";
            case "notepad": return "note";
            case "vscode": return "code";
            case "amd-software": return "gpu";
            case "claude": case "brave": case "chrome": case "vlc": case "obs": case "terminal": case "supremo": return id;
            case SERVER_CONSOLE: return "system";
            default:
                AppLibrary.Item item = library.items().get(id);
                return item != null && item.game ? "game" : "apps";
        }
    }

    // #endregion

    // #region Comandi rapidi della Panoramica

    /** Apre la chat NexusNXS sul PC; il comando resta firmato con la chiave hardware come dalla sezione App. */
    void quickOpenChat() { host.confirmThen(this::openNexusNxs); }

    /** Apre (o riporta in primo piano) il Terminale autorizzato sul PC. */
    void quickOpenTerminal() {
        host.confirmThen(() -> controlDesktopApp("open-application", "terminal", "Apro Terminale…", "Terminale è già aperto", "Terminale aperto sul PC"));
    }

    /** Chiude l'app autorizzata in primo piano sul PC, ad esempio quella che blocca GPU o RAM. */
    void quickCloseForeground() { host.confirmThen(this::closeForegroundApplication); }

    // #endregion

    // #region Comandi

    private void openNexusNxs() {
        controlDesktopApp("open-full-app", "Apro NexusNXS…", "NexusNXS è già aperto", "NexusNXS aperto sul PC");
    }

    private void closeNexusNxs() {
        controlDesktopApp("close-full-app", "Chiudo NexusNXS…", "NexusNXS è già chiuso", "NexusNXS chiuso sul PC");
    }

    private void openClaude() {
        controlDesktopApp("open-claude", "Apro Claude sul PC…", "Claude è già aperto", "Claude aperto sul PC");
    }

    private void closeClaude() {
        controlDesktopApp("close-claude", "Chiudo Claude sul PC…", "Claude è già chiuso", "Claude chiuso sul PC");
    }

    private void closeForegroundApplication() {
        if (foregroundCommandLookupInFlight) {
            toast("Comando già in corso");
            return;
        }
        foregroundCommandLookupInFlight = true;
        host.setState("Rilevo l’app in primo piano…");
        session.request("GET", "/api/presence/status", null, true, result -> {
            foregroundCommandLookupInFlight = false;
            String applicationId = result.optString("foregroundApplicationId");
            String label = foregroundApplicationLabel(result, applicationId);
            if (applicationId.isEmpty() || label.isEmpty()) {
                host.setState("Online");
                toast("Il programma in primo piano non si può chiudere da qui.");
                return;
            }
            controlDesktopApp("close-application", applicationId,
                "Chiudo " + label + "…", label + " è già chiusa", label + " chiusa sul PC");
        }, true, () -> {
            foregroundCommandLookupInFlight = false;
            host.setState("Online");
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

    private void controlDesktopApp(String action, String progress, String unchanged, String completed) {
        controlDesktopApp(action, "", progress, unchanged, completed);
    }

    private void controlDesktopApp(String action, String applicationId, String progress, String unchanged, String completed) {
        String id = applicationId.isEmpty() ? applicationIdForAction(action) : applicationId;
        if (pending(id)) {
            toast("Comando già in corso");
            return;
        }
        pending.put(id, action.startsWith("open-"));
        applyDesktopControlState();
        waiting.add(() -> runDesktopCommand(action, applicationId, progress, unchanged, completed));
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

    private void runDesktopCommand(String action, String applicationId, String progress, String unchanged, String completed) {
        host.setState(progress);
        Runnable recover = () -> verifyDesktopCommandOutcome(action, applicationId, completed);
        JSONObject command = applicationId.isEmpty() ? json("action", action) : json("action", action, "applicationId", applicationId);
        session.requestCommandWithProof("presence-plan", "/api/presence/plan", command, plan -> {
            if (!plan.optBoolean("changed", true)) {
                if (!applicationId.isEmpty()) applicationStates.put(applicationId, "open-application".equals(action));
                history.record(unchanged);
                finishDesktopCommand(action, applicationId, unchanged, "");
                updateDesktopControlState(action);
                return;
            }
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null || proposal.optString("id").isEmpty()) {
                finishDesktopCommand(action, applicationId, "", "");
                return;
            }
            session.requestCommandWithProof("presence-execute", "/api/presence/execute",
                json("ticketId", proposal.optString("id"), "approved", true), result -> {
                    if (!applicationId.isEmpty()) applicationStates.put(applicationId, "open-application".equals(action));
                    history.record(completed);
                    finishDesktopCommand(action, applicationId, completed, "");
                    updateDesktopControlState(action);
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
        host.setState("Verifico il comando…");
        main.postDelayed(() -> session.request("GET", "/api/presence/status", null, true, result -> {
            boolean confirmed = desktopCommandMatches(result, action, applicationId);
            if (!confirmed && attempts > 1) {
                verifyDesktopCommandOutcome(action, applicationId, completed, attempts - 1);
                return;
            }
            applyPresenceStatus(result);
            if (confirmed) {
                history.record(completed);
                finishDesktopCommand(action, applicationId, completed, "");
                return;
            }
            // Il nome sta sempre davanti e la frase non dipende dal suo genere («Chrome», «Impostazioni»).
            String name = commandLabel(action, applicationId);
            finishDesktopCommand(action, applicationId, "", action.startsWith("open-") ? name + ": la finestra non è ancora comparsa sul PC. Attendi qualche secondo."
                : name + ": la finestra è ancora sul PC, forse chiede di salvare.");
            if (action.startsWith("open-")) refreshDesktopControlStatus(true);
        }, true, () -> finishDesktopCommand(action, applicationId, "",
            commandLabel(action, applicationId) + ": il PC non ha risposto. Controlla se il comando è riuscito.")), 650);
    }

    private String commandLabel(String action, String applicationId) {
        if (action.endsWith("full-app")) return "NexusNXS";
        if (action.endsWith("claude")) return "Claude";
        String label = (installed(applicationId) ? installedLabels : labels).get(applicationId);
        return label == null || label.isEmpty() ? "Programma" : label;
    }

    private boolean desktopCommandMatches(JSONObject result, String action, String applicationId) {
        if (!result.optBoolean("available", false)) return false;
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

    private String applicationIdForAction(String action) {
        if (action.endsWith("full-app")) return "nexusnxs";
        if (action.endsWith("claude")) return "claude";
        return "";
    }

    /** Un comando è finito: parte il prossimo in coda; quando non ne restano, l'esito di tutti in una frase sola. */
    private void finishDesktopCommand(String action, String applicationId, String done, String trouble) {
        String id = applicationId.isEmpty() ? applicationIdForAction(action) : applicationId;
        boolean opening = Boolean.TRUE.equals(pending.remove(id));
        running = Math.max(0, running - 1);
        if (opening && trouble.isEmpty()) landing.add(id);
        if (!done.isEmpty()) {
            lastDone = done;
            if (opening) openedCount++; else closedCount++;
        }
        if (!trouble.isEmpty()) troubles.add(trouble);
        runWaiting();
        applyDesktopControlState();
        if (!pending.isEmpty()) return;
        host.setState("Online");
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
        session.request("GET", "/api/presence/status", null, true, result -> {
            presenceStatusInFlight = false;
            lastPresenceStatusAt = System.currentTimeMillis();
            if (!host.onDashboard()) return;
            applyPresenceStatus(result);
        }, true, () -> presenceStatusInFlight = false);
    }

    private void applyPresenceStatus(JSONObject result) {
        applicationStates.clear();
        applicationAvailability.clear();
        applicationAdminReady.clear();
        memory.clear();
        labels.clear();
        installedLabels.clear();
        background.clear();
        starting.clear();
        desktopUnavailable = !result.optBoolean("available", false);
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
                if ("supremo".equals(id)) applicationAdminReady.put(id, application.optBoolean("adminReady"));
            }
        }
        library.sync(result.optString("libraryRevision"), this::onLibrary);
        applyDesktopControlState();
    }

    private Boolean stateValue(String value) {
        if ("open".equals(value)) return Boolean.TRUE;
        if ("closed".equals(value)) return Boolean.FALSE;
        return null;
    }

    private void updateDesktopControlState(String action) {
        if ("open-full-app".equals(action)) nexusAppOpen = Boolean.TRUE;
        else if ("close-full-app".equals(action)) nexusAppOpen = Boolean.FALSE;
        else if ("open-claude".equals(action)) claudeAppOpen = Boolean.TRUE;
        else if ("close-claude".equals(action)) claudeAppOpen = Boolean.FALSE;
        applyDesktopControlState();
    }

    void applyDesktopControlState() {
        layoutApplications();
        host.onApplicationsChanged();
    }

    /** Riepilogo del nucleo nella Panoramica: AI, app aperte, dispositivi connessi. */
    String corePulseSummary(JSONObject nexusService) {
        int open = 0;
        int known = 0;
        if (nexusAppOpen != null) { known++; if (Boolean.TRUE.equals(nexusAppOpen)) open++; }
        if (claudeAppOpen != null) { known++; if (Boolean.TRUE.equals(claudeAppOpen)) open++; }
        for (Boolean state : applicationStates.values()) {
            if (state == null) continue;
            known++;
            if (Boolean.TRUE.equals(state)) open++;
        }
        int streams = nexusService == null ? 0 : nexusService.optInt("connectedStreams");
        String apps = known == 0 ? "app in verifica" : open + (open == 1 ? " app aperta" : " app aperte");
        String aiState = "AI " + Formats.aiAvailability(nexusService).toLowerCase(Locale.ROOT);
        return aiState + "  ·  " + apps + "  ·  " + streams + (streams == 1 ? " connesso" : " connessi");
    }

    // #endregion
}
