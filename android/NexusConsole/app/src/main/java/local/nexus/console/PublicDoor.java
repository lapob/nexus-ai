package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.LiquidLight;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;

import android.graphics.Canvas;
import android.graphics.Color;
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

/** Di chi è la tua AI adesso: «Privato» o «Pubblico», una scelta sola. La luce sta sulla parte che vale; il numero è quanti la stanno usando, il filo quanto manca perché torni privata. */
final class PublicDoor {
    private static final int DIM = Color.rgb(153, 188, 189);
    private final NexusUi ui;
    private final ServiceControls controls;
    private final FrameLayout box;
    private final Light light;
    private final LinearLayout mine, others;
    private final TextView visitors;
    private JSONObject snapshot;
    private boolean open, moving, drawn;

    PublicDoor(NexusUi ui, ServiceControls controls) {
        this.ui = ui;
        this.controls = controls;
        box = new FrameLayout(ui.context());
        box.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        box.setBackground(ui.rounded(Color.rgb(5, 17, 18), 24, Color.argb(26, 132, 190, 192)));
        light = new Light();
        box.addView(light, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout sides = new LinearLayout(ui.context());
        mine = side("Privato", "person", "power:private", false);
        others = side("Pubblico", "people", "power:public", true);
        visitors = ui.bold(ui.text("", 12, NexusUi.ACCENT));
        visitors.setFontFeatureSettings("tnum");
        visitors.setPadding(ui.dp(8), 0, 0, 0);
        visitors.setVisibility(View.GONE);
        others.addView(visitors, new LinearLayout.LayoutParams(-2, -2));
        sides.addView(mine, new LinearLayout.LayoutParams(0, -1, 1));
        sides.addView(others, new LinearLayout.LayoutParams(0, -1, 1));
        sides.setMinimumHeight(ui.dp(52));
        others.setOnLongClickListener(view -> {
            if (moving || PublicAccess.open(snapshot)) return false;
            controls.choosePublic();
            return true;
        });
        box.addView(sides, new FrameLayout.LayoutParams(-1, -2));
        box.addOnLayoutChangeListener((view, left, top, right, bottom, wasLeft, wasTop, wasRight, wasBottom) -> { if (right - left != wasRight - wasLeft || bottom - top != wasBottom - wasTop) box.post(() -> place(false)); });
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
        side.addView(label, new LinearLayout.LayoutParams(-2, -2));
        return side;
    }

    View view() { return box; }

    /** @return true finché il cambio non è misurato. */
    boolean render(JSONObject value) {
        snapshot = value;
        box.setVisibility(PublicAccess.known(value) ? View.VISIBLE : View.GONE);
        // Mentre cambia, la luce è già dove si è chiesto: calda finché il PC non conferma.
        boolean waits = PublicAccess.moving(value), shown = PublicAccess.shown(value);
        if (!drawn || shown != open || waits != moving) {
            boolean slides = drawn && shown != open, live = drawn && box.isShown() && ui.motion().enabled();
            light.drop.waits(waits, moving && !waits && shown == open, live);
            open = shown;
            moving = waits;
            drawn = true;
            place(slides && live);
        }
        int count = moving ? 0 : PublicAccess.visitors(value);
        long end = moving ? 0L : PublicAccess.until(value);
        light.drop.remains(moving ? 0f : PublicAccess.remains(value), box.isShown() && ui.motion().enabled());
        show(visitors, count > 0 ? String.valueOf(count) : "");
        mine.setContentDescription("Privato: la tua AI risponde solo a te");
        others.setContentDescription("Pubblico: la tua AI risponde a tutti" + (open && !moving ? ". " + PublicAccess.spoken(value) + (count > 0 && end > 0L ? ", fino alle " + Formats.clock(end) : "") : ""));
        return moving;
    }

    /** La luce sotto le due parti: segno e nome si accendono man mano che ci passa. */
    private final class Light extends NexusCanvasView {
        final LiquidLight drop = new LiquidLight(PublicDoor.this.ui, this::follow);

        Light() { super(PublicDoor.this.ui.context(), PublicDoor.this.ui.motion()); }

        private void follow() {
            if (getWidth() > 0) {
                float half = getWidth() / 2f, at = Math.max(0f, Math.min(1f, (drop.middle() - half / 2f) / half));
                tint(mine, 1f - at);
                tint(others, at);
            }
            postInvalidateOnAnimation();
        }

        @Override protected void onDraw(Canvas canvas) { super.onDraw(canvas); drop.draw(canvas, getHeight(), dp(20)); }
    }

    private static void tint(LinearLayout side, float lit) {
        View sign = side.getChildAt(0);
        ((ImageView) sign).setColorFilter(ControlCoreView.blend(DIM, NexusUi.ACCENT, lit));
        sign.setScaleX(.9f + .16f * lit);
        sign.setScaleY(.9f + .16f * lit);
        ((TextView) side.getChildAt(1)).setTextColor(ControlCoreView.blend(DIM, NexusUi.TEXT, lit));
    }

    private static void show(TextView view, String value) {
        if (value.contentEquals(view.getText())) return;
        view.setText(value);
        view.setVisibility(value.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** La luce scivola da una parte all'altra, senza accendersi due volte. */
    private void place(boolean slides) {
        float half = light.getWidth() / 2f, start = open ? half : 0f;
        if (half <= 0f) return;
        if (slides) light.drop.to(start, start + half, 0f); else light.drop.place(start, start + half, 0f);
    }

    private void choose(boolean all) {
        if (all == PublicAccess.shown(snapshot)) return;
        box.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        if (all) controls.openPublic(() -> render(snapshot)); else controls.closePublic(() -> render(snapshot));
        render(snapshot);
    }
}
