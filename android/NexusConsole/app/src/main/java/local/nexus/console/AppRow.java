package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.ShareBarView;
import local.nexus.console.ui.TileGrid;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Locale;

/**
 * Riga di un'app del PC, tra le aperte o tra i risultati della ricerca. È una sola vista per tutta la vita dell'app:
 * quando si apre, passa davanti o si chiude cambiano sul posto icona, parole e comandi, senza ricostruire nulla.
 */
@SuppressLint("ViewConstructor")
final class AppRow extends LinearLayout {
    /** Che cosa mostrare adesso. */
    static final class Look {
        String label = "", status = "", glyph = "apps";
        CharSequence shown = "";
        AppPlateDrawable.Icon icon;
        boolean open, pending, front, unavailable, best;
        float share = -1f;
    }

    interface Actions {
        void open(String id);
        void show(String id);
        void close(String id);
        /** Il dito si è appoggiato su un comando: la sfida firmata può partire. */
        void prepare(View view);
    }

    private final NexusUi ui;
    private final boolean result;
    final ImageView icon;
    private final LinearLayout words;
    private final TextView name, status, open;
    private final ShareBarView share;
    private final ImageView show, close;
    private String surface = "";

    /** {@code result}: riga della ricerca, che si apre toccandola tutta e non mostra il filo della RAM. */
    AppRow(NexusUi ui, String id, boolean result, Actions actions) {
        super(ui.context());
        this.ui = ui;
        this.result = result;
        setTag((result ? "app-result:" : "app-open:") + id);
        setGravity(Gravity.CENTER_VERTICAL);
        setMinimumHeight(ui.dp(64));
        // Tra i risultati aperte e chiuse stanno nello stesso elenco: stesso margine, stessa altezza.
        setPadding(ui.dp(result ? 9 : 0), ui.dp(result ? 8 : 6), ui.dp(result ? 3 : 0), ui.dp(result ? 8 : 6));
        icon = new ImageView(ui.context());
        icon.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        LayoutParams plate = new LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP));
        plate.rightMargin = ui.dp(12);
        addView(icon, plate);
        words = new LinearLayout(ui.context());
        words.setOrientation(VERTICAL);
        name = ui.bold(ui.text("", 15, NexusUi.TEXT));
        words.addView(name);
        status = ui.text("", 12, NexusUi.MUTED);
        status.setTag("app-status:" + id);
        status.setPadding(0, ui.dp(2), ui.dp(6), 0);
        words.addView(status);
        share = new ShareBarView(ui.context(), ui.motion());
        LayoutParams bar = new LayoutParams(-1, -2);
        bar.setMargins(0, ui.dp(7), ui.dp(10), 0);
        words.addView(share, bar);
        addView(words, new LayoutParams(0, -2, 1));
        open = ui.text("Apri", 13, NexusUi.MUTED);
        open.setPadding(ui.dp(10), 0, ui.dp(9), 0);
        open.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(open);
        show = command("front", "app-show:" + id, () -> actions.show(id), actions);
        close = command("close-app", "app-close:" + id, () -> actions.close(id), actions);
        if (result) {
            actions.prepare(this);
            setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); actions.open(id); });
        }
    }

    private ImageView command(String glyph, String tag, Runnable action, Actions actions) {
        ImageView button = new ImageView(ui.context());
        button.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, Color.rgb(176, 214, 214), ui.dp(20)));
        button.setScaleType(ImageView.ScaleType.CENTER);
        button.setBackground(ui.pressable(ui.withEdgeLight(ui.rounded(Color.rgb(7, 24, 25), 16, Color.argb(26, 132, 190, 192)), 16, false), Color.rgb(13, 38, 40), 16, false));
        button.setTag(tag);
        button.setClickable(true);
        button.setFocusable(true);
        actions.prepare(button);
        button.setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); action.run(); });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48));
        params.leftMargin = ui.dp(6);
        addView(button, params);
        return button;
    }

    void dress(Look look) {
        plate(icon, ui, look.glyph, look.icon, look.pending ? AppPlateDrawable.WAITING : look.open ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED);
        if (!android.text.TextUtils.equals(name.getText(), look.shown) || look.shown instanceof android.text.Spanned || name.getText() instanceof android.text.Spanned) name.setText(look.shown);
        ui.motion().reword(status, look.status, look.pending || look.front ? NexusUi.ACCENT : NexusUi.MUTED);
        share.setVisibility(!result && look.share > 0f ? VISIBLE : GONE);
        if (look.share >= 0f) share.setShare(look.share);
        boolean closed = !look.open;
        open.setVisibility(result && closed && !look.pending ? VISIBLE : GONE);
        open.setTextColor(look.best ? NexusUi.ACCENT : NexusUi.MUTED);
        ui.reveal(show, look.open && !look.front);
        ui.reveal(close, look.open);
        show.setEnabled(!look.pending);
        close.setEnabled(!look.pending);
        describe(show, "Porta " + look.label + " in primo piano sul PC");
        describe(close, "Chiudi " + look.label + " sul PC");
        if (!result) { if (android.os.Build.VERSION.SDK_INT >= 28) words.setScreenReaderFocusable(true); return; }
        boolean opens = closed && !look.pending && !look.unavailable;
        String next = closed + "|" + (closed && (look.best || look.pending));
        if (!next.equals(surface)) {
            surface = next;
            setBackground(closed ? ui.pressable(ui.rounded(look.best || look.pending ? Color.rgb(8, 32, 33) : Color.TRANSPARENT, 16, Color.TRANSPARENT), Color.rgb(13, 38, 40), 16, false) : null);
        }
        setClickable(opens);
        setFocusable(opens);
        TileGrid.rest(this, closed && look.unavailable && !look.pending ? .5f : 1f);
        words.setImportantForAccessibility(closed ? IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        setContentDescription(closed ? look.label + ", " + look.status.toLowerCase(Locale.ROOT) + (opens ? ", tocca per aprire" : "") : null);
    }

    private static void describe(ImageView button, String words) {
        if (words.contentEquals(button.getContentDescription() == null ? "" : button.getContentDescription())) return;
        button.setContentDescription(words);
        button.setTooltipText(words);
    }

    /** Stessa lastra finché l'icona è la stessa: lo stato nuovo le arriva con un movimento, non con un disegno nuovo. */
    static void plate(ImageView view, NexusUi ui, String glyph, AppPlateDrawable.Icon icon, int state) {
        AppPlateDrawable plate = view.getDrawable() instanceof AppPlateDrawable ? (AppPlateDrawable) view.getDrawable() : null;
        if (plate != null && plate.shows(glyph, icon)) plate.become(state);
        else view.setImageDrawable(new AppPlateDrawable(ui, glyph, icon, state));
    }
}
