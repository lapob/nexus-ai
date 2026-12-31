package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.ShareBarView;
import local.nexus.console.ui.TileGrid;
import local.nexus.console.ui.WindowView;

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
        /** {@code spoken} dice a voce anche ciò che sulla riga si vede dalla luce. */
        String label = "", status = "", spoken = "", glyph = "apps";
        CharSequence shown = "";
        AppPlateDrawable.Icon icon;
        boolean open, pending, arriving, front, unavailable, best;
        /** {@code tucked}: ridotta a icona sul PC; {@code tucks}: adesso ci si può ridurre. */
        boolean tucked, tucks;
        /** Monitor accesi sul PC e quello su cui sta la finestra, contando da sinistra; -1 se non si sa. */
        int monitors, place = -1;
        float share = -1f;
    }

    interface Actions {
        void open(String id);
        void show(String id);
        void close(String id);
        /** Mostra o nasconde, sotto la riga, che cosa c'è nella finestra. */
        void look(String id);
        /** Porta la finestra sul monitor accanto. */
        void move(String id);
        /** Riduce a icona la finestra sul PC. */
        void tuck(String id);
        /** Il dito si è appoggiato su un comando: la sfida firmata può partire. */
        void prepare(View view);
        /** Il dito la tiene: si solleva, sul segno si riduce a icona o torna davanti, e in fondo allo schermo si chiude. */
        boolean lift(String id);
    }

    private final NexusUi ui;
    private final boolean result;
    final ImageView icon;
    private final LinearLayout line, words;
    private FoldView glance;
    private final TextView name, status, open;
    private final ShareBarView share;
    private final ImageView show, close;
    private final local.nexus.console.ui.ScreensDrawable screens;
    private String surface = "";
    private boolean movable, tucks, tucked;
    /** Lo stesso tasto: porta davanti la finestra, o riduce a icona quella che lo è già. */
    private boolean lowers;
    private Runnable single;
    /** Tempo per il secondo tocco: abbastanza per un doppio tocco naturale, poco da sentire in quello singolo. */
    private static final long SECOND_TAP_MS = 230L;

    /** {@code result}: riga della ricerca, che si apre toccandola tutta e non mostra il filo della RAM. */
    AppRow(NexusUi ui, String id, boolean result, Actions actions) {
        super(ui.context());
        this.ui = ui;
        this.result = result;
        setTag((result ? "app-result:" : "app-open:") + id);
        setOrientation(VERTICAL);
        setClipChildren(false);
        // Tra i risultati aperte e chiuse stanno nello stesso elenco: stesso margine, stessa altezza.
        setPadding(ui.dp(result ? 9 : 0), ui.dp(result ? 8 : 6), ui.dp(result ? 3 : 0), ui.dp(result ? 8 : 6));
        line = new LinearLayout(ui.context());
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.setMinimumHeight(ui.dp(result ? 48 : 52));
        addView(line, new LayoutParams(-1, -2));
        icon = new ImageView(ui.context());
        icon.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        LayoutParams plate = new LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP));
        plate.rightMargin = ui.dp(12);
        line.addView(icon, plate);
        words = new LinearLayout(ui.context());
        words.setOrientation(VERTICAL);
        name = ui.bold(ui.text("", 15, NexusUi.TEXT));
        words.addView(name, new LayoutParams(-2, -2));
        status = ui.text("", 12, NexusUi.MUTED);
        status.setTag("app-status:" + id);
        status.setPadding(0, ui.dp(2), ui.dp(6), 0);
        words.addView(status);
        share = new ShareBarView(ui.context(), ui.motion());
        LayoutParams bar = new LayoutParams(-1, -2);
        bar.setMargins(0, ui.dp(7), ui.dp(10), 0);
        words.addView(share, bar);
        line.addView(words, new LayoutParams(0, -2, 1));
        open = ui.text("Apri", 13, NexusUi.MUTED);
        open.setPadding(ui.dp(10), 0, ui.dp(9), 0);
        open.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        line.addView(open);
        show = command("front", "app-show:" + id, () -> { if (lowers) actions.tuck(id); else actions.show(id); }, actions);
        close = command("close-app", "app-close:" + id, () -> actions.close(id), actions);
        if (!result) {
            // Tutta la riga si apre e mostra la finestra. La luce del tocco esce appena dai bordi della riga.
            line.setPadding(ui.dp(8), 0, ui.dp(8), 0);
            ((LayoutParams) line.getLayoutParams()).setMargins(-ui.dp(8), 0, -ui.dp(8), 0);
            line.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 16, Color.TRANSPARENT), Color.rgb(9, 30, 32), 16, false));
            line.setTag("app-look:" + id);
            line.setFocusable(true);
            line.setOnClickListener(view -> tapped(id, actions));
            line.setOnLongClickListener(view -> actions.lift(id));
            line.setAccessibilityDelegate(new AccessibilityDelegate() {
                @Override public void onInitializeAccessibilityNodeInfo(View view, android.view.accessibility.AccessibilityNodeInfo info) {
                    super.onInitializeAccessibilityNodeInfo(view, info);
                    if (tucks) info.addAction(new android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction(R.id.tuck_app, "Riduci a icona"));
                    if (movable) info.addAction(new android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction(R.id.move_app, "Sposta sull'altro monitor"));
                }
                @Override public boolean performAccessibilityAction(View view, int action, android.os.Bundle arguments) {
                    if (action == R.id.tuck_app && tucks) { actions.tuck(id); return true; }
                    if (action != R.id.move_app || !movable) return super.performAccessibilityAction(view, action, arguments);
                    actions.move(id);
                    return true;
                }
            });
        }
        screens = result ? null : new local.nexus.console.ui.ScreensDrawable(ui);
        if (result) {
            actions.prepare(this);
            setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); actions.open(id); });
        }
    }

    /** Un tocco mostra la finestra, due la portano sull'altro monitor. Con un monitor solo non si aspetta il secondo. */
    private void tapped(String id, Actions actions) {
        if (single != null) {
            removeCallbacks(single);
            single = null;
            line.performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
            actions.move(id);
            return;
        }
        line.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        // Ridotta a icona non c'è una finestra da guardare: un tocco la riporta davanti.
        if (tucked) { actions.show(id); return; }
        if (!movable) { actions.look(id); return; }
        single = () -> { single = null; actions.look(id); };
        postDelayed(single, SECOND_TAP_MS);
    }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        removeCallbacks(single);
        single = null;
    }

    /** L'icona esce dal lato del monitor di arrivo e rientra dall'altro. */
    void hop(boolean right) {
        if (!ui.motion().enabled()) return;
        float way = ui.dp(right ? 16 : -16);
        icon.animate().cancel();
        icon.animate().translationX(way).alpha(0f).setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.EXIT)).setInterpolator(ui.motion().standard()).withEndAction(() -> {
            icon.setTranslationX(-way);
            icon.animate().translationX(0f).alpha(Boolean.TRUE.equals(icon.getTag()) ? .5f : 1f).setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
        }).start();
    }

    private ImageView command(String glyph, String tag, Runnable action, Actions actions) {
        ImageView button = new ImageView(ui.context());
        button.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, Color.rgb(176, 214, 214), ui.dp(20)));
        button.setScaleType(ImageView.ScaleType.CENTER);
        button.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 16, Color.TRANSPARENT), Color.rgb(13, 38, 40), 16, false));
        button.setTag(tag);
        button.setClickable(true);
        button.setFocusable(true);
        actions.prepare(button);
        button.setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); action.run(); });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48));
        params.leftMargin = 0;
        line.addView(button, params);
        return button;
    }

    void dress(Look look) {
        plate(icon, ui, look.glyph, look.icon, look.pending ? AppPlateDrawable.WAITING : look.open ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED);
        if (!android.text.TextUtils.equals(name.getText(), look.shown) || look.shown instanceof android.text.Spanned || name.getText() instanceof android.text.Spanned) name.setText(look.shown);
        status.setVisibility(look.status.isEmpty() ? GONE : VISIBLE);
        ui.motion().reword(status, look.status, look.pending || look.front ? NexusUi.ACCENT : NexusUi.MUTED);
        if (!result) {
            boolean placed = look.monitors > 1 && look.place >= 0;
            movable = placed && look.open && !look.pending;
            if (placed && screens.show(look.monitors, look.place) || placed != (status.getCompoundDrawables()[0] != null)) {
                status.setCompoundDrawablePadding(ui.dp(7));
                status.setCompoundDrawablesWithIntrinsicBounds(placed ? screens : null, null, null, null);
            }
        }
        share.setVisibility(!result && look.share > 0f ? VISIBLE : GONE);
        if (look.share >= 0f) share.setShare(look.share);
        boolean closed = !look.open;
        open.setVisibility(result && closed && !look.pending ? VISIBLE : GONE);
        open.setTextColor(look.best ? NexusUi.ACCENT : NexusUi.MUTED);
        tucks = look.tucks && !look.pending;
        tucked = look.tucked && !look.pending;
        boolean lower = look.front && look.tucks;
        if (lower != lowers) {
            lowers = lower;
            show.setImageDrawable(new NexusGlyphDrawable(ui.motion(), lower ? "tuck" : "front", Color.rgb(176, 214, 214), ui.dp(20)));
        }
        // Ridotta a icona la lastra si abbassa di luce: è aperta, ma non sulla scrivania.
        if (icon.getTag() == null) {
            // Riga appena nata: prende la sua forma e basta, o coprirebbe l'icona che le sta volando incontro.
            icon.setTag(look.tucked);
            icon.setAlpha(look.tucked ? .5f : 1f);
            icon.setScaleX(look.tucked ? .9f : 1f);
            icon.setScaleY(look.tucked ? .9f : 1f);
        } else if (!icon.getTag().equals(look.tucked)) {
            icon.setTag(look.tucked);
            icon.animate().alpha(look.tucked ? .5f : 1f).scaleX(look.tucked ? .9f : 1f).scaleY(look.tucked ? .9f : 1f)
                .setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.CONTENT_SWAP)).setInterpolator(ui.motion().emphasized()).start();
        }
        ui.reveal(show, look.open && (!look.front || lower));
        // In arrivo la riga ha già la sua forma: il comando per chiudere si accende quando la finestra c'è.
        ui.reveal(close, look.open || look.arriving && !result);
        close.animate().alpha(look.arriving ? .3f : 1f).setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.CONTENT_SWAP)).start();
        show.setEnabled(!look.pending);
        close.setEnabled(!look.pending);
        describe(show, lower ? "Riduci a icona " + look.label + " sul PC" : "Porta " + look.label + " in primo piano sul PC");
        describe(close, "Chiudi " + look.label + " sul PC");
        if (!result) {
            words.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            line.setContentDescription(look.label + ", " + look.spoken.toLowerCase(Locale.ROOT) + (tucked ? ". Ridotta a icona. Tocca per riportarla davanti" : glancing() ? ". Tocca per nascondere la finestra" : ". Tocca per vedere la finestra") + (look.monitors > 1 && look.place >= 0 ? ". Monitor " + (look.place + 1) + " di " + look.monitors : ""));
            return;
        }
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
        setContentDescription(closed ? look.label + ", " + look.spoken.toLowerCase(Locale.ROOT) + (opens ? ", tocca per aprire" : "") : null);
    }

    boolean glancing() { return glance != null && glance.isOpen(); }

    /** Apre sotto la riga il posto per la finestra; l'immagine la porta chi l'ha chiesta. */
    WindowView glance() {
        if (glance == null) {
            glance = new FoldView(ui, false);
            addView(glance, new LayoutParams(-1, -2));
        }
        LinearLayout body = glance.body();
        body.removeAllViews();
        WindowView picture = new WindowView(ui, 1.15f);
        LayoutParams params = new LayoutParams(-1, -2);
        params.setMargins(0, ui.dp(8), 0, ui.dp(8));
        body.addView(picture, params);
        glance.setOpen(true, true);
        return picture;
    }

    /** Richiusa, l'immagine non resta in memoria. */
    void hideGlance() {
        if (!glancing()) return;
        glance.setOpen(false);
        glance.whenClosed(() -> { if (!glance.isOpen()) glance.body().removeAllViews(); });
    }

    private static void describe(ImageView button, String words) {
        if (words.contentEquals(button.getContentDescription() == null ? "" : button.getContentDescription())) return;
        button.setContentDescription(words);
        local.nexus.console.ui.Notice.names(button, words);
    }

    /** Stessa lastra finché l'icona è la stessa: lo stato nuovo le arriva con un movimento, non con un disegno nuovo. */
    static void plate(ImageView view, NexusUi ui, String glyph, AppPlateDrawable.Icon icon, int state) {
        AppPlateDrawable plate = view.getDrawable() instanceof AppPlateDrawable ? (AppPlateDrawable) view.getDrawable() : null;
        if (plate != null && plate.shows(glyph, icon)) plate.become(state);
        else view.setImageDrawable(new AppPlateDrawable(ui, glyph, icon, state));
    }
}
