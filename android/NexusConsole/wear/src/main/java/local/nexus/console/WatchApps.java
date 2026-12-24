package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Sette app del PC disposte a nido d'ape, la forma che riempie meglio un tondo. Un tocco apre l'app o la porta davanti;
 * più tocchi di fila aprono più app insieme. I posti cambiano solo entrando nella pagina, mai sotto il dito.
 */
final class WatchApps {
    private static final float[][] PLACES = { { .5f, .5f }, { .345f, .275f }, { .655f, .275f }, { .19f, .5f }, { .81f, .5f }, { .345f, .725f }, { .655f, .725f } };
    private static final String USES = "watch-app-uses";
    private static final long REFRESH_MS = 4_000L, NOTE_MS = 2_600L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final AppLibrary library;
    private final ImageView[] keys = new ImageView[PLACES.length];
    private final TextView heading, note;
    private final List<String> order = new ArrayList<>();
    private final Map<String, String> labels = new HashMap<>();
    private final Set<String> open = new HashSet<>(), pending = new HashSet<>(), landing = new HashSet<>();
    private final String[] shown = new String[PLACES.length];
    private boolean active, reading, available = true;
    private long noteUntil;

    WatchApps(NexusUi ui, ConsoleSession session, Handler main, FrameLayout page, int size) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        library = new AppLibrary(session, main, ui.context().getCacheDir(), id -> !id.startsWith("pc-") || uses().contains(id));
        heading = text(13, NexusUi.TEXT);
        heading.setText("App del PC");
        heading.setAccessibilityHeading(true);
        WatchPages.place(page, heading, size, .5f, .115f, .44f);
        for (int index = 0; index < PLACES.length; index++) {
            ImageView key = new ImageView(ui.context());
            key.setScaleType(ImageView.ScaleType.CENTER);
            key.setMinimumWidth(ui.dp(AppPlateDrawable.SIZE_DP));
            key.setMinimumHeight(ui.dp(AppPlateDrawable.SIZE_DP));
            key.setFocusable(true);
            key.setDefaultFocusHighlightEnabled(false);
            key.setVisibility(View.INVISIBLE);
            keys[index] = key;
            WatchPages.place(page, key, size, PLACES[index][0], PLACES[index][1], 0f);
        }
        note = text(12, NexusUi.MUTED);
        note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        WatchPages.place(page, note, size, .5f, .888f, .46f);
    }

    private TextView text(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setGravity(android.view.Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(android.text.TextUtils.TruncateAt.END);
        return view;
    }

    private SharedPreferences uses() { return ui.context().getSharedPreferences(USES, Context.MODE_PRIVATE); }

    /** Lo stato si legge solo mentre la pagina è davanti. */
    void setActive(boolean value) {
        main.removeCallbacks(refresh);
        if (value && !active) { order.clear(); library.restore(this::show); }
        active = value;
        if (value) refresh.run();
    }

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (!active) return;
            main.postDelayed(this, REFRESH_MS);
            if (reading) return;
            reading = true;
            session.request("GET", "/api/presence/status", null, true, value -> { reading = false; read(value); }, true, () -> reading = false);
        }
    };

    private void read(JSONObject value) {
        available = value.optBoolean("available");
        open.clear();
        labels.clear();
        List<String> known = new ArrayList<>();
        JSONArray applications = available ? value.optJSONArray("applications") : null;
        if (applications != null) for (int index = 0; index < applications.length(); index++) {
            JSONObject entry = applications.optJSONObject(index);
            String id = entry == null ? "" : entry.optString("id");
            if (id.isEmpty() || !entry.optBoolean("available") || "server-console".equals(id)) continue;
            labels.put(id, entry.optString("label", id));
            if ("open".equals(entry.optString("state"))) open.add(id);
            if (!id.startsWith("pc-") || uses().contains(id)) known.add(id);
        }
        if (available) {
            for (String[] own : new String[][] { { "nexusnxs", "NexusNXS", "fullApp" }, { "claude", "Claude", "claude" } }) {
                labels.put(own[0], own[1]);
                known.add(own[0]);
                if ("open".equals(value.optString(own[2]))) open.add(own[0]);
            }
        }
        if (order.isEmpty()) {
            known.sort((a, b) -> uses().getInt(b, 0) - uses().getInt(a, 0));
            order.addAll(known.subList(0, Math.min(PLACES.length, known.size())));
        }
        library.sync(value.optString("libraryRevision"), this::show);
        show();
    }

    private void show() {
        for (int index = 0; index < keys.length; index++) {
            ImageView key = keys[index];
            String id = index < order.size() && available ? order.get(index) : "";
            String look = id + open.contains(id) + pending.contains(id) + library.revision();
            if (look.equals(shown[index])) continue;
            shown[index] = look;
            key.setVisibility(id.isEmpty() ? View.INVISIBLE : View.VISIBLE);
            if (id.isEmpty()) continue;
            String label = labels.getOrDefault(id, id);
            AppPlateDrawable plate = new AppPlateDrawable(ui, library.glyph(id), library.icon(id),
                pending.contains(id) ? AppPlateDrawable.WAITING : open.contains(id) ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED);
            if (!pending.contains(id) && landing.remove(id)) plate.land();
            key.setImageDrawable(plate);
            key.setAlpha(open.contains(id) || pending.contains(id) ? 1f : .78f);
            key.setContentDescription(label + (pending.contains(id) ? ", apertura" : open.contains(id) ? ", aperta. Tocca per portarla davanti" : ". Tocca per aprirla"));
            key.setEnabled(!pending.contains(id));
            key.setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); launch(id, label); });
        }
        if (android.os.SystemClock.uptimeMillis() < noteUntil) return;
        int count = open.size();
        note.setText(!available ? "Accedi a Windows" : labels.isEmpty() ? "Leggo le app…" : count == 0 ? "Tocca per aprire" : count == 1 ? "1 aperta" : count + " aperte");
    }

    private void say(String text) {
        noteUntil = android.os.SystemClock.uptimeMillis() + NOTE_MS;
        note.setText(text);
        main.postDelayed(this::show, NOTE_MS + 50L);
    }

    /** Stesso comando firmato di Control sul telefono: piano, biglietto, esecuzione. */
    private void launch(String id, String label) {
        if (!pending.add(id)) return;
        uses().edit().putInt(id, uses().getInt(id, 0) + 1).apply();
        say(pending.size() > 1 ? "Apro " + pending.size() + " app…" : "Apro " + label + "…");
        show();
        String action = "nexusnxs".equals(id) ? "open-full-app" : "claude".equals(id) ? "open-claude" : "open-application";
        JSONObject command = "open-application".equals(action) ? json("action", action, "applicationId", id) : json("action", action);
        Runnable failed = () -> done(id, label + " non confermata");
        session.requestCommandWithProof("presence-plan", "/api/presence/plan", command, plan -> {
            if (!plan.optBoolean("changed", true)) { opened(id, label); return; }
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null) { failed.run(); return; }
            session.requestCommandWithProof("presence-execute", "/api/presence/execute",
                json("ticketId", proposal.optString("id"), "approved", true), result -> opened(id, label), failed);
        }, failed);
    }

    private void opened(String id, String label) {
        open.add(id);
        landing.add(id);
        done(id, label + " aperta");
    }

    private void done(String id, String text) {
        pending.remove(id);
        say(pending.isEmpty() ? text : "Apro " + pending.size() + " app…");
        show();
        if (active) { main.removeCallbacks(refresh); main.postDelayed(refresh, 700L); }
    }
}
