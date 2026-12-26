package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.QuickKeyView;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * File tra telefono e PC in Panoramica. Si sceglie da qui che cosa inviare (nessun'altra app può farlo al posto tuo);
 * dal PC arriva solo ciò che metti nella cartella «Per il telefono», e l'elenco c'è solo quando c'è qualcosa da prendere.
 * Un trasferimento alla volta: il tasto si riempie mentre va, e un tocco lo annulla.
 */
final class FilesPanel {
    private static final int PICK = 4107;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Deque<Uri> waiting = new ArrayDeque<>();
    private LinearLayout slot;
    private QuickKeyView key;
    private JSONObject last;
    private String signature = "";
    private ConsoleSession.Transfer current;
    private boolean inFlight;
    private int sent;

    FilesPanel(NexusUi ui, ConsoleSession session) {
        this.ui = ui;
        this.session = session;
    }

    /** Il tasto da mettere tra i comandi rapidi e il posto dove compaiono i file in arrivo. */
    QuickKeyView attach(LinearLayout target) {
        slot = target;
        signature = "";
        key = new QuickKeyView(ui, "send-file", "Invia file al PC. Tieni premuto per sapere dove arrivano");
        key.setTag("quick:send-file");
        key.setOnClickListener(view -> { if (current != null) cancel(); else pick(); });
        key.setOnLongClickListener(view -> { Notice.show(ui.context(), "Arrivano sul PC in Download\\NexusNXS. Ciò che metti lì in «Per il telefono» compare qui."); return true; });
        if (current != null) key.setProgress(0);
        render();
        refresh();
        return key;
    }

    private void cancel() { waiting.clear(); current.cancel(); }

    void refresh() {
        if (slot == null || inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/files", null, true, result -> {
            inFlight = false;
            last = result.optBoolean("available") ? result : null;
            render();
        }, true, () -> inFlight = false);
    }

    // #region Invio e ricezione

    private void pick() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try { ((Activity) ui.context()).startActivityForResult(intent, PICK); }
        catch (Exception error) { Notice.show(ui.context(), "Su questo telefono manca il selettore dei file."); }
    }

    /** Vero se la risposta era per questa scheda. */
    boolean onPicked(int requestCode, int resultCode, Intent data) {
        if (requestCode != PICK) return false;
        if (resultCode != Activity.RESULT_OK || data == null) return true;
        if (data.getClipData() != null) for (int index = 0; index < data.getClipData().getItemCount(); index++) waiting.add(data.getClipData().getItemAt(index).getUri());
        else if (data.getData() != null) waiting.add(data.getData());
        sent = 0;
        nextUpload();
        return true;
    }

    private void nextUpload() {
        if (current != null) return;
        Uri uri = waiting.poll();
        if (uri == null) {
            boolean arrived = sent > 0;
            sent = 0;
            finished(arrived);
            return;
        }
        ContentResolver resolver = ui.context().getContentResolver();
        String name = "File";
        long size = -1;
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                if (!cursor.isNull(0)) name = cursor.getString(0);
                if (!cursor.isNull(1)) size = cursor.getLong(1);
            }
        } catch (Exception ignored) { }
        if (size < 0) { Notice.show(ui.context(), name + ": dimensione sconosciuta, salvalo prima sul telefono."); nextUpload(); return; }
        String shown = name;
        begin();
        current = session.sendFile(() -> resolver.openInputStream(uri), name, size, this::advance,
            () -> { current = null; sent++; nextUpload(); }, message -> stopped(shown, message));
    }

    void download(JSONObject file) {
        if (current != null) { Notice.show(ui.context(), "Aspetta la fine del trasferimento in corso."); return; }
        if (Build.VERSION.SDK_INT < 29) { Notice.show(ui.context(), "Per ricevere file serve Android 10 o più recente."); return; }
        Context context = ui.context();
        ContentResolver resolver = context.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, file.optString("name"));
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/NexusNXS");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri target;
        try { target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values); } catch (Exception error) { target = null; }
        if (target == null) { Notice.show(context, "Il telefono non ha potuto creare il file."); return; }
        Uri saved = target;
        begin();
        current = session.receiveFile(file.optString("id"), file.optLong("size"), () -> { OutputStream stream = resolver.openOutputStream(saved); return stream; }, this::advance, () -> {
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(saved, ready, null, null);
            current = null;
            finished(true);
            Notice.show(context, "Salvato nei Download del telefono.");
        }, message -> { try { resolver.delete(saved, null, null); } catch (Exception ignored) { } stopped(file.optString("name"), message); });
    }

    private void begin() { if (key != null) key.setProgress(0); }

    private void advance(int percent) { if (key != null) key.setProgress(percent); }

    private void stopped(String name, String message) {
        current = null;
        waiting.clear();
        sent = 0;
        finished(false);
        if (!message.isEmpty()) Notice.show(ui.context(), name + ": " + message);
    }

    private void finished(boolean well) {
        if (key != null) { if (well) key.done(); else key.setProgress(-1); }
        refresh();
    }

    // #endregion

    // #region Scheda

    private void render() {
        if (slot == null) return;
        if (current == null) key.setEnabled(last != null);
        JSONArray files = last == null ? null : last.optJSONArray("files");
        String next = String.valueOf(files);
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (files == null || files.length() == 0) return;
        LinearLayout card = ui.card();
        card.setTag("files:card");
        card.setPadding(ui.dp(17), ui.dp(5), ui.dp(5), ui.dp(5));
        for (int index = 0; index < files.length(); index++) card.addView(file(files.optJSONObject(index)), new LinearLayout.LayoutParams(-1, -2));
        slot.addView(card, ui.wrapBlock());
    }

    private View file(JSONObject file) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(ui.dp(52));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        TextView name = ui.medium(ui.text(file.optString("name"), 14, NexusUi.TEXT));
        name.setMaxLines(1);
        name.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        words.addView(name);
        words.addView(note(android.text.format.Formatter.formatShortFileSize(ui.context(), file.optLong("size")) + ", " + Formats.date(file.optLong("at"))));
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        QuickKeyView get = new QuickKeyView(ui, "update", "Scarica " + file.optString("name") + " sul telefono");
        get.setOnClickListener(view -> download(file));
        row.addView(get);
        return row;
    }

    private TextView note(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setLineSpacing(ui.dp(2), 1f);
        return view;
    }

    // #endregion
}
