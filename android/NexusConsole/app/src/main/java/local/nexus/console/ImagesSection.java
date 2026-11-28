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

    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (!busy) return;
            if (status != null) status.setText(String.format(Locale.ITALIAN, "%s… %d s", busyLabel, (System.currentTimeMillis() - startedAt) / 1000));
            // Uscito dall'app mentre disegna: una notifica silenziosa con il tempo che scorre; rientrando sparisce.
            boolean background = !ConsoleNotifications.appInForeground;
            if (background && !progressShown) progressShown = ConsoleNotifications.showImageProgress(ui.context(), busyLabel, startedAt);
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

        LinearLayout row = new LinearLayout(context);
        row.setPadding(0, ui.dp(10), 0, 0);
        Button voice = ui.action("Detta", "mic", NexusUi.ACCENT, false, false);
        dictate = voice;
        voice.setContentDescription("Detta la descrizione con il microfono della tastiera");
        voice.setOnClickListener(v -> listen());
        create = ui.action("Crea", "create", NexusUi.ACCENT, true, false);
        create.setOnClickListener(v -> submit());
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
        preview.setOnTouchListener((view, event) -> {
            if (sourceOf(current) == null) return false;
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
        // Griglia 2×2: quattro pulsanti affiancati lasciavano al testo una colonna di una lettera.
        actionButtons.clear();
        LinearLayout first = new LinearLayout(context);
        first.setPadding(0, ui.dp(12), 0, 0);
        first.addView(actionButton("Modifica", "edit", "Modifica l'immagine a parole", v -> startEdit()), new LinearLayout.LayoutParams(0, -2, 1));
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
        input.setEnabled(!busy);
        create.setText(canEdit ? "Modifica" : "Crea");
        ui.decorateButton(create, canEdit ? "edit" : "create", NexusUi.ACCENT);
        create.setEnabled(!busy);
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

    private void startEdit() {
        if (busy || current == null) return;
        editing = !editing;
        note = editing ? "Scrivi o detta la modifica: luce, stagione, stile, colori…" : "";
        refresh();
        if (editing) focusComposer();
    }

    private void submit() {
        if (busy) return;
        String text = draft.trim();
        boolean edit = editing && current != null;
        if (text.isEmpty()) {
            note = edit ? "Scrivi cosa cambiare, per esempio: rendila notturna." : "Descrivi l'immagine da creare.";
            refresh();
            return;
        }
        try {
            JSONObject body = ConsoleSession.json("prompt", text, "size", edit ? sizeOf(current) : size);
            if (edit) {
                body.put("mode", "edit");
                body.put("base", promptOf(current));
                body.put("image", base64(current));
            }
            run(body, edit ? "Modifico l'immagine" : "Creo l'immagine", text, edit ? current : null);
        } catch (Exception error) {
            note = "Immagine di partenza non leggibile.";
            refresh();
        }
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

    private void run(JSONObject body, String label, String fallbackPrompt, File source) {
        busy = true;
        busyLabel = label;
        startedAt = System.currentTimeMillis();
        progressShown = false;
        hideKeyboard();
        refresh();
        main.post(ticker);
        session.requestImage(body, (code, image, refined, error) -> {
            busy = false;
            main.removeCallbacks(ticker);
            if (progressShown) { ConsoleNotifications.cancelImageProgress(ui.context()); progressShown = false; }
            if (image == null || image.length == 0) {
                note = !error.isEmpty() ? error : code == -1 ? "Server non raggiungibile: riprova tra poco." : "Immagine non completata. Riprova.";
                refresh();
                return;
            }
            float seconds = (System.currentTimeMillis() - startedAt) / 1000f;
            try {
                current = save(image, refined.isEmpty() ? fallbackPrompt : refined, source != null && source.isFile() ? source : null);
                currentBitmap = null;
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
        boolean comparable = sourceOf(current) != null;
        if (compare != null) compare.setVisibility(comparable ? View.VISIBLE : View.GONE);
        if (original != null) { original.animate().cancel(); original.setAlpha(0f); beforeBadge.setAlpha(0f); }
        peeking = false;
        if (compare != null) compare.setText("Confronta con l'originale");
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
        editing = false;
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

    /** Mostra (o nasconde) l'originale sopra la modifica con una dissolvenza; l'etichetta PRIMA chiarisce cosa si vede. */
    private void peek(boolean show) {
        File source = sourceOf(current);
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
            compare.setText(show ? "Mostra la modifica" : "Confronta con l'originale");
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
}
