package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.ChoiceRow;
import local.nexus.console.ui.CodeView;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.content.Intent;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * Accesso ospite nella scheda Audio: un collegamento con codice QR che permette solo brano e volume e scade da solo.
 * Crearlo chiede lo sblocco del telefono; il collegamento resta solo nella memoria di Control.
 */
final class GuestMusic {
    private static final int[] MINUTES = { 60, 240, 720 };
    private static final int[] HOURS = { 1, 4, 12 };

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Consumer<Runnable> unlock;
    private FoldView fold;
    private JSONObject state;
    private int chosen = 1;
    private boolean open, busy;

    GuestMusic(NexusUi ui, ConsoleSession session, Consumer<Runnable> unlock) {
        this.ui = ui;
        this.session = session;
        this.unlock = unlock;
    }

    void attach(LinearLayout card) {
        fold = new FoldView(ui, open);
        Button toggle = ui.fold("Accesso ospite", fold);
        toggle.setTag("guest:toggle");
        toggle.setOnClickListener(view -> {
            open = !fold.isOpen();
            if (open) refresh();
            fold.setOpen(open, true);
        });
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        render();
    }

    /** Alla scadenza la scheda torna da sola alla scelta della durata. */
    void tick() {
        if (state != null && state.optBoolean("active") && state.optLong("until") <= System.currentTimeMillis()) { state.remove("active"); state.remove("link"); render(); }
    }

    // #region Dati

    private void refresh() {
        if (busy) return;
        session.request("GET", "/api/system/music-pass", null, true, this::received, true, () -> { });
    }

    /** Il server non ripete mai il collegamento: finché l'accesso è lo stesso vale quello ricevuto creandolo. */
    private void received(JSONObject result) {
        if (state != null && result.optBoolean("active") && !result.has("link") && state.optLong("until") == result.optLong("until") && state.has("link")) {
            try { result.put("link", state.optString("link")).put("qr", state.optJSONArray("qr")); } catch (Exception ignored) { }
        }
        String before = String.valueOf(state);
        state = result;
        if (!before.equals(String.valueOf(state))) render();
    }

    private void create() {
        unlock.accept(() -> {
            busy(true);
            session.requestWithProof("music-pass", "/api/system/music-pass", json("op", "create", "minutes", MINUTES[chosen]), result -> { busy = false; received(result); }, true, this::failed);
        });
    }

    private void revoke() {
        busy(true);
        session.request("POST", "/api/system/music-pass", json("op", "revoke"), true, result -> {
            busy = false;
            received(result);
            Notice.show(ui.context(), "Accesso ospite tolto.");
        }, true, this::failed);
    }

    private void failed() { busy = false; render(); Notice.show(ui.context(), "Il PC non ha risposto. Riprova."); }

    private void busy(boolean on) { busy = on; render(); }

    private void share() {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, state.optString("link"));
        ui.context().startActivity(Intent.createChooser(send, "Condividi l'accesso alla musica"));
    }

    // #endregion

    // #region Scheda

    private void render() {
        if (fold == null) return;
        LinearLayout body = fold.body();
        body.removeAllViews();
        if (state != null && !state.optBoolean("available")) { note(body, "Non disponibile: serve l'indirizzo pubblico del server."); return; }
        if (state != null && state.optBoolean("active")) active(body); else offer(body);
    }

    private void offer(LinearLayout body) {
        note(body, "Un collegamento per chi è da te: cambia brano e volume, nient'altro. Scade da solo e funziona da qualunque rete, quindi dallo solo a chi vuoi.");
        ChoiceRow hours = new ChoiceRow(ui, HOURS.length, index -> chosen = index);
        for (int index = 0; index < HOURS.length; index++) hours.name(index, HOURS[index] == 1 ? "1 ora" : HOURS[index] + " ore", "Valido per " + (HOURS[index] == 1 ? "un'ora" : HOURS[index] + " ore"));
        hours.select(chosen);
        body.addView(hours.view(), new LinearLayout.LayoutParams(-1, -2));
        Button make = ui.button(busy ? "Preparo…" : "Crea accesso", true, false);
        make.setTag("guest:create");
        make.setEnabled(!busy);
        make.setOnClickListener(view -> create());
        body.addView(make, below(10));
    }

    private void active(LinearLayout body) {
        long until = state.optLong("until"), used = state.optLong("usedAt");
        TextView title = ui.bold(ui.text("Attivo fino alle " + Formats.clock(until), 14, NexusUi.TEXT));
        body.addView(title);
        TextView detail = note(body, used > 0 ? "Usato l'ultima volta alle " + Formats.clock(used) + "." : "Non ancora usato.");
        detail.setPadding(0, ui.dp(2), 0, ui.dp(12));
        boolean known = state.has("link");
        JSONArray code = state.optJSONArray("qr");
        if (known && code != null) {
            List<String> rows = new ArrayList<>();
            for (int index = 0; index < code.length(); index++) rows.add(code.optString(index));
            CodeView picture = new CodeView(ui, rows, ui.dp(236));
            picture.setContentDescription("Codice QR dell'accesso alla musica");
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-2, -2);
            params.gravity = Gravity.CENTER_HORIZONTAL;
            params.bottomMargin = ui.dp(12);
            body.addView(picture, params);
        } else note(body, "Il codice si vede solo appena creato. Per averne un altro togli questo accesso e creane uno nuovo.");
        Button remove = ui.button("Togli accesso", false, true);
        remove.setTag("guest:revoke");
        remove.setEnabled(!busy);
        remove.setOnClickListener(view -> revoke());
        if (!known) { body.addView(remove, below(0)); return; }
        Button send = ui.button("Condividi", true, false);
        send.setOnClickListener(view -> share());
        body.addView(ui.buttons(send, remove), below(0));
    }

    private TextView note(LinearLayout body, String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setLineSpacing(ui.dp(2), 1f);
        view.setPadding(0, 0, 0, ui.dp(12));
        body.addView(view);
        return view;
    }

    private LinearLayout.LayoutParams below(int gap) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(gap);
        params.bottomMargin = ui.dp(6);
        return params;
    }

    // #endregion
}
