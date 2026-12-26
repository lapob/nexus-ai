package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.function.Supplier;
import local.nexus.console.R;

/**
 * «Torna in cima», lo stesso su telefono e orologio: compare appena si scende, porta attorno quanta pagina è già passata e
 * al tocco la freccia parte prima della pagina. Uno scorrimento che nasce qui sopra resta della pagina sotto.
 */
@SuppressLint("ViewConstructor")
public final class ToTopView extends NexusCanvasView {
    /** Lato della vista rispetto al disco: attorno c'è l'ombra che lo stacca dal contenuto. */
    private static final float ROOM = 1.5f;
    private static final int INK = Color.rgb(211, 242, 241);
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path arrow = new Path(), disc = new Path();
    private final RectF ring = new RectF();
    private final int size, slop;
    private final float center, radius;
    private final Shader shadow, glass;
    private final Supplier<View> under;
    private boolean shown, handing;
    private float share, lift, press, startX, startY;
    private long lastFrame;
    private ValueAnimator lifting;
    private View veil;

    /** @param under chi scorre qui sotto in questo momento. */
    public ToTopView(NexusUi ui, int disc, Supplier<View> under, Runnable action) {
        super(ui.context(), ui.motion());
        this.under = under;
        size = Math.round(disc * ROOM);
        center = size / 2f;
        radius = disc / 2f;
        slop = ViewConfiguration.get(ui.context()).getScaledTouchSlop();
        shadow = new RadialGradient(center, center, center, new int[] { 0xF0020607, 0xF0020607, 0x8C020607, 0x00020607 }, new float[] { 0f, .6f, .74f, 1f }, Shader.TileMode.CLAMP);
        int fill = Color.rgb(9, 30, 32);
        glass = new LinearGradient(0, center - radius, 0, center + radius, NexusUi.lighten(fill, 18), fill, Shader.TileMode.CLAMP);
        this.disc.addCircle(center, center, radius - dp(3), Path.Direction.CW);
        float half = radius * .36f;
        arrow.moveTo(center, center + half);
        arrow.lineTo(center, center - half);
        arrow.moveTo(center - half * .82f, center - half * .18f);
        arrow.lineTo(center, center - half);
        arrow.lineTo(center + half * .82f, center - half * .18f);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setStrokeCap(Paint.Cap.ROUND);
        setId(R.id.nexus_to_top);
        setContentDescription("Torna in cima");
        setClickable(true);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
        setVisibility(INVISIBLE);
        setOnClickListener(view -> { launch(); action.run(); });
    }

    public int size() { return size; }

    /** Ombra larga che va e viene con il pulsante: le righe che gli passano sotto si dissolvono prima. */
    public ToTopView veil(View value) { veil = value; value.setAlpha(0f); return this; }

    /** A ogni movimento della pagina: se serve, e quanta ne è già passata (da 0 a 1). */
    public void follow(boolean wanted, float passed) {
        float next = Math.max(0f, Math.min(1f, passed));
        if (Math.abs(next - share) > .002f) { share = next; if (getVisibility() == VISIBLE) invalidate(); }
        if (wanted == shown) return;
        shown = wanted;
        animate().cancel();
        if (veil != null) { veil.animate().cancel(); if (motion.enabled()) veil.animate().alpha(wanted ? 1f : 0f).setDuration(motion.duration(NexusMotion.ENTER)).start(); else veil.setAlpha(wanted ? 1f : 0f); }
        if (!motion.enabled()) { rest(); return; }
        if (wanted) {
            if (getVisibility() != VISIBLE) { setAlpha(0f); setScaleX(.5f); setScaleY(.5f); setTranslationY(dp(14)); }
            setVisibility(VISIBLE);
            lift(.45f);
        }
        // Entra dal basso con la molla; quando la pagina è in cima se ne va nel verso in cui ha portato.
        animate().alpha(wanted ? 1f : 0f).scaleX(wanted ? 1f : .7f).scaleY(wanted ? 1f : .7f).translationY(wanted ? 0f : -dp(10)).setStartDelay(0L)
            .setDuration(motion.duration(wanted ? NexusMotion.SPRING : NexusMotion.EXIT)).setInterpolator(wanted ? motion.spring() : motion.standard())
            .withEndAction(() -> { if (!shown) setVisibility(INVISIBLE); }).start();
    }

    /** Stato finale senza movimento. */
    private void rest() {
        setAlpha(1f);
        setScaleX(1f);
        setScaleY(1f);
        setTranslationY(0f);
        setVisibility(shown ? VISIBLE : INVISIBLE);
    }

    private void launch() { if (motion.enabled()) lift(0f); }

    /** La freccia esce in alto e la sua gemella arriva dal basso; da metà strada è solo l'arrivo. */
    private void lift(float from) {
        if (lifting != null) lifting.cancel();
        lifting = ValueAnimator.ofFloat(from, 1f);
        lifting.setDuration(motion.duration(from > 0f ? NexusMotion.SPRING : NexusMotion.MATERIALIZE));
        lifting.setInterpolator(motion.emphasized());
        lifting.addUpdateListener(animation -> { lift = (float) animation.getAnimatedValue(); if (lift >= 1f) lift = 0f; invalidate(); });
        lifting.start();
    }

    // #region Tocco

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            if (!shown || Math.hypot(event.getX() - center, event.getY() - center) > radius + dp(6)) return false;
            handing = false;
            startX = event.getRawX();
            startY = event.getRawY();
        } else if (!handing && action == MotionEvent.ACTION_MOVE && Math.abs(event.getRawY() - startY) > slop) {
            MotionEvent cancel = MotionEvent.obtain(event);
            cancel.setAction(MotionEvent.ACTION_CANCEL);
            super.onTouchEvent(cancel);
            cancel.recycle();
            handing = true;
            hand(event, MotionEvent.ACTION_DOWN, startX, startY);
        }
        if (!handing) return super.onTouchEvent(event);
        hand(event, action, event.getRawX(), event.getRawY());
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) handing = false;
        return true;
    }

    private void hand(MotionEvent event, int action, float x, float y) {
        View page = under.get();
        if (page == null) return;
        int[] at = new int[2];
        page.getLocationOnScreen(at);
        MotionEvent passed = MotionEvent.obtain(event);
        passed.setAction(action);
        passed.setLocation(x - at[0], y - at[1]);
        page.dispatchTouchEvent(passed);
        passed.recycle();
    }

    @Override protected void drawableStateChanged() { super.drawableStateChanged(); invalidate(); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Button");
    }

    // #endregion

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(size, size); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float dt = lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f), goal = isPressed() ? 1f : 0f;
        press += (goal - press) * (motion.enabled() ? 1f - (float) Math.exp(-18f * dt) : 1f);
        boolean moves = Math.abs(goal - press) > .01f;
        if (!moves) press = goal;
        lastFrame = moves ? now : 0L;

        paint.setStyle(Paint.Style.FILL);
        paint.setColor(Color.BLACK);
        paint.setShader(shadow);
        canvas.drawCircle(center, center, center, paint);
        int saved = canvas.save();
        canvas.scale(1f - .07f * press, 1f - .07f * press, center, center);
        paint.setShader(glass);
        canvas.drawCircle(center, center, radius, paint);
        paint.setShader(null);

        float stroke = Math.max(2f, dp(2)), inset = radius - stroke / 2f;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(stroke);
        ring.set(center - inset, center - inset, center + inset, center + inset);
        paint.setColor(Color.argb(isFocused() ? 150 : 40 + Math.round(40 * press), 120, 226, 223));
        canvas.drawCircle(center, center, inset, paint);
        paint.setColor(NexusUi.ACCENT);
        if (share > .004f) canvas.drawArc(ring, -90f, 360f * share, false, paint);

        canvas.clipPath(disc);
        paint.setStrokeWidth(Math.max(2f, radius * .1f));
        float way = radius * 1.7f;
        sign(canvas, -way * lift, 1f - lift);
        if (lift > 0f) sign(canvas, way * (1f - lift), lift);
        canvas.restoreToCount(saved);
        if (moves) postInvalidateOnAnimation();
    }

    private void sign(Canvas canvas, float offset, float alpha) {
        paint.setColor(INK);
        paint.setAlpha(Math.round(255 * Math.max(0f, Math.min(1f, alpha))));
        canvas.save();
        canvas.translate(0f, offset);
        canvas.drawPath(arrow, paint);
        canvas.restore();
    }
}