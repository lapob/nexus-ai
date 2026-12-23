package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.os.PersistableBundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Testo copiato tra PC e telefono: parte solo con un tocco e ogni passaggio è firmato. Sul telefono arriva marcato
 * come riservato, così la tastiera non ne mostra l'anteprima.
 */
final class ClipboardExchange {
    private static final int LIMIT = 8_000;
    private final NexusUi ui;
    private final ConsoleSession session;
    private Button take, give;

    ClipboardExchange(NexusUi ui, ConsoleSession session) { this.ui = ui; this.session = session; }

    void build(LinearLayout parent) {
        LinearLayout card = ui.group(parent, "Testo copiato");
        card.setTag("clipboard:card");
        TextView note = ui.text("Copia da una parte, incolla dall'altra. Le password dei gestori restano sul PC.", 12, NexusUi.MUTED);
        note.setLineSpacing(ui.dp(2), 1f);
        note.setPadding(0, 0, 0, ui.dp(12));
        card.addView(note);
        take = ui.button("Prendi dal PC", false, false);
        take.setContentDescription("Copia sul telefono il testo copiato sul PC");
        take.setOnClickListener(view -> receive());
        give = ui.button("Invia al PC", false, false);
        give.setContentDescription("Copia sul PC il testo copiato sul telefono");
        give.setOnClickListener(view -> send());
        card.addView(ui.buttons(take, give), new LinearLayout.LayoutParams(-1, -2));
    }

    private void receive() {
        exchange(ConsoleSession.json("op", "read"), result -> {
            ClipData clip = ClipData.newPlainText("Dal PC", result.optString("text"));
            if (Build.VERSION.SDK_INT >= 33) {
                PersistableBundle extras = new PersistableBundle();
                extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                clip.getDescription().setExtras(extras);
            }
            clipboard().setPrimaryClip(clip);
            Notice.show(ui.context(), "Testo del PC pronto da incollare.");
        });
    }

    private void send() {
        ClipData clip = null;
        try { clip = clipboard().getPrimaryClip(); } catch (Exception ignored) { }
        CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
        if (text == null || text.toString().trim().isEmpty()) { Notice.show(ui.context(), "Sul telefono non c'è testo copiato."); return; }
        if (text.length() > LIMIT) { Notice.show(ui.context(), "Testo troppo lungo: invialo come file."); return; }
        exchange(ConsoleSession.json("op", "write", "text", text.toString()), result -> Notice.show(ui.context(), "Testo pronto da incollare sul PC."));
    }

    private void exchange(JSONObject body, ConsoleSession.ObjectCallback done) {
        busy(true);
        session.requestWithProof("clipboard", "/api/clipboard", body, result -> {
            busy(false);
            if (result.optBoolean("ok")) done.accept(result);
            else Notice.show(ui.context(), reason(result.optString("reason")));
        }, true, () -> { busy(false); Notice.show(ui.context(), "Il PC non ha risposto. Riprova."); });
    }

    private void busy(boolean on) { take.setEnabled(!on); give.setEnabled(!on); }

    private static String reason(String code) {
        switch (code) {
            case "empty": return "Sul PC non c'è testo copiato.";
            case "long": return "Testo troppo lungo: invialo come file.";
            case "reserved": return "Testo riservato: resta sul PC.";
            default: return "Accedi a Windows sul PC per usare il testo copiato.";
        }
    }

    private ClipboardManager clipboard() { return (ClipboardManager) ui.context().getSystemService(Context.CLIPBOARD_SERVICE); }
}
