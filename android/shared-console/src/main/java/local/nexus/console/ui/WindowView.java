package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.view.MotionEvent;
import android.view.ViewConfiguration;

/**
 * Una finestra del PC su una lastra: un'immagine sfuma nella seguente, un tocco avvicina il punto toccato e il dito
 * sposta la vista. In attesa passa una luce; se l'immagine non c'è, al suo posto una frase dice perché.
 */
@SuppressLint("ViewConstructor")
public final class WindowView extends NexusCanvasView {
    private static final float WAITING_RATIO = .5625f, CLOSE_UP = 2.4f, SWEEP_MS = 1_500f;

    private final Paint picture = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG), plate = new Paint(Paint.ANTI_ALIAS_FLAG),
        edge = new Paint(Paint.ANTI_ALIAS_FLAG), light = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint ink = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final RectF area = new RectF();
    private final Matrix matrix = new Matrix();
    private final int slop;
    private final float tallest;
    private Bitmap now, before;
    private BitmapShader nowShader, beforeShader;
    private float blend = 1f, ratio = WAITING_RATIO, zoom = 1f, focusX = .5f, focusY = .5f;
    private ValueAnimator blender, shaper, zoomer;
    private String words = "";
    private StaticLayout sentence;
    private boolean waiting;
    private long waitingSince;
    private float downX, downY, lastX, lastY;
    private boolean panning;

    /** {@code tallest}: altezza massima rispetto alla larghezza; le finestre più alte stanno intere, al centro. */
    public WindowView(NexusUi ui, float tallest) {
        super(ui.context(), ui.motion());
        this.tallest = tallest;
        slop = ViewConfiguration.get(ui.context()).getScaledTouchSlop();
        plate.setColor(Color.rgb(4, 14, 15));
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(Math.max(1, dp(1)));
        edge.setColor(Color.argb(46, 132, 190, 192));
        ink.setColor(NexusUi.MUTED);
        ink.setTextSize(13 * getResources().getDisplayMetrics().scaledDensity);
        ink.setTypeface(ui.text("", 13, NexusUi.MUTED).getTypeface());
        setClickable(true);
        setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        await();
    }

    // #region Contenuto

    /** Prima immagine non ancora arrivata. */
    public void await() {
        words = "";
        waiting = true;
        waitingSince = getDrawingTime();
        setContentDescription("Prendo l'immagine dal PC");
        invalidate();
    }

    public void show(Bitmap next, String description) {
        waiting = false;
        words = "";
        setContentDescription(description);
        if (now != null && blend >= 1f) { before = now; beforeShader = nowShader; }
        now = next;
        nowShader = new BitmapShader(next, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        shape((float) next.getHeight() / next.getWidth());
        if (blender != null) blender.cancel();
        blender = run(0f, 1f, NexusMotion.CONTENT_SWAP, value -> { blend = value; if (value >= 1f) { before = null; beforeShader = null; } invalidate(); });
    }

    /** Perché l'immagine non c'è: la vecchia non resta, mostrerebbe qualcosa che non è più vero. */
    public void say(String reason) {
        waiting = false;
        if (blender != null) blender.cancel();
        now = before = null;
        nowShader = beforeShader = null;
        zoom = 1f;
        if (reason.equals(words)) return;
        words = reason;
        sentence = null;
        setContentDescription(reason);
        invalidate();
    }

    public boolean closeUp() { return zoom > 1.01f; }

    /** Avvicina o allontana di un passo, tenendo il punto che si sta guardando. */
    public void step(int direction) { zoomTo(direction > 0 ? zoom < 1.2f ? 1.7f : CLOSE_UP : zoom > 2f ? 1.7f : 1f, focusX, focusY); }

    // #endregion

    // #region Movimento

    private interface Step { void to(float value); }

    private ValueAnimator run(float from, float to, int base, Step step) {
        if (!motion.enabled() || !isAttachedToWindow() || !isShown()) { step.to(to); return null; }
        ValueAnimator animator = ValueAnimator.ofFloat(from, to);
        animator.setDuration(motion.duration(base));
        animator.setInterpolator(motion.standard());
        animator.addUpdateListener(animation -> step.to((float) animation.getAnimatedValue()));
        animator.start();
        return animator;
    }

    private void shape(float goal) {
        float wanted = Math.min(tallest, goal);
        if (Math.abs(wanted - ratio) < .004f) return;
        if (shaper != null) shaper.cancel();
        shaper = run(ratio, wanted, NexusMotion.SECTION_SWAP, value -> { ratio = value; requestLayout(); });
    }

    private void zoomTo(float goal, float x, float y) {
        if (now == null) return;
        if (zoomer != null) zoomer.cancel();
        float from = zoom, fromX = focusX, fromY = focusY;
        zoomer = run(0f, 1f, NexusMotion.CONTENT_SWAP, value -> {
            zoom = from + (goal - from) * value;
            focusX = fromX + (x - fromX) * value;
            focusY = fromY + (y - fromY) * value;
            invalidate();
        });
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = lastX = event.getX();
                downY = lastY = event.getY();
                panning = false;
                // Da vicino il dito sposta l'immagine: la pagina sotto resta ferma.
                if (closeUp()) getParent().requestDisallowInterceptTouchEvent(true);
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!panning && Math.hypot(event.getX() - downX, event.getY() - downY) > slop) { panning = true; lastX = event.getX(); lastY = event.getY(); }
                if (panning && closeUp() && now != null) {
                    float scale = fit(now) * zoom;
                    focusX = Math.max(0f, Math.min(1f, focusX - (event.getX() - lastX) / (now.getWidth() * scale)));
                    focusY = Math.max(0f, Math.min(1f, focusY - (event.getY() - lastY) / (now.getHeight() * scale)));
                    // Il punto a fuoco resta dove l'immagine può davvero arrivare: tornando indietro risponde subito.
                    focusX = reach(focusX, getWidth() / (now.getWidth() * scale));
                    focusY = reach(focusY, getHeight() / (now.getHeight() * scale));
                    invalidate();
                }
                lastX = event.getX();
                lastY = event.getY();
                return true;
            case MotionEvent.ACTION_UP:
                if (!panning) performClick();
                return true;
            default: return true;
        }
    }

    private static float reach(float focus, float seen) { return seen >= 1f ? .5f : Math.max(seen / 2f, Math.min(1f - seen / 2f, focus)); }

    @Override public boolean performClick() {
        super.performClick();
        if (now == null) return true;
        if (closeUp()) { zoomTo(1f, .5f, .5f); return true; }
        float scale = fit(now);
        zoomTo(CLOSE_UP, Math.max(0f, Math.min(1f, .5f + (downX - getWidth() / 2f) / (now.getWidth() * scale))),
            Math.max(0f, Math.min(1f, .5f + (downY - getHeight() / 2f) / (now.getHeight() * scale))));
        return true;
    }

    /** Scala per vedere la finestra intera; se non riempie la lastra le resta un poco d'aria attorno. */
    private float fit(Bitmap bitmap) {
        float across = (float) getWidth() / bitmap.getWidth(), down = (float) getHeight() / bitmap.getHeight(), scale = Math.min(across, down);
        if (Math.abs(across - down) < scale * .03f) return scale;
        return scale * (1f - 2f * dp(8) / (across < down ? getWidth() : getHeight()));
    }

    // #endregion

    // #region Disegno

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        // Su un tablet la lastra larga sarebbe più alta dello schermo: al massimo ne prende metà.
        int width = MeasureSpec.getSize(widthSpec), most = getResources().getDisplayMetrics().heightPixels / 2;
        setMeasuredDimension(width, MeasureSpec.getMode(heightSpec) == MeasureSpec.EXACTLY ? MeasureSpec.getSize(heightSpec) : Math.min(most, Math.round(width * ratio)));
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) { if (width != oldWidth) { sentence = null; light.setShader(null); } }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float half = edge.getStrokeWidth() / 2f, radius = dp(16);
        area.set(half, half, getWidth() - half, getHeight() - half);
        canvas.drawRoundRect(area, radius, radius, plate);
        if (beforeShader != null) paint(canvas, before, beforeShader, 1f, radius);
        if (nowShader != null) paint(canvas, now, nowShader, blend, radius);
        if (waiting && now == null) sweep(canvas, radius);
        if (!words.isEmpty()) write(canvas);
        area.set(half, half, getWidth() - half, getHeight() - half);
        canvas.drawRoundRect(area, radius, radius, edge);
    }

    private void paint(Canvas canvas, Bitmap bitmap, BitmapShader shader, float alpha, float radius) {
        float scale = fit(bitmap) * zoom;
        float width = bitmap.getWidth() * scale, height = bitmap.getHeight() * scale;
        float left = getWidth() / 2f - width * reach(focusX, getWidth() / width), top = getHeight() / 2f - height * reach(focusY, getHeight() / height);
        matrix.setScale(scale, scale);
        matrix.postTranslate(left, top);
        shader.setLocalMatrix(matrix);
        picture.setShader(shader);
        picture.setAlpha(Math.round(255 * alpha));
        area.set(Math.max(0f, left), Math.max(0f, top), Math.min(getWidth(), left + width), Math.min(getHeight(), top + height));
        // Una finestra piccola ha angoli piccoli, per non tagliarne il contenuto; quando riempie la lastra li prende da lei.
        float small = Math.min(radius, Math.min(width, height) * .04f), full = Math.min(1f, Math.min(width / getWidth(), height / getHeight()));
        float corner = small + (radius - small) * Math.max(0f, (full - .8f) / .2f);
        canvas.drawRoundRect(area, corner, corner, picture);
    }

    private void sweep(Canvas canvas, float radius) {
        float band = getWidth() * .5f, place = motion.enabled() ? ((getDrawingTime() - waitingSince) % (long) SWEEP_MS) / SWEEP_MS : .5f;
        if (light.getShader() == null) light.setShader(new LinearGradient(0f, 0f, band, 0f,
            new int[] { Color.TRANSPARENT, Color.argb(34, 109, 224, 221), Color.TRANSPARENT }, null, Shader.TileMode.CLAMP));
        matrix.setTranslate(-band + (getWidth() + band) * place, 0f);
        light.getShader().setLocalMatrix(matrix);
        canvas.drawRoundRect(area, radius, radius, light);
        if (motion.enabled()) postInvalidateOnAnimation();
    }

    private void write(Canvas canvas) {
        int room = Math.max(1, Math.round(getWidth() * .82f));
        if (sentence == null) sentence = StaticLayout.Builder.obtain(words, 0, words.length(), ink, room).setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setLineSpacing(dp(2), 1f).setIncludePad(false).build();
        int saved = canvas.save();
        canvas.translate((getWidth() - room) / 2f, (getHeight() - sentence.getHeight()) / 2f);
        sentence.draw(canvas);
        canvas.restoreToCount(saved);
    }

    // #endregion
}
