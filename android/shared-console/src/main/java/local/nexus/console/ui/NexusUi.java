package local.nexus.console.ui;

import local.nexus.console.R;
import local.nexus.motion.NexusColors;
import local.nexus.motion.NexusMotion;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.StateListAnimator;
import android.animation.ValueAnimator;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.text.Layout;
import android.text.TextPaint;
import android.text.style.MetricAffectingSpan;
import android.graphics.Rect;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.fonts.Font;
import android.graphics.fonts.FontFamily;
import android.os.Build;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.IOException;

/**
 * Kit visivo di Control: token colore, tipografia Geist (la stessa di app e sito), superfici di vetro
 * con filo di luce, pulsanti con stati contenuti nella forma, righe e
 * separatori. Ogni schermata costruisce le proprie viste solo da qui, così il
 * linguaggio resta unico anche con i file separati.
 */
public final class NexusUi {
    public static final int BG = NexusColors.INK;
    public static final int SURFACE = NexusColors.SURFACE;
    public static final int TEXT = NexusColors.ICE;
    public static final int MUTED = NexusColors.MIST;
    public static final int ACCENT = NexusColors.CYAN;
    public static final int DANGER = NexusColors.DANGER;
    public static final int DANGER_TEXT = NexusColors.DANGER_TEXT;
    public static final int RIPPLE = Color.argb(42, 109, 224, 221);

    private final Context context;
    private final Motion motion;
    private final Typeface regular;
    private final Typeface medium;
    private final Typeface strong;

    public NexusUi(Context context, Motion motion) {
        this.context = context;
        this.motion = motion;
        this.regular = context.getResources().getFont(R.font.geist_variable);
        this.medium = weight(context, 500, regular);
        this.strong = weight(context, 600, regular);
    }

    /** Peso vero preso dall'asse del carattere; prima di Android 10 resta il grassetto del sistema. */
    private static Typeface weight(Context context, int value, Typeface fallback) {
        if (Build.VERSION.SDK_INT < 29) return value < 600 ? fallback : Typeface.create(fallback, Typeface.BOLD);
        try {
            Font font = new Font.Builder(context.getResources(), R.font.geist_variable)
                .setFontVariationSettings("'wght' " + value).setWeight(value).build();
            return new Typeface.CustomFallbackBuilder(new FontFamily.Builder(font).build())
                .setStyle(font.getStyle()).setSystemFallback("sans-serif").build();
        } catch (IOException error) {
            return value < 600 ? fallback : Typeface.create(fallback, Typeface.BOLD);
        }
    }

    public Context context() { return context; }
    public Motion motion() { return motion; }
    Typeface strong() { return strong; }
    Typeface medium() { return medium; }

    public int dp(int value) { return Math.round(value * context.getResources().getDisplayMetrics().density); }

    public TextView text(String value, int sp, int color) { return dress(new TextView(context), value, sp, color); }

    /** Una riga di dati: si stringe quanto basta invece di finire con i puntini. */
    public TextView fitted(int sp, int color) {
        FitText view = new FitText(context);
        dress(view, "", sp, color);
        view.settle();
        return view;
    }

    private TextView dress(TextView view, String value, int sp, int color) {
        view.setText(value);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setTypeface(regular);
        // Cifre tutte larghe uguali: i valori in tempo reale cambiano senza far ballare la riga.
        view.setFontFeatureSettings("'tnum'");
        refine(view, sp);
        return view;
    }

    /** Lettere posate sulla frazione di pixel e spaziatura per grandezza: titoli raccolti, testi piccoli ariosi. */
    private static void refine(TextView view, int sp) {
        view.setPaintFlags(view.getPaintFlags() | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
        view.setLetterSpacing(sp >= 26 ? -.028f : sp >= 20 ? -.02f : sp >= 16 ? -.011f : sp >= 14 ? -.003f : .006f);
    }

    public TextView bold(TextView view) {
        view.setTypeface(strong);
        return view;
    }

    /** Peso medio: valori e comandi, un gradino sopra le etichette. */
    public TextView medium(TextView view) {
        view.setTypeface(medium);
        return view;
    }

    /** Parte di un testo in evidenza con il peso vero del carattere, non con il grassetto simulato. */
    public MetricAffectingSpan emphasis() {
        return new MetricAffectingSpan() {
            @Override public void updateMeasureState(TextPaint paint) { paint.setTypeface(strong); }
            @Override public void updateDrawState(TextPaint paint) { paint.setTypeface(strong); }
        };
    }

    /** Puntino disegnato: tondo e centrato su ogni schermo, al posto del carattere «●». */
    public View dot(int size, int color) {
        View dot = new View(context);
        GradientDrawable shape = new GradientDrawable();
        shape.setShape(GradientDrawable.OVAL);
        shape.setColor(color);
        dot.setBackground(shape);
        dot.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        dot.setLayoutParams(new LinearLayout.LayoutParams(dp(size), dp(size)));
        return dot;
    }

    /** Comando che compare accendendosi; quando non serve più libera subito il posto. */
    public void reveal(View view, boolean visible) {
        if ((view.getVisibility() == View.VISIBLE) == visible) return;
        view.setVisibility(visible ? View.VISIBLE : View.GONE);
        // La trasparenza dice anche «disattivato»: qui si anima solo un tocco di scala e si lascia stare l'alfa.
        if (!visible || !motion.enabled() || !view.isShown()) return;
        view.setScaleX(.94f);
        view.setScaleY(.94f);
        view.animate().scaleX(1f).scaleY(1f).setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
    }

    /** Riga che apre una {@link FoldView}: nome a sinistra, freccia a destra, area di tocco piena. */
    public Button fold(String label, FoldView fold) {
        Button toggle = button(label, false, false);
        toggle.setTextSize(13);
        toggle.setTextColor(ACCENT);
        toggle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        toggle.setBackground(pressable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT), Color.argb(26, 109, 224, 221), 14, false));
        FoldView.Chevron chevron = new FoldView.Chevron(dp(20), dp(2) * .85f, ACCENT);
        toggle.setCompoundDrawables(null, null, chevron, null);
        fold.follow(chevron);
        return toggle;
    }

    /** «Mostra tutti» in fondo a un elenco: apre il resto sul posto, senza ricostruire la scheda. */
    public Button moreRow(FoldView fold, int total, java.util.function.Consumer<Boolean> remember) {
        Button more = fold("", fold);
        Runnable label = () -> more.setText(fold.isOpen() ? "Mostra meno" : "Mostra tutti (" + total + ")");
        more.setOnClickListener(view -> { fold.setOpen(!fold.isOpen()); remember.accept(fold.isOpen()); label.run(); });
        label.run();
        return more;
    }

    /** Il comando della fisarmonica arriva ai bordi della scheda; il testo resta in linea con le righe. */
    public LinearLayout.LayoutParams foldRow() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(-dp(10), dp(2), -dp(10), -dp(5));
        return params;
    }

    public TextView eyebrow(String value) {
        return bold(text(value, 14, Color.rgb(196, 212, 213)));
    }

    /** Chip: stato del varco, delle conferme e degli esiti. */
    public TextView chip(String value, int color, int fill, int stroke) {
        TextView chip = bold(text(value, 12, color));
        chip.setPadding(dp(12), dp(6), dp(12), dp(6));
        chip.setBackground(rounded(fill, 99, stroke));
        return chip;
    }

    public Button button(String label, boolean primary, boolean danger) {
        Button button = new NexusButton(context);
        button.setText(label);
        button.setTextSize(15);
        button.setTypeface(medium);
        button.setIncludeFontPadding(false);
        refine(button, 15);
        button.setTextColor(danger ? DANGER_TEXT : primary ? Color.rgb(211, 242, 241) : Color.rgb(153, 188, 189));
        button.setTransformationMethod(null);
        button.setAllCaps(false);
        // Bersaglio tattile minimo 48 dp anche se il tema o il font cambiano.
        button.setMinHeight(dp(48));
        button.setMinimumHeight(dp(48));
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(dp(10), dp(8), dp(10), dp(8));
        button.setStateListAnimator(null);
        int fill = danger ? Color.rgb(33, 15, 13) : primary ? Color.rgb(7, 35, 36) : Color.rgb(5, 17, 18);
        int stroke = danger ? Color.argb(70, 232, 153, 132) : primary ? Color.argb(60, 101, 221, 218) : Color.argb(26, 132, 190, 192);
        button.setBackground(pressableSurface(fill, stroke, primary || danger, danger));
        yields(button);
        return button;
    }

    /** Sotto il dito cede appena, poi torna: lo stesso gesto per ogni comando. */
    void yields(View button) {
        StateListAnimator feedback = new StateListAnimator();
        ObjectAnimator pressed = ObjectAnimator.ofPropertyValuesHolder(button, PropertyValuesHolder.ofFloat(View.SCALE_X, .97f), PropertyValuesHolder.ofFloat(View.SCALE_Y, .97f));
        pressed.setDuration(motion.duration(NexusMotion.PRESS));
        ObjectAnimator released = ObjectAnimator.ofPropertyValuesHolder(button, PropertyValuesHolder.ofFloat(View.SCALE_X, 1f), PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f));
        released.setDuration(motion.duration(NexusMotion.RELEASE));
        feedback.addState(new int[] { android.R.attr.state_pressed }, pressed);
        feedback.addState(new int[] {}, released);
        if (ValueAnimator.areAnimatorsEnabled()) button.setStateListAnimator(feedback);
    }

    /** Il comando degli aggiornamenti: cerca, dice l'esito e installa nello stesso posto. */

    /**
     * Superficie premibile con stati contenuti nella forma: il focus (tastiera,
     * lettore di schermo, telecomando) accende il bordo; la pressione resta
     * un'onda ritagliata sulla stessa forma, mai un riquadro nativo che deborda.
     */
    public Drawable pressableSurface(int fill, int stroke, boolean strongEdge, boolean danger) {
        // Il filo di luce resta alle schede e ai comandi in primo piano: su ogni pulsante costava fino a 3 ms a fotogramma.
        GradientDrawable rest = rounded(fill, 19, stroke);
        return pressable(strongEdge ? withEdgeLight(rest, 19, true) : rest, lighten(fill, 6), 19, danger);
    }

    /** Come {@link #pressableSurface}, per una superficie a riposo già costruita (schede, pillole). */
    public Drawable pressable(Drawable rest, int focusFill, int radius, boolean danger) {
        StateListDrawable surface = new StateListDrawable();
        int focusStroke = danger ? Color.argb(170, 244, 170, 150) : Color.argb(170, 120, 236, 233);
        GradientDrawable focused = rounded(focusFill, radius, focusStroke);
        focused.setStroke(dp(2), focusStroke);
        surface.addState(new int[] { android.R.attr.state_focused }, focused);
        surface.addState(new int[] {}, rest);
        return new RippleDrawable(ColorStateList.valueOf(danger ? Color.argb(45, 240, 145, 119) : RIPPLE), surface, null);
    }

    public void decorateButton(Button button, String glyph, int color) {
        NexusGlyphDrawable icon = new NexusGlyphDrawable(motion, glyph, color, dp(22));
        Drawable before = button.getCompoundDrawables()[0];
        if (before instanceof NexusGlyphDrawable) icon.follow((NexusGlyphDrawable) before);
        button.setCompoundDrawables(icon, null, null, null);
        button.setCompoundDrawablePadding(dp(9));
        button.setGravity(Gravity.CENTER);
    }

    public static final int TAB_SIGN = 23;

    /** Scheda di sezione: solo il simbolo, al centro. Il nome è nella descrizione. */
    public void decorateTab(Button tab, String glyph, int color) {
        NexusGlyphDrawable icon = new NexusGlyphDrawable(motion, glyph, color, dp(TAB_SIGN));
        Drawable before = tab.getCompoundDrawables()[1];
        if (before instanceof NexusGlyphDrawable) icon.follow((NexusGlyphDrawable) before);
        tab.setCompoundDrawables(null, icon, null, null);
        tab.setCompoundDrawablePadding(0);
        tab.setTextSize(0);
        tab.setGravity(Gravity.CENTER);
    }

    /** Pulsanti affiancati: l'unico modo di metterne più di uno sulla stessa riga. */
    public ButtonRow buttons(Button... buttons) {
        ButtonRow row = new ButtonRow(context, dp(8));
        for (Button button : buttons) row.addView(button);
        return row;
    }

    /** Pulsante con icona: forma la base di ogni azione esplicita. */
    public Button action(String label, String glyph, int iconColor, boolean primary, boolean danger) {
        Button button = button(label, primary, danger);
        decorateButton(button, glyph, iconColor);
        return button;
    }

    /** Comando di solo simbolo: il nome sta nella descrizione e nel suggerimento, l'icona è al centro. */
    public Button symbol(String glyph, int color, boolean lit) {
        Button button = button("", lit, false);
        dressSymbol(button, glyph, color, lit);
        return button;
    }

    /** Lo stesso, per ciò che spegne. */
    public Button dangerSymbol(String glyph) {
        Button button = symbol(glyph, DANGER_TEXT, false);
        button.setBackground(button("", false, true).getBackground());
        return button;
    }

    public void dressSymbol(Button button, String glyph, int color, boolean lit) {
        NexusGlyphDrawable icon = new NexusGlyphDrawable(motion, glyph, color, dp(22));
        Drawable before = button.getCompoundDrawables()[1];
        if (before instanceof NexusGlyphDrawable) icon.follow((NexusGlyphDrawable) before);
        button.setTextSize(0);
        button.setPadding(0, dp(13), 0, dp(13));
        button.setCompoundDrawablePadding(0);
        button.setCompoundDrawables(null, icon, null, null);
        button.setBackground(pressableSurface(lit ? Color.rgb(7, 35, 36) : Color.rgb(5, 17, 18), lit ? Color.argb(60, 101, 221, 218) : Color.argb(26, 132, 190, 192), lit, false));
    }

    public LinearLayout card() {
        LinearLayout card = new LinearLayout(context);
        // In dissolvenza la scheda si disegna direttamente: uno strato fuori schermo per scheda rallenta i telefoni lenti.
        card.forceHasOverlappingRendering(false);
        // I comandi a tutta larghezza arrivano fin dentro il margine: qui non vengono tagliati.
        card.setClipToPadding(false);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(17), dp(13), dp(17), dp(13));
        card.setBackground(withEdgeLight(rounded(SURFACE, 22, Color.argb(30, 75, 231, 233)), 22, false));
        return card;
    }

    /**
     * Filo di luce sul bordo superiore delle superfici: un gradiente orizzontale
     * che svanisce verso gli angoli, come la luce del nucleo su vetro scuro.
     */
    public Drawable withEdgeLight(GradientDrawable base, int radius, boolean strong) {
        GradientDrawable edge = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
            new int[] { Color.TRANSPARENT, Color.argb(strong ? 120 : 64, 120, 236, 233), Color.TRANSPARENT });
        LayerDrawable layers = new LayerDrawable(new Drawable[] { base, edge });
        layers.setLayerHeight(1, Math.max(1, dp(1)));
        layers.setLayerGravity(1, Gravity.TOP | Gravity.FILL_HORIZONTAL);
        layers.setLayerInsetLeft(1, dp(radius));
        layers.setLayerInsetRight(1, dp(radius));
        return layers;
    }

    /**
     * Superficie "vetro" condivisa con la web app: luce dall'alto (gradiente
     * verticale appena più chiaro in cima) e bordo sottile. Stessi token ovunque.
     */
    public GradientDrawable rounded(int fill, int radius, int stroke) {
        GradientDrawable shape = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{ lighten(fill, 10), fill, fill });
        shape.setCornerRadius(dp(radius));
        if (stroke != Color.TRANSPARENT) shape.setStroke(dp(1), stroke);
        return shape;
    }

    public static int lighten(int color, int amount) {
        return Color.argb(Color.alpha(color), Math.min(255, Color.red(color) + amount),
            Math.min(255, Color.green(color) + amount + 2), Math.min(255, Color.blue(color) + amount + 2));
    }

    /** Alone ciano per gli elementi attivi (Android 9+): l'ombra prende il colore dell'accento. */
    public void glow(View view, boolean active) {
        view.setElevation(active ? dp(10) : 0);
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            view.setOutlineAmbientShadowColor(active ? ACCENT : Color.BLACK);
            view.setOutlineSpotShadowColor(active ? ACCENT : Color.BLACK);
        }
    }

    public View divider() {
        View line = new View(context);
        // Separatore che sfuma ai lati invece di una riga piena.
        line.setBackground(new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
            new int[] { Color.TRANSPARENT, Color.argb(40, 132, 190, 192), Color.TRANSPARENT }));
        line.setLayoutParams(new LinearLayout.LayoutParams(-1, dp(1)));
        return line;
    }

    /** Barra di avanzamento a fascio luminoso che si riempie all'ingresso. */
    public LinearLayout progress(int percent) {
        LinearLayout track = new LinearLayout(context);
        track.setBackground(rounded(Color.rgb(9, 29, 30), 999, Color.TRANSPARENT));
        LinearLayout fill = new LinearLayout(context);
        GradientDrawable beam = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
            new int[] { Color.argb(150, 75, 231, 233), ACCENT, Color.rgb(214, 250, 249) });
        beam.setCornerRadius(dp(999));
        fill.setBackground(beam);
        // La parte piena è un peso su 100: giusta a ogni larghezza, anche se la barra non è ancora sullo schermo.
        float share = Math.max(3, Math.min(100, percent));
        track.setWeightSum(100);
        track.addView(fill, new LinearLayout.LayoutParams(0, dp(3), motion.enabled() ? 0 : share));
        LinearLayout holder = new LinearLayout(context);
        holder.setPadding(0, 0, 0, dp(8));
        holder.addView(track, new LinearLayout.LayoutParams(-1, dp(3)));
        if (motion.enabled()) {
            ValueAnimator reveal = ValueAnimator.ofFloat(0, share);
            reveal.setDuration(motion.duration(NexusMotion.CURSOR_PULSE));
            reveal.setInterpolator(motion.standard());
            reveal.addUpdateListener(animation -> {
                LinearLayout.LayoutParams animated = (LinearLayout.LayoutParams) fill.getLayoutParams();
                animated.weight = (float) animation.getAnimatedValue();
                fill.setLayoutParams(animated);
            });
            reveal.start();
        }
        return holder;
    }

    /** Riga etichetta/valore; il valore è raggiungibile col tag "value:" + etichetta. */
    public LinearLayout infoRow(String label, String value) {
        LinearLayout row = new LinearLayout(context);
        row.setPadding(0, dp(7), 0, dp(7));
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = text(label, 13, MUTED);
        TextView statusValue = medium(text(value, 13, TEXT));
        statusValue.setTag("value:" + label);
        // TalkBack legge etichetta e valore come un'unica voce, nell'ordine visivo.
        if (android.os.Build.VERSION.SDK_INT >= 28) row.setScreenReaderFocusable(true);
        if (context.getResources().getConfiguration().fontScale >= 1.5f) {
            row.setOrientation(LinearLayout.VERTICAL);
            row.addView(name, new LinearLayout.LayoutParams(-1, -2));
            statusValue.setPadding(0, dp(3), 0, 0);
            row.addView(statusValue, new LinearLayout.LayoutParams(-1, -2));
            return row;
        }
        statusValue.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        // L'etichetta prende lo spazio che le serve; va a capo solo il valore, se è lungo.
        name.setMaxWidth(dp(190));
        name.setPadding(0, 0, dp(12), 0);
        row.addView(name, new LinearLayout.LayoutParams(-2, -2));
        row.addView(statusValue, new LinearLayout.LayoutParams(0, -2, 1));
        return row;
    }

    /** Titoletto e scheda di un gruppo: gerarchia uguale in Sistema e Notifiche. Restituisce la scheda da riempire. */
    public LinearLayout group(LinearLayout parent, String title) {
        TextView heading = eyebrow(title);
        heading.setTag("group:" + title);
        heading.setPadding(0, dp(20), 0, dp(9));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        parent.addView(heading);
        LinearLayout card = card();
        parent.addView(card, new LinearLayout.LayoutParams(-1, -2));
        return card;
    }

    /** Titoletto con un dato accanto, più tenue: «Aperte sul PC   3 app, 2,1 GB». */
    public CharSequence counted(String title, String detail) {
        android.text.SpannableString text = new android.text.SpannableString(detail.isEmpty() ? title : title + "   " + detail);
        text.setSpan(new android.text.style.ForegroundColorSpan(MUTED), title.length(), text.length(), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        text.setSpan(new android.text.style.RelativeSizeSpan(.9f), title.length(), text.length(), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return text;
    }

    /** Posto per una scheda che arriva o cambia dopo: la pagina scorre invece di saltare. */
    public LinearLayout slot(LinearLayout parent) {
        GlideSlot slot = new GlideSlot(this);
        parent.addView(slot, new LinearLayout.LayoutParams(-1, -2));
        return slot;
    }

    /** Il titolo in cima alla pagina sta vicino alle schede di navigazione, come la prima scheda delle altre sezioni. */
    public void settleTop(LinearLayout page) {
        View first = page.getChildAt(0);
        if (first instanceof TextView) first.setPadding(0, dp(4), 0, first.getPaddingBottom());
    }

    public LinearLayout.LayoutParams wrapBlock() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(0, dp(6), 0, dp(6));
        return params;
    }

    /** Colonna con margine sinistro, per righe a più elementi affiancati. */
    public LinearLayout.LayoutParams spaced(int width, int height, float weight, int gap) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(width, height, weight);
        params.setMargins(dp(gap), 0, 0, 0);
        return params;
    }

    /** Pulsante Nexus: feedback aptico al tocco, spento ma leggibile se disattivato. */
    private static final class NexusButton extends Button {
        NexusButton(Context context) { super(context); }
        /** Icona accanto alla parola: il gruppo è centrato, l'icona non resta appesa al bordo. */
        @Override protected void onDraw(Canvas canvas) {
            Drawable icon = getCompoundDrawables()[0];
            Layout lines = getLayout();
            if (icon != null && lines != null && (getGravity() & Gravity.HORIZONTAL_GRAVITY_MASK) == Gravity.CENTER_HORIZONTAL) {
                float widest = 0;
                for (int line = 0; line < lines.getLineCount(); line++) widest = Math.max(widest, lines.getLineWidth(line));
                int shift = Math.max(0, Math.round((getWidth() - getCompoundPaddingLeft() - getCompoundPaddingRight() - widest) / 2f));
                Rect bounds = icon.getBounds();
                if (bounds.left != shift) icon.setBounds(shift, bounds.top, shift + bounds.width(), bounds.bottom);
            }
            super.onDraw(canvas);
        }
        @Override public boolean performClick() { performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); return super.performClick(); }
        @Override public void setEnabled(boolean enabled) { super.setEnabled(enabled); setAlpha(enabled ? 1f : .44f); }
    }
}
