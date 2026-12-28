package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Glide;
import local.nexus.console.ui.LiquidLight;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.SideDrag;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONObject;

/**
 * Quale delle due facce del nucleo si guarda, come sul telefono: «Privato» o «Pubblico». Al polso lo spazio è poco: il nome
 * lo porta soltanto la parte che vale, l'altra resta il suo segno; un tocco ovunque passa di là, oppure si trascina la luce.
 * Il punto sul segno del pubblico dice che è aperta.
 */
@SuppressLint("ViewConstructor")
final class WatchDoor extends NexusCanvasView implements SideDrag.Track {
    private static final int DIM = Color.rgb(153, 188, 189);
    private static final String[] NAMES = { "Privato", "Pubblico" };
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG), words = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final RectF shape = new RectF();
    private final NexusGlyphDrawable[] signs = new NexusGlyphDrawable[2];
    private final int wide, tall, sign;
    private final float letters;
    private final Runnable turned;
    private final SideDrag drag = new SideDrag(this, this);
    private boolean drawn, open;
    /** Quanto si vede il punto della porta aperta. */
    private float shine;
    private final Glide glow;
    private String count = "";
    private final LiquidLight light;
    private final float inset, small;

    /** {@code turned}: è cambiata la faccia da mostrare. */
    WatchDoor(NexusUi ui, int size, Runnable turned) {
        super(ui.context(), ui.motion());
        this.turned = turned;
        glow = new Glide(ui.motion(), true, .01f, value -> { shine = value; invalidate(); });
        wide = Math.round(size * .45f);
        tall = Math.round(size * .12f);
        sign = Math.round(tall * .5f);
        inset = tall * .07f;
        small = tall * .98f;
        light = new LiquidLight(ui, this::postInvalidateOnAnimation);
        light.walls(inset, wide - inset, inset);
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(Math.max(1f, dp(1)));
        android.widget.TextView sample = ui.text("", 12, NexusUi.TEXT);
        ui.bold(sample);
        words.setTypeface(sample.getTypeface());
        // Una sola misura per tutti e due i nomi, con il posto già pronto per i presenti: quando arriva qualcuno niente si rimpicciolisce.
        words.setTextSize(tall * .36f);
        letters = Math.min(tall * .36f, tall * .36f * room() / (words.measureText(NAMES[1]) + tall * .14f + words.measureText("8")));
        signs[0] = new NexusGlyphDrawable(ui.motion(), "person", Color.WHITE, sign);
        signs[1] = new NexusGlyphDrawable(ui.motion(), "people", Color.WHITE, sign);
        setClickable(true);
        setFocusable(true);
        setOnClickListener(view -> { look(!PublicAccess.viewing); settle(motion.enabled()); });
    }

    /** Spazio per il nome nella parte larga. */
    private float room() { return wide - small - sign - tall * .48f; }

    /** Cambia ciò che si guarda, non lo stato: aprire e chiudere lo fa il nucleo. */
    private void look(boolean all) {
        if (all == PublicAccess.viewing) return;
        PublicAccess.viewing = all;
        WatchTouch.feel(WatchTouch.STEP);
        turned.run();
    }

    /** La luce va al posto della faccia scelta. */
    private void settle(boolean slides) {
        boolean all = PublicAccess.viewing;
        float start = all ? small : inset, end = all ? wide - inset : wide - small;
        if (slides) light.to(start, end, inset); else light.place(start, end, inset);
    }

    // #region Trascinare la luce

    private float from;
    private boolean before, taken;

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) taken = false;
        if (!drag.feed(event)) return super.onTouchEvent(event);
        if (!taken) {
            taken = true;
            MotionEvent cancel = MotionEvent.obtain(event);
            cancel.setAction(MotionEvent.ACTION_CANCEL);
            super.onTouchEvent(cancel);
            cancel.recycle();
        }
        return true;
    }

    @Override public void begins() { from = light.start(); before = PublicAccess.viewing; }

    @Override public void moves(float distance) {
        float at = Math.max(inset, Math.min(small, from + distance)), half = (inset + small) / 2f;
        light.follow(at);
        if (at != half) look(at > half);
    }

    @Override public void ends(float speed, boolean dropped) {
        look(dropped ? before : light.start() + speed * .12f > (inset + small) / 2f);
        settle(true);
    }

    // #endregion


    @Override protected void onMeasure(int width, int height) { setMeasuredDimension(wide, tall); }

    void show(JSONObject snapshot) {
        boolean all = PublicAccess.viewing, opened = PublicAccess.live(snapshot, AiPower.state(snapshot));
        int visitors = opened ? PublicAccess.visitors(snapshot) : 0;
        String number = visitors > 0 ? String.valueOf(visitors) : "";
        setContentDescription((all ? "Pubblico: ciò che possono usare gli altri. " : "Privato: ciò che è acceso per te. ") + (opened ? "Aperta agli altri: " + PublicAccess.spoken(snapshot) : "Chiusa agli altri"));
        boolean live = drawn && isShown() && motion.enabled();
        light.remains(opened && all ? PublicAccess.remains(snapshot) : 0f, live);
        if (opened != open) { open = opened; if (live) glow.to(open ? 1f : 0f, NexusMotion.SPRING); else { glow.place(shine = open ? 1f : 0f); invalidate(); } }
        if (drawn && number.equals(count)) return;
        count = number;
        if (!drawn) settle(false);
        drawn = true;
        invalidate();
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
        point = -1f;
        side(canvas, 1, place, small, wide, wide - small / 2f);
        if (shine <= .01f) return;
        fill.setColor(NexusUi.ACCENT);
        fill.setAlpha(Math.round(255 * shine));
        canvas.drawCircle(point, (tall - sign) / 2f + sign * .06f, tall * .055f * (.4f + .6f * shine), fill);
    }

    /** Dove sta il punto: sull'angolo del segno del pubblico, che si sposta con la luce. */
    private float point;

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
        float name = words.measureText(NAMES[index]), extra = number.isEmpty() ? 0f : gap + words.measureText(number), room = room();
        if (name + extra > room) { words.setTextSize(letters * room / (name + extra)); name = words.measureText(NAMES[index]); extra = number.isEmpty() ? 0f : gap + words.measureText(number); }
        float start = (from + to - sign - gap - name - extra) / 2f, x = alone - sign / 2f + (start - alone + sign / 2f) * shown;
        point = x + sign * 1.02f;
        int saved = canvas.save();
        canvas.translate(x, (tall - sign) / 2f);
        float grown = .9f + .16f * shown;
        canvas.scale(grown, grown, sign / 2f, sign / 2f);
        signs[index].setColorFilter(new PorterDuffColorFilter(ControlCoreView.blend(DIM, NexusUi.ACCENT, shown), PorterDuff.Mode.SRC_IN));
        signs[index].draw(canvas);
        canvas.restoreToCount(saved);
        // Le due scritte non si incontrano mai: una finisce prima che l'altra cominci.
        // E nessuna arriva sul bordo: finché non ci sta intera non si vede.
        float over = x + sign + gap + name + extra - (wide - tall * .15f), fits = Math.max(0f, Math.min(1f, 1f - over / (tall * .2f)));
        int alpha = Math.round(255 * fits * Math.max(0f, 2f * shown - 1f));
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
        info.setChecked(PublicAccess.viewing);
    }
}
