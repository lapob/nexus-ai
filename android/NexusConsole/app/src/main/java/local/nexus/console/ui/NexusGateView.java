package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.SystemClock;

/**
 * Emblema del varco e delle conferme. PC offline: anello eclissato e spento.
 * Server spento: anello del PC vivo con nucleo freddo che pulsa piano. Avvio:
 * archi che convergono verso il nucleo che si riaccende. Conferma: tono rosso.
 * Con animazioni ridotte resta un'immagine statica equivalente.
 */
@SuppressLint("ViewConstructor")
public final class NexusGateView extends NexusCanvasView {
    public static final int PROBING = 0, PC_OFFLINE = 1, SERVER_OFFLINE = 2, SERVER_STARTING = 3;
    /** Stessi emblemi per le conferme sensibili e per il comando inviato. */
    public static final int CONFIRM = 4, SENT = 5;
    /** PC in accensione (Wake-on-LAN): onde di segnale dal nucleo e alba dell'anello in circa 90 secondi. */
    public static final int WAKING = 6;
    private static final float WAKE_DAWN_SECONDS = 90f;

    private final int kind;
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arc = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bounds = new RectF();
    private long born = SystemClock.uptimeMillis();

    /** L'animazione riprende da dove era (dopo una rotazione o un nuovo disegno del varco). */
    public void startedAgo(long elapsedMs) {
        born = SystemClock.uptimeMillis() - Math.max(0L, elapsedMs);
    }

    public NexusGateView(Context context, Motion motion, int kind) {
        super(context, motion);
        this.kind = kind;
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(dp(1));
        arc.setStyle(Paint.Style.STROKE);
        arc.setStrokeCap(Paint.Cap.ROUND);
        arc.setStrokeWidth(dp(2));
        halo.setStyle(Paint.Style.STROKE);
        halo.setStrokeCap(Paint.Cap.ROUND);
        halo.setStrokeWidth(dp(12));
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        boolean moving = motion.enabled() && isAttachedToWindow();
        float t = moving ? (SystemClock.uptimeMillis() - born) / 1000f * (motion.lowBudget() ? .6f : 1f) : 0f;
        float cx = getWidth() / 2f, cy = getHeight() / 2f;
        float radius = Math.min(getWidth(), getHeight()) * .34f;
        int cool = Color.rgb(84, 102, 104);
        int warm = Color.rgb(246, 190, 128);
        if (kind == WAKING) {
            // L'avanzamento segue il tempo reale anche con animazioni ridotte (immagine ferma ma aggiornata).
            float elapsed = (SystemClock.uptimeMillis() - born) / 1000f;
            drawWaking(canvas, cx, cy, radius, moving ? t : 0f, Math.min(1f, elapsed / WAKE_DAWN_SECONDS), cool);
            if (moving) postInvalidateOnAnimation();
            else postInvalidateDelayed(1_000L);
            return;
        }
        boolean starting = kind == SERVER_STARTING || kind == SENT;
        boolean server = kind == SERVER_OFFLINE || starting;
        int tone = kind == PC_OFFLINE ? cool : kind == PROBING ? Color.rgb(120, 170, 172) : kind == CONFIRM ? NexusUi.DANGER : NexusUi.ACCENT;

        // Orbite di fondo: tre anelli sottili concentrici.
        for (int index = 0; index < 3; index++) {
            float r = radius * (1.18f - index * .26f);
            ring.setColor(tone);
            ring.setAlpha(kind == PC_OFFLINE ? 26 : 34 - index * 6);
            canvas.drawCircle(cx, cy, r, ring);
        }

        // Arco principale: eclissato (PC), stabile (server), in corsa (avvio/verifica).
        bounds.set(cx - radius, cy - radius, cx + radius, cy + radius);
        float speed = starting ? 160f : kind == PROBING ? 120f : kind == CONFIRM ? 26f : kind == SERVER_OFFLINE ? 14f : 6f;
        float sweep = kind == PC_OFFLINE ? 64f : starting ? 210f + (float) Math.sin(t * 2.4f) * 60f : 128f;
        float start = -90f + t * speed;
        arc.setColor(tone);
        arc.setAlpha(kind == PC_OFFLINE ? 110 : 230);
        halo.setColor(tone);
        halo.setAlpha(kind == PC_OFFLINE ? 10 : 34);
        canvas.drawArc(bounds, start, sweep, false, halo);
        canvas.drawArc(bounds, start, sweep, false, arc);
        if (kind != PC_OFFLINE) {
            bounds.inset(radius * .26f, radius * .26f);
            arc.setAlpha(150);
            canvas.drawArc(bounds, 90f - t * speed * 1.4f, sweep * .62f, false, arc);
        }

        // Nucleo: spento (PC), freddo e pulsante (server), acceso (avvio).
        float pulse = moving ? (float) (.5 + .5 * Math.sin(t * (starting ? 5.2 : 1.9))) : .5f;
        int coreColor = kind == PC_OFFLINE ? cool : server ? (starting ? NexusUi.ACCENT : warm) : tone;
        dot.setColor(coreColor);
        dot.setAlpha(kind == PC_OFFLINE ? 70 : 40 + Math.round(pulse * 50));
        canvas.drawCircle(cx, cy, dp(14) + pulse * dp(kind == PC_OFFLINE ? 0 : 6), dot);
        dot.setAlpha(kind == PC_OFFLINE ? 120 : 235);
        canvas.drawCircle(cx, cy, dp(starting ? 6 : 5), dot);

        // PC offline: frattura dell'orbita, segno che il collegamento è interrotto.
        if (kind == PC_OFFLINE) {
            arc.setColor(cool);
            arc.setAlpha(150);
            float gx = cx + (float) Math.cos(Math.toRadians(-38)) * radius;
            float gy = cy + (float) Math.sin(Math.toRadians(-38)) * radius;
            canvas.drawLine(gx - dp(7), gy - dp(7), gx + dp(7), gy + dp(7), arc);
        }
        if (moving && kind != PC_OFFLINE) postInvalidateOnAnimation();
        else if (moving) postInvalidateDelayed(48);
    }

    /**
     * Accensione: tre onde partono dal nucleo verso le orbite (il segnale inviato), l'anello si accende
     * dall'alto in senso orario man mano che passa il tempo e il nucleo passa da freddo ad acceso.
     */
    private void drawWaking(Canvas canvas, float cx, float cy, float radius, float t, float progress, int cool) {
        int tone = NexusUi.ACCENT;
        for (int index = 0; index < 3; index++) {
            ring.setColor(tone);
            ring.setAlpha(18 + Math.round(progress * 14) - index * 4);
            canvas.drawCircle(cx, cy, radius * (1.18f - index * .26f), ring);
        }
        // Onde di segnale: con animazioni ridotte una sola onda ferma a metà corsa.
        int waves = t > 0f ? 3 : 1;
        for (int index = 0; index < waves; index++) {
            float phase = t > 0f ? ((t / 2.4f) + index / 3f) % 1f : .5f;
            halo.setColor(tone);
            halo.setStrokeWidth(dp(2) + (1f - phase) * dp(4));
            halo.setAlpha(Math.round((1f - phase) * 70));
            canvas.drawCircle(cx, cy, dp(10) + phase * radius * 1.1f, halo);
        }
        halo.setStrokeWidth(dp(12));
        // Alba dell'anello: parte da un piccolo arco e si chiude a fine attesa, con una scia che gira sopra.
        bounds.set(cx - radius, cy - radius, cx + radius, cy + radius);
        float sweep = 18f + progress * 342f;
        arc.setColor(tone);
        arc.setAlpha(110 + Math.round(progress * 120));
        halo.setColor(tone);
        halo.setAlpha(20 + Math.round(progress * 20));
        canvas.drawArc(bounds, -90f, sweep, false, halo);
        canvas.drawArc(bounds, -90f, sweep, false, arc);
        if (t > 0f) {
            arc.setAlpha(240);
            canvas.drawArc(bounds, -90f + (t * 140f) % 360f, 22f, false, arc);
        }
        // Nucleo: dal grigio del PC spento al colore acceso.
        int core = blend(cool, tone, progress);
        float pulse = t > 0f ? (float) (.5 + .5 * Math.sin(t * 3.1)) : .5f;
        dot.setColor(core);
        dot.setAlpha(50 + Math.round(pulse * 40 * (.4f + progress)));
        canvas.drawCircle(cx, cy, dp(13) + pulse * dp(5) * (.4f + progress), dot);
        dot.setAlpha(150 + Math.round(progress * 90));
        canvas.drawCircle(cx, cy, dp(5) + progress * dp(2), dot);
    }

    private static int blend(int from, int to, float amount) {
        float a = Math.max(0f, Math.min(1f, amount));
        return Color.rgb(
            Math.round(Color.red(from) + (Color.red(to) - Color.red(from)) * a),
            Math.round(Color.green(from) + (Color.green(to) - Color.green(from)) * a),
            Math.round(Color.blue(from) + (Color.blue(to) - Color.blue(from)) * a));
    }
}
