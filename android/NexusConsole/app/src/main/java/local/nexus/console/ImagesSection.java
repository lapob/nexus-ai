package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.Base64;
import android.util.LruCache;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.graphics.Rect;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Immagini: crea da testo o a voce, modifica a parole ("rendila notturna"), ingrandisce in 2K, conserva una
 * galleria privata dell'app e condivide col foglio di sistema. Lo stato vive qui e sopravvive alle
 * ricostruzioni della dashboard (rotazione, ritorno da una conferma); le miniature si decodificano fuori
 * dal thread dell'interfaccia.
 */
final class ImagesSection {
    private static final String[][] FORMATS = { { "1024x1024", "Quadrata" }, { "1024x1536", "Verticale" }, { "1536x1024", "Larga" } };
    private static final int GALLERY_LIMIT = 40;
    /**
     * Stili pronti: etichetta, suffisso aggiunto alla descrizione e due colori del campione (anteprima
     * disegnata, nessuna immagine generata per mostrarli: zero GPU spesa solo per i pulsanti).
     */
    private static final String[][] STYLES = {
        { "Libero", "", "#2B3A3B", "#1A2425" },
        { "Foto", ", fotografia realistica, luce naturale, obiettivo 35 mm, dettagli nitidi", "#E8C07A", "#5B7C8A" },
        { "Cinema", ", fotogramma cinematografico, luce drammatica, profondità di campo, color grading", "#F08A4B", "#1E3A5F" },
        { "Acquerello", ", acquerello su carta, pennellate morbide, colori delicati", "#9AD1E8", "#F4C6D6" },
        { "Illustrazione", ", illustrazione digitale pulita, linee nette, colori piatti", "#7BE0C3", "#F7D154" },
        { "Isometrico", ", vista isometrica, diorama 3D, rendering morbido", "#8FA8FF", "#FFB38A" },
        { "Neon", ", atmosfera cyberpunk, luci al neon, riflessi bagnati, notte", "#FF4FD8", "#21E6F2" },
        { "Olio", ", dipinto a olio, pennellate materiche, luce calda", "#C9853B", "#5E3B22" }
    };
    private static final int QUEUE_LIMIT = 4;
    /** Server irraggiungibile o in avvio: la richiesta riparte da sola invece di andare persa (~2 min in tutto). */
    static final long[] RETRY_DELAYS_MS = { 4_000L, 8_000L, 15_000L, 30_000L, 30_000L, 30_000L };
    /** Oltre questa durata un -1 è un timeout di un lavoro forse svolto: ripeterlo raddoppierebbe la GPU. */
    static final long QUICK_FAILURE_MS = 20_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final File directory;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService decoder = Executors.newSingleThreadExecutor();
    private final LruCache<String, Bitmap> thumbnails = new LruCache<>(GALLERY_LIMIT);

    private String draft = "";
    private String size = "1024x1024";
    private File current;
    private Bitmap currentBitmap;
    private boolean editing;
    private boolean busy;
    private java.util.function.Consumer<Boolean> onWorking;
    private long startedAt;
    private String busyLabel = "";
    private String note = "";

    private EditText input;
    private TextView status;
    private ImageView preview;
    private ImageView original;
    private LinearLayout composerCard;
    private TextView beforeBadge;
    private Button compare;
    private boolean peeking;
    private File originalFor;
    private boolean galleryExpanded;
    private boolean progressShown;
    private static final int GALLERY_COLUMNS = 4;
    private static final int GALLERY_PREVIEW = 8;
    private LinearLayout resultCard;
    private LinearLayout gallery;
    private LinearLayout galleryCard;
    private Button create;
    private Button dictate;
    private final List<Button> formatButtons = new ArrayList<>();
    private final List<Button> actionButtons = new ArrayList<>();
    private final List<Button> styleButtons = new ArrayList<>();
    private String style = "Libero";
    /** Richieste in attesa mentre il server disegna: partono da sole, una dopo l'altra. */
    private final java.util.ArrayDeque<Object[]> queue = new java.util.ArrayDeque<>();
    private int retryAttempt;
    private long retryAt;
    /** Versione scelta per il confronto (tieni premuta una versione); null = l'immediata origine. */
    private File compareBase;
    private LinearLayout versions;
    private TextView versionsTitle;
    private MaskView mask;
    private Button zone;
    private Button editAction;
    private boolean masking;

    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (!busy) return;
            long now = System.currentTimeMillis();
            if (status != null) status.setText(retryAt > now
                ? String.format(Locale.ITALIAN, "Server non raggiungibile · riprovo tra %d s%s", (retryAt - now + 999) / 1000, queueSuffix())
                : String.format(Locale.ITALIAN, "%s… %d s%s", busyLabel, (now - startedAt) / 1000, queueSuffix()));
            // Uscito dall'app mentre disegna: una notifica silenziosa con il tempo che scorre; rientrando sparisce.
            boolean background = !ConsoleNotifications.appInForeground;
            if (background && !progressShown) progressShown = ConsoleNotifications.showImageProgress(ui.context(), busyLabel + queueSuffix(), startedAt);
            else if (!background && progressShown) { ConsoleNotifications.cancelImageProgress(ui.context()); progressShown = false; }
            main.postDelayed(this, 500);
        }
    };

    ImagesSection(NexusUi ui, ConsoleSession session) {
        this.ui = ui;
        this.session = session;
        directory = new File(ui.context().getFilesDir(), "images");
        //noinspection ResultOfMethodCallIgnored
        directory.mkdirs();
        List<File> files = galleryFiles();
        current = files.isEmpty() ? null : files.get(0);
    }

    // #region Costruzione

    void build(LinearLayout panel) {
        Context context = ui.context();
        LinearLayout composer = ui.card();
        composerCard = composer;
        TextView title = ui.bold(ui.text("Crea un'immagine", 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(10));
        composer.addView(title);

        input = new EditText(context);
        input.setText(draft);
        input.setSelection(draft.length());
        input.setTextColor(NexusUi.TEXT);
        input.setHintTextColor(Color.argb(150, 171, 186, 187));
        input.setTextSize(15);
        input.setMinLines(2);
        input.setMaxLines(5);
        input.setGravity(Gravity.TOP | Gravity.START);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setBackground(ui.pressable(ui.rounded(NexusUi.BG, 16, Color.argb(40, 120, 236, 233)), NexusUi.BG, 16, false));
        input.setPadding(ui.dp(14), ui.dp(12), ui.dp(14), ui.dp(12));
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) { }
            @Override public void afterTextChanged(Editable s) { draft = s.toString(); }
        });
        composer.addView(input, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout formats = new LinearLayout(context);
        formats.setPadding(0, ui.dp(10), 0, 0);
        formatButtons.clear();
        for (String[] format : FORMATS) {
            Button button = ui.button(format[1], false, false);
            button.setTextSize(13);
            button.setMinHeight(ui.dp(40));
            button.setMinimumHeight(ui.dp(40));
            button.setTag(format[0]);
            button.setOnClickListener(v -> { size = format[0]; refresh(); });
            formatButtons.add(button);
            formats.addView(button, formatButtons.size() == 1 ? new LinearLayout.LayoutParams(0, -2, 1) : ui.spaced(0, -2, 1, 6));
        }
        composer.addView(formats);

        // Stili pronti: scorrono in orizzontale, ognuno con un piccolo campione di colore.
        android.widget.HorizontalScrollView styleScroll = new android.widget.HorizontalScrollView(context);
        styleScroll.setHorizontalScrollBarEnabled(false);
        styleScroll.setHorizontalFadingEdgeEnabled(true);
        styleScroll.setFadingEdgeLength(ui.dp(20));
        styleScroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        LinearLayout styleRow = new LinearLayout(context);
        styleButtons.clear();
        for (String[] item : STYLES) {
            Button chip = ui.button(item[0], false, false);
            chip.setTextSize(13);
            chip.setAllCaps(false);
            chip.setMinHeight(ui.dp(38));
            chip.setMinimumHeight(ui.dp(38));
            chip.setPadding(ui.dp(12), 0, ui.dp(14), 0);
            chip.setTag(item[0]);
            android.graphics.drawable.GradientDrawable swatch = new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR, new int[] { Color.parseColor(item[2]), Color.parseColor(item[3]) });
            swatch.setShape(android.graphics.drawable.GradientDrawable.OVAL);
            swatch.setSize(ui.dp(14), ui.dp(14));
            swatch.setStroke(ui.dp(1), Color.argb(90, 255, 255, 255));
            chip.setCompoundDrawablesRelativeWithIntrinsicBounds(swatch, null, null, null);
            chip.setCompoundDrawablePadding(ui.dp(8));
            chip.setContentDescription("Stile " + item[0]);
            chip.setOnClickListener(v -> { style = item[0]; refresh(); });
            styleButtons.add(chip);
            LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(-2, -2);
            if (styleButtons.size() > 1) chipParams.leftMargin = ui.dp(6);
            styleRow.addView(chip, chipParams);
        }
        styleScroll.addView(styleRow);
        LinearLayout.LayoutParams styleParams = new LinearLayout.LayoutParams(-1, -2);
        styleParams.topMargin = ui.dp(8);
        composer.addView(styleScroll, styleParams);

        LinearLayout row = new LinearLayout(context);
        row.setPadding(0, ui.dp(10), 0, 0);
        Button voice = ui.action("Detta", "mic", NexusUi.ACCENT, false, false);
        dictate = voice;
        voice.setContentDescription("Detta la descrizione con il microfono della tastiera");
        voice.setOnClickListener(v -> listen());
        create = ui.action("Crea", "create", NexusUi.ACCENT, true, false);
        create.setOnClickListener(v -> submit());
        // Etichette su una sola riga: a capo il pulsante cresceva e il bordo inferiore risultava tagliato.
        create.setMaxLines(1);
        create.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(voice, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(create, ui.spaced(0, -2, 1.5f, 8));
        composer.addView(row);

        status = ui.text(note, 13, NexusUi.MUTED);
        status.setPadding(0, ui.dp(8), 0, 0);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        composer.addView(status);
        panel.addView(composer, ui.wrapBlock());

        resultCard = ui.card();
        // Immagine e, sopra, l'originale di una modifica: tenendo premuto si vede com'era prima.
        FrameLayout stage = new FrameLayout(context);
        preview = new ImageView(context);
        preview.setAdjustViewBounds(true);
        preview.setScaleType(ImageView.ScaleType.FIT_CENTER);
        preview.setBackground(ui.rounded(NexusUi.BG, 18, Color.TRANSPARENT));
        preview.setClipToOutline(true);
        stage.addView(preview, new FrameLayout.LayoutParams(-1, -2));
        original = new ImageView(context);
        original.setScaleType(ImageView.ScaleType.FIT_CENTER);
        original.setBackground(ui.rounded(NexusUi.BG, 18, Color.TRANSPARENT));
        original.setClipToOutline(true);
        original.setAlpha(0f);
        original.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        // Altezza presa dall'anteprima: con MATCH_PARENT in un contenitore a contenuto, l'originale imponeva
        // la sua altezza naturale e lasciava una fascia vuota sotto l'immagine.
        stage.addView(original, new FrameLayout.LayoutParams(-1, 0));
        preview.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int height = bottom - top;
            FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) original.getLayoutParams();
            if (params.height != height) original.post(() -> { params.height = height; original.setLayoutParams(params); });
        });
        TextView badge = ui.bold(ui.text("PRIMA", 11, NexusUi.TEXT));
        badge.setLetterSpacing(.14f);
        badge.setBackground(ui.rounded(Color.argb(190, 3, 12, 13), 10, Color.argb(70, 120, 236, 233)));
        badge.setPadding(ui.dp(10), ui.dp(5), ui.dp(10), ui.dp(5));
        badge.setAlpha(0f);
        beforeBadge = badge;
        FrameLayout.LayoutParams badgeParams = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.START);
        badgeParams.setMargins(ui.dp(10), ui.dp(10), 0, 0);
        stage.addView(badge, badgeParams);
        // Zona da modificare: si disegna col dito sopra l'immagine (solo in modalità Modifica → Zona).
        mask = new MaskView(context, ui.dp(30));
        mask.setVisibility(masking ? View.VISIBLE : View.GONE);
        mask.setContentDescription("Disegna col dito la zona da modificare");
        stage.addView(mask, new FrameLayout.LayoutParams(-1, 0));
        preview.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int height = bottom - top;
            FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) mask.getLayoutParams();
            if (params.height != height) mask.post(() -> { params.height = height; mask.setLayoutParams(params); });
        });
        preview.setOnTouchListener((view, event) -> {
            if (masking || comparisonBase() == null) return false;
            int action = event.getActionMasked();
            if (action == android.view.MotionEvent.ACTION_DOWN) { peek(true); return true; }
            if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) { peek(false); view.performClick(); return true; }
            return true;
        });
        resultCard.addView(stage, new LinearLayout.LayoutParams(-1, -2));
        compare = ui.action("Confronta con l'originale", "compare", NexusUi.ACCENT, false, false);
        compare.setTextSize(13);
        compare.setContentDescription("Mostra o nascondi l'immagine prima della modifica. Puoi anche tenere premuta l'immagine.");
        compare.setOnClickListener(v -> peek(!peeking));
        LinearLayout.LayoutParams compareParams = new LinearLayout.LayoutParams(-1, -2);
        compareParams.topMargin = ui.dp(10);
        resultCard.addView(compare, compareParams);
        zone = ui.action("Disegna la zona", "zone", NexusUi.ACCENT, false, false);
        zone.setTextSize(13);
        zone.setContentDescription("Limita la modifica alla zona che disegni sull'immagine");
        zone.setOnClickListener(v -> toggleMasking());
        LinearLayout.LayoutParams zoneParams = new LinearLayout.LayoutParams(-1, -2);
        zoneParams.topMargin = ui.dp(10);
        resultCard.addView(zone, zoneParams);
        // Storico: tutte le versioni nate dalla stessa immagine, dalla prima all'ultima.
        versionsTitle = ui.eyebrow("VERSIONI");
        versionsTitle.setPadding(0, ui.dp(14), 0, ui.dp(6));
        resultCard.addView(versionsTitle);
        android.widget.HorizontalScrollView versionScroll = new android.widget.HorizontalScrollView(context);
        versionScroll.setHorizontalScrollBarEnabled(false);
        versionScroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        versions = new LinearLayout(context);
        versionScroll.addView(versions);
        resultCard.addView(versionScroll, new LinearLayout.LayoutParams(-1, -2));
        // Griglia 2×2: quattro pulsanti affiancati lasciavano al testo una colonna di una lettera.
        actionButtons.clear();
        LinearLayout first = new LinearLayout(context);
        first.setPadding(0, ui.dp(12), 0, 0);
        editAction = actionButton("Modifica", "edit", "Modifica l'immagine a parole", v -> startEdit());
        first.addView(editAction, new LinearLayout.LayoutParams(0, -2, 1));
        first.addView(actionButton("2K", "upscale", "Ingrandisci in 2K", v -> upscale()), ui.spaced(0, -2, 1, 8));
        resultCard.addView(first);
        LinearLayout second = new LinearLayout(context);
        second.setPadding(0, ui.dp(8), 0, 0);
        second.addView(actionButton("Invia", "share", "Condividi l'immagine", v -> share()), new LinearLayout.LayoutParams(0, -2, 1));
        if (Build.VERSION.SDK_INT >= 29)
            second.addView(actionButton("Salva", "download", "Salva nella Galleria del telefono", v -> saveToPhotos()), ui.spaced(0, -2, 1, 8));
        resultCard.addView(second);
        panel.addView(resultCard, ui.wrapBlock());

        galleryCard = ui.card();
        TextView galleryTitle = ui.eyebrow("GALLERIA");
        galleryTitle.setPadding(0, 0, 0, ui.dp(8));
        galleryCard.addView(galleryTitle);
        // Griglia a quattro colonne: le prime due righe, poi "Mostra tutte".
        gallery = new LinearLayout(context);
        gallery.setOrientation(LinearLayout.VERTICAL);
        galleryCard.addView(gallery, new LinearLayout.LayoutParams(-1, -2));
        panel.addView(galleryCard, ui.wrapBlock());

        refresh();
        renderGallery();
        showCurrent();
    }

    private long lastWarm = -120_000L;

    /**
     * La scheda Immagini diventa visibile: il server prepara generatore e GPU, così la prima immagine è rapida.
     * Al massimo ogni 90 s: la dashboard si ridisegna di continuo e restare sulla scheda non deve tenere la GPU per sempre.
     */
    void onShown() {
        long now = android.os.SystemClock.elapsedRealtime();
        if (busy || now - lastWarm < 90_000L) return;
        lastWarm = now;
        session.warmImages();
    }

    private Button actionButton(String label, String glyph, String description, View.OnClickListener listener) {
        Button button = ui.action(label, glyph, NexusUi.ACCENT, false, false);
        button.setTextSize(14);
        button.setSingleLine(true);
        button.setContentDescription(description);
        button.setOnClickListener(listener);
        actionButtons.add(button);
        return button;
    }

    /** Stato dei controlli senza ricostruire le viste. */
    private void refresh() {
        if (input == null) return;
        boolean canEdit = editing && current != null;
        input.setHint(canEdit ? "Cosa cambio? Per esempio: rendila notturna" : "Descrivi l'immagine: soggetto, luogo, stile, luce…");
        // Mentre il server disegna si può già scrivere la prossima: va in coda e parte da sola.
        input.setEnabled(!busy || queue.size() < QUEUE_LIMIT);
        create.setText(busy ? "Metti in coda" : canEdit ? (masking ? "Modifica zona" : "Modifica") : "Crea");
        create.setContentDescription(!busy && canEdit && masking ? "Modifica solo la zona disegnata" : null);
        ui.decorateButton(create, busy || !canEdit ? "create" : masking ? "zone" : "edit", NexusUi.ACCENT);
        create.setEnabled(!busy || queue.size() < QUEUE_LIMIT);
        for (Button chip : styleButtons) {
            boolean selected = chip.getTag().equals(style);
            chip.setSelected(selected);
            chip.setTextColor(selected ? NexusUi.TEXT : Color.rgb(153, 188, 189));
            chip.setBackground(ui.pressableSurface(selected ? Color.rgb(7, 35, 36) : Color.rgb(5, 17, 18),
                selected ? Color.argb(110, 101, 221, 218) : Color.argb(26, 132, 190, 192), selected, false));
            if (Build.VERSION.SDK_INT >= 30) chip.setStateDescription(selected ? "selezionato" : null);
        }
        if (zone != null) {
            zone.setVisibility(canEdit ? View.VISIBLE : View.GONE);
            zone.setText(masking ? (mask != null && mask.hasStrokes() ? "Cancella la zona" : "Annulla la zona") : "Disegna la zona");
            zone.setEnabled(!busy);
        }
        if (!canEdit && masking) setMasking(false);
        // Il pulsante è un interruttore: in modalità Modifica (anche aperta da una foto condivisa) deve dirlo,
        // altrimenti toccarlo per "modificare" la spegneva di nascosto, zona compresa.
        if (editAction != null) {
            editAction.setText(canEdit ? "Annulla" : "Modifica");
            ui.decorateButton(editAction, canEdit ? "close-app" : "edit", NexusUi.ACCENT);
            editAction.setContentDescription(canEdit ? "Esci dalla modifica e torna a creare" : "Modifica l'immagine a parole");
            editAction.setSelected(canEdit);
        }
        for (Button button : formatButtons) {
            boolean selected = button.getTag().equals(size);
            button.setSelected(selected);
            button.setEnabled(!busy && !canEdit);
            button.setTextColor(selected ? NexusUi.TEXT : Color.rgb(153, 188, 189));
            button.setBackground(ui.pressableSurface(selected ? Color.rgb(7, 35, 36) : Color.rgb(5, 17, 18),
                selected ? Color.argb(110, 101, 221, 218) : Color.argb(26, 132, 190, 192), selected, false));
            if (Build.VERSION.SDK_INT >= 30) button.setStateDescription(selected ? "selezionato" : null);
        }
        if (!busy && status != null) status.setText(note);
        resultCard.setVisibility(current == null ? View.GONE : View.VISIBLE);
        galleryCard.setVisibility(galleryFiles().size() > 1 ? View.VISIBLE : View.GONE);
        for (Button button : actionButtons) button.setEnabled(!busy);
        if (dictate != null) dictate.setEnabled(!busy);
    }

    // #endregion

    // #region Azioni

    /** Dalla scorciatoia "Crea immagine": testo pronto con la tastiera aperta. */
    void focusComposer() {
        if (input == null) return;
        // Il campo è nel primo riquadro: se la sezione è scorsa più in basso restava sotto la barra delle sezioni.
        android.widget.ScrollView scroller = scroller();
        if (scroller != null && scroller.getScrollY() > 0) scroller.smoothScrollTo(0, 0);
        input.requestFocus();
        input.post(() -> {
            InputMethodManager keyboard = ui.context().getSystemService(InputMethodManager.class);
            if (keyboard != null) keyboard.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
        });
    }

    /**
     * Dettatura: Control non cattura mai audio (contratto di sicurezza), quindi la voce passa dal
     * microfono della tastiera di sistema. Apre la tastiera sul campo e spiega dove toccare.
     */
    void listen() {
        if (busy) return;
        note = "Tocca il microfono della tastiera e descrivi l'immagine, poi Crea.";
        refresh();
        focusComposer();
    }

    /**
     * Scorciatoia "Ripeti l'ultima": una nuova variante dell'immagine più recente, stessa descrizione e
     * formato ma nuovo seme. Se il server è occupato va in coda; se non c'è nulla da ripetere apre il campo.
     */
    void repeatLast() {
        List<File> files = galleryFiles();
        if (files.isEmpty()) {
            note = "Nessuna immagine da ripetere: descrivine una e premi Crea.";
            refresh();
            focusComposer();
            return;
        }
        File last = files.get(0);
        String prompt = promptOf(last);
        String label = "Ripeto l'ultima immagine";
        try {
            JSONObject body = ConsoleSession.json("prompt", prompt, "size", sizeOf(last));
            if (busy) {
                if (queue.size() >= QUEUE_LIMIT) return;
                queue.add(new Object[] { body, label, prompt, null });
                Toast.makeText(ui.context(), String.format(Locale.ITALIAN, "In coda: %d", queue.size()), Toast.LENGTH_SHORT).show();
                refresh();
                return;
            }
            if (editing) { editing = false; setMasking(false); }
            run(body, label, prompt, null);
        } catch (Exception error) {
            note = "Ultima immagine non leggibile.";
            refresh();
        }
    }

    private void startEdit() {
        if (busy || current == null) return;
        editing = !editing;
        if (!editing) setMasking(false);
        note = editing ? "Scrivi o detta la modifica: luce, stagione, stile, colori… Con «Disegna la zona» cambia solo una parte." : "";
        refresh();
        if (editing) focusComposer();
    }

    /** Zona: prima pressione apre il disegno; con tratti presenti li cancella; senza tratti chiude. */
    private void toggleMasking() {
        if (busy || current == null) return;
        if (masking && mask != null && mask.hasStrokes()) { mask.clear(); refresh(); return; }
        setMasking(!masking);
        if (masking) {
            hideKeyboard();
            note = "Disegna col dito sulla parte da cambiare, poi scrivi la modifica.";
            revealPreview();
        }
        refresh();
    }

    private void setMasking(boolean value) {
        masking = value;
        if (mask == null) return;
        if (!value) mask.clear();
        mask.setVisibility(value ? View.VISIBLE : View.GONE);
        mask.setOnStrokesChanged(this::refresh);
    }

    private void submit() {
        if (busy && queue.size() >= QUEUE_LIMIT) return;
        String text = draft.trim();
        boolean edit = editing && current != null;
        if (text.isEmpty()) {
            note = edit ? "Scrivi cosa cambiare, per esempio: rendila notturna." : "Descrivi l'immagine da creare.";
            refresh();
            return;
        }
        String prompt = text + styleSuffix();
        try {
            JSONObject body = ConsoleSession.json("prompt", prompt, "size", edit ? sizeOf(current) : size);
            boolean zoned = false;
            if (edit) {
                body.put("mode", "edit");
                body.put("base", promptOf(current));
                body.put("image", base64(current));
                String zoneMask = masking && mask != null ? mask.export(bounds(current)) : null;
                if (zoneMask != null) { body.put("mask", zoneMask); zoned = true; }
            }
            String label = zoned ? "Modifico la zona" : edit ? "Modifico l'immagine" : "Creo l'immagine";
            if (busy) {
                queue.add(new Object[] { body, label, prompt, edit ? current : null });
                draft = "";
                if (input != null) input.setText("");
                if (edit) { editing = false; setMasking(false); }
                progressShown = false; // la notifica in background si aggiorna con la coda
                Toast.makeText(ui.context(), String.format(Locale.ITALIAN, "In coda: %d", queue.size()), Toast.LENGTH_SHORT).show();
                refresh();
                return;
            }
            if (edit) setMasking(false);
            run(body, label, prompt, edit ? current : null);
        } catch (Exception error) {
            note = "Immagine di partenza non leggibile.";
            refresh();
        }
    }

    private String styleSuffix() {
        for (String[] item : STYLES) if (item[0].equals(style)) return item[1];
        return "";
    }

    private String queueSuffix() {
        return queue.isEmpty() ? "" : String.format(Locale.ITALIAN, " · %d in coda", queue.size());
    }

    /**
     * Ripetere da soli solo ciò che non è arrivato al server: rete assente o rifiutata in fretta (-1 rapido)
     * oppure gateway/servizio momentaneamente giù (502/503/504). Un 4xx o un timeout lungo non si ripetono.
     */
    static boolean shouldRetry(int code, long elapsedMs, int attempt) {
        if (attempt >= RETRY_DELAYS_MS.length) return false;
        return (code == -1 && elapsedMs < QUICK_FAILURE_MS) || code == 502 || code == 503 || code == 504;
    }

    /** Fine di un lavoro: parte il prossimo in coda, se c'è. */
    private void runNextQueued() {
        Object[] next = queue.poll();
        if (next == null) return;
        File source = (File) next[3];
        run((JSONObject) next[0], (String) next[1], (String) next[2], source != null && source.isFile() ? source : null);
    }

    private void upscale() {
        if (busy || current == null) return;
        try {
            String base = promptOf(current);
            JSONObject body = ConsoleSession.json("prompt", base, "size", sizeOf(current), "mode", "upscale", "base", base, "image", base64(current));
            run(body, "Ingrandisco in 2K", base, current);
        } catch (Exception error) {
            note = "Immagine di partenza non leggibile.";
            refresh();
        }
    }

    /** Avvisa chi disegna il fondale quando una generazione parte o finisce. */
    void setOnWorking(java.util.function.Consumer<Boolean> listener) { onWorking = listener; }

    private void notifyWorking(boolean working) { if (onWorking != null) onWorking.accept(working); }

    private void run(JSONObject body, String label, String fallbackPrompt, File source) {
        busy = true;
        notifyWorking(true);
        busyLabel = label;
        startedAt = System.currentTimeMillis();
        progressShown = false;
        hideKeyboard();
        refresh();
        main.post(ticker);
        session.requestImage(body, (code, image, refined, error) -> {
            busy = false;
            notifyWorking(false);
            main.removeCallbacks(ticker);
            if (progressShown) { ConsoleNotifications.cancelImageProgress(ui.context()); progressShown = false; }
            if (image == null || image.length == 0) {
                if (shouldRetry(code, System.currentTimeMillis() - startedAt, retryAttempt)) {
                    long delay = RETRY_DELAYS_MS[retryAttempt++];
                    // Resta "occupato": le nuove richieste vanno in coda dietro a questa, che riparte da sola.
                    busy = true;
                    retryAt = System.currentTimeMillis() + delay;
                    main.post(ticker);
                    main.postDelayed(() -> { retryAt = 0; run(body, label, fallbackPrompt, source); }, delay);
                    return;
                }
                retryAttempt = 0;
                note = !error.isEmpty() ? error : code == -1 ? "Server non raggiungibile: riprova tra poco." : "Immagine non completata. Riprova.";
                refresh();
                // Server irraggiungibile: inutile svuotare la coda a vuoto, resta per il prossimo Crea.
                if (code != -1) runNextQueued();
                return;
            }
            retryAttempt = 0;
            float seconds = (System.currentTimeMillis() - startedAt) / 1000f;
            try {
                current = save(image, refined.isEmpty() ? fallbackPrompt : refined, source != null && source.isFile() ? source : null);
                currentBitmap = null;
                compareBase = null;
                editing = false;
                draft = "";
                if (input != null) input.setText("");
                note = String.format(Locale.ITALIAN, "Pronta in %.1f s · %s", seconds, dimensions(current));
                // Uscito dall'app mentre disegnava (un 2K dura ~40 s): avviso con l'anteprima, solo a telefono
                // sbloccato (sulla schermata di blocco la versione pubblica non mostra l'immagine).
                if (!ConsoleNotifications.appInForeground) {
                    File ready = current;
                    decoder.execute(() -> {
                        Bitmap thumb = decode(ready, 512);
                        main.post(() -> ConsoleNotifications.showImage(ui.context(), thumb));
                    });
                }
            } catch (Exception failure) {
                note = "Spazio insufficiente per salvare l'immagine.";
            }
            refresh();
            renderGallery();
            showCurrent();
            runNextQueued();
        });
    }

    private void share() {
        if (current == null) return;
        Context context = ui.context();
        try {
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".images", current);
            Intent send = new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri);
            send.setClipData(ClipData.newRawUri("", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(Intent.createChooser(send, "Condividi immagine"));
        } catch (Exception error) {
            Toast.makeText(context, "Condivisione non disponibile.", Toast.LENGTH_SHORT).show();
        }
    }

    /** Copia nella Galleria (Immagini/NexusNXS): nessun permesso su Android 10+. */
    private void saveToPhotos() {
        if (current == null || Build.VERSION.SDK_INT < 29) return;
        Context context = ui.context();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, "NexusNXS-" + current.getName());
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/NexusNXS");
        Uri target = null;
        try {
            target = context.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (target == null) throw new Exception("insert");
            try (OutputStream output = context.getContentResolver().openOutputStream(target)) {
                if (output == null) throw new Exception("stream");
                output.write(Files.readAllBytes(current.toPath()));
            }
            Toast.makeText(context, "Salvata in Immagini › NexusNXS.", Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            if (target != null) try { context.getContentResolver().delete(target, null, null); } catch (Exception ignored) { }
            Toast.makeText(context, "Salvataggio non riuscito.", Toast.LENGTH_SHORT).show();
        }
    }

    private void hideKeyboard() {
        if (input == null) return;
        InputMethodManager keyboard = ui.context().getSystemService(InputMethodManager.class);
        if (keyboard != null) keyboard.hideSoftInputFromWindow(input.getWindowToken(), 0);
    }

    // #endregion

    // #region Galleria e file

    private List<File> galleryFiles() {
        File[] files = directory.listFiles((dir, name) -> name.startsWith("img-") && name.endsWith(".png"));
        List<File> list = files == null ? new ArrayList<>() : new ArrayList<>(Arrays.asList(files));
        list.sort((a, b) -> b.getName().compareTo(a.getName()));
        return list;
    }

    private File save(byte[] image, String prompt, File source) throws Exception {
        File file = new File(directory, "img-" + System.currentTimeMillis() + ".png");
        try (FileOutputStream output = new FileOutputStream(file)) { output.write(image); }
        try (FileOutputStream output = new FileOutputStream(promptFile(file))) { output.write(prompt.getBytes(StandardCharsets.UTF_8)); }
        if (source != null)
            try (FileOutputStream output = new FileOutputStream(sourceFile(file))) { output.write(source.getName().getBytes(StandardCharsets.UTF_8)); }
        List<File> files = galleryFiles();
        for (int index = GALLERY_LIMIT; index < files.size(); index++) {
            thumbnails.remove(files.get(index).getName());
            //noinspection ResultOfMethodCallIgnored
            files.get(index).delete();
            //noinspection ResultOfMethodCallIgnored
            promptFile(files.get(index)).delete();
            //noinspection ResultOfMethodCallIgnored
            sourceFile(files.get(index)).delete();
        }
        ControlWidget.recordImage(ui.context(), file);
        return file;
    }

    private static File promptFile(File image) { return new File(image.getParentFile(), image.getName().replace(".png", ".txt")); }

    private static String promptOf(File image) {
        try { return new String(Files.readAllBytes(promptFile(image).toPath()), StandardCharsets.UTF_8).trim(); }
        catch (Exception error) { return "image"; }
    }

    private static String base64(File image) throws Exception {
        return Base64.encodeToString(Files.readAllBytes(image.toPath()), Base64.NO_WRAP);
    }

    private static int[] bounds(File image) {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(image.getAbsolutePath(), options);
        return new int[] { options.outWidth, options.outHeight };
    }

    /** Formato della richiesta dall'immagine: verticale, orizzontale o quadrata (anche dopo il 2K). */
    private static String sizeOf(File image) {
        int[] size = bounds(image);
        if (size[1] > size[0] * 1.15f) return "1024x1536";
        if (size[0] > size[1] * 1.15f) return "1536x1024";
        return "1024x1024";
    }

    private static String dimensions(File image) {
        int[] size = bounds(image);
        return size[0] + " × " + size[1];
    }

    private void showCurrent() { showCurrent(true); }

    /** fade=false quando la miniatura è già al suo posto (apertura dalla galleria): la piena risoluzione la sostituisce. */
    private void showCurrent(boolean fade) {
        if (preview == null || current == null) return;
        preview.setContentDescription("Immagine: " + promptOf(current));
        boolean comparable = comparisonBase() != null;
        if (compare != null) compare.setVisibility(comparable ? View.VISIBLE : View.GONE);
        if (original != null) { original.animate().cancel(); original.setAlpha(0f); beforeBadge.setAlpha(0f); }
        peeking = false;
        if (compare != null) compare.setText(compareLabel());
        renderVersions();
        if (currentBitmap != null) { preview.setImageBitmap(currentBitmap); return; }
        File file = current;
        int width = Math.max(480, ui.context().getResources().getDisplayMetrics().widthPixels);
        decoder.execute(() -> {
            Bitmap bitmap = decode(file, width);
            main.post(() -> {
                if (file != current || preview == null) return;
                currentBitmap = bitmap;
                preview.setImageBitmap(bitmap);
                if (!fade) return;
                preview.setAlpha(0f);
                preview.animate().alpha(1f).setDuration(ui.motion().enabled() ? 320 : 0).start();
            });
        });
    }

    private void renderGallery() {
        if (gallery == null) return;
        gallery.removeAllViews();
        List<File> files = galleryFiles();
        int shown = galleryExpanded ? files.size() : Math.min(files.size(), GALLERY_PREVIEW);
        int edge = ui.dp(96);
        int gap = ui.dp(8);
        LinearLayout row = null;
        for (int index = 0; index < shown; index++) {
            if (index % GALLERY_COLUMNS == 0) {
                row = new LinearLayout(ui.context());
                LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, -2);
                if (index > 0) rowParams.topMargin = gap;
                gallery.addView(row, rowParams);
            }
            File file = files.get(index);
            ImageView thumb = new SquareImageView(ui.context());
            thumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            boolean selected = file.equals(current);
            thumb.setBackground(ui.rounded(NexusUi.BG, 14, selected ? Color.argb(170, 120, 236, 233) : Color.argb(30, 120, 236, 233)));
            thumb.setClipToOutline(true);
            thumb.setPadding(ui.dp(2), ui.dp(2), ui.dp(2), ui.dp(2));
            thumb.setContentDescription((selected ? "Immagine aperta: " : "Apri immagine: ") + promptOf(file));
            thumb.setFocusable(true);
            thumb.setOnClickListener(v -> open(file, (ImageView) v));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
            if (index % GALLERY_COLUMNS > 0) params.leftMargin = gap;
            row.addView(thumb, params);
            Bitmap cached = thumbnails.get(file.getName());
            if (cached != null) thumb.setImageBitmap(cached);
            else decoder.execute(() -> {
                Bitmap bitmap = decode(file, edge);
                if (bitmap == null) return;
                thumbnails.put(file.getName(), bitmap);
                main.post(() -> {
                    thumb.setImageBitmap(bitmap);
                    if (!ui.motion().enabled()) return;
                    thumb.setAlpha(0f);
                    thumb.animate().alpha(1f).setDuration(ui.motion().duration(220)).start();
                });
            });
        }
        // Riga incompleta: spazi vuoti per tenere le colonne allineate.
        for (int index = shown; row != null && index % GALLERY_COLUMNS != 0; index++) {
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, 1, 1);
            params.leftMargin = gap;
            row.addView(new View(ui.context()), params);
        }
        if (files.size() > GALLERY_PREVIEW) {
            Button more = ui.button(galleryExpanded ? "Mostra meno" : String.format(Locale.ITALIAN, "Mostra tutte (%d)", files.size()), false, false);
            more.setTextSize(13);
            more.setOnClickListener(v -> { galleryExpanded = !galleryExpanded; renderGallery(); });
            LinearLayout.LayoutParams moreParams = new LinearLayout.LayoutParams(-1, -2);
            moreParams.topMargin = ui.dp(10);
            gallery.addView(more, moreParams);
        }
    }

    /**
     * Apre un'immagine della galleria con una transizione condivisa: la miniatura toccata si espande fino
     * all'anteprima grande (che scorre in vista), poi la versione a piena risoluzione la sostituisce.
     */
    private void open(File file, ImageView thumb) {
        if (busy) return;
        if (file.equals(current)) { revealPreview(); return; }
        int[] from = new int[2];
        thumb.getLocationInWindow(from);
        float fromWidth = thumb.getWidth(), fromHeight = thumb.getHeight();
        Bitmap placeholder = thumbnails.get(file.getName());
        current = file;
        currentBitmap = null;
        compareBase = null;
        editing = false;
        setMasking(false);
        peeking = false;
        note = dimensions(file);
        refresh();
        renderGallery();
        if (placeholder != null && preview != null) preview.setImageBitmap(placeholder);
        showCurrent(false);
        revealPreview();
        if (!ui.motion().enabled() || preview == null || placeholder == null || fromWidth <= 0) return;
        // Il "fantasma" vive nell'overlay della finestra: nessun contenitore lo ritaglia mentre vola.
        preview.setAlpha(0f);
        preview.post(() -> {
            View rootView = preview.getRootView();
            if (!(rootView instanceof android.view.ViewGroup) || preview.getWidth() <= 0) { preview.setAlpha(1f); return; }
            android.view.ViewGroup root = (android.view.ViewGroup) rootView;
            int[] origin = new int[2], to = new int[2];
            root.getLocationInWindow(origin);
            preview.getLocationInWindow(to);
            float aspect = placeholder.getHeight() / (float) Math.max(1, placeholder.getWidth());
            // Partenza: la miniatura (ritaglio quadrato) estesa alle proporzioni vere, centrata dov'era.
            float startW = fromWidth, startH = fromWidth * aspect;
            float startX = from[0] - origin[0], startY = from[1] - origin[1] + (fromHeight - startH) / 2f;
            float endX = to[0] - origin[0], endY = to[1] - origin[1], endW = preview.getWidth(), endH = preview.getHeight();
            android.graphics.drawable.BitmapDrawable ghost = new android.graphics.drawable.BitmapDrawable(ui.context().getResources(), placeholder);
            ghost.setBounds(Math.round(startX), Math.round(startY), Math.round(startX + startW), Math.round(startY + startH));
            root.getOverlay().add(ghost);
            android.animation.ValueAnimator flight = android.animation.ValueAnimator.ofFloat(0f, 1f);
            flight.setDuration(ui.motion().duration(480));
            flight.setInterpolator(ui.motion().emphasized());
            flight.addUpdateListener(animation -> {
                float t = (float) animation.getAnimatedValue();
                float x = startX + (endX - startX) * t, y = startY + (endY - startY) * t;
                float w = startW + (endW - startW) * t, h = startH + (endH - startH) * t;
                ghost.setBounds(Math.round(x), Math.round(y), Math.round(x + w), Math.round(y + h));
                root.invalidate();
            });
            flight.addListener(new android.animation.AnimatorListenerAdapter() {
                @Override public void onAnimationEnd(android.animation.Animator animation) { finish(); }
                @Override public void onAnimationCancel(android.animation.Animator animation) { finish(); }
                private void finish() {
                    root.getOverlay().remove(ghost);
                    preview.setAlpha(1f);
                }
            });
            flight.start();
        });
    }

    /**
     * Porta l'anteprima subito sotto la barra delle sezioni, senza animare lo scorrimento: il movimento lo fa
     * l'immagine. Il riferimento è il riquadro "Crea", che a scorrimento zero sta proprio lì.
     */
    private void revealPreview() {
        if (resultCard == null || composerCard == null) return;
        android.widget.ScrollView scroller = scroller();
        if (scroller == null) {
            resultCard.requestRectangleOnScreen(new Rect(0, 0, resultCard.getWidth(), Math.max(1, resultCard.getHeight())), true);
            return;
        }
        int target = offsetIn(resultCard, scroller) - offsetIn(composerCard, scroller);
        scroller.scrollTo(0, Math.max(0, target));
    }

    private android.widget.ScrollView scroller() {
        android.view.ViewParent parent = composerCard == null ? null : composerCard.getParent();
        while (parent != null && !(parent instanceof android.widget.ScrollView)) parent = parent.getParent();
        return parent instanceof android.widget.ScrollView ? (android.widget.ScrollView) parent : null;
    }

    private static int offsetIn(View view, View ancestor) {
        int offset = 0;
        View node = view;
        while (node != null && node != ancestor) {
            offset += node.getTop();
            android.view.ViewParent parent = node.getParent();
            node = parent instanceof View ? (View) parent : null;
        }
        return offset;
    }

    /** Miniatura quadrata a larghezza di colonna. */
    private static final class SquareImageView extends ImageView {
        SquareImageView(Context context) { super(context); }
        @Override protected void onMeasure(int widthSpec, int heightSpec) {
            super.onMeasure(widthSpec, widthSpec);
            setMeasuredDimension(getMeasuredWidth(), getMeasuredWidth());
        }
    }

    // #endregion

    // #region Confronto prima/dopo

    /** File di partenza di una modifica o di un 2K, se è ancora nella galleria. */
    private static File sourceOf(File image) {
        if (image == null) return null;
        try {
            String name = new String(Files.readAllBytes(sourceFile(image).toPath()), StandardCharsets.UTF_8).trim();
            if (!name.matches("img-\\d+\\.png")) return null;
            File source = new File(image.getParentFile(), name);
            return source.isFile() ? source : null;
        } catch (Exception error) {
            return null;
        }
    }

    private static File sourceFile(File image) { return new File(image.getParentFile(), image.getName().replace(".png", ".src")); }

    /** Termine di confronto: la versione scelta tenendola premuta, altrimenti l'origine immediata. */
    private File comparisonBase() {
        if (compareBase != null && compareBase.isFile() && !compareBase.equals(current)) return compareBase;
        return sourceOf(current);
    }

    private String compareLabel() {
        if (compareBase == null || !compareBase.isFile() || compareBase.equals(current)) return "Confronta con l'originale";
        int index = versionsOf(current).indexOf(compareBase);
        return index >= 0 ? String.format(Locale.ITALIAN, "Confronta con la versione %d", index + 1) : "Confronta con la versione scelta";
    }

    /** Prima immagine della catena (l'originale da cui sono nate le modifiche). */
    private static File rootOf(File image) {
        File node = image;
        for (int step = 0; step < GALLERY_LIMIT && node != null; step++) {
            File parent = sourceOf(node);
            if (parent == null) return node;
            node = parent;
        }
        return node;
    }

    /** Tutte le versioni della stessa famiglia ancora in galleria, dalla più vecchia alla più recente. */
    private List<File> versionsOf(File image) {
        List<File> family = new ArrayList<>();
        if (image == null) return family;
        File root = rootOf(image);
        for (File file : galleryFiles()) if (root != null && root.equals(rootOf(file))) family.add(file);
        family.sort((a, b) -> a.getName().compareTo(b.getName()));
        return family;
    }

    /**
     * Striscia delle versioni sotto l'immagine: tocco = apre quella versione, pressione lunga = la usa come
     * termine del confronto (così si confrontano due passaggi qualsiasi, non solo con l'originale).
     */
    private void renderVersions() {
        if (versions == null) return;
        versions.removeAllViews();
        List<File> family = versionsOf(current);
        boolean show = family.size() > 1;
        versionsTitle.setVisibility(show ? View.VISIBLE : View.GONE);
        ((View) versions.getParent()).setVisibility(show ? View.VISIBLE : View.GONE);
        if (!show) return;
        int edge = ui.dp(60);
        for (int index = 0; index < family.size(); index++) {
            File file = family.get(index);
            boolean open = file.equals(current), base = file.equals(compareBase);
            FrameLayout tile = new FrameLayout(ui.context());
            ImageView thumb = new ImageView(ui.context());
            thumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            thumb.setBackground(ui.rounded(NexusUi.BG, 12, open ? Color.argb(190, 120, 236, 233) : base ? Color.argb(190, 247, 209, 84) : Color.argb(30, 120, 236, 233)));
            thumb.setClipToOutline(true);
            thumb.setPadding(ui.dp(2), ui.dp(2), ui.dp(2), ui.dp(2));
            tile.addView(thumb, new FrameLayout.LayoutParams(edge, edge));
            TextView number = ui.bold(ui.text(String.valueOf(index + 1), 10, NexusUi.TEXT));
            number.setBackground(ui.rounded(Color.argb(200, 3, 12, 13), 8, Color.TRANSPARENT));
            number.setPadding(ui.dp(6), ui.dp(1), ui.dp(6), ui.dp(1));
            FrameLayout.LayoutParams numberParams = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.END);
            numberParams.setMargins(0, 0, ui.dp(4), ui.dp(4));
            tile.addView(number, numberParams);
            tile.setContentDescription(String.format(Locale.ITALIAN, "Versione %d%s", index + 1, open ? ", aperta" : base ? ", termine di confronto" : ""));
            tile.setFocusable(true);
            tile.setOnClickListener(v -> { if (!open) open(file, thumb); });
            tile.setOnLongClickListener(v -> {
                if (open) return false;
                compareBase = file.equals(compareBase) ? null : file;
                peek(false);
                renderVersions();
                Toast.makeText(ui.context(), compareBase == null ? "Confronto con l'originale" : compareLabel(), Toast.LENGTH_SHORT).show();
                if (compare != null) compare.setVisibility(comparisonBase() != null ? View.VISIBLE : View.GONE);
                return true;
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(edge, edge);
            if (index > 0) params.leftMargin = ui.dp(8);
            versions.addView(tile, params);
            Bitmap cached = thumbnails.get(file.getName());
            if (cached != null) thumb.setImageBitmap(cached);
            else decoder.execute(() -> {
                Bitmap bitmap = decode(file, ui.dp(96));
                if (bitmap == null) return;
                thumbnails.put(file.getName(), bitmap);
                main.post(() -> thumb.setImageBitmap(bitmap));
            });
        }
    }

    /** Mostra (o nasconde) l'originale sopra la modifica con una dissolvenza; l'etichetta PRIMA chiarisce cosa si vede. */
    private void peek(boolean show) {
        File source = comparisonBase();
        if (original == null || (show && source == null)) return;
        peeking = show;
        if (show && !source.equals(originalFor)) {
            originalFor = source;
            original.setImageDrawable(null);
            int width = Math.max(480, ui.context().getResources().getDisplayMetrics().widthPixels);
            File target = current;
            decoder.execute(() -> {
                Bitmap bitmap = decode(source, width);
                main.post(() -> { if (target == current && source.equals(originalFor)) original.setImageBitmap(bitmap); });
            });
        }
        long duration = ui.motion().duration(show ? 160 : 220);
        original.animate().alpha(show ? 1f : 0f).setDuration(duration).start();
        beforeBadge.animate().alpha(show ? 1f : 0f).setDuration(duration).start();
        if (compare != null) {
            compare.setText(show ? "Mostra la modifica" : compareLabel());
            if (Build.VERSION.SDK_INT >= 30) compare.setStateDescription(show ? "originale visibile" : null);
        }
        if (preview != null) preview.setContentDescription((show ? "Originale prima della modifica: " : "Immagine: ") + promptOf(current));
    }

    private static Bitmap decode(File file, int targetWidth) {
        int[] size = bounds(file);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        while (size[0] / (options.inSampleSize * 2) >= targetWidth) options.inSampleSize *= 2;
        return BitmapFactory.decodeFile(file.getAbsolutePath(), options);
    }

    void shutdown() { decoder.shutdownNow(); main.removeCallbacks(ticker); }

    // #endregion

    // #region Zona e importazione

    /**
     * Tratti a dito sopra l'anteprima. L'esportazione ridisegna gli stessi tratti alla risoluzione vera
     * dell'immagine: bianco = da cambiare, nero = da conservare (canale rosso letto dal server).
     */
    static final class MaskView extends View {
        private final List<android.graphics.Path> strokes = new ArrayList<>();
        private final List<float[]> points = new ArrayList<>();
        private final android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final float brush;
        private android.graphics.Path active;
        private float[] activePoints;
        private Runnable onChanged;

        MaskView(Context context, float brush) {
            super(context);
            this.brush = brush;
            paint.setStyle(android.graphics.Paint.Style.STROKE);
            paint.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            paint.setStrokeJoin(android.graphics.Paint.Join.ROUND);
            paint.setStrokeWidth(brush);
            paint.setColor(Color.argb(120, 120, 236, 233));
        }

        void setOnStrokesChanged(Runnable listener) { onChanged = listener; }
        boolean hasStrokes() { return !strokes.isEmpty(); }

        void clear() {
            if (strokes.isEmpty()) return;
            strokes.clear();
            points.clear();
            invalidate();
            if (onChanged != null) onChanged.run();
        }

        @Override public boolean onTouchEvent(android.view.MotionEvent event) {
            float x = event.getX(), y = event.getY();
            switch (event.getActionMasked()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    getParent().requestDisallowInterceptTouchEvent(true);
                    active = new android.graphics.Path();
                    active.moveTo(x, y);
                    active.lineTo(x + .1f, y);
                    activePoints = new float[] { x, y };
                    boolean first = strokes.isEmpty();
                    strokes.add(active);
                    points.add(activePoints);
                    invalidate();
                    if (first && onChanged != null) onChanged.run();
                    return true;
                case android.view.MotionEvent.ACTION_MOVE:
                    if (active == null) return true;
                    for (int index = 0; index < event.getHistorySize(); index++) active.lineTo(event.getHistoricalX(index), event.getHistoricalY(index));
                    active.lineTo(x, y);
                    float[] grown = Arrays.copyOf(activePoints, activePoints.length + 2);
                    grown[grown.length - 2] = x;
                    grown[grown.length - 1] = y;
                    activePoints = grown;
                    points.set(points.size() - 1, grown);
                    invalidate();
                    return true;
                case android.view.MotionEvent.ACTION_UP:
                case android.view.MotionEvent.ACTION_CANCEL:
                    active = null;
                    performClick();
                    return true;
                default:
                    return true;
            }
        }

        @Override public boolean performClick() { return super.performClick(); }

        @Override protected void onDraw(android.graphics.Canvas canvas) {
            for (android.graphics.Path stroke : strokes) canvas.drawPath(stroke, paint);
        }

        /** PNG base64 della maschera alla risoluzione {width, height}; null senza tratti. */
        String export(int[] size) {
            if (strokes.isEmpty() || getWidth() <= 0 || size[0] <= 0 || size[1] <= 0) return null;
            float scale = size[0] / (float) getWidth();
            Bitmap bitmap = Bitmap.createBitmap(size[0], size[1], Bitmap.Config.ARGB_8888);
            android.graphics.Canvas canvas = new android.graphics.Canvas(bitmap);
            canvas.drawColor(Color.BLACK);
            android.graphics.Paint white = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            white.setStyle(android.graphics.Paint.Style.STROKE);
            white.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            white.setStrokeJoin(android.graphics.Paint.Join.ROUND);
            white.setStrokeWidth(brush * scale);
            white.setColor(Color.WHITE);
            for (float[] stroke : points) {
                android.graphics.Path path = new android.graphics.Path();
                path.moveTo(stroke[0] * scale, stroke[1] * scale);
                path.lineTo(stroke[0] * scale + .1f, stroke[1] * scale);
                for (int index = 2; index + 1 < stroke.length; index += 2) path.lineTo(stroke[index] * scale, stroke[index + 1] * scale);
                canvas.drawPath(path, white);
            }
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, output);
            bitmap.recycle();
            return Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
        }
    }

    /**
     * Foto condivisa da un'altra app ("Condividi → NexusNXS Control"): copiata nella galleria privata come
     * PNG (lato lungo al massimo 1536 px, così resta sotto il limite del server) e aperta in modalità Modifica.
     */
    void importShared(Uri uri, Runnable onReady) {
        Context context = ui.context();
        decoder.execute(() -> {
            File saved = null;
            try {
                BitmapFactory.Options probe = new BitmapFactory.Options();
                probe.inJustDecodeBounds = true;
                try (java.io.InputStream stream = context.getContentResolver().openInputStream(uri)) { BitmapFactory.decodeStream(stream, null, probe); }
                if (probe.outWidth <= 0 || probe.outHeight <= 0) throw new Exception("formato");
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inSampleSize = 1;
                while (Math.max(probe.outWidth, probe.outHeight) / (options.inSampleSize * 2) >= 1536) options.inSampleSize *= 2;
                Bitmap bitmap;
                try (java.io.InputStream stream = context.getContentResolver().openInputStream(uri)) { bitmap = BitmapFactory.decodeStream(stream, null, options); }
                if (bitmap == null) throw new Exception("decodifica");
                float shrink = Math.min(1f, 1536f / Math.max(bitmap.getWidth(), bitmap.getHeight()));
                if (shrink < 1f) {
                    Bitmap scaled = Bitmap.createScaledBitmap(bitmap, Math.round(bitmap.getWidth() * shrink), Math.round(bitmap.getHeight() * shrink), true);
                    if (scaled != bitmap) bitmap.recycle();
                    bitmap = scaled;
                }
                java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, output);
                bitmap.recycle();
                saved = save(output.toByteArray(), "Foto importata", null);
            } catch (Exception error) {
                saved = null;
            }
            File ready = saved;
            main.post(() -> {
                if (ready == null) {
                    Toast.makeText(context, "Questa immagine non si può importare.", Toast.LENGTH_SHORT).show();
                    return;
                }
                current = ready;
                currentBitmap = null;
                compareBase = null;
                editing = true;
                note = "Foto importata: scrivi la modifica, oppure disegna la zona da cambiare.";
                refresh();
                renderGallery();
                showCurrent();
                if (onReady != null) onReady.run();
            });
        });
    }

    // #endregion
}
