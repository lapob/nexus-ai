package local.nexus.console.ui;

import local.nexus.motion.NexusSymbolPaths;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;

import java.util.HashMap;
import java.util.Map;

/**
 * Icone di Control, la stessa famiglia di web e desktop: i tracciati arrivano dal catalogo condiviso
 * NexusSymbolPaths, il marchio da NexusMark. Tratto deciso e un velo dello stesso colore dentro le parti chiuse.
 * I tracciati sono analizzati una sola volta e riusati da tutte le icone. Al tocco ognuna fa il gesto della propria
 * azione (il riavvio gira, la campanella oscilla, il download scende) e torna ferma.
 */
public final class NexusGlyphDrawable extends Drawable {
    private static final Map<String, Path> symbolPaths = new HashMap<>();
    /** Quanto è tenue il velo dentro le parti chiuse. */
    private static final float VEIL = .17f;
    private static final float GESTURE_MS = 520f;
    private long gestureAt;
    private boolean pressed;
    private final Motion motion;
    private final String glyph;
    private final Runnable nextIconFrame = this::invalidateSelf;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path symbol, body;
    private final boolean mark;
    private final int size, tone;

    public NexusGlyphDrawable(Motion motion, String glyph, int color, int size) {
        this.motion = motion;
        this.glyph = glyph;
        this.size = size;
        tone = color;
        fill.setColor(color);
        stroke.setColor(color);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(1.9f);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        mark = "nexus".equals(glyph);
        if (mark) {
            symbol = symbolPaths.computeIfAbsent("mark", key -> {
                Path whole = androidx.core.graphics.PathParser.createPathFromPathData(NexusMark.PATH);
                Matrix larger = new Matrix();
                larger.setScale(1.16f, 1.16f, 12, 12); // largo quanto gli altri simboli
                whole.transform(larger);
                return whole;
            });
            body = null;
        } else {
            symbol = cached(glyph, false);
            body = cached(glyph, true);
        }
        setAlpha(255);
        setBounds(0, 0, size, size);
    }

    private static Path cached(String name, boolean inside) {
        String key = inside ? name + ":body" : name;
        Path path = symbolPaths.get(key);
        if (path != null) return path;
        String data = inside ? NexusSymbolPaths.body(name) : NexusSymbolPaths.path(name);
        path = data.isEmpty() ? new Path() : androidx.core.graphics.PathParser.createPathFromPathData(data);
        symbolPaths.put(key, path);
        return path;
    }

    /** La scheda ridisegnata a metà gesto lo continua invece di troncarlo. */
    void follow(NexusGlyphDrawable before) {
        if (!glyph.equals(before.glyph)) return;
        gestureAt = before.gestureAt;
        pressed = before.pressed;
    }

    @Override public boolean isStateful() { return true; }

    @Override protected boolean onStateChange(int[] states) {
        boolean down = false;
        for (int value : states) down |= value == android.R.attr.state_pressed;
        boolean begins = down && !pressed && motion.enabled();
        pressed = down;
        if (begins) { gestureAt = SystemClock.uptimeMillis(); invalidateSelf(); }
        return begins;
    }

    private void gesture(Canvas canvas) {
        if (gestureAt == 0) return;
        float t = (SystemClock.uptimeMillis() - gestureAt) / GESTURE_MS;
        if (t >= 1f || !motion.enabled()) { gestureAt = 0; return; }
        float left = 1f - t, settled = 1f - left * left * left, arc = (float) Math.sin(t * Math.PI);
        switch (glyph) {
            case "restart": canvas.rotate(360f * settled, 12, 12); break;
            case "nexus": canvas.rotate(360f * settled, 12, 12); break;
            case "close-app": canvas.rotate(90f * settled, 12, 12); break;
            case "bell": case "phone": case "shield": case "warning":
                canvas.rotate((float) Math.sin(t * Math.PI * 5) * 13f * left, 12, 3); break;
            case "update": case "disk": case "backup": case "take": case "tuck": case "desk-clear": canvas.translate(0, 3f * arc); break;
            case "front": case "folder": case "heat": case "give": case "send-file": case "desk-back": canvas.translate(0, -3f * arc); break;
            case "terminal": case "code": case "chat": case "browser": case "network": case "volume": canvas.translate(2.6f * arc, 0); break;
            default:
                float scale = 1f + .2f * (float) Math.sin(t * Math.PI * 2) * left;
                canvas.scale(scale, scale, 12, 12);
        }
        scheduleSelf(nextIconFrame, SystemClock.uptimeMillis() + 4);
    }

    @Override public void draw(Canvas canvas) {
        Rect bounds = getBounds();
        float edge = Math.min(bounds.width(), bounds.height());
        canvas.save();
        canvas.translate(bounds.exactCenterX() - edge / 2f, bounds.exactCenterY() - edge / 2f);
        canvas.scale(edge / 24f, edge / 24f);
        gesture(canvas);
        if (mark) canvas.drawPath(symbol, fill);
        else {
            if (!body.isEmpty()) canvas.drawPath(body, fill);
            canvas.drawPath(symbol, stroke);
        }
        canvas.restore();
    }

    @Override public boolean setVisible(boolean visible, boolean restart) {
        if (!visible) unscheduleSelf(nextIconFrame);
        return super.setVisible(visible, restart);
    }
    /** Chi disegna il segno ne regola la luce a ogni fotogramma: uguale a prima non deve chiederne un altro, o non si fermerebbe mai. */
    @Override public void setAlpha(int alpha) {
        int whole = alpha * Color.alpha(tone) / 255, veil = mark ? whole : Math.round(whole * VEIL);
        if (fill.getAlpha() == veil && stroke.getAlpha() == whole) return;
        fill.setAlpha(veil);
        stroke.setAlpha(whole);
        invalidateSelf();
    }
    @Override public void setColorFilter(ColorFilter filter) { fill.setColorFilter(filter); stroke.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    @Override public int getIntrinsicWidth() { return size; }
    @Override public int getIntrinsicHeight() { return size; }
}
