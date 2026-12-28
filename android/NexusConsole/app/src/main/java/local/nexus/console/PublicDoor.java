package local.nexus.console;

import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/** Di chi è la tua AI adesso: «Privato» o «Pubblico», una scelta sola. La luce sta sulla parte che vale; il numero è quanti la stanno usando. */
final class PublicDoor {
    private static final int DIM = Color.rgb(153, 188, 189);
    private final NexusUi ui;
    private final ServiceControls controls;
    private final FrameLayout box;
    private final View light;
    private final LinearLayout mine, others;
    private final TextView visitors, until;
    private JSONObject snapshot;
    private boolean open, moving, drawn;
    /** Si è toccato «Pubblico» e si aspetta lo sblocco: la luce è già lì, se si annulla torna indietro. */
    private boolean asking;

    PublicDoor(NexusUi ui, ServiceControls controls) {
        this.ui = ui;
        this.controls = controls;
        box = new FrameLayout(ui.context());
        box.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        box.setBackground(ui.rounded(Color.rgb(5, 17, 18), 24, Color.argb(26, 132, 190, 192)));
        light = new View(ui.context());
        box.addView(light, new FrameLayout.LayoutParams(0, -1));
        LinearLayout sides = new LinearLayout(ui.context());
        mine = side("Privato", "person", "power:private", false);
        others = side("Pubblico", "people", "power:public", true);
        LinearLayout details = new LinearLayout(ui.context());
        details.setPadding(ui.dp(8), 0, 0, 0);
        visitors = ui.bold(ui.text("", 12, NexusUi.ACCENT));
        until = ui.text("", 12, NexusUi.MUTED);
        for (TextView detail : new TextView[] { visitors, until }) {
            detail.setFontFeatureSettings("tnum");
            detail.setPadding(0, 0, ui.dp(8), 0);
            detail.setVisibility(View.GONE);
            details.addView(detail, new LinearLayout.LayoutParams(-2, -2));
        }
        ((LinearLayout) others.getChildAt(1)).addView(details, new LinearLayout.LayoutParams(-2, -2));
        sides.addView(mine, new LinearLayout.LayoutParams(0, -1, 1));
        sides.addView(others, new LinearLayout.LayoutParams(0, -1, 1));
        sides.setMinimumHeight(ui.dp(52));
        others.setOnLongClickListener(view -> {
            if (moving || PublicAccess.open(snapshot)) return false;
            controls.choosePublic();
            return true;
        });
        box.addView(sides, new FrameLayout.LayoutParams(-1, -2));
        box.addOnLayoutChangeListener((view, left, top, right, bottom, wasLeft, wasTop, wasRight, wasBottom) -> { if (right - left != wasRight - wasLeft) box.post(() -> place(false)); });
    }

    private LinearLayout side(String name, String glyph, String tag, boolean all) {
        LinearLayout side = new LinearLayout(ui.context());
        side.setGravity(Gravity.CENTER);
        side.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), ui.dp(6));
        side.setTag(tag);
        side.setFocusable(true);
        side.setDefaultFocusHighlightEnabled(false);
        side.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 20, Color.TRANSPARENT), Color.argb(20, 101, 221, 218), 20, false));
        side.setOnClickListener(view -> choose(all));
        side.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName("android.widget.RadioButton");
                info.setCheckable(true);
                info.setChecked(open == all);
            }
        });
        ImageView sign = new ImageView(ui.context());
        sign.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, Color.WHITE, ui.dp(20)));
        sign.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        side.addView(sign, new LinearLayout.LayoutParams(ui.dp(20), ui.dp(20)));
        TextView label = ui.bold(ui.text(name, 14, NexusUi.TEXT));
        label.setPadding(ui.dp(8), 0, 0, 0);
        label.setMaxLines(1);
        label.setEllipsize(TextUtils.TruncateAt.END);
        label.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(label, new LinearLayout.LayoutParams(-2, -2));
        side.addView(words, new LinearLayout.LayoutParams(-2, -2));
        return side;
    }

    View view() { return box; }

    /** @return true finché il cambio non è misurato. */
    boolean render(JSONObject value) {
        snapshot = value;
        box.setVisibility(PublicAccess.known(value) ? View.VISIBLE : View.GONE);
        boolean waits = asking || PublicAccess.moving(value);
        // Mentre cambia, la luce è già dove si è chiesto: calda finché il PC non conferma.
        boolean shown = PublicAccess.open(value) != waits;
        if (!drawn || shown != open || waits != moving) {
            boolean slides = drawn && shown != open;
            open = shown;
            moving = waits;
            drawn = true;
            light.setBackground(glass(moving));
            tint(mine, !open);
            tint(others, open);
            place(slides);
        }
        int count = moving ? 0 : PublicAccess.visitors(value);
        long end = moving ? 0L : PublicAccess.until(value);
        show(visitors, count > 0 ? String.valueOf(count) : "");
        show(until, end > 0L ? Formats.clock(end) : "");
        mine.setContentDescription("Privato: la tua AI risponde solo a te");
        others.setContentDescription("Pubblico: la tua AI risponde a tutti" + (open && !moving ? ". " + PublicAccess.spoken(value) + (count > 0 && end > 0L ? ", fino alle " + Formats.clock(end) : "") : ""));
        mine.setEnabled(!moving);
        others.setEnabled(!moving);
        return moving;
    }

    private GradientDrawable glass(boolean warm) {
        return ui.rounded(warm ? Color.rgb(38, 34, 27) : Color.rgb(9, 46, 47), 20, warm ? Color.argb(110, 246, 205, 160) : Color.argb(110, 101, 221, 218));
    }

    private void tint(LinearLayout side, boolean lit) {
        int color = lit ? NexusUi.TEXT : DIM;
        ((ImageView) side.getChildAt(0)).setColorFilter(lit ? NexusUi.ACCENT : DIM);
        ((TextView) ((LinearLayout) side.getChildAt(1)).getChildAt(0)).setTextColor(color);
    }

    private static void show(TextView view, String value) {
        if (value.contentEquals(view.getText())) return;
        view.setText(value);
        view.setVisibility(value.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** La luce scivola da una parte all'altra, senza accendersi due volte. */
    private void place(boolean slides) {
        int half = (box.getWidth() - box.getPaddingLeft() - box.getPaddingRight()) / 2;
        if (half <= 0) return;
        if (light.getLayoutParams().width != half) {
            light.getLayoutParams().width = half;
            light.requestLayout();
        }
        float target = open ? half : 0f;
        light.animate().cancel();
        if (slides && ui.motion().enabled() && box.isShown()) light.animate().translationX(target).setDuration(ui.motion().duration(NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
        else light.setTranslationX(target);
    }

    private void choose(boolean all) {
        if (moving || all == PublicAccess.open(snapshot)) return;
        box.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        if (all) {
            asking = true;
            controls.openPublic(() -> { asking = false; render(snapshot); });
        }
        else controls.closePublic(() -> render(snapshot));
        render(snapshot);
    }
}
