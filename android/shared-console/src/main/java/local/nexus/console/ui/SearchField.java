package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.TransitionDrawable;
import android.os.Build;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;

/**
 * Campo di ricerca di Control. Toccato si accende (bordo e lente) e apre la ricerca; il tasto della tastiera conferma
 * il primo risultato; la croce svuota il testo e, a campo vuoto, esce. Se la tastiera scende la ricerca resta com'è.
 */
@SuppressLint("ViewConstructor")
public final class SearchField extends LinearLayout {
    public interface Listener {
        void onQuery(String text);
        /** La ricerca si apre (campo toccato) o si chiude (vuoto e senza tastiera). */
        void onActive(boolean active);
        /** Tasto di conferma della tastiera. */
        void onSubmit();
    }

    private final EditText input;
    private final ImageView clear;
    private final Listener listener;
    private final TransitionDrawable surface, lens;
    private final int fadeMs;
    private boolean active, keyboard;

    public SearchField(NexusUi ui, String description, Listener listener) {
        super(ui.context());
        this.listener = listener;
        fadeMs = ui.motion().enabled() ? (int) ui.motion().duration(NexusMotion.CONTENT_SWAP) : 0;
        setGravity(Gravity.CENTER_VERTICAL);
        setPadding(ui.dp(17), 0, ui.dp(5), 0);
        setMinimumHeight(ui.dp(54));
        GradientDrawable lit = ui.rounded(NexusUi.lighten(NexusUi.SURFACE, 6), 19, Color.argb(170, 120, 236, 233));
        lit.setStroke(Math.max(1, Math.round(1.5f * ui.dp(1))), Color.argb(170, 120, 236, 233));
        surface = new TransitionDrawable(new Drawable[] {
            ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, 19, Color.argb(34, 132, 190, 192)), 19, false), lit });
        setBackground(surface);
        lens = new TransitionDrawable(new Drawable[] {
            new NexusGlyphDrawable(ui.motion(), "search", Color.rgb(140, 184, 186), ui.dp(21)),
            new NexusGlyphDrawable(ui.motion(), "search", NexusUi.ACCENT, ui.dp(21)) });
        lens.setCrossFadeEnabled(true);
        ImageView lensView = new ImageView(ui.context());
        lensView.setImageDrawable(lens);
        lensView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(lensView, new LayoutParams(ui.dp(21), ui.dp(21)));
        input = new EditText(ui.context());
        input.setTypeface(ui.text("", 16, NexusUi.TEXT).getTypeface());
        input.setTextSize(16);
        input.setTextColor(NexusUi.TEXT);
        input.setHintTextColor(NexusUi.MUTED);
        input.setBackground(null);
        input.setPadding(ui.dp(13), ui.dp(12), ui.dp(8), ui.dp(12));
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN);
        input.setHighlightColor(Color.argb(90, 101, 221, 218));
        if (Build.VERSION.SDK_INT >= 29) {
            GradientDrawable cursor = new GradientDrawable();
            cursor.setColor(NexusUi.ACCENT);
            cursor.setCornerRadius(ui.dp(1));
            cursor.setSize(ui.dp(2), ui.dp(20));
            input.setTextCursorDrawable(cursor);
        }
        input.setContentDescription(description);
        addView(input, new LayoutParams(0, -2, 1));
        clear = new ImageView(ui.context());
        clear.setImageDrawable(new NexusGlyphDrawable(ui.motion(), "close-app", Color.rgb(176, 214, 214), ui.dp(18)));
        clear.setScaleType(ImageView.ScaleType.CENTER);
        clear.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 15, Color.TRANSPARENT), Color.rgb(13, 38, 40), 15, false));
        clear.setOnClickListener(view -> { if (input.length() > 0) input.setText(""); else close(); });
        clear.setVisibility(INVISIBLE);
        addView(clear, new LayoutParams(ui.dp(48), ui.dp(48)));
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) { }
            @Override public void afterTextChanged(Editable text) {
                describeClear();
                if (text.length() > 0) setActive(true);
                listener.onQuery(text.toString());
            }
        });
        // Con una tastiera fisica il fuoco ci passa da solo: la ricerca si apre toccando o scrivendo, non attraversandola.
        input.setOnFocusChangeListener((view, focused) -> { if (focused && view.isInTouchMode()) setActive(true); });
        // Già a fuoco dopo una chiusura: toccarlo di nuovo riapre la ricerca.
        input.setOnClickListener(view -> { setActive(true); input.setCursorVisible(true); });
        input.setOnEditorActionListener((view, action, event) -> { hideKeyboard(); listener.onSubmit(); return true; });
        setOnClickListener(view -> {
            input.requestFocus();
            setActive(true);
            input.setCursorVisible(true);
            keyboard().showSoftInput(input, 0);
        });
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        // Il campo ha già la sua luce: il velo grigio squadrato che Android disegna sul fuoco la coprirebbe.
        setDefaultFocusHighlightEnabled(false);
        input.setDefaultFocusHighlightEnabled(false);
        describeClear();
    }

    public void setHint(String hint) { if (!hint.contentEquals(input.getHint() == null ? "" : input.getHint())) input.setHint(hint); }

    public boolean active() { return active; }

    /** La tastiera è alzata su questo campo. */
    public boolean typing() { return keyboard; }

    /** Esce dalla ricerca: testo, tastiera e luce si spengono insieme. */
    public void close() {
        // Prima si spegne, poi si svuota: l'elenco che esce non cambia sotto gli occhi.
        setActive(false);
        if (input.length() > 0) input.setText("");
        hideKeyboard();
    }

    /**
     * La tastiera scende con la sua animazione. Togliere subito il fuoco al campo la faceva sparire di colpo, anche nel
     * mezzo del gesto Indietro: il fuoco si lascia solo quando è già scesa.
     */
    public void hideKeyboard() {
        if (keyboard || Build.VERSION.SDK_INT < 30) keyboard().hideSoftInputFromWindow(getWindowToken(), 0);
        removeCallbacks(release);
        postDelayed(release, KEYBOARD_MS);
    }

    private static final long KEYBOARD_MS = 420L;
    private final Runnable release = this::releaseFocus;

    private void releaseFocus() { if (!keyboard) input.clearFocus(); }

    private InputMethodManager keyboard() { return (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE); }

    private void describeClear() { clear.setContentDescription(input.length() > 0 ? "Svuota la ricerca" : "Chiudi la ricerca"); }

    private void setActive(boolean value) {
        if (active == value) return;
        active = value;
        input.setCursorVisible(value);
        if (value) removeCallbacks(release);
        clear.setVisibility(value ? VISIBLE : INVISIBLE);
        if (value) { surface.startTransition(fadeMs); lens.startTransition(fadeMs); }
        else { surface.reverseTransition(fadeMs); lens.reverseTransition(fadeMs); }
        listener.onActive(value);
    }

    @Override public WindowInsets onApplyWindowInsets(WindowInsets insets) {
        if (Build.VERSION.SDK_INT >= 30) {
            boolean shown = insets.isVisible(WindowInsets.Type.ime());
            // Senza tastiera il cursore non lampeggia a vuoto; il campo resta acceso con i suoi risultati.
            if (keyboard != shown) input.setCursorVisible(active && shown);
            keyboard = shown;
        }
        return super.onApplyWindowInsets(insets);
    }
}