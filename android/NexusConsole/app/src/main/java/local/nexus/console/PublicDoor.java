package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.LiquidLight;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.SideDrag;
import local.nexus.motion.NexusMotion;

import android.graphics.Canvas;
import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Quale delle due schermate si guarda: «Privato», ciò che è acceso per te, o «Pubblico», ciò che possono usare gli altri.
 * Si tocca o si trascina la luce. Se è aperta lo dice il punto accanto a «Pubblico», il numero è quanti la stanno usando,
 * il filo quanto manca perché torni privata.
 */
final class PublicDoor {
    private static final int DIM = Color.rgb(153, 188, 189);
    private final NexusUi ui;
    private final Runnable turned;
    private final ServiceControls controls;
    private final FrameLayout box;
    private final Light light;
    private final LinearLayout mine, others;
    private final TextView visitors;
    private final View live;
    private JSONObject snapshot;
    private boolean moving, drawn;

    /** `turned`: è cambiata la schermata da mostrare. */
    PublicDoor(NexusUi ui, ServiceControls controls, Runnable turned) {
        this.ui = ui;
        this.turned = turned;
        this.controls = controls;
        box = new Rail();
        box.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        box.setBackground(ui.rounded(Color.rgb(5, 17, 18), 24, Color.argb(26, 132, 190, 192)));
        // Lo slancio della luce si spegne nel margine: nessuno lo taglia.
        box.setClipChildren(false);
        box.setClipToPadding(false);
        light = new Light();
        box.addView(light, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout sides = new LinearLayout(ui.context());
        mine = side("Privato", "person", "power:private", false);
        others = side("Pubblico", "people", "power:public", true);
        live = new View(ui.context());
        live.setBackground(ui.rounded(NexusUi.ACCENT, 3, Color.TRANSPARENT));
        live.setAlpha(0f);
        LinearLayout.LayoutParams point = new LinearLayout.LayoutParams(ui.dp(6), ui.dp(6));
        point.leftMargin = ui.dp(8);
        others.addView(live, point);
        visitors = ui.bold(ui.text("", 12, NexusUi.ACCENT));
        visitors.setFontFeatureSettings("tnum");
        visitors.setPadding(ui.dp(5), 0, 0, 0);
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
        side.setOnClickListener(view -> turn(all));
        side.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName("android.widget.RadioButton");
                info.setCheckable(true);
                info.setChecked(PublicAccess.viewing == all);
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
        boolean animated = drawn && box.isShown() && ui.motion().enabled(), all = PublicAccess.viewing;
        moving = PublicAccess.moving(value);
        if (!drawn) place(false);
        drawn = true;
        boolean open = PublicAccess.live(value, AiPower.state(value));
        int count = open ? PublicAccess.visitors(value) : 0;
        long end = open ? PublicAccess.until(value) : 0L;
        light.drop.remains(open && all ? PublicAccess.remains(value) : 0f, animated);
        glow(open, animated);
        show(visitors, count > 0 ? String.valueOf(count) : "");
        mine.setContentDescription("Privato: ciò che è acceso per te");
        others.setContentDescription("Pubblico: ciò che possono usare gli altri. " + (open ? "Aperta: " + PublicAccess.spoken(value) + (count > 0 && end > 0L ? ", fino alle " + Formats.clock(end) : "") : "Chiusa"));
        return moving;
    }

    private boolean glowing;

    /** Il punto della porta aperta: si vede da tutte e due le schermate. */
    private void glow(boolean open, boolean animated) {
        if (open == glowing) return;
        glowing = open;
        live.animate().cancel();
        if (animated) live.animate().alpha(open ? 1f : 0f).scaleX(open ? 1f : .3f).scaleY(open ? 1f : .3f).setDuration(ui.motion().duration(NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
        else { live.setAlpha(open ? 1f : 0f); live.setScaleX(1f); live.setScaleY(1f); }
    }

    /** La goccia si tocca da una parte o si prende col dito e si porta di là: la schermata cambia a metà strada. */
    private final class Rail extends FrameLayout implements SideDrag.Track {
        private final SideDrag drag = new SideDrag(this, this);
        private float from;
        private boolean before;

        Rail() { super(PublicDoor.this.ui.context()); }

        @Override public boolean onInterceptTouchEvent(MotionEvent event) { return drag.feed(event); }

        @android.annotation.SuppressLint("ClickableViewAccessibility")
        @Override public boolean onTouchEvent(MotionEvent event) { return drag.feed(event) || super.onTouchEvent(event); }

        @Override public void begins() { from = light.drop.start(); before = PublicAccess.viewing; }

        @Override public void moves(float distance) {
            float half = light.getWidth() / 2f, at = Math.max(0f, Math.min(half, from + distance));
            light.drop.follow(at);
            if (at != half / 2f) look(at > half / 2f);
        }

        @Override public void ends(float speed, boolean dropped) {
            float half = light.getWidth() / 2f, thrown = light.drop.start() + speed * .12f;
            look(dropped ? before : thrown > half / 2f);
            place(true);
        }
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
        float half = light.getWidth() / 2f, start = PublicAccess.viewing ? half : 0f;
        if (half <= 0f) return;
        light.drop.walls(0f, 2f * half, box.getPaddingLeft());
        if (slides) light.drop.to(start, start + half, 0f); else light.drop.place(start, start + half, 0f);
    }

    private void turn(boolean all) {
        if (all == PublicAccess.viewing) return;
        look(all);
        place(ui.motion().enabled());
    }

    /** Cambia la schermata, non lo stato: aprire e chiudere lo fa il nucleo. */
    private void look(boolean all) {
        if (all == PublicAccess.viewing) return;
        PublicAccess.viewing = all;
        box.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        turned.run();
    }
}
