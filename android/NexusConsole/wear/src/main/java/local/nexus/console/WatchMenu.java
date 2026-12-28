package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.LevelRingView;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.AbsListView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * Tutto Control in un'orbita: pagine, app preferite e impostazioni girano attorno al nome di ciò che si indica, ognuna con
 * il suo valore nell'anello. La corona fa il giro, un tocco va dritto. Si tira fuori scorrendo verso destra dal nucleo, o
 * tenendo premuto ovunque.
 */
@SuppressLint("ViewConstructor")
final class WatchMenu extends FrameLayout implements WatchSheet {
    interface Choice { void page(int page); void settings(View from); void app(String id); boolean canSwitch(); void switcher(); void assistant(); /** Chi può usare l'AI: aperta a tutti o solo tua; vuoto se il server non lo sa. */ String visitors(); boolean open(); void access(); List<WatchList.Row> favourites(); /** Quanto è pieno e che cosa dice la pagina, adesso. */ int level(int page); String now(int page); }

    /** Nello stesso ordine in cui si scorrono (vedi {@link WatchPages}): dal più usato, in fondo l'elenco lungo. */
    static final String[][] PAGES = { { "Nucleo", "nexus" }, { "Computer", "system" }, { "Audio", "volume" }, { "App", "apps" } };
    private static final float ORBIT = .352f, NODE = .19f, NEAR = 1.2f, WORDS = .46f;
    private static final int NAME_SP = 16, NAME_LEAST_SP = 11;

    private final NexusUi ui;
    private final int size;
    private final Choice choice;
    private final TextView title, detail;
    private final List<View> nodes = new ArrayList<>();
    private List<WatchList.Row> rows = new ArrayList<>();
    private String shape = "";
    private int current, focus;
    private float spread = 1f;
    private ValueAnimator opening;

    WatchMenu(NexusUi ui, int size, Choice choice) {
        super(ui.context());
        this.ui = ui;
        this.size = size;
        this.choice = choice;
        setClipChildren(false);
        title = line(NAME_SP, NexusUi.TEXT);
        ui.bold(title);
        detail = line(13, NexusUi.ACCENT);
        android.widget.LinearLayout words = new android.widget.LinearLayout(ui.context());
        words.setOrientation(android.widget.LinearLayout.VERTICAL);
        words.setGravity(Gravity.CENTER);
        words.addView(title, new android.widget.LinearLayout.LayoutParams(-1, -2));
        words.addView(detail, new android.widget.LinearLayout.LayoutParams(-1, -2));
        words.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        // Anche il centro va dove dice: chi gira la corona non deve poi cercare il tasto sul bordo.
        words.setOnClickListener(view -> run(focus));
        words.setFocusable(false);
        addView(words, new LayoutParams(Math.round(size * WORDS), Math.round(size * .36f), Gravity.CENTER));
    }

    private TextView line(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    void open(int page) {
        current = page;
        focus = page;
        refresh();
        if (opening != null) opening.cancel();
        if (!ui.motion().enabled()) { spread = 1f; arrange(); return; }
        opening = ValueAnimator.ofFloat(0f, 1f);
        opening.setDuration(ui.motion().duration(NexusMotion.SPRING));
        opening.setInterpolator(ui.motion().spring());
        opening.addUpdateListener(animation -> { spread = (float) animation.getAnimatedValue(); arrange(); });
        opening.start();
    }

    /** Le app cambiano mentre il menu è aperto: icone, valori e scelta restano quelli di adesso. */
    void refresh() {
        List<WatchList.Row> rows = new ArrayList<>();
        for (int index = 0; index < PAGES.length; index++) {
            int page = index;
            rows.add(new WatchList.Row(PAGES[index][0]).glyph(PAGES[index][1]).ring(choice.level(page)).detail(choice.now(page)).chosen(index == current)
                .action(index == current ? "Pagina aperta" : "", () -> choice.page(page)));
        }
        rows.add(new WatchList.Row("NexusNXS").glyph("voice").action("", choice::assistant));
        String visitors = choice.visitors();
        if (!visitors.isEmpty()) rows.add(new WatchList.Row("Pubblico").glyph("people").ring(choice.open() ? 100 : 0).detail(visitors).action(choice.open() ? "Tocca per chiudere agli altri" : "Tocca per aprire a tutti", choice::access));
        if (choice.canSwitch()) rows.add(new WatchList.Row("Passa a…").glyph("front").action("", choice::switcher));
        // Le app più usate si aprono da qualunque pagina, senza cercarle nell'elenco.
        rows.addAll(choice.favourites());
        rows.add(new WatchList.Row("Impostazioni").glyph("tune").action("", () -> choice.settings(this)));
        StringBuilder next = new StringBuilder();
        for (WatchList.Row row : rows) next.append(row.title).append('|').append(row.glyph).append(row.lit).append(row.picture != null).append('\n');
        this.rows = rows;
        focus = Math.min(focus, rows.size() - 1);
        if (!shape.contentEquals(next)) { shape = next.toString(); rebuild(); }
        for (int index = 0; index < rows.size(); index++) {
            WatchList.Row row = rows.get(index);
            View node = nodes.get(index);
            if (node instanceof LevelRingView) ((LevelRingView) node).setLevel(row.ring, NexusUi.ACCENT);
            node.setContentDescription(row.title + (row.detail.isEmpty() ? "" : ", " + row.detail) + (row.hint.isEmpty() ? "" : ". " + row.hint));
        }
        tell(false);
    }

    private void rebuild() {
        for (View node : nodes) removeView(node);
        nodes.clear();
        int side = Math.round(size * NODE);
        for (int index = 0; index < rows.size(); index++) {
            WatchList.Row row = rows.get(index);
            int at = index;
            View node;
            if (row.plate) {
                ImageView plate = new ImageView(getContext());
                plate.setImageDrawable(new AppPlateDrawable(ui, row.glyph, row.picture, row.lit ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED));
                int inner = Math.round(side * .08f);
                plate.setPadding(inner, inner, inner, inner);
                node = plate;
            } else node = new LevelRingView(ui, row.glyph);
            node.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
            node.setFocusable(true);
            node.setOnClickListener(view -> run(at));
            nodes.add(node);
            addView(node, new LayoutParams(side, side));
        }
        arrange();
    }

    /** L'orbita comincia in alto; aprendosi i nodi escono dal centro con mezzo giro di coda. */
    private void arrange() {
        for (int index = 0; index < nodes.size(); index++) {
            View node = nodes.get(index);
            double angle = Math.toRadians(-90f + 360f * index / nodes.size() - 70f * (1f - spread));
            float reach = size * ORBIT * spread, half = size * NODE / 2f, scale = (index == focus ? NEAR : 1f) * (.5f + .5f * spread);
            node.animate().cancel();
            node.setTranslationX(size / 2f + (float) Math.cos(angle) * reach - half);
            node.setTranslationY(size / 2f + (float) Math.sin(angle) * reach - half);
            node.setScaleX(scale);
            node.setScaleY(scale);
            node.setAlpha(Math.max(0f, Math.min(1f, spread)));
        }
    }

    /** Al centro il nome di ciò che si indica e il suo valore. */
    private void tell(boolean moved) {
        WatchList.Row row = rows.get(focus);
        for (int index = 0; index < nodes.size(); index++) if (nodes.get(index) instanceof LevelRingView) ((LevelRingView) nodes.get(index)).setLit(index == focus);
        if (moved) { ui.motion().say(title, row.title); ui.motion().say(detail, row.detail); }
        else {
            if (!row.title.contentEquals(title.getText())) title.setText(row.title);
            if (!row.detail.contentEquals(detail.getText())) detail.setText(row.detail);
        }
        // Un nome lungo si stringe quanto basta: tra i nodi non si taglia.
        title.setTextSize(NAME_SP);
        float wide = title.getPaint().measureText(row.title), room = size * WORDS - 2f;
        if (wide > room) title.setTextSize(Math.max(NAME_LEAST_SP, NAME_SP * room / wide));
        detail.setVisibility(row.detail.isEmpty() ? GONE : VISIBLE);
    }

    private int focused(String name) {
        for (int index = 0; index < rows.size(); index++) if (rows.get(index).title.equals(name)) return index;
        return 0;
    }

    private void run(int index) {
        WatchTouch.feel(WatchTouch.PRESS);
        if (index < rows.size() && rows.get(index).action != null) rows.get(index).action.run();
    }

    @Override public View view() { return this; }
    @Override public AbsListView list() { return null; }

    @Override public void step(int direction) {
        if (opening != null) opening.cancel();
        spread = 1f;
        WatchTouch.feel(WatchTouch.STEP);
        View left = nodes.get(focus);
        focus = (focus + direction + rows.size()) % rows.size();
        View next = nodes.get(focus);
        tell(true);
        if (!ui.motion().enabled()) { arrange(); return; }
        left.animate().scaleX(1f).scaleY(1f).setDuration(ui.motion().duration(NexusMotion.RELEASE)).setInterpolator(ui.motion().standard()).start();
        next.animate().scaleX(NEAR).scaleY(NEAR).setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP)).setInterpolator(ui.motion().spring()).start();
    }
}
