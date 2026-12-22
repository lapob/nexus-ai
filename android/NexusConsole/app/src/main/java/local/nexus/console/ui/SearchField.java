package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;

import java.util.function.Consumer;

/** Campo di ricerca di Control: lente, testo e, appena si scrive, il pulsante per svuotarlo. */
@SuppressLint("ViewConstructor")
public final class SearchField extends LinearLayout {
    private final EditText input;

    public SearchField(NexusUi ui, String description, Consumer<String> changed) {
        super(ui.context());
        setGravity(Gravity.CENTER_VERTICAL);
        setPadding(ui.dp(15), 0, ui.dp(4), 0);
        setMinimumHeight(ui.dp(50));
        setBackground(ui.withEdgeLight(ui.rounded(NexusUi.SURFACE, 18, Color.argb(34, 132, 190, 192)), 18, false));
        ImageView lens = new ImageView(ui.context());
        lens.setImageDrawable(new NexusGlyphDrawable(ui.motion(), "search", Color.rgb(140, 184, 186), ui.dp(20)));
        lens.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(lens, new LayoutParams(ui.dp(20), ui.dp(20)));
        input = new EditText(ui.context());
        input.setTypeface(ui.text("", 15, NexusUi.TEXT).getTypeface());
        input.setTextSize(15);
        input.setTextColor(NexusUi.TEXT);
        input.setHintTextColor(NexusUi.MUTED);
        input.setBackground(null);
        input.setPadding(ui.dp(11), ui.dp(10), ui.dp(8), ui.dp(10));
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setImeOptions(EditorInfo.IME_ACTION_SEARCH | EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN);
        input.setHighlightColor(Color.argb(90, 101, 221, 218));
        input.setContentDescription(description);
        addView(input, new LayoutParams(0, -2, 1));
        ImageView clear = new ImageView(ui.context());
        clear.setImageDrawable(new NexusGlyphDrawable(ui.motion(), "close-app", Color.rgb(176, 214, 214), ui.dp(18)));
        clear.setScaleType(ImageView.ScaleType.CENTER);
        clear.setContentDescription("Svuota la ricerca");
        clear.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 15, Color.TRANSPARENT), Color.rgb(13, 38, 40), 15, false));
        clear.setOnClickListener(view -> clear());
        clear.setVisibility(GONE);
        addView(clear, new LayoutParams(ui.dp(46), ui.dp(46)));
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) { }
            @Override public void afterTextChanged(Editable text) {
                clear.setVisibility(text.length() > 0 ? VISIBLE : GONE);
                changed.accept(text.toString());
            }
        });
        input.setOnEditorActionListener((view, action, event) -> { hideKeyboard(); return true; });
        setOnClickListener(view -> {
            input.requestFocus();
            ((InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE)).showSoftInput(input, 0);
        });
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void setHint(String hint) { if (!hint.contentEquals(input.getHint() == null ? "" : input.getHint())) input.setHint(hint); }

    public void clear() {
        input.setText("");
        hideKeyboard();
    }

    private void hideKeyboard() {
        input.clearFocus();
        ((InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(getWindowToken(), 0);
    }
}
