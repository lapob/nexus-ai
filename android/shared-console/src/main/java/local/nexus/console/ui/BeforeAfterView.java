package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Prima e dopo: due immagini della stessa schermata una sull'altra e un filo di luce che le divide. Il dito porta il
 * filo, un tocco lo chiama. Comparendo, il filo entra da solo una volta: si capisce senza istruzioni che si può spostare.
 */
@SuppressLint("ViewConstructor")
public final class BeforeAfterView extends NexusCanvasView {
    private static final float HALF = .5f, ENTER = .92f, STEP = .25f;

    private final int before, after;
    private final float ratio;
    private final int slop;
    private final Paint first = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG), second = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG),
        plate = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG),
        knob = new Paint(Paint.ANTI_ALIAS_FLAG), arrow = new Paint(Paint.ANTI_ALIAS_FLAG), ink = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF area = new RectF();
    private final Matrix matrix = new Matrix();
    private Bitmap was, is;
    private boolean asked, dragging, entered;
    private final float rest;
    private float share, seen, downX, downY, downShare;
    private ValueAnimator mover;

    /** {@code rest}: dove il filo si ferma da solo, appena prima di ciò che è cambiato. */
    public BeforeAfterView(NexusUi ui, int before, int after, float rest, String description) {
        super(ui.context(), ui.motion());
        this.before = before;
        this.after = after;
        this.rest = share = rest;
        slop = ViewConfiguration.get(ui.context()).getScaledTouchSlop();
        BitmapFactory.Options size = new BitmapFactory.Options();
        size.inJustDecodeBounds = true;
        BitmapFactory.decodeResource(getResources(), after, size);
        ratio = size.outWidth > 0 ? (float) size.outHeight / size.outWidth : .7f;
        plate.setColor(Color.rgb(4, 14, 15));
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(Math.max(1, dp(1)));
        edge.setColor(Color.argb(46, 132, 190, 192));
        line.setColor(Color.rgb(214, 250, 248));
        line.setStrokeWidth(dp(2));
        line.setShadowLayer(dp(6), 0f, 0f, Color.argb(150, 109, 224, 221));
        arrow.setColor(NexusUi.BG);
        arrow.setStyle(Paint.Style.STROKE);
        arrow.setStrokeWidth(dp(2));
        arrow.setStrokeCap(Paint.Cap.ROUND);
        knob.setColor(Color.rgb(206, 246, 244));
        ink.setTextSize(12 * getResources().getDisplayMetrics().scaledDensity);
        ink.setTypeface(ui.text("", 12, NexusUi.TEXT).getTypeface());
        setFocusable(true);
        setClickable(true);
        setContentDescription(description);
        speak();
    }

    // #region Immagini

    /** Le immagini si leggono al primo disegno, fuori dal thread dell'interfaccia: ripiegata, la vista non pesa nulla. */
    private void load() {
        asked = true;
        android.content.res.Resources resources = getResources();
        new Thread(() -> {
            Bitmap one = BitmapFactory.decodeResource(resources, before), two = BitmapFactory.decodeResource(resources, after);
            post(() -> {
                if (one == null || two == null || !isAttachedToWindow()) { asked = false; return; }
                was = one;
                is = two;
                first.setShader(new BitmapShader(one, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
                second.setShader(new BitmapShader(two, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
                boolean moves = motion.enabled() && !entered;
                entered = true;
                if (!moves) { seen = 1f; invalidate(); return; }
                share = ENTER;
                ValueAnimator show = ValueAnimator.ofFloat(0f, 1f);
                show.setDuration(motion.duration(NexusMotion.CONTENT_SWAP));
                show.addUpdateListener(animation -> { seen = (float) animation.getAnimatedValue(); invalidate(); });
                show.start();
                moveTo(rest, NexusMotion.SECTION_SWAP * 3, NexusMotion.CONTENT_SWAP);
            });
        }, "prima-e-dopo").start();
    }

    @Override protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        if (mover != null) mover.cancel();
        was = is = null;
        first.setShader(null);
        second.setShader(null);
        asked = false;
        seen = 0f;
    }

    // #endregion

    // #region Dito, tasti e lettore di schermo

    private void moveTo(float goal, int duration, int delay) {
        if (mover != null) mover.cancel();
        if (!motion.enabled()) { place(goal); return; }
        mover = ValueAnimator.ofFloat(share, goal);
        mover.setStartDelay(delay);
        mover.setDuration(motion.duration(duration));
        mover.setInterpolator(motion.emphasized());
        mover.addUpdateListener(animation -> place((float) animation.getAnimatedValue()));
        mover.start();
    }

    private void place(float next) {
        next = Math.max(0f, Math.min(1f, next));
        // Un tic alla metà e ai bordi: dove le due immagini si dividono in parti uguali o ne resta una sola.
        if (dragging && next != share && (next == 0f || next == 1f || (share - HALF) * (next - HALF) < 0f)) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        share = next;
        speak();
        invalidate();
    }

    private void speak() {
        if (android.os.Build.VERSION.SDK_INT >= 30) setStateDescription(share <= .02f ? "Dopo" : share >= .98f ? "Prima" : "Prima per il " + Math.round(share * 100) + "%");
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX();
                downY = event.getY();
                dragging = false;
                return true;
            case MotionEvent.ACTION_MOVE:
                float across = event.getX() - downX;
                if (!dragging && Math.abs(across) > slop && Math.abs(across) > Math.abs(event.getY() - downY)) {
                    dragging = true;
                    if (mover != null) mover.cancel();
                    // Di lato il dito è del filo: la pagina non scorre.
                    getParent().requestDisallowInterceptTouchEvent(true);
                    downX = event.getX();
                    downShare = share;
                }
                if (dragging && area.width() > 0f) place(downShare + (event.getX() - downX) / area.width());
                return true;
            case MotionEvent.ACTION_UP:
                if (!dragging) performClick();
                dragging = false;
                return true;
            default:
                dragging = false;
                return true;
        }
    }

    @Override public boolean performClick() {
        super.performClick();
        if (area.width() > 0f) moveTo((downX - area.left) / area.width(), NexusMotion.CONTENT_SWAP, 0);
        return true;
    }

    @Override public boolean onKeyDown(int key, KeyEvent event) {
        if (key == KeyEvent.KEYCODE_DPAD_LEFT && share > 0f) { moveTo(Math.max(0f, share - STEP), NexusMotion.CONTENT_SWAP, 0); return true; }
        if (key == KeyEvent.KEYCODE_DPAD_RIGHT && share < 1f) { moveTo(Math.min(1f, share + STEP), NexusMotion.CONTENT_SWAP, 0); return true; }
        return super.onKeyDown(key, event);
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.SeekBar");
        if (share > 0f) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
        if (share < 1f) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
    }

    /** In avanti verso il dopo, indietro verso il prima. */
    @Override public boolean performAccessibilityAction(int action, Bundle arguments) {
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) { place(share > HALF ? HALF : 0f); return true; }
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) { place(share < HALF ? HALF : 1f); return true; }
        return super.performAccessibilityAction(action, arguments);
    }

    // #endregion

    // #region Disegno

    /** Su uno schermo largo o basso l'immagine resta intera: al massimo ne occupa metà. */
    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec), most = getResources().getDisplayMetrics().heightPixels / 2;
        setMeasuredDimension(width, Math.min(most, Math.round(width * ratio + strip())));
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (!asked) load();
        float half = edge.getStrokeWidth() / 2f, radius = dp(16), wide = Math.min(getWidth(), (getHeight() - strip()) / ratio);
        area.set((getWidth() - wide) / 2f + half, half, (getWidth() + wide) / 2f - half, getHeight() - strip() - half);
        canvas.drawRoundRect(area, radius, radius, plate);
        if (is != null) {
            float x = area.left + area.width() * share;
            paint(canvas, is, second, radius);
            int saved = canvas.save();
            canvas.clipRect(0f, 0f, x, area.bottom);
            paint(canvas, was, first, radius);
            canvas.restoreToCount(saved);
            label(canvas, "Prima", true);
            label(canvas, "Dopo", false);
            divider(canvas, x);
        }
        canvas.drawRoundRect(area, radius, radius, edge);
    }

    private void paint(Canvas canvas, Bitmap bitmap, Paint paint, float radius) {
        matrix.setScale(area.width() / bitmap.getWidth(), area.height() / bitmap.getHeight());
        matrix.postTranslate(area.left, area.top);
        paint.getShader().setLocalMatrix(matrix);
        paint.setAlpha(Math.round(255 * seen));
        canvas.drawRoundRect(area, radius, radius, paint);
    }

    /** I nomi stanno sotto, ognuno dal suo lato: si accende quello che si sta guardando di più. */
    private void label(Canvas canvas, String words, boolean left) {
        float lit = Math.max(0f, Math.min(1f, (left ? share : 1f - share) * 1.6f));
        ink.setColor(NexusUi.TEXT);
        ink.setAlpha(Math.round(255 * (.42f + .58f * lit) * seen));
        canvas.drawText(words, left ? area.left + dp(2) : area.right - dp(2) - ink.measureText(words), area.bottom + strip() / 2f + dp(3) - (ink.ascent() + ink.descent()) / 2f, ink);
    }

    /** Altezza della riga dei nomi: segue la grandezza del testo scelta sul telefono. */
    private float strip() { return ink.getTextSize() + dp(14); }

    private void divider(Canvas canvas, float x) {
        x = Math.max(area.left + dp(1), Math.min(area.right - dp(1), x));
        line.setAlpha(Math.round(255 * seen));
        canvas.drawLine(x, area.top, x, area.bottom, line);
        // Ai bordi la presa resta tutta dentro l'immagine.
        float size = dp(16), y = area.centerY(), centre = Math.max(area.left + size, Math.min(area.right - size, x));
        knob.setAlpha(Math.round(255 * seen));
        arrow.setAlpha(Math.round(255 * seen));
        canvas.drawCircle(centre, y, size, knob);
        float tip = dp(8), back = dp(4), open = dp(4);
        for (int side = -1; side <= 1; side += 2) {
            canvas.drawLine(centre + side * back, y - open, centre + side * tip, y, arrow);
            canvas.drawLine(centre + side * tip, y, centre + side * back, y + open, arrow);
        }
    }

    // #endregion
}