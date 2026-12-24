package local.nexus.console;

import local.nexus.console.ui.GlideSlot;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.SearchField;
import local.nexus.console.ui.TileGrid;
import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.View;
import android.view.ViewParent;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Ricerca tra le app del PC: il campo in cima alla sezione e, finché è acceso, un solo elenco al posto del resto.
 * Il risultato migliore sta primo e si apre dal tasto della tastiera; funziona con accenti mancanti, iniziali
 * («gta») e una lettera sbagliata. Tutto resta sul telefono.
 */
final class AppSearch implements SearchField.Listener {
    interface Host {
        /** App che si possono aprire o mostrare, id e nome. */
        Map<String, String> candidates();
        /** Posto per abitudine: più basso, più usata; Integer.MAX_VALUE se mai aperta da qui. */
        int habit(String id);
        /** Stato che cambia l'aspetto della riga: quando cambia, l'elenco si ridisegna. */
        String state(String id);
        /** {@code known}: la riga già a schermo per quest'app, da aggiornare sul posto; null se va creata. */
        View resultRow(View known, String id, String label, CharSequence shown, boolean best);
        void choose(String id, String label);
        void onSearching(boolean searching);
    }

    private static final int LIMIT = 12, SUGGESTED = 5;
    private final NexusUi ui;
    private final Host host;
    private final SearchField field;
    private final LinearLayout results;
    private final TextView heading, empty;
    private final LinearLayout card;
    private final GlideSlot frame;
    private final TileGrid rows;
    private Map<String, View> known = new HashMap<>();
    private String query = "", signature = "";
    private List<String> shown = new ArrayList<>();
    private View browse;
    /** 0 elenco delle app, 1 ricerca: ogni passaggio, gesto Indietro compreso, muove solo questo numero. */
    private float open;
    private ValueAnimator passage;

    AppSearch(NexusUi ui, Host host) {
        this.ui = ui;
        this.host = host;
        field = new SearchField(ui, "Cerca un programma o un gioco del PC", this);
        results = new LinearLayout(ui.context());
        results.setOrientation(LinearLayout.VERTICAL);
        results.setVisibility(View.GONE);
        card = ui.group(results, "Risultati");
        card.setPadding(ui.dp(7), ui.dp(7), ui.dp(7), ui.dp(7));
        // Scrivendo i risultati calano e crescono: la scheda li segue senza scatti.
        frame = (GlideSlot) ui.slot(card);
        rows = new TileGrid(ui, 0, 0, false);
        frame.addView(rows, new LinearLayout.LayoutParams(-1, -2));
        heading = results.findViewWithTag("group:Risultati");
        heading.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        empty = ui.text("", 14, NexusUi.MUTED);
        empty.setPadding(ui.dp(2), 0, ui.dp(2), 0);
        results.addView(empty);
    }

    /** Risultati ed elenco delle app stanno uno sull'altro: si passano il posto senza lasciare mai il vuoto. */
    void addTo(LinearLayout panel, View browse) {
        this.browse = browse;
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(4);
        panel.addView(field, params);
        FrameLayout stage = new FrameLayout(ui.context());
        stage.addView(browse, new FrameLayout.LayoutParams(-1, -2));
        stage.addView(results, new FrameLayout.LayoutParams(-1, -2));
        panel.addView(stage, new LinearLayout.LayoutParams(-1, -2));
    }

    boolean active() { return field.active(); }

    /** Chiude la ricerca se è aperta; vero se c'era qualcosa da chiudere (gesto Indietro). */
    boolean close() {
        if (!field.active()) return false;
        field.close();
        return true;
    }

    void setTotal(int count) {
        field.setVisibility(count == 0 ? View.GONE : View.VISIBLE);
        field.setHint("Cerca tra " + count + " app");
    }

    // #region Campo

    @Override public void onQuery(String text) {
        query = plain(text);
        if (field.active()) update();
    }

    @Override public void onActive(boolean active) {
        if (active) for (ViewParent parent = field.getParent(); parent != null; parent = parent.getParent())
            if (parent instanceof ScrollView) { if (ui.motion().enabled()) ((ScrollView) parent).smoothScrollTo(0, 0); else ((ScrollView) parent).scrollTo(0, 0); break; }
        host.onSearching(active);
        if (active) {
            signature = "";
            update();
        }
        // Uscendo con la tastiera alzata, prima scende lei: le app non le compaiono attraverso.
        travel(active ? 1f : 0f, !active && field.typing() ? KEYBOARD_LEAD_MS : 0L);
    }

    private static final long KEYBOARD_LEAD_MS = 110L;
    private static final float LEAN = .3f;

    /** Gesto Indietro: i risultati cedono sotto il dito, pronti a lasciare il posto alle app. */
    void lean(float progress) {
        if (passage != null) passage.cancel();
        if (field.active() && ui.motion().enabled()) place(1f - LEAN * progress);
    }

    /** Gesto annullato: tutto torna al suo posto. */
    void settle() { if (field.active()) travel(1f, 0L); }

    private void travel(float target, long delay) {
        if (passage != null) passage.cancel();
        if (!ui.motion().enabled() || browse.getParent() == null || !((View) browse.getParent()).isShown()) { place(target); return; }
        if (open == target) return;
        passage = ValueAnimator.ofFloat(open, target);
        passage.setStartDelay(delay);
        passage.setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP));
        passage.setInterpolator(ui.motion().standard());
        passage.addUpdateListener(animation -> place((float) animation.getAnimatedValue()));
        passage.start();
    }

    /** Le app svaniscono nella prima metà, i risultati compaiono nella seconda: mai due elenchi leggibili insieme. */
    private void place(float value) {
        open = value;
        float list = Math.max(0f, 1f - value / .5f), found = Math.max(0f, (value - .4f) / .6f);
        browse.setAlpha(list);
        browse.setTranslationY(-ui.dp(10) * value);
        browse.setVisibility(list > 0f ? View.VISIBLE : value < 1f ? View.INVISIBLE : View.GONE);
        results.setAlpha(found);
        results.setTranslationY(ui.dp(16) * (1f - value));
        results.setVisibility(found > 0f ? View.VISIBLE : View.GONE);
    }

    @Override public void onSubmit() {
        if (query.isEmpty() || shown.isEmpty()) return;
        String id = shown.get(0), label = host.candidates().get(id);
        if (label != null) host.choose(id, label);
    }

    // #endregion

    // #region Risultati

    void update() {
        Map<String, String> candidates = host.candidates();
        List<String> found = query.isEmpty() ? suggestions(candidates) : ranked(candidates);
        int total = found.size();
        if (total > LIMIT) found = new ArrayList<>(found.subList(0, LIMIT));
        StringBuilder next = new StringBuilder(query).append('|').append(total);
        for (String id : found) next.append('|').append(id).append(host.state(id));
        if (next.toString().equals(signature)) return;
        signature = next.toString();
        shown = found;
        heading.setText(query.isEmpty() ? "Usate più spesso" : total == 0 ? "Nessun risultato" : total == 1 ? "1 risultato" : total + " risultati");
        heading.setVisibility(query.isEmpty() && total == 0 ? View.GONE : View.VISIBLE);
        empty.setVisibility(total == 0 ? View.VISIBLE : View.GONE);
        empty.setText(query.isEmpty() ? "Scrivi il nome, anche solo le iniziali." : "Prova con meno lettere o con le iniziali.");
        empty.setPadding(ui.dp(2), ui.dp(query.isEmpty() ? 18 : 0), ui.dp(2), 0);
        card.setVisibility(total == 0 ? View.GONE : View.VISIBLE);
        // Scrivendo restano le stesse righe: chi non c'entra più sparisce, gli altri salgono al loro posto.
        Map<String, View> kept = new HashMap<>();
        List<View> order = new ArrayList<>();
        for (int index = 0; index < found.size(); index++) {
            String id = found.get(index), label = candidates.get(id);
            View row = host.resultRow(known.get(id), id, label, highlighted(label), index == 0 && !query.isEmpty());
            kept.put(id, row);
            order.add(row);
        }
        known = kept;
        if (rows.show(order, 1, open >= 1f && !ui.motion().lowBudget())) frame.follow();
    }

    private List<String> suggestions(Map<String, String> candidates) {
        List<String> used = new ArrayList<>();
        for (String id : candidates.keySet()) if (host.habit(id) != Integer.MAX_VALUE) used.add(id);
        used.sort((a, b) -> Integer.compare(host.habit(a), host.habit(b)));
        return used.size() > SUGGESTED ? used.subList(0, SUGGESTED) : used;
    }

    private List<String> ranked(Map<String, String> candidates) {
        Map<String, Integer> scores = new HashMap<>();
        List<String> found = new ArrayList<>();
        for (Map.Entry<String, String> entry : candidates.entrySet()) {
            int score = score(entry.getValue(), query);
            if (score < 0) continue;
            scores.put(entry.getKey(), score);
            found.add(entry.getKey());
        }
        // Una sola lettera sbagliata conta solo quando nessun nome combacia davvero.
        boolean exact = scores.values().stream().anyMatch(score -> score < TYPO);
        if (exact) found.removeIf(id -> scores.get(id) == TYPO);
        found.sort((a, b) -> {
            int order = Integer.compare(scores.get(a), scores.get(b));
            return order != 0 ? order : Integer.compare(host.habit(a), host.habit(b));
        });
        return found;
    }

    private static final int TYPO = 4;

    /** 0 inizio del nome, 1 inizio di una parola, 2 dentro il nome, 3 iniziali, 4 una lettera sbagliata, -1 niente. */
    static int score(String label, String query) {
        String name = plain(label);
        if (name.startsWith(query)) return 0;
        List<Integer> starts = new ArrayList<>();
        StringBuilder initials = new StringBuilder();
        int position = 0;
        for (String word : label.split("[^\\p{L}\\p{N}]+")) {
            String part = plain(word);
            if (part.isEmpty()) continue;
            starts.add(position);
            initials.append(part.charAt(0));
            position += part.length();
        }
        for (int start : starts) if (name.startsWith(query, start)) return 1;
        if (name.contains(query)) return 2;
        if (query.length() >= 2 && initials.indexOf(query) >= 0) return 3;
        if (query.length() >= 4) for (int start : starts) for (int length = query.length() - 1; length <= query.length() + 1; length++) {
            if (start + length <= name.length() && nearly(name.substring(start, start + length), query)) return TYPO;
        }
        return -1;
    }

    /** Una lettera diversa, mancante, di troppo o due scambiate. */
    private static boolean nearly(String a, String b) {
        int head = 0, tail = 0, shortest = Math.min(a.length(), b.length());
        while (head < shortest && a.charAt(head) == b.charAt(head)) head++;
        while (tail < shortest - head && a.charAt(a.length() - 1 - tail) == b.charAt(b.length() - 1 - tail)) tail++;
        int left = a.length() - head - tail, right = b.length() - head - tail;
        return Math.max(left, right) <= 1
            || left == 2 && right == 2 && a.charAt(head) == b.charAt(head + 1) && a.charAt(head + 1) == b.charAt(head);
    }

    /** Senza accenti, maiuscole e punteggiatura: «watchdogs» trova «Watch Dogs 2». */
    static String plain(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("[^\\p{Alnum}]", "").toLowerCase(Locale.ROOT);
    }

    /** Le lettere cercate si accendono nel nome originale. */
    private CharSequence highlighted(String label) {
        int at = query.isEmpty() ? -1 : plain(label).indexOf(query);
        if (at < 0) return label;
        SpannableString text = new SpannableString(label);
        int seen = 0, from = -1, to = -1;
        for (int index = 0; index < label.length() && to < 0; index++) {
            int size = plain(label.substring(index, index + 1)).length();
            if (size == 0) continue;
            if (seen <= at && at < seen + size) from = index;
            seen += size;
            if (seen >= at + query.length()) to = index + 1;
        }
        if (from < 0 || to < 0) return label;
        text.setSpan(new ForegroundColorSpan(NexusUi.ACCENT), from, to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        text.setSpan(ui.emphasis(), from, to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return text;
    }

    // #endregion
}