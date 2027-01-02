package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import local.nexus.motion.NexusMotion;

/**
 * Tavola di argomenti: un riquadro ciascuno, con segno, anello del livello e il valore che conta. Un tocco apre la
 * scheda sotto la sua riga e chiude quella di prima; il riquadro toccato resta fermo sotto il dito. Le schede chiuse non
 * si misurano e non si disegnano. Chi cambia posto non passa mai sopra un altro: scivola solo se
 * tutti salgono o scendono insieme, altrimenti compare al posto nuovo.
 */
@SuppressLint("ViewConstructor")
public final class TopicBoard extends ViewGroup {
    // Argomento aperto di ogni tavola: resta tale quando la pagina si ricostruisce (rotazione, nuovo collegamento).
    private static final Map<String, String> OPEN = new HashMap<>();
    private final NexusUi ui;
    private final String key;
    private final int gap;
    private final List<Topic> topics = new ArrayList<>();
    private final Map<View, int[]> before = new HashMap<>();

    public TopicBoard(NexusUi ui, String key) {
        super(ui.context());
        this.ui = ui;
        this.key = key;
        gap = ui.dp(8);
        setClipChildren(false);
    }

    /** {@code title} dà il nome intero (e l'approdo «group:»), {@code label} quello breve sul riquadro. */
    public Topic add(String title, String label, String glyph) {
        Topic topic = new Topic(title, label, glyph);
        topics.add(topic);
        addView(topic);
        addView(topic.fold);
        return topic;
    }

    private void remember() {
        before.clear();
        if (!ui.motion().enabled() || !isShown() || !isLaidOut()) return;
        for (Topic topic : topics) if (topic.getVisibility() == VISIBLE) before.put(topic, new int[] { topic.getLeft(), topic.getTop() });
    }

    private int columns(int width) {
        Configuration screen = getResources().getConfiguration();
        // Lo spazio si conta in caratteri: con testi grandi le colonne diminuiscono e nessun valore si tronca.
        float wide = width / getResources().getDisplayMetrics().density / Math.max(1f, screen.fontScale);
        if (wide < 290f) return 1;
        return wide >= 800f ? 4 : wide >= 540f ? 3 : 2;
    }

    /** Righe di riquadri e, sotto ognuna, le schede dei suoi argomenti. Restituisce l'altezza. */
    private int arrange(int width, boolean place) {
        List<Topic> shown = new ArrayList<>();
        for (Topic topic : topics) if (topic.getVisibility() == VISIBLE) shown.add(topic);
        int columns = columns(width), y = 0;
        for (int start = 0; start < shown.size(); start += columns) {
            List<Topic> line = shown.subList(start, Math.min(shown.size(), start + columns));
            // L'ultima riga incompleta si divide tutto lo spazio: nessun buco in fondo.
            int cell = (width - gap * (line.size() - 1)) / line.size(), tallest = 0;
            if (start > 0) y += gap;
            if (!place) {
                int wide = MeasureSpec.makeMeasureSpec(cell, MeasureSpec.EXACTLY);
                for (Topic topic : line) {
                    topic.measure(wide, MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                    tallest = Math.max(tallest, topic.getMeasuredHeight());
                }
                for (Topic topic : line) if (topic.getMeasuredHeight() != tallest) topic.measure(wide, MeasureSpec.makeMeasureSpec(tallest, MeasureSpec.EXACTLY));
            } else for (int index = 0; index < line.size(); index++) {
                Topic topic = line.get(index);
                int x = index * (cell + gap);
                topic.layout(x, y, x + topic.getMeasuredWidth(), y + topic.getMeasuredHeight());
            }
            y += line.get(0).getMeasuredHeight();
            for (Topic topic : line) {
                if (topic.fold.getVisibility() == GONE) continue;
                if (place) topic.fold.layout(0, y, width, y + topic.fold.getMeasuredHeight());
                else topic.fold.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                y += topic.fold.getMeasuredHeight();
            }
        }
        return y;
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec);
        setMeasuredDimension(width, arrange(width, false));
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        arrange(right - left, true);
        if (before.isEmpty()) return;
        boolean glides = true;
        for (Topic topic : topics) {
            int[] from = before.get(topic);
            if (topic.getVisibility() == VISIBLE && (from == null || from[0] != topic.getLeft())) glides = false;
        }
        for (Topic topic : topics) {
            if (topic.getVisibility() != VISIBLE) continue;
            int[] from = before.get(topic);
            if (from != null && from[0] == topic.getLeft() && from[1] == topic.getTop()) continue;
            if (!glides) {
                topic.animate().cancel();
                topic.setTranslationY(0f);
                topic.setAlpha(0f);
                topic.animate().alpha(1f).setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP)).start();
                continue;
            }
            topic.animate().cancel();
            topic.setTranslationY(from[1] - topic.getTop());
            // Anche la luce: se stava ancora comparendo, il movimento la porta a termine.
            topic.animate().alpha(1f).translationY(0f).setDuration(ui.motion().duration(NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
        }
        before.clear();
    }

    @Override public boolean hasOverlappingRendering() { return false; }

    /** Un riquadro e la sua scheda. */
    public final class Topic extends LinearLayout {
        private final String title;
        private final FoldView fold;
        private final LevelRingView ring;
        private final TextView name, value;
        private String said = "", mood = "", before = "";
        private LinearLayout card;
        private Runnable opened = () -> { };

        private Topic(String title, String label, String glyph) {
            super(ui.context());
            this.title = title;
            setTag("group:" + title);
            setGravity(Gravity.CENTER_VERTICAL);
            setPadding(ui.dp(12), ui.dp(11), ui.dp(10), ui.dp(11));
            setMinimumHeight(ui.dp(64));
            forceHasOverlappingRendering(false);
            ring = new LevelRingView(ui, glyph);
            addView(ring, new LayoutParams(ui.dp(38), ui.dp(38)));
            LinearLayout words = new LinearLayout(ui.context());
            words.setOrientation(VERTICAL);
            words.setPadding(ui.dp(11), 0, 0, 0);
            words.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            // Il nome si legge aprendo, o quando non c'è un valore: da chiuso bastano il segno e il numero.
            words.addView(name = line(ui.text(label, 12, NexusUi.MUTED)));
            value = line(ui.medium(ui.text("", 16, NexusUi.TEXT)));
            value.setVisibility(GONE);
            words.addView(value);
            addView(words, new LayoutParams(0, -2, 1));
            fold = new FoldView(ui, title.equals(OPEN.get(key)));
            fold.setTag("topic:" + title);
            fold.body().setPadding(0, gap, 0, 0);
            setClickable(true);
            setFocusable(true);
            setOnClickListener(view -> { performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); toggle(); });
            if (Build.VERSION.SDK_INT >= 28) setAccessibilityHeading(true);
            dress();
            describe();
        }

        private TextView line(TextView view) {
            view.setMaxLines(1);
            view.setEllipsize(TextUtils.TruncateAt.END);
            return view;
        }

        @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
            super.onInitializeAccessibilityNodeInfo(info);
            info.setClassName("android.widget.Button");
        }

        /** La scheda da riempire: sempre la stessa. */
        public LinearLayout card() {
            if (card == null) fold.body().addView(card = ui.card(), new LayoutParams(-1, -2));
            return card;
        }

        /** Il posto della scheda, per chi se la costruisce da sé. */
        public LinearLayout body() { return fold.body(); }

        public boolean isOpen() { return fold.isOpen(); }

        /** Ogni volta che la scheda si apre: chi la riempie può leggere i dati allora, non prima. */
        public void whenOpened(Runnable action) { opened = action; }

        public Runnable opened() { return opened; }

        /** Il valore che conta, con un dato più tenue accanto. */
        public void say(String main, String detail) {
            String next = detail == null || detail.isEmpty() ? main : main + "   " + detail;
            if (next.contentEquals(said)) return;
            said = next;
            value.setText(ui.counted(main, detail == null ? "" : detail));
            value.setVisibility(next.isEmpty() ? GONE : VISIBLE);
            reveal();
            describe();
        }

        /** Riempie l'anello; oltre {@code high} prende il colore dell'avviso. */
        public void level(int percent, int high) { ring.setLevel(percent, percent >= high ? NexusUi.DANGER : NexusUi.ACCENT); }

        /** Ieri a quest'ora, in percentuale: una tacca sull'anello e, per chi ascolta, il numero. */
        public void yesterday(int percent) {
            ring.setMark(percent);
            String next = percent < 0 ? "" : ", ieri a quest'ora " + percent + "%";
            if (next.equals(before)) return;
            before = next;
            describe();
        }

        /** Un anello intero di un colore: dice com'è senza parole. {@code spoken} è per chi ascolta. */
        public void light(int color, String spoken) {
            ring.setLevel(100, color);
            if (spoken.equals(mood)) return;
            mood = spoken;
            describe();
        }

        public void present(boolean value) {
            if ((getVisibility() == VISIBLE) == value) return;
            remember();
            setVisibility(value ? VISIBLE : GONE);
            // Chi sparisce si chiude ma non si dimentica: se torna, torna aperto come l'avevi lasciato.
            boolean wanted = value && title.equals(OPEN.get(key));
            if (wanted == fold.isOpen()) return;
            fold.setOpen(wanted);
            dress();
            if (wanted) opened.run();
        }

        /** Dall'esterno (un avviso, un riquadro della Panoramica): aperta e basta, senza corsa. */
        public void open() { if (!fold.isOpen()) toggle(); }

        private void toggle() {
            boolean open = !fold.isOpen();
            for (ViewParent parent = getParent(); parent != null; parent = parent.getParent())
                if (parent instanceof PageScrollView) { ((PageScrollView) parent).hold(this, ui.motion().duration(NexusMotion.CONTENT_SWAP) + 60L); break; }
            for (Topic other : topics) if (other != this && other.fold.isOpen()) { other.fold.setOpen(false); other.dress(); }
            if (open) OPEN.put(key, title); else OPEN.remove(key);
            fold.setOpen(open, true);
            dress();
            if (open) opened.run();
        }

        private void reveal() { name.setVisibility(fold.isOpen() || said.isEmpty() ? VISIBLE : GONE); }

        private void dress() {
            boolean open = fold.isOpen();
            reveal();
            ring.setLit(open);
            setBackground(ui.pressable(open ? ui.withEdgeLight(ui.rounded(Color.rgb(8, 34, 36), 20, Color.argb(96, 75, 231, 233)), 20, true)
                : ui.rounded(NexusUi.SURFACE, 20, Color.argb(26, 75, 231, 233)), Color.rgb(12, 44, 46), 20, false));
            if (Build.VERSION.SDK_INT >= 30) setStateDescription(open ? "aperta" : "chiusa");
        }

        private void describe() { setContentDescription(title + (mood.isEmpty() ? "" : ", " + mood) + (said.isEmpty() ? "" : ", " + said) + before); }
    }
}