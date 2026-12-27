package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Domande e avvisi sull'orologio: testi e tasti sotto il nucleo, che resta quello della prima pagina e cambia solo
 * colore ed energia. Una domanda ha sempre due tasti lontani; un avviso ne ha uno solo con il nome scritto.
 */
@SuppressLint("ViewConstructor")
final class WatchStage extends FrameLayout {
    static final int CALM = Color.rgb(142, 211, 211), GREY = Color.rgb(104, 124, 126), WARM = Color.rgb(246, 190, 128);

    static final class Spec {
        int tone = NexusUi.ACCENT;
        float energy = ControlCoreView.ENERGY_LISTENING, life = 1f;
        String badge, counter, title = "", detail = "";
        /** Tappe dell'avvio attorno al nucleo: fatte e in tutto; 0 lascia libera l'orbita. */
        int done, steps;
        /** Il corpo luminoso del segno: PC presente, spento o cercato. */
        int pc = ControlCoreView.PC_LIT;
        /** Ciò che il nucleo mostra da solo con segno, colore ed energia: lo sente chi usa la voce, non si scrive. */
        String said = "";
        /** Domanda: tasto del sì (con il segno del comando) e del no. */
        String yesGlyph, yesDescription;
        boolean danger, ready;
        Runnable yes, no;
        /** Avviso: un solo tasto con il nome. */
        String single, singleGlyph;
        Runnable singleAction;
        /** Nucleo tenuto premuto, con il suo nome per i lettori di schermo. */
        Runnable hold;
        String holdLabel;

        /** Niente da leggere né da toccare: c'è solo il nucleo. */
        boolean bare() { return title.isEmpty() && detail.isEmpty() && single == null && yesGlyph == null; }

        /** Un solo suggerimento: il nucleo resta grande al centro e le parole gli stanno sotto, nell'arco basso. */
        boolean hint() { return title.isEmpty() && !detail.isEmpty() && single == null && yesGlyph == null; }

        private String shape() { return hint() + "|" + title + "|" + (yesGlyph != null) + "|" + single; }
    }

    private final NexusUi ui;
    private final TextView title, detail;
    private final LinearLayout words;
    private final int size;
    private static final float WORDS_Y = .43f, HINT_Y = .745f, HINT_SIDE = .05f;
    private final WatchKey yes, no;
    private final Button single;
    private String shape = "";

    WatchStage(NexusUi ui, int size) {
        super(ui.context());
        this.ui = ui;
        this.size = size;
        title = line(ui.bold(ui.text("", 16, NexusUi.TEXT)), 1);
        title.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        detail = line(ui.text("", 12, NexusUi.MUTED), 2);
        // Il testo parte sempre dallo stesso punto sotto il nucleo: una riga o due, la distanza dal titolo non cambia.
        words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(title, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(-1, -2);
        below.topMargin = ui.dp(3);
        words.addView(detail, below);
        LayoutParams place = new LayoutParams(Math.round(size * .82f), -2, Gravity.CENTER_HORIZONTAL);
        place.topMargin = Math.round(size * WORDS_Y);
        addView(words, place);
        int key = Math.round(size * .225f);
        no = new WatchKey(ui, key).set("close-app", "Annulla", false, false);
        yes = new WatchKey(ui, key);
        WatchPages.place(this, no, size, .345f, .8f, 0f);
        WatchPages.place(this, yes, size, .655f, .8f, 0f);
        single = ui.action("", "restart", CALM, true, false);
        single.setTextSize(14);
        single.setMaxLines(1);
        WatchPages.place(this, single, size, .5f, .815f, .52f);
    }

    private static TextView line(TextView view, int lines) {
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(lines);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    /** Se cambia la domanda i testi si scambiano sfumando; se cambia solo un dettaglio si aggiornano sul posto. */
    void show(Spec spec, boolean onScreen) {
        boolean same = spec.shape().equals(shape);
        shape = spec.shape();
        animate().cancel();
        if (same || !onScreen || !ui.motion().enabled()) { setAlphaOfParts(1f); apply(spec); return; }
        fade(0f, NexusMotion.QUICK, () -> { apply(spec); fade(1f, NexusMotion.ENTER, null); });
    }

    private void setAlphaOfParts(float alpha) {
        title.animate().cancel();
        detail.animate().cancel();
        title.setAlpha(alpha);
        detail.setAlpha(alpha);
    }

    private void fade(float alpha, int base, Runnable then) {
        title.animate().cancel();
        detail.animate().cancel();
        title.animate().alpha(alpha).setDuration(ui.motion().duration(base)).withEndAction(then).start();
        detail.animate().alpha(alpha).setDuration(ui.motion().duration(base)).start();
    }

    private void apply(Spec spec) {
        title.setText(spec.title);
        title.setVisibility(spec.title.isEmpty() ? GONE : VISIBLE);
        detail.setText(spec.detail);
        int side = spec.hint() ? Math.round(size * HINT_SIDE) : 0;
        words.setPadding(side, 0, side, 0);
        words.setTranslationY(spec.hint() ? size * (HINT_Y - WORDS_Y) : 0f);
        boolean question = spec.yesGlyph != null;
        yes.setVisibility(question ? VISIBLE : GONE);
        no.setVisibility(question ? VISIBLE : GONE);
        single.setVisibility(spec.single != null ? VISIBLE : GONE);
        if (question) {
            yes.set(spec.yesGlyph, spec.yesDescription, spec.danger, true).setEnabled(spec.ready);
            yes.setOnClickListener(spec.yes == null ? null : view -> spec.yes.run());
            no.setOnClickListener(spec.no == null ? null : view -> spec.no.run());
        }
        if (spec.single != null) {
            single.setText(spec.single);
            ui.decorateButton(single, spec.singleGlyph, CALM);
            single.setEnabled(spec.singleAction != null);
            single.setOnClickListener(spec.singleAction == null ? null : (View.OnClickListener) view -> spec.singleAction.run());
        }
    }
}