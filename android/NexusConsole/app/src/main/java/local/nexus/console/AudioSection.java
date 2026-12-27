package local.nexus.console;

import android.graphics.Rect;
import android.os.Handler;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

/**
 * Audio del PC: brano in ascolto e tasti, volume e uscita, poi i programmi ({@link ProgramVolumes}) e il mixer ({@link MixerPanel}).
 * Interroga il PC solo mentre la sezione si vede. I valori cambiano sul posto: muovere un cursore non ricostruisce mai la pagina.
 */
final class AudioSection implements AudioCommands.Listener {
    private static final long POLL_MS = 3_000L, RETRY_MS = 30_000L, HEARD_MS = 200L, HUSH_MS = 600L;
    /** Cambiando uscita o riavviando il motore l'audio sparisce per qualche secondo: la sezione lo aspetta. */
    private static final long GONE_MS = 8_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private final AudioCommands commands;
    private final ProgramVolumes programs;
    private final MixerPanel mixer;
    private final MediaHold hold = new MediaHold();
    private LinearLayout slot, words;
    private TextView title, artist, output;
    private MediaKeyView previous, play, next;
    private LevelRow volume;
    private FoldView outputs;
    private JSONObject last;
    /** Impronta dell'ultimo stato mostrato: rimandandola, il PC risponde appena qualcosa cambia. */
    private String heard = "", outputsSignature = "";
    private boolean playing, inFlight, virtualOpen, lessBefore;
    private long goneSince;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            mixer.follow();
            if (last == null || onScreen()) refresh();
            main.postDelayed(this, last == null && !onScreen() ? RETRY_MS : ui.motion().pace(POLL_MS));
        }
    };

    AudioSection(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
        commands = new AudioCommands(session, main, this);
        programs = new ProgramVolumes(ui, commands);
        mixer = new MixerPanel(ui, session, main, foreground, commands);
    }

    void attach(LinearLayout target) { slot = target; volume = null; outputsSignature = ""; render(); resume(); }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); mixer.pause(); }

    private boolean onScreen() { return slot.isShown() && slot.getLocalVisibleRect(new Rect()); }

    // #region Dati

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/media" + (heard.isEmpty() ? "" : "?wait=8000&seen=" + heard), null, true, result -> {
            inFlight = false;
            if (!commands.busy()) received(result);
            if (last == null || result.optString("stamp").isEmpty()) return;
            main.removeCallbacks(poll);
            main.postDelayed(poll, lessBefore ? HUSH_MS : HEARD_MS);
        }, true, () -> inFlight = false);
    }

    @Override public void onAudio(JSONObject state) { received(state); }

    /** Il PC non ha eseguito: si rimettono i valori veri, e il resto di Control non se ne accorge. */
    @Override public void onAudioRefused() {
        Notice.show(ui.context(), "Il PC non ha eseguito: riprova");
        heard = "";
        resume();
    }

    private void received(JSONObject result) {
        if (volume != null && (volume.bar.dragging() || programs.busy() || mixer.busy())) return;
        boolean available = result.optBoolean("available");
        if (!available && last != null) {
            if (goneSince == 0L) goneSince = SystemClock.uptimeMillis();
            heard = "";
            if (SystemClock.uptimeMillis() - goneSince < GONE_MS) return;
        }
        if (available) goneSince = 0L;
        // Tra un brano e l'altro il PC per un attimo non dice nulla: il titolo si toglie solo se resta così.
        boolean less = available && last != null && last.optJSONObject("playing") != null && result.optJSONObject("playing") == null;
        if (less && !lessBefore) { lessBefore = true; return; }
        lessBefore = false;
        last = available ? result : null;
        heard = available ? result.optString("stamp") : "";
        render();
    }

    private void levelChanged(int level, boolean settled) {
        volume.bar.setValue(level + "%");
        commands.send("volume", level);
    }

    // #endregion

    // #region Scheda

    private void render() {
        if (slot == null) return;
        if (last == null) { silent(); return; }
        if (volume == null) build();
        JSONObject track = last.optJSONObject("playing");
        // Alcuni programmi non dicono a Windows che cosa suonano, ma obbediscono ai tasti: finché si sentono restano accesi.
        boolean active = track == null ? last.optBoolean("sounding") : track.optBoolean("active");
        String by = track == null ? "" : track.optString("artist");
        // Senza un brano da nominare restano i tre tasti, al centro: se suona lo dice la luce attorno a quello grande.
        title.setText(track == null ? "" : track.optString("title"));
        artist.setText(by);
        artist.setVisibility(by.isEmpty() ? View.GONE : View.VISIBLE);
        words.setVisibility(track == null ? View.GONE : View.VISIBLE);
        playing = active;
        play.setOn(active);
        play.setContentDescription(active ? "Metti in pausa" : "Riproduci");
        play.setEnabled(track != null || hold.answers(active));
        previous.setEnabled(track == null ? active : track.optBoolean("previous"));
        next.setEnabled(track == null ? active : track.optBoolean("next"));
        volume.show(last.optInt("volume"), last.optInt("volume") + "%", last.optBoolean("muted"));
        programs.show(last.optJSONArray("programs"));
        mixer.show(last.optJSONObject("mixer"));
        renderOutputs(last.optJSONArray("outputs"));
    }

    /** Il PC non ha un audio da comandare (nessun accesso fatto): un solo segno spento. */
    private void silent() {
        if (volume == null && slot.getChildCount() > 0) return;
        slot.removeAllViews();
        volume = null;
        outputsSignature = "";
        ImageView mark = new ImageView(ui.context());
        mark.setImageDrawable(new NexusGlyphDrawable(ui.motion(), "volume", NexusUi.MUTED, ui.dp(44)));
        mark.setAlpha(.45f);
        mark.setContentDescription("L'audio del PC non risponde");
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, ui.dp(44));
        params.setMargins(0, ui.dp(96), 0, ui.dp(96));
        slot.addView(mark, params);
    }

    private void build() {
        slot.removeAllViews();
        LinearLayout card = ui.card();
        card.setTag("media:card");
        slot.addView(card, ui.wrapBlock());

        LinearLayout track = new LinearLayout(ui.context());
        track.setGravity(Gravity.CENTER);
        words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        title = line(ui.bold(ui.text("", 14, NexusUi.TEXT)));
        artist = line(ui.text("", 12, NexusUi.MUTED));
        artist.setPadding(0, ui.dp(2), 0, 0);
        words.addView(title);
        words.addView(artist);
        track.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        previous = key(MediaKeyView.PREVIOUS, "Brano precedente", "previous");
        play = key(MediaKeyView.PLAY, "Riproduci", "toggle");
        next = key(MediaKeyView.NEXT, "Brano successivo", "next");
        track.addView(previous);
        track.addView(play);
        track.addView(next);
        card.addView(track, new LinearLayout.LayoutParams(-1, -2));

        volume = new LevelRow(ui, "PC", "Volume del PC", this::levelChanged, muted -> commands.send("mute", muted));
        card.addView(volume, new LinearLayout.LayoutParams(-1, -2));

        outputs = new FoldView(ui, outputs != null && outputs.isOpen());
        Button toggle = ui.fold("Uscita", outputs);
        output = toggle;
        toggle.setOnClickListener(view -> outputs.setOpen(!outputs.isOpen(), true));
        // La barra del volume ha già la sua aria per il dito: la riga sotto le sta vicina.
        LinearLayout.LayoutParams toggleParams = ui.foldRow();
        toggleParams.topMargin = -ui.dp(8);
        card.addView(toggle, toggleParams);
        card.addView(outputs, new LinearLayout.LayoutParams(-1, -2));
        programs.attach(slot);
        mixer.attach(slot);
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
            choice.setEllipsize(TextUtils.TruncateAt.END);
            choice.setOnClickListener(view -> { if (!current) commands.send("output", item.optString("id")); });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.bottomMargin = ui.dp(8);
            body.addView(choice, params);
        }
    }

    private MediaKeyView key(int kind, String label, String op) {
        MediaKeyView key = new MediaKeyView(ui.context(), ui.motion(), kind);
        key.setContentDescription(label);
        key.setOnClickListener(view -> {
            if (kind == MediaKeyView.PLAY) { hold.toggled(playing); play.setOn(!playing); }
            commands.send(op, null);
        });
        return key;
    }

    private static TextView line(TextView view) {
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    // #endregion
}