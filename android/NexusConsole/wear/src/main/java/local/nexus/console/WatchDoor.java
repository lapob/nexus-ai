package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.LiquidLight;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.RectF;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONObject;

/**
 * Di chi è la tua AI, come sul telefono: «Privato» o «Pubblico», una scelta sola. Al polso lo spazio è poco: il nome lo
 * porta soltanto la parte che vale, l'altra resta il suo segno, e un tocco ovunque passa di là.
 */
@SuppressLint("ViewConstructor")
final class WatchDoor extends NexusCanvasView {
    private static final int DIM = Color.rgb(153, 188, 189);
    private static final String[] NAMES = { "Privato", "Pubblico" };
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG), words = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final RectF shape = new RectF();
    private final NexusGlyphDrawable[] signs = new NexusGlyphDrawable[2];
    private final int wide, tall, sign;
    private final float letters;
    private boolean open, moving, drawn;
    private String count = "";
    private final LiquidLight light;
    private final float inset, small;

    WatchDoor(NexusUi ui, int size) {
        super(ui.context(), ui.motion());
        wide = Math.round(size * .42f);
        tall = Math.round(size * .12f);
        sign = Math.round(tall * .5f);
        letters = tall * .36f;
        inset = tall * .07f;
        small = tall * 1.05f;
        light = new LiquidLight(ui, this::postInvalidateOnAnimation);
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(Math.max(1f, dp(1)));
        android.widget.TextView sample = ui.text("", 12, NexusUi.TEXT);
        ui.bold(sample);
        words.setTypeface(sample.getTypeface());
        signs[0] = new NexusGlyphDrawable(ui.motion(), "person", Color.WHITE, sign);
        signs[1] = new NexusGlyphDrawable(ui.motion(), "people", Color.WHITE, sign);
        setClickable(true);
        setFocusable(true);
    }

    @Override protected void onMeasure(int width, int height) { setMeasuredDimension(wide, tall); }

    /** La luce è già dove si è chiesto, calda finché il PC non conferma. */
    void show(JSONObject snapshot) {
        boolean waits = PublicAccess.moving(snapshot), shown = PublicAccess.shown(snapshot);
        int visitors = waits ? 0 : PublicAccess.visitors(snapshot);
        String number = visitors > 0 ? String.valueOf(visitors) : "";
        setContentDescription("La tua AI: " + (shown ? "pubblica. " + (waits ? "" : PublicAccess.spoken(snapshot) + ". ") + "Tocca per tenerla solo per te" : "privata. Tocca per aprirla a tutti per un’ora"));
        boolean live = drawn && isShown() && motion.enabled(), slides = live && shown != open;
        light.remains(waits ? 0f : PublicAccess.remains(snapshot), live);
        if (drawn && shown == open && waits == moving && number.equals(count)) return;
        light.waits(waits, moving && !waits && shown == open, live);
        open = shown;
        moving = waits;
        count = number;
        drawn = true;
        float start = open ? small : inset, end = open ? wide - inset : wide - small;
        if (slides) light.to(start, end, inset); else light.place(start, end, inset);
    }

    @Override protected void drawableStateChanged() {
        super.drawableStateChanged();
        float scale = isPressed() ? .95f : 1f;
        if (motion.enabled()) animate().scaleX(scale).scaleY(scale).setDuration(motion.duration(isPressed() ? NexusMotion.PRESS : NexusMotion.RELEASE)).start();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        // Dove sta la luce: 0 sul privato, 1 sul pubblico.
        float line = edge.getStrokeWidth() / 2f, place = Math.max(0f, Math.min(1f, (light.middle() - (inset + wide - small) / 2f) / (small - inset)));
        pill(canvas, line, line, wide - line, tall - line, Color.rgb(5, 17, 18), Color.argb(isFocused() ? 120 : 26, 132, 190, 192));
        light.draw(canvas, tall - 2f * inset, tall);
        side(canvas, 0, 1f - place, 0f, wide - small, small / 2f);
        side(canvas, 1, place, small, wide, wide - small / 2f);
    }

    private void pill(Canvas canvas, float left, float top, float right, float bottom, int inside, int line) {
        shape.set(left, top, right, bottom);
        float round = shape.height() / 2f;
        fill.setColor(inside);
        canvas.drawRoundRect(shape, round, round, fill);
        edge.setColor(line);
        canvas.drawRoundRect(shape, round, round, edge);
    }

    /** Segno e nome al centro della parte larga; quando la luce se ne va resta il segno, al centro della parte stretta. */
    private void side(Canvas canvas, int index, float lit, float from, float to, float alone) {
        float shown = Math.max(0f, Math.min(1f, lit)), gap = tall * .14f;
        String number = index == 1 ? count : "";
        words.setTextSize(letters);
        float name = words.measureText(NAMES[index]), extra = number.isEmpty() ? 0f : gap + words.measureText(number), room = to - from - sign - gap - tall * .4f;
        if (name + extra > room) { words.setTextSize(letters * room / (name + extra)); name = words.measureText(NAMES[index]); extra = number.isEmpty() ? 0f : gap + words.measureText(number); }
        float start = (from + to - sign - gap - name - extra) / 2f, x = alone - sign / 2f + (start - alone + sign / 2f) * shown;
        int saved = canvas.save();
        canvas.translate(x, (tall - sign) / 2f);
        float grown = .9f + .16f * shown;
        canvas.scale(grown, grown, sign / 2f, sign / 2f);
        signs[index].setColorFilter(new PorterDuffColorFilter(ControlCoreView.blend(DIM, NexusUi.ACCENT, shown), PorterDuff.Mode.SRC_IN));
        signs[index].draw(canvas);
        canvas.restoreToCount(saved);
        // Le due scritte non si incontrano mai: una finisce prima che l'altra cominci.
        int alpha = Math.round(255 * Math.max(0f, 2f * shown - 1f));
        if (alpha == 0) return;
        float base = tall / 2f - (words.ascent() + words.descent()) / 2f;
        words.setColor(NexusUi.TEXT);
        words.setAlpha(alpha);
        canvas.drawText(NAMES[index], x + sign + gap, base, words);
        if (number.isEmpty()) return;
        words.setColor(NexusUi.ACCENT);
        words.setAlpha(alpha);
        canvas.drawText(number, x + sign + gap + name + gap, base, words);
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Switch");
        info.setCheckable(true);
        info.setChecked(open);
    }
}
