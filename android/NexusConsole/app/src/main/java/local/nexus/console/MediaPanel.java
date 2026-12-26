package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.LevelBarView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Rect;
import android.os.Handler;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Audio del PC in Panoramica: brano in ascolto e tasti, volume, muto, mixer Voicemeeter e uscita. Interroga il PC solo mentre la scheda è davvero
 * sullo schermo; se il desktop non c'è (PC senza accesso) la scheda non compare.
 */
final class MediaPanel {
    private static final long POLL_MS = 3_000L, RETRY_MS = 30_000L, DRAG_MS = 180L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private LinearLayout slot;
    private TextView title, artist, percent, output;
    /** Titolo e artista. */
    private LinearLayout words;
    private MediaKeyView previous, play, next, mute;
    private LevelBarView volume;
    private FoldView outputs;
    private final MixerPanel mixer;
    private JSONObject last;
    private String outputsSignature = "";
    private boolean playing;
    private boolean inFlight, virtualOpen, lessBefore;
    /** Impronta dell'ultimo stato mostrato: rimandandola, il PC risponde appena qualcosa cambia. */
    private String heard = "";
    private static final long HEARD_MS = 200L, HUSH_MS = 600L;
    private int waitingLevel = -1;
    private long quietUntil;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (last == null || onScreen()) refresh();
            main.postDelayed(this, last == null ? RETRY_MS : ui.motion().pace(POLL_MS));
        }
    };

    private final Runnable sendLevel = this::flushLevel;

    MediaPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
        mixer = new MixerPanel(ui, main, change -> send("channel", change));
    }

    void attach(LinearLayout target) { slot = target; volume = null; outputsSignature = ""; render(); resume(); }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); main.removeCallbacks(sendLevel); waitingLevel = -1; mixer.pause(); }

    private boolean onScreen() { return slot.isShown() && slot.getLocalVisibleRect(new Rect()); }

    // #region Dati

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/media" + (heard.isEmpty() ? "" : "?wait=8000&seen=" + heard), null, true, result -> {
            inFlight = false;
            received(result);
            if (last == null || result.optString("stamp").isEmpty()) return;
            main.removeCallbacks(poll);
            main.postDelayed(poll, lessBefore ? HUSH_MS : HEARD_MS);
        }, true, () -> inFlight = false);
    }

    private void received(JSONObject result) {
        // Una lettura partita prima dell'ultimo gesto riporterebbe indietro il volume per un istante.
        if (volume != null && (mixer.busy() || volume.dragging() || waitingLevel >= 0 || android.os.SystemClock.uptimeMillis() < quietUntil)) return;
        boolean available = result.optBoolean("available");
        // Tra un brano e l'altro il PC per un attimo non dice nulla: la scheda si richiude solo se resta così.
        boolean less = last != null && (!available || last.optJSONObject("playing") != null && result.optJSONObject("playing") == null);
        if (less && !lessBefore) { lessBefore = true; return; }
        lessBefore = false;
        last = available ? result : null;
        heard = available ? result.optString("stamp") : "";
        render();
    }

    private void send(String op, Object value) {
        JSONObject body = new JSONObject();
        try { body.put("op", op); if (value != null) body.put("value", value); } catch (Exception ignored) { }
        quietUntil = 0;
        session.request("POST", "/api/media", body, true, this::received, false, () -> { });
    }

    /** Trascinando parte un comando ogni tanto con l'ultimo valore; al rilascio sempre quello finale. */
    private void levelChanged(int level, boolean settled) {
        percent.setText(level + "%");
        boolean idle = waitingLevel < 0;
        waitingLevel = level;
        if (settled) { main.removeCallbacks(sendLevel); flushLevel(); }
        else if (idle) main.postDelayed(sendLevel, DRAG_MS);
    }

    private void flushLevel() {
        if (waitingLevel < 0) return;
        int level = waitingLevel;
        waitingLevel = -1;
        send("volume", level);
        quietUntil = android.os.SystemClock.uptimeMillis() + 400L;
    }

    // #endregion

    // #region Scheda

    private void render() {
        if (slot == null) return;
        if (last == null) { slot.removeAllViews(); volume = null; outputsSignature = ""; return; }
        if (volume == null) build();
        JSONObject track = last.optJSONObject("playing");
        // Alcuni programmi non dicono a Windows che cosa suonano, ma obbediscono ai tasti: quelli restano sempre.
        boolean active = track == null ? last.optBoolean("sounding") : track.optBoolean("active");
        String by = track == null ? "" : track.optString("artist");
        // Senza un brano da nominare restano i tre tasti, al centro: se suona lo dice la luce attorno a quello grande.
        title.setText(track == null ? "" : track.optString("title"));
        artist.setText(by);
        artist.setVisibility(by.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
        words.setVisibility(track == null ? android.view.View.GONE : android.view.View.VISIBLE);
        playing = active;
        play.setOn(active);
        play.setContentDescription(active ? "Metti in pausa" : "Riproduci");
        previous.setEnabled(track == null || track.optBoolean("previous"));
        next.setEnabled(track == null || track.optBoolean("next"));
        int level = last.optInt("volume");
        boolean muted = last.optBoolean("muted");
        volume.setLevel(level, muted);
        percent.setText(level + "%");
        percent.setAlpha(muted ? .45f : 1f);
        mute.setOn(muted);
        mute.setContentDescription(muted ? "Riattiva l'audio" : "Togli l'audio");
        mixer.update(last.optJSONObject("mixer"));
        renderOutputs(last.optJSONArray("outputs"));
    }

    private void build() {
        slot.removeAllViews();
        LinearLayout card = ui.group(slot, "Audio del PC");
        card.setTag("media:card");

        LinearLayout playing = row();
        playing.setGravity(Gravity.CENTER);
        words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        title = line(ui.bold(ui.text("", 14, NexusUi.TEXT)));
        artist = line(ui.text("", 12, NexusUi.MUTED));
        artist.setPadding(0, ui.dp(2), 0, 0);
        words.addView(title);
        words.addView(artist);
        playing.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        previous = key(MediaKeyView.PREVIOUS, "Brano precedente", "previous");
        play = key(MediaKeyView.PLAY, "Riproduci", "toggle");
        next = key(MediaKeyView.NEXT, "Brano successivo", "next");
        playing.addView(previous);
        playing.addView(play);
        playing.addView(next);
        card.addView(playing, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout level = row();
        mute = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE);
        mute.setOnClickListener(view -> send("mute", !last.optBoolean("muted")));
        LinearLayout.LayoutParams muteParams = new LinearLayout.LayoutParams(-2, -2);
        muteParams.leftMargin = -ui.dp(12);
        level.addView(mute, muteParams);
        volume = new LevelBarView(ui.context(), ui.motion(), this::levelChanged);
        volume.setContentDescription("Volume del PC");
        level.addView(volume, new LinearLayout.LayoutParams(0, -2, 1));
        percent = ui.medium(ui.text("", 13, NexusUi.TEXT));
        percent.setGravity(Gravity.END);
        percent.setMinWidth((int) Math.ceil(percent.getPaint().measureText("100%")) + ui.dp(14));
        level.addView(percent);
        card.addView(level, new LinearLayout.LayoutParams(-1, -2));

        mixer.attach(card);
        outputs = new FoldView(ui, outputs != null && outputs.isOpen());
        Button toggle = ui.fold("Uscita", outputs);
        output = toggle;
        toggle.setOnClickListener(view -> outputs.setOpen(!outputs.isOpen(), true));
        // La barra del volume ha già la sua aria per il dito: la riga sotto le sta vicina.
        LinearLayout.LayoutParams toggleParams = ui.foldRow();
        toggleParams.topMargin = -ui.dp(8);
        card.addView(toggle, toggleParams);
        card.addView(outputs, new LinearLayout.LayoutParams(-1, -2));
    }

    /** Prima l'uscita in uso, poi le altre: nomi puliti, senza il doppione tra parentesi. */
    private void renderOutputs(JSONArray list) {
        String signature = String.valueOf(list);
        if (signature.equals(outputsSignature)) return;
        outputsSignature = signature;
        List<JSONObject> sorted = new ArrayList<>();
        for (int index = 0; list != null && index < list.length(); index++) {
            JSONObject item = list.optJSONObject(index);
            if (item != null) sorted.add(item.optBoolean("current") ? 0 : sorted.size(), item);
        }
        output.setText(sorted.isEmpty() ? "Nessuna uscita" : "Uscita: " + Formats.audioOutput(sorted.get(0).optString("name")));
        LinearLayout body = outputs.body();
        body.removeAllViews();
        List<JSONObject> virtual = new ArrayList<>();
        for (JSONObject item : sorted) if (!item.optBoolean("current") && Formats.virtualOutput(item.optString("name"))) virtual.add(item);
        sorted.removeAll(virtual);
        addOutputs(body, sorted);
        if (virtual.isEmpty()) return;
        // Mixer e altoparlanti fittizi: a portata di mano, ma non davanti alle cuffie.
        FoldView more = new FoldView(ui, virtualOpen);
        Button toggle = ui.fold("Uscite virtuali", more);
        toggle.setOnClickListener(view -> { virtualOpen = !more.isOpen(); more.setOpen(virtualOpen, true); });
        addOutputs(more.body(), virtual);
        body.addView(toggle, ui.foldRow());
        body.addView(more, new LinearLayout.LayoutParams(-1, -2));
    }

    private void addOutputs(LinearLayout body, List<JSONObject> list) {
        for (JSONObject item : list) {
            boolean current = item.optBoolean("current");
            Button choice = ui.button(Formats.audioOutput(item.optString("name")), current, false);
            choice.setSelected(current);
            choice.setMaxLines(1);
            choice.setEllipsize(android.text.TextUtils.TruncateAt.END);
            choice.setOnClickListener(view -> { if (!current) send("output", item.optString("id")); });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.bottomMargin = ui.dp(8);
            body.addView(choice, params);
        }
    }

    private MediaKeyView key(int kind, String label, String op) {
        MediaKeyView key = new MediaKeyView(ui.context(), ui.motion(), kind);
        key.setContentDescription(label);
        key.setOnClickListener(view -> {
            if (kind == MediaKeyView.PLAY) play.setOn(!playing);
            send(op, null);
        });
        return key;
    }

    private LinearLayout row() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        return row;
    }

    private static TextView line(TextView view) {
        view.setMaxLines(1);
        view.setEllipsize(android.text.TextUtils.TruncateAt.END);
        return view;
    }

    // #endregion
}
