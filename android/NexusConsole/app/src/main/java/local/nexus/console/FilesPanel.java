package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.LevelBarView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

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
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * File tra telefono e PC in Panoramica. Si sceglie da qui che cosa inviare (nessun'altra app può farlo al posto tuo);
 * dal PC arriva solo ciò che metti nella cartella «Per il telefono». Un trasferimento alla volta, annullabile.
 */
final class FilesPanel {
    private static final int PICK = 4107;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Deque<Uri> waiting = new ArrayDeque<>();
    private LinearLayout slot;
    private FoldView shelf;
    private TextView status;
    private LevelBarView progress;
    private View working;
    private JSONObject last;
    private String signature = "";
    private ConsoleSession.Transfer current;
    private boolean inFlight, open;
    private int sent;

    FilesPanel(NexusUi ui, ConsoleSession session) {
        this.ui = ui;
        this.session = session;
    }

    void attach(LinearLayout target) { slot = target; signature = ""; render(); refresh(); }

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
            if (sent > 0) Notice.show(ui.context(), sent == 1 ? "File arrivato sul PC, in Download\\NexusNXS." : sent + " file arrivati sul PC, in Download\\NexusNXS.");
            sent = 0;
            finished();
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
        begin("Invio " + shown);
        current = session.sendFile(() -> resolver.openInputStream(uri), name, size, this::advance,
            () -> { current = null; sent++; nextUpload(); }, message -> stopped(shown, message));
    }

    private void download(JSONObject file) {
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
        begin("Ricevo " + file.optString("name"));
        current = session.receiveFile(file.optString("id"), file.optLong("size"), () -> { OutputStream stream = resolver.openOutputStream(saved); return stream; }, this::advance, () -> {
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(saved, ready, null, null);
            current = null;
            finished();
            Notice.show(context, "Salvato nei Download del telefono.");
        }, message -> { try { resolver.delete(saved, null, null); } catch (Exception ignored) { } stopped(file.optString("name"), message); });
    }

    private void begin(String text) {
        if (status == null) return;
        status.setText(text);
        progress.setLevel(0, false);
        ui.reveal(working, true);
    }

    private void advance(int percent) { if (progress != null) progress.setLevel(percent, false); }

    private void stopped(String name, String message) {
        current = null;
        waiting.clear();
        sent = 0;
        finished();
        if (!message.isEmpty()) Notice.show(ui.context(), name + ": " + message);
    }

    private void finished() {
        if (working != null) ui.reveal(working, false);
        refresh();
    }

    // #endregion

    // #region Scheda

    private void render() {
        if (slot == null) return;
        String next = last == null ? "" : String.valueOf(last.optJSONArray("files"));
        if (next.equals(signature) && (last == null) == (slot.getChildCount() == 0)) return;
        signature = next;
        if (last == null) { if (current == null) slot.removeAllViews(); return; }
        if (slot.getChildCount() == 0) build();
        JSONArray files = last.optJSONArray("files");
        int count = files == null ? 0 : files.length();
        LinearLayout body = shelf.body();
        body.removeAllViews();
        if (count == 0) {
            TextView empty = note("Sul PC metti un file in Download\\NexusNXS\\Per il telefono: lo trovi qui.");
            empty.setPadding(0, 0, 0, ui.dp(10));
            body.addView(empty);
        }
        for (int index = 0; index < count; index++) body.addView(file(files.optJSONObject(index)), new LinearLayout.LayoutParams(-1, -2));
    }

    private void build() {
        LinearLayout card = ui.card();
        card.setTag("files:card");
        card.addView(ui.bold(ui.text("File", 16, NexusUi.TEXT)));
        TextView where = note("Ciò che invii arriva sul PC in Download\\NexusNXS.");
        where.setPadding(0, ui.dp(4), 0, ui.dp(12));
        card.addView(where);
        Button send = ui.button("Invia al PC", true, false);
        send.setTag("files:send");
        send.setOnClickListener(view -> pick());
        card.addView(send, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout busy = new LinearLayout(ui.context());
        busy.setOrientation(LinearLayout.VERTICAL);
        busy.setPadding(0, ui.dp(12), 0, 0);
        status = ui.text("", 13, NexusUi.TEXT);
        status.setMaxLines(1);
        status.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        status.setPadding(0, 0, 0, ui.dp(8));
        progress = new LevelBarView(ui.context(), ui.motion(), null);
        busy.addView(status);
        busy.addView(progress, new LinearLayout.LayoutParams(-1, -2));
        Button cancel = ui.button("Annulla", false, true);
        cancel.setOnClickListener(view -> { waiting.clear(); if (current != null) current.cancel(); });
        LinearLayout.LayoutParams cancelParams = new LinearLayout.LayoutParams(-1, -2);
        cancelParams.topMargin = ui.dp(10);
        busy.addView(cancel, cancelParams);
        busy.setVisibility(View.GONE);
        working = busy;
        card.addView(busy, new LinearLayout.LayoutParams(-1, -2));

        shelf = new FoldView(ui, open);
        Button toggle = ui.fold("Dal PC", shelf);
        toggle.setTag("files:shelf");
        toggle.setOnClickListener(view -> { open = !shelf.isOpen(); if (open) refresh(); shelf.setOpen(open, true); });
        card.addView(toggle, ui.foldRow());
        card.addView(shelf, new LinearLayout.LayoutParams(-1, -2));
        slot.addView(card, ui.wrapBlock());
    }

    private View file(JSONObject file) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, 0, 0, ui.dp(10));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        TextView name = ui.medium(ui.text(file.optString("name"), 14, NexusUi.TEXT));
        name.setMaxLines(1);
        name.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        words.addView(name);
        words.addView(note(android.text.format.Formatter.formatShortFileSize(ui.context(), file.optLong("size")) + ", " + Formats.date(file.optLong("at"))));
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        Button get = ui.button("Scarica", false, false);
        get.setContentDescription("Scarica " + file.optString("name") + " sul telefono");
        get.setOnClickListener(view -> download(file));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-2, -2);
        params.leftMargin = ui.dp(12);
        row.addView(get, params);
        return row;
    }

    private TextView note(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setLineSpacing(ui.dp(2), 1f);
        return view;
    }

    // #endregion
}
