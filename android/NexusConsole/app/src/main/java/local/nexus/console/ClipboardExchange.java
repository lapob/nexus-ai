package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.QuickKeyView;

import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.os.PersistableBundle;

import org.json.JSONObject;

/**
 * Testo copiato tra PC e telefono: parte solo con un tocco e ogni passaggio è firmato. Sul telefono arriva marcato
 * come riservato, così la tastiera non ne mostra l'anteprima.
 */
final class ClipboardExchange {
    private static final int LIMIT = 8_000;
    private final NexusUi ui;
    private final ConsoleSession session;
    /** I due versi dello scambio, ognuno con il suo tasto: prendere dal PC e mandare al PC. */
    final QuickKeyView take, give;

    ClipboardExchange(NexusUi ui, ConsoleSession session) {
        this.ui = ui;
        this.session = session;
        take = key("take", "Prendi il testo copiato sul PC", "Copia sul telefono il testo copiato sul PC", this::receive);
        give = key("give", "Manda al PC il testo copiato", "Copia sul PC il testo copiato sul telefono", this::send);
    }

    private QuickKeyView key(String glyph, String hint, String description, Runnable action) {
        QuickKeyView key = new QuickKeyView(ui, glyph, description);
        key.setTag("quick:" + glyph);
        key.setTooltipText(hint);
        key.setOnClickListener(view -> action.run());
        return key;
    }

    private void receive() {
        exchange(take, ConsoleSession.json("op", "read"), result -> {
            ClipData clip = ClipData.newPlainText("Dal PC", result.optString("text"));
            if (Build.VERSION.SDK_INT >= 33) {
                PersistableBundle extras = new PersistableBundle();
                extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                clip.getDescription().setExtras(extras);
            }
            clipboard().setPrimaryClip(clip);
        });
    }

    private void send() {
        ClipData clip = null;
        try { clip = clipboard().getPrimaryClip(); } catch (Exception ignored) { }
        CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
        if (text == null || text.toString().trim().isEmpty()) { Notice.show(ui.context(), "Sul telefono non c'è testo copiato."); return; }
        if (text.length() > LIMIT) { Notice.show(ui.context(), "Testo troppo lungo: invialo come file."); return; }
        exchange(give, ConsoleSession.json("op", "write", "text", text.toString()), result -> { });
    }

    /** Se va bene basta la spunta sul tasto; le parole servono solo quando c'è qualcosa da fare. */
    private void exchange(QuickKeyView key, JSONObject body, ConsoleSession.ObjectCallback done) {
        if (take.busy() || give.busy()) return;
        key.setBusy(true);
        session.requestWithProof("clipboard", "/api/clipboard", body, result -> {
            key.setBusy(false);
            if (result.optBoolean("ok")) { done.accept(result); key.done(); }
            else Notice.show(ui.context(), reason(result.optString("reason")));
        }, true, () -> { key.setBusy(false); Notice.show(ui.context(), "Il PC non ha risposto. Riprova."); });
    }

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
