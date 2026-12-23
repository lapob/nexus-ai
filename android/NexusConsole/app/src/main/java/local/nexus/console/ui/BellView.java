package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;

/**
 * Campanella dell'intestazione: sempre in vista, con il numero delle cose da vedere. Ambra se c'è un problema aperto,
 * ciano se sono solo novità. Oscilla una volta quando il numero cresce, poi resta ferma.
 */
@SuppressLint("ViewConstructor")
public final class BellView extends NexusCanvasView {
    private static final int WARM = Color.rgb(246, 205, 160);
    private final Paint badge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint number = new Paint(Paint.ANTI_ALIAS_FLAG);
    private NexusGlyphDrawable glyph;
    private ValueAnimator swing;
    private float angle;
    private int count = -1;
    private boolean open;

    public BellView(Context context, NexusUi ui) {
        super(context, ui.motion());
        number.setTypeface(ui.bold(ui.text("", 11, NexusUi.BG)).getTypeface());
        number.setTextAlign(Paint.Align.CENTER);
        number.setTextSize(dp(11));
        number.setColor(NexusUi.BG);
        setClickable(true);
        setFocusable(true);
        setOpen(false);
    }

    /** Centro notifiche aperto: l'icona scura sta sulla superficie chiara, come le schede selezionate. */
    public void setOpen(boolean value) {
        if (value && !open && motion.enabled() && isShown()) ring();
        open = value;
        glyph = new NexusGlyphDrawable(motion, "bell", open ? NexusUi.BG : NexusUi.TEXT, dp(22));
        setSelected(open);
        invalidate();
    }

    public void setState(int next, boolean problem) {
        badge.setColor(problem ? WARM : NexusUi.ACCENT);
        String spoken = next == 0 ? "Notifiche, niente da vedere" : "Notifiche, " + next + (next == 1 ? " cosa da vedere" : " cose da vedere");
        if (!spoken.contentEquals(getContentDescription() == null ? "" : getContentDescription())) setContentDescription(spoken);
        // Stesso numero: un aggiornamento durante lo spegnimento non lo tronca.
        if (next == count) { invalidate(); return; }
        boolean grew = count >= 0 && next > count, moving = motion.enabled() && isShown();
        // Il numero nasce e si spegne con una molla: azzerando, resta leggibile finché si rimpicciolisce.
        if (moving && count > 0 && next == 0) { shownCount = count; pop(1f, 0f); }
        else {
            shownCount = next;
            if (moving && count == 0) pop(0f, 1f);
            else { if (pop != null) pop.cancel(); badgeSize = 1f; }
        }
        count = next;
        invalidate();
        if (grew && motion.enabled() && isShown()) ring();
    }

    private ValueAnimator pop;
    private int shownCount;
    private float badgeSize = 1f;

    private void pop(float from, float to) {
        if (pop != null) pop.cancel();
        ValueAnimator size = pop = ValueAnimator.ofFloat(from, to);
        size.setDuration(motion.duration(to > from ? NexusMotion.SPRING : NexusMotion.ENTER));
        size.setInterpolator(to > from ? motion.spring() : motion.standard());
        size.addUpdateListener(animation -> { badgeSize = (float) animation.getAnimatedValue(); invalidate(); });
        size.start();
    }

    private void ring() {
        if (swing != null) swing.cancel();
        swing = ValueAnimator.ofFloat(0f, 1f);
        swing.setDuration(motion.duration(NexusMotion.CURSOR_PULSE * 2));
        swing.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            angle = (float) Math.sin(t * Math.PI * 5) * 14f * (1f - t);
            invalidate();
        });
        swing.start();
    }

    @Override protected void onDetachedFromWindow() {
        if (swing != null) swing.cancel();
        if (pop != null) { pop.cancel(); badgeSize = count > 0 ? 1f : 0f; }
        angle = 0f;
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float centerX = getWidth() / 2f, centerY = getHeight() / 2f, half = dp(11);
        canvas.save();
        canvas.rotate(angle, centerX, centerY - half);
        canvas.translate(centerX - half, centerY - half);
        glyph.draw(canvas);
        canvas.restore();
        if (shownCount <= 0 || badgeSize <= 0f) return;
        String text = shownCount > 9 ? "9+" : String.valueOf(shownCount);
        float radius = dp(8), x = centerX + dp(9), y = centerY - dp(9);
        canvas.save();
        canvas.scale(badgeSize, badgeSize, x, y);
        float width = Math.max(radius * 2, number.measureText(text) + dp(8));
        // Alone del colore di fondo: il numero si stacca dalla campanella senza bordi.
        int color = badge.getColor();
        badge.setColor(open ? Color.rgb(206, 246, 244) : NexusUi.BG);
        canvas.drawRoundRect(x - width / 2 - dp(2), y - radius - dp(2), x + width / 2 + dp(2), y + radius + dp(2), radius + dp(2), radius + dp(2), badge);
        badge.setColor(color);
        canvas.drawRoundRect(x - width / 2, y - radius, x + width / 2, y + radius, radius, radius, badge);
        canvas.drawText(text, x, y - (number.ascent() + number.descent()) / 2f, number);
        canvas.restore();
    }
}