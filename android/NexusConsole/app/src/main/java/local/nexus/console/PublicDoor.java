package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/** «Pubblico», sotto le parti dell'AI: la sua luce dice se la tua AI è aperta agli altri, il numero quanti la stanno usando. */
final class PublicDoor {
    private final NexusUi ui;
    private final ServiceControls controls;
    private final LinearLayout box;
    private final CommandKeyView light;
    private final TextView visitors, until;
    private JSONObject snapshot;
    private int lamp = -1;

    PublicDoor(NexusUi ui, ServiceControls controls) {
        this.ui = ui;
        this.controls = controls;
        box = new LinearLayout(ui.context());
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(ui.dp(12), ui.dp(8), ui.dp(18), ui.dp(8));
        box.setMinimumHeight(ui.dp(64));
        box.setTag("power:public");
        box.setFocusable(true);
        box.setDefaultFocusHighlightEnabled(false);
        box.setOnClickListener(view -> toggle());
        box.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName("android.widget.Switch");
                info.setCheckable(true);
                info.setChecked(lamp == CommandKeyView.ON);
            }
        });
        light = new CommandKeyView(ui, ui.dp(48)).set("people", "", false, true).asLight();
        box.addView(light, new LinearLayout.LayoutParams(-2, -2));
        TextView name = ui.bold(ui.text("Pubblico", 14, NexusUi.TEXT));
        name.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        name.setPadding(ui.dp(12), 0, ui.dp(8), 0);
        box.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        until = ui.text("", 13, NexusUi.MUTED);
        until.setFontFeatureSettings("tnum");
        until.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        box.addView(until, new LinearLayout.LayoutParams(-2, -2));
        visitors = ui.bold(ui.text("", 18, NexusUi.TEXT));
        visitors.setPadding(ui.dp(12), 0, 0, 0);
        visitors.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        box.addView(visitors, new LinearLayout.LayoutParams(-2, -2));
    }

    View view() { return box; }

    /** @return true finché il cambio non è misurato. */
    boolean render(JSONObject value) {
        snapshot = value;
        box.setVisibility(PublicAccess.known(value) ? View.VISIBLE : View.GONE);
        boolean moving = PublicAccess.moving(value);
        int next = moving ? CommandKeyView.MOVING : PublicAccess.open(value) ? CommandKeyView.ON : CommandKeyView.OFF;
        if (next != lamp) {
            lamp = next;
            light.lamps(next);
            int fill = next == CommandKeyView.ON ? Color.rgb(7, 35, 36) : next == CommandKeyView.MOVING ? Color.rgb(24, 24, 20) : Color.rgb(5, 17, 18);
            int stroke = next == CommandKeyView.ON ? Color.argb(96, 101, 221, 218) : next == CommandKeyView.MOVING ? Color.argb(84, 246, 205, 160) : Color.argb(26, 132, 190, 192);
            box.setBackground(ui.pressable(ui.rounded(fill, 20, stroke), NexusUi.lighten(fill, 6), 20, false));
        }
        int count = moving ? 0 : PublicAccess.visitors(value);
        String shown = count > 0 ? String.valueOf(count) : "";
        if (!shown.contentEquals(visitors.getText())) { visitors.setText(shown); visitors.setVisibility(count > 0 ? View.VISIBLE : View.GONE); }
        long end = moving ? 0L : PublicAccess.until(value);
        String closes = end > 0L ? Formats.clock(end) : "";
        if (!closes.contentEquals(until.getText())) until.setText(closes);
        box.setContentDescription("Accesso pubblico alla tua AI: " + PublicAccess.spoken(value) + (count > 0 && end > 0L ? ", fino alle " + closes : ""));
        box.setEnabled(!moving);
        light.hold(true);
        return moving;
    }

    private void toggle() {
        box.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        if (PublicAccess.open(snapshot)) controls.closePublic(() -> render(snapshot));
        else controls.openPublic();
        render(snapshot);
    }
}