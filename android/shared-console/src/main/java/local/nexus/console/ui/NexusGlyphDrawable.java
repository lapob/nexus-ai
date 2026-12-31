package local.nexus.console.ui;

import local.nexus.motion.NexusSymbolPaths;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;

import java.util.HashMap;
import java.util.Map;

/**
 * Icone coerenti di Control: i vettori arrivano dal catalogo condiviso
 * NexusSymbolPaths (generato e firmato offline); il marchio arriva da NexusMark, i segni dei programmi del PC sono disegnati qui.
 * I tracciati sono analizzati una sola volta e riusati da tutte le icone. Al tocco ognuna fa il gesto della propria
 * azione (il riavvio gira, la campanella oscilla, il download scende) e torna ferma.
 */
public final class NexusGlyphDrawable extends Drawable {
    private static final Map<String, Path> symbolPaths = new HashMap<>();
    /** Segni disegnati qui: l'occhio, la freccia che riduce a icona, la lente, i cursori, il timer, la puntina e, finché non arriva l'icona vera, uno per programma. Griglia 24, solo tratto. */
    private static final Map<String, String> PROGRAMS = drawn(
        "voice", "M4 10.4v3.2M8 7.4v9.2M12 4.2v15.6M16 7.4v9.2M20 10.4v3.2",
        "mic", "M12 3.4a2.8 2.8 0 0 1 2.8 2.8v5.2a2.8 2.8 0 0 1 -5.6 0V6.2a2.8 2.8 0 0 1 2.8 -2.8M5.8 11.2a6.2 6.2 0 0 0 12.4 0M12 17.4v3.2",
        "tune", "M4 7.5h7M16 7.5h4M4 16.5h4M13 16.5h7M11 7.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M8 16.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
        "timer", "M4.5 13.2a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0M12 9v4.2l2.6 1.8M9.6 2.8h4.8",
        "take", "M9 4.8H6.8a1.8 1.8 0 0 0 -1.8 1.8v12a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8 -1.8v-12a1.8 1.8 0 0 0 -1.8 -1.8H15M9.6 3.2h4.8v3.2H9.6zM12 10v6.4M9.3 13.9l2.7 2.6l2.7 -2.6",
        "give", "M9 4.8H6.8a1.8 1.8 0 0 0 -1.8 1.8v12a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8 -1.8v-12a1.8 1.8 0 0 0 -1.8 -1.8H15M9.6 3.2h4.8v3.2H9.6zM12 16.5v-6.4M9.3 12.6l2.7 -2.6l2.7 2.6",
        "send-file", "M13.2 3.4H7.2a1.7 1.7 0 0 0 -1.7 1.7v13.8a1.7 1.7 0 0 0 1.7 1.7h9.6a1.7 1.7 0 0 0 1.7 -1.7V8.7zM13.2 3.4v5.3h5.3M12 17.3v-5.6M9.5 14l2.5 -2.4l2.5 2.4",
        "pin", "M9 3.6h6l-.8 6l3.1 3.6H6.7l3.1 -3.6zM12 13.2v7.2",
        "look", "M2.8 12c2.2 -4 5.4 -6.2 9.2 -6.2s7 2.2 9.2 6.2c-2.2 4 -5.4 6.2 -9.2 6.2s-7 -2.2 -9.2 -6.2M9.3 12a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0",
        "tuck", "M12 4.2v9.4M8.2 10l3.8 3.8l3.8 -3.8M5.4 18.8h13.2",
        "search", "M4.6 10.6a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M15 15l4.6 4.6",
        "claude", "M12 3v5.4M12 15.6V21M3 12h5.4M15.6 12H21M5.6 5.6l3.9 3.9M14.5 14.5l3.9 3.9M18.4 5.6l-3.9 3.9M9.5 14.5l-3.9 3.9",
        "chrome", "M3.4 12a8.6 8.6 0 1 0 17.2 0a8.6 8.6 0 1 0 -17.2 0M8.6 12a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0M12 8.6h7.9M14.95 13.7l-3.9 6.9M9.05 13.7L5 6.9",
        "brave", "M12 2.9l3 1.5l2.7 -.3l1.9 2.9l-.5 2l.4 2.9l-2.3 5.2l-5.2 3.9l-5.2 -3.9l-2.3 -5.2l.4 -2.9l-.5 -2l1.9 -2.9l2.7 .3zM8.5 9.6l3.5 5.4l3.5 -5.4",
        "vlc", "M10.6 3.6h2.8l3.9 12.6H6.7zM9.3 8h5.4M8 12.2h8M6.7 16.2H5.6L4 20.4h16l-1.6 -4.2h-1.1",
        "obs", "M3.4 12a8.6 8.6 0 1 0 17.2 0a8.6 8.6 0 1 0 -17.2 0M9.3 12a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0M12 3.6a5 5 0 0 1 2.6 7.6M19.1 16.4a5 5 0 0 1 -7.7 -1.7M4.6 16a5 5 0 0 1 5.1 -5.7");
    private static Map<String, String> drawn(String... pairs) {
        Map<String, String> all = new HashMap<>();
        for (int index = 0; index < pairs.length; index += 2) all.put(pairs[index], pairs[index + 1]);
        return all;
    }
    private static final float GESTURE_MS = 520f;
    private long gestureAt;
    private boolean pressed;
    private final Motion motion;
    private final String glyph;
    private final Runnable nextIconFrame = this::invalidateSelf;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path symbol;
    private final boolean outlined;
    private final RectF page = new RectF();
    private final int size;

    public NexusGlyphDrawable(Motion motion, String glyph, int color, int size) {
        this.motion = motion;
        this.glyph = glyph;
        this.size = size;
        fill.setColor(color);
        stroke.setColor(color);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(1.7f); // in linea con i simboli Material a peso 600
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        outlined = PROGRAMS.containsKey(glyph);
        if ("nexus".equals(glyph)) symbol = symbolPaths.computeIfAbsent("mark", key -> {
            Path mark = androidx.core.graphics.PathParser.createPathFromPathData(NexusMark.PATH);
            Matrix larger = new Matrix();
            larger.setScale(1.16f, 1.16f, 12, 12); // largo quanto gli altri simboli
            mark.transform(larger);
            return mark;
        });
        else if (outlined) symbol = symbolPaths.computeIfAbsent("program:" + glyph,
            key -> androidx.core.graphics.PathParser.createPathFromPathData(PROGRAMS.get(glyph)));
        else {
            String name = symbolName(glyph);
            Path cached = symbolPaths.get(name);
            if (cached == null) {
                cached = androidx.core.graphics.PathParser.createPathFromPathData(NexusSymbolPaths.path(name));
                Matrix matrix = new Matrix();
                matrix.setScale(1f / 40f, 1f / 40f);
                matrix.postTranslate(0, 24);
                cached.transform(matrix);
                symbolPaths.put(name, cached);
            }
            symbol = cached;
        }
        setBounds(0, 0, size, size);
    }

    private String symbolName(String value) {
        switch (value) {
            case "folder-open": return "FolderOpen";
            case "folder": return "Folder";
            case "game": return "Game";
            case "chat": return "Chat";
            case "browser": return "Browser";
            case "terminal": return "Terminal";
            case "supremo": return "RemoteDesktop";
            case "note": return "Description";
            case "restart": return "Restart";
            case "power": return "Power";
            case "stop": return "Stop";
            case "close-app": return "Close";
            case "pulse": return "Pulse";
            case "volume": return "Volume";
            case "dashboard": return "Dashboard";
            case "system": return "Memory";
            case "services": return "Services";
            case "bell": return "Notifications";
            case "shield": return "Shield";
            case "warning": return "Warning";
            case "ok": return "CheckCircle";
            case "disk": return "HardDrive";
            case "update": return "Download";
            case "phone": return "Smartphone";
            case "load": return "Speed";
            case "backup": return "Database";
            case "network": return "Lan";
            case "gpu": return "DeveloperBoard";
            case "ram": return "MemoryAlt";
            case "heat": return "Thermostat";
            case "code": return "Code";
            case "video": return "Video";
            case "image": return "Image";
            case "front": return "BringFront";
            case "people": return "Group";
            case "person": return "Person";
            default: return "Apps";
        }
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
            case "update": case "disk": case "backup": case "take": canvas.translate(0, 3f * arc); break;
            case "front": case "folder": case "heat": case "give": case "send-file": canvas.translate(0, -3f * arc); break;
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
        if ("folder-open".equals(glyph)) {
            boolean moving = isVisible() && motion.enabled() && !motion.lowBudget();
            float phase = moving ? (SystemClock.uptimeMillis() % 2400L) / 2400f : 0f;
            float lift = (float) Math.sin(phase * Math.PI * 2) * .65f;
            page.set(7, 2 + lift, 15, 14 + lift); canvas.drawRoundRect(page, 1, 1, stroke);
            page.set(10, 4 - lift, 18, 16 - lift); canvas.drawRoundRect(page, 1, 1, stroke);
            canvas.drawLine(12, 7 - lift, 16, 7 - lift, stroke);
            canvas.drawLine(12, 10 - lift, 16, 10 - lift, stroke);
            if (moving) scheduleSelf(nextIconFrame, SystemClock.uptimeMillis() + 16);
        }
        canvas.drawPath(symbol, outlined ? stroke : fill);
        canvas.restore();
    }

    @Override public boolean setVisible(boolean visible, boolean restart) {
        if (!visible) unscheduleSelf(nextIconFrame);
        return super.setVisible(visible, restart);
    }
    /** Chi disegna il segno ne regola la luce a ogni fotogramma: uguale a prima non deve chiederne un altro, o non si fermerebbe mai. */
    @Override public void setAlpha(int alpha) {
        if (fill.getAlpha() == alpha && stroke.getAlpha() == alpha) return;
        fill.setAlpha(alpha);
        stroke.setAlpha(alpha);
        invalidateSelf();
    }
    @Override public void setColorFilter(ColorFilter filter) { fill.setColorFilter(filter); stroke.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    @Override public int getIntrinsicWidth() { return size; }
    @Override public int getIntrinsicHeight() { return size; }
}
