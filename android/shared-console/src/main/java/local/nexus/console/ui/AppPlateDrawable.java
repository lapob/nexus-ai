package local.nexus.console.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;

/**
 * Programma del PC: la sua icona originale su una lastra, sempre della stessa misura. L'icona quadrata la riempie, quella
 * tonda ci si estende con il suo colore di bordo, quella dalla forma libera ci sta sopra con lo stesso peso. Aperto, in
 * attesa del PC un arco gli gira attorno, alla conferma l'icona si posa con un rimbalzo. Finché l'icona vera sta
 * arrivando la lastra è vuota; il segno disegnato da Control resta a chi sul PC non ne ha una. Fermo con le animazioni ridotte.
 */
public final class AppPlateDrawable extends Drawable {
    public static final int CLOSED = 0, OPEN = 1, WAITING = 2, SIZE_DP = 46;
    private static final int RADIUS_DP = 14;
    /** Lato di un segno pieno; uno più vuoto cresce fino al massimo, così a occhio pesano uguale. */
    private static final float ICON_DP = 34.5f, ICON_MIN_DP = 34.5f, ICON_MAX_DP = 39.5f;
    private static final float TURN_MS = 1100f, CHANGE_MS = 460f, PRESS_MS = 260f, GATHERED = .74f, ARC = 84f;

    /** Icona vera con il suo colore dominante, calcolato una volta sola. */
    public static final class Icon {
        final Bitmap bitmap;
        final int tint;
        /** Segno nero su sfondo trasparente: sulla lastra scura sparirebbe, ne serve una chiara. */
        final boolean dark;
        /** Disegno vero, senza i margini vuoti che ogni programma lascia a modo suo. */
        final android.graphics.Rect content;
        /** Icona piena fino ai bordi: riempie la lastra, invece di sembrare un ritaglio al centro. */
        final boolean full;
        /** Quota coperta dal disegno nel suo riquadro quadrato. */
        final float cover;
        /** Aria lasciata attorno a un'icona piena, in quota del lato. */
        final float air;
        /** Distanza tra centro del riquadro e centro di massa, in quota del lato: un cono pesa in basso, una V in alto. */
        final float leanX, leanY;

        /** Colore vivo dell'icona, per accordarle ciò che le sta attorno. */
        public int tint() { return tint; }

        /** Cambia quando cambia il modo di preparare le icone: quelle già pronte si rifanno. */
        private static final int RECIPE = 1, HEAD = 40;

        /** Il risultato della preparazione, da rileggere senza rifarla. */
        public byte[] bytes() {
            java.io.ByteArrayOutputStream png = new java.io.ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, png);
            return java.nio.ByteBuffer.allocate(HEAD + png.size()).putInt(RECIPE).putInt(tint).putInt((dark ? 1 : 0) | (full ? 2 : 0))
                .putFloat(cover).putFloat(air).putFloat(leanX).putFloat(leanY)
                .putShort((short) content.left).putShort((short) content.top).putInt(content.right << 16 | content.bottom).putInt(png.size())
                .put(png.toByteArray()).array();
        }

        public static Icon read(byte[] bytes) {
            java.nio.ByteBuffer in = java.nio.ByteBuffer.wrap(bytes);
            if (in.getInt() != RECIPE) throw new IllegalArgumentException("preparazione vecchia");
            return new Icon(in, bytes);
        }

        private Icon(java.nio.ByteBuffer in, byte[] bytes) {
            tint = in.getInt();
            int marks = in.getInt();
            dark = (marks & 1) != 0;
            full = (marks & 2) != 0;
            cover = in.getFloat();
            air = in.getFloat();
            leanX = in.getFloat();
            leanY = in.getFloat();
            int left = in.getShort(), top = in.getShort(), end = in.getInt(), length = in.getInt();
            content = new android.graphics.Rect(left, top, end >>> 16, end & 0xffff);
            bitmap = android.graphics.BitmapFactory.decodeByteArray(bytes, HEAD, length);
            if (bitmap == null) throw new IllegalArgumentException("icona illeggibile");
            bitmap.setHasMipMap(true);
        }

        public Icon(Bitmap bitmap) {
            tint = dominant(bitmap);
            dark = isDarkMark(bitmap);
            android.graphics.Rect box = drawn(bitmap);
            float[] mass = mass(bitmap, box);
            cover = mass[0];
            leanX = mass[1];
            leanY = mass[2];
            boolean square = fillsPlate(bitmap, box);
            if (square) box = withoutFrame(bitmap, box);
            Bitmap spread = spread(bitmap, box, cover, square);
            if (spread != null) {
                bitmap = spread;
                box = new android.graphics.Rect(0, 0, spread.getWidth(), spread.getHeight());
            }
            full = square || spread != null;
            air = full && tight(bitmap, box) ? .07f : 0f;
            if (air > 0f) {
                // Attorno prosegue l'ultimo colore dell'icona, non la cornice appena tolta.
                bitmap = Bitmap.createBitmap(bitmap, box.left, box.top, box.width(), box.height());
                box = new android.graphics.Rect(0, 0, bitmap.getWidth(), bitmap.getHeight());
            }
            this.bitmap = bitmap;
            bitmap.setHasMipMap(true);
            content = box;
        }

        /** Colore a una certa profondità da un lato del riquadro: 0 sinistra, 1 alto, 2 destra, 3 basso. */
        private static int along(Bitmap source, android.graphics.Rect box, int edge, float at, float depth) {
            float x = edge == 0 ? depth : edge == 2 ? 1f - depth : at, y = edge == 1 ? depth : edge == 3 ? 1f - depth : at;
            return source.getPixel(Math.min(box.right - 1, box.left + (int) (x * box.width())), Math.min(box.bottom - 1, box.top + (int) (y * box.height())));
        }

        /** Cornice sottile, anche sfumata: uno stacco netto alla stessa profondità su almeno tre lati. Il riquadro si stringe dentro. */
        private static android.graphics.Rect withoutFrame(Bitmap source, android.graphics.Rect box) {
            for (float depth = .055f; depth >= .012f; depth -= .006f) {
                int sides = 0;
                for (int edge = 0; edge < 4; edge++) {
                    int steps = 0;
                    for (int step = 0; step < 40; step++) {
                        float at = .2f + .6f * step / 39f;
                        int inside = along(source, box, edge, at, depth + .012f);
                        // Dopo una cornice c'è lo sfondo; se il colore cambia ancora subito dopo, è il contorno del disegno.
                        if (distance(along(source, box, edge, at, depth - .01f), inside) > 60 && distance(inside, along(source, box, edge, at, depth + .06f)) < 60) steps++;
                    }
                    if (steps >= 24) sides++;
                }
                if (sides < 3) continue;
                android.graphics.Rect inner = new android.graphics.Rect(box);
                inner.inset(Math.round((depth + .014f) * box.width()), Math.round((depth + .014f) * box.height()));
                return inner;
            }
            return box;
        }

        /** Il disegno arriva a ridosso di un bordo dal colore calmo: gli serve aria, o la lastra lo taglierebbe. */
        private static boolean tight(Bitmap source, android.graphics.Rect box) {
            int rough = 0, marks = 0;
            // Con gli angoli vuoti non c'è colore da far proseguire attorno.
            for (int edge = 0; edge < 4; edge++) if (Color.alpha(along(source, box, edge, edge % 2 == 0 ? .02f : .98f, .02f)) < 220) return false;
            for (int edge = 0; edge < 4; edge++) for (int step = 1; step < 80; step++) {
                float at = .06f + .88f * step / 80f, before = at - .011f;
                if (distance(along(source, box, edge, at, .01f), along(source, box, edge, before, .01f)) > 70) rough++;
                if (distance(along(source, box, edge, at, .065f), along(source, box, edge, before, .065f)) > 90) marks++;
            }
            return rough <= 8 && marks >= 4 && marks > rough;
        }

        private static android.graphics.Rect drawn(Bitmap source) {
            int width = source.getWidth(), height = source.getHeight();
            int[] pixels = new int[width * height];
            source.getPixels(pixels, 0, width, 0, 0, width, height);
            android.graphics.Rect box = new android.graphics.Rect(width, height, 0, 0);
            for (int index = 0; index < pixels.length; index++) if (Color.alpha(pixels[index]) > 40) box.union(index % width, index / width);
            if (box.left > box.right || box.top > box.bottom) return new android.graphics.Rect(0, 0, width, height);
            box.right = Math.min(width, box.right + 1);
            box.bottom = Math.min(height, box.bottom + 1);
            return box;
        }

        /** Quota coperta e spostamento del centro di massa rispetto al centro del riquadro. */
        private static float[] mass(Bitmap source, android.graphics.Rect box) {
            int solid = 0, side = Math.max(box.width(), box.height());
            long sumX = 0, sumY = 0;
            for (int y = box.top; y < box.bottom; y++) for (int x = box.left; x < box.right; x++) if (Color.alpha(source.getPixel(x, y)) > 128) { solid++; sumX += x; sumY += y; }
            if (solid == 0) return new float[]{1f, 0f, 0f};
            return new float[]{Math.max(.05f, solid / (float) (side * side)),
                (sumX / (float) solid + .5f - box.exactCenterX()) / side, (sumY / (float) solid + .5f - box.exactCenterY()) / side};
        }

        private static final int RAYS = 360;
        private static final float ROUND_ROOM = 1.12f;

        /**
         * Porta fino ai bordi della lastra una forma piena (quadrato, disco, scudo): il colore che ha tutto attorno prosegue
         * negli angoli. Una cornice o un contorno sottile disegnati nell'icona si tolgono: la lastra ne ha già uno e
         * i loro angoli resterebbero tagliati. Null se il disegno è libero o sfumato, oppure se va già bene com'è.
         */
        private static Bitmap spread(Bitmap source, android.graphics.Rect box, float cover, boolean square) {
            int side = Math.max(box.width(), box.height());
            if (cover < .66f || Math.abs(box.width() - box.height()) > side * .16f) return null;
            float cx = box.exactCenterX(), cy = box.exactCenterY();
            float[] rim = new float[RAYS];
            for (int ray = 0; ray < RAYS; ray++) {
                double angle = Math.PI * 2 * ray / RAYS;
                float at = side * .75f;
                while (at > 0 && !solidAt(source, cx + (float) Math.cos(angle) * at, cy + (float) Math.sin(angle) * at)) at -= .5f;
                rim[ray] = at;
            }
            float depth = Math.max(1f, side * .008f);
            int[] outer = ring(source, cx, cy, rim, depth), colors = outer;
            float peel = 0f;
            // Oltre il 5% non è più una cornice ma parte del marchio, come l'anello di Supremo.
            for (float deeper = depth; deeper <= side * .052f; deeper += side * .007f) {
                int[] inner = ring(source, cx, cy, rim, deeper), beyond = ring(source, cx, cy, rim, deeper + side * .02f);
                if (inner == null || beyond == null || outer != null && distance(inner[RAYS], outer[RAYS]) < 50 || distance(inner[RAYS], beyond[RAYS]) > 24) continue;
                peel = deeper;
                colors = inner;
                break;
            }
            // Un quadrato dagli angoli già pieni va bene com'è; con gli angoli vuoti si completa, o la lastra si vedrebbe dietro.
            float corner = side * .46f;
            boolean whole = solidAt(source, cx - corner, cy - corner) && solidAt(source, cx + corner, cy - corner) && solidAt(source, cx - corner, cy + corner) && solidAt(source, cx + corner, cy + corner);
            if (colors == null || (square && peel == 0f && whole)) return null;
            // Senza cornice il disegno occupa meno: il nuovo riquadro si stringe della stessa quantità.
            // Un disco o uno scudo resta grande quanto le altre icone tonde: attorno prosegue il suo colore.
            int size = Math.round((side - 2 * peel) * (square ? 1f : ROUND_ROOM)), left = Math.round(cx - size / 2f), top = Math.round(cy - size / 2f);
            if (!square) {
                float[] mark = markOffset(source, box, colors[RAYS]);
                left += Math.round(mark[0]);
                top += Math.round(mark[1]);
            }
            Bitmap result = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
                float dx = left + x + .5f - cx, dy = top + y + .5f - cy;
                int ray = (int) Math.round((Math.atan2(dy, dx) / (Math.PI * 2) + 1) * RAYS) % RAYS;
                boolean inside = Math.hypot(dx, dy) <= rim[ray] - Math.max(peel, depth);
                result.setPixel(x, y, inside && solidAt(source, left + x, top + y) ? source.getPixel(left + x, top + y) : colors[ray]);
            }
            return result;
        }

        /**
         * Di quanto il marchio è lontano dal centro della sua forma: su uno stendardo a punta, come quello di Apex, sta in
         * alto. Zero se tocca il bordo, se non si distingue dallo sfondo o se è già al centro.
         */
        private static float[] markOffset(Bitmap source, android.graphics.Rect box, int background) {
            int left = box.right, top = box.bottom, right = box.left, bottom = box.top;
            for (int y = box.top; y < box.bottom; y++) for (int x = box.left; x < box.right; x++) {
                int color = source.getPixel(x, y);
                if (Color.alpha(color) < 220 || distance(color, background) < 190) continue;
                left = Math.min(left, x); right = Math.max(right, x + 1);
                top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
            }
            float side = Math.max(box.width(), box.height()), air = side * .05f, none = side * .02f, most = side * .1f;
            if (right - left < side * .3f || left - box.left < air || top - box.top < air || box.right - right < air || box.bottom - bottom < air) return new float[2];
            float x = (left + right) / 2f - box.exactCenterX(), y = (top + bottom) / 2f - box.exactCenterY();
            return new float[]{Math.abs(x) < none ? 0f : Math.max(-most, Math.min(most, x)), Math.abs(y) < none ? 0f : Math.max(-most, Math.min(most, y))};
        }

        /** Colori a una certa profondità dal bordo, ammorbiditi, con la media in fondo; null se non sono un colore solo. */
        private static int[] ring(Bitmap source, float cx, float cy, float[] rim, float depth) {
            int[] colors = new int[RAYS + 1];
            long red = 0, green = 0, blue = 0;
            for (int ray = 0; ray < RAYS; ray++) {
                double angle = Math.PI * 2 * ray / RAYS;
                float at = rim[ray] - depth;
                if (at <= 0) return null;
                int color = source.getPixel((int) (cx + (float) Math.cos(angle) * at), (int) (cy + (float) Math.sin(angle) * at));
                colors[ray] = color | 0xff000000;
                red += Color.red(color); green += Color.green(color); blue += Color.blue(color);
            }
            int mean = colors[RAYS] = Color.rgb((int) (red / RAYS), (int) (green / RAYS), (int) (blue / RAYS)), near = 0;
            for (int ray = 0; ray < RAYS; ray++) if (distance(colors[ray], mean) < 72) near++; else colors[ray] = mean;
            if (near < RAYS * .92f) return null;
            int[] soft = new int[RAYS + 1];
            soft[RAYS] = mean;
            for (int ray = 0; ray < RAYS; ray++) {
                red = green = blue = 0;
                for (int step = -8; step <= 8; step++) {
                    int color = colors[(ray + step + RAYS) % RAYS];
                    red += Color.red(color); green += Color.green(color); blue += Color.blue(color);
                }
                soft[ray] = Color.rgb((int) (red / 17), (int) (green / 17), (int) (blue / 17));
            }
            return soft;
        }

        private static int distance(int a, int b) {
            return Math.abs(Color.red(a) - Color.red(b)) + Math.abs(Color.green(a) - Color.green(b)) + Math.abs(Color.blue(a) - Color.blue(b));
        }

        private static boolean solidAt(Bitmap source, float x, float y) {
            return x >= 0 && y >= 0 && x < source.getWidth() && y < source.getHeight() && Color.alpha(source.getPixel((int) x, (int) y)) > 220;
        }

        /** Si percorre il bordo della lastra sull'icona: se è quasi tutto colorato, l'icona può coprirla. */
        private static boolean fillsPlate(Bitmap source, android.graphics.Rect box) {
            if (Math.abs(box.width() - box.height()) > Math.max(box.width(), box.height()) * .06f) return false;
            android.graphics.Path outline = new android.graphics.Path();
            RectF inner = new RectF(box);
            inner.inset(box.width() * .035f, box.height() * .035f);
            float radius = inner.width() * RADIUS_DP / SIZE_DP;
            outline.addRoundRect(inner, radius, radius, android.graphics.Path.Direction.CW);
            android.graphics.PathMeasure walk = new android.graphics.PathMeasure(outline, true);
            float[] at = new float[2];
            int solid = 0, steps = 96;
            for (int step = 0; step < steps; step++) {
                walk.getPosTan(walk.getLength() * step / steps, at, null);
                int x = Math.max(0, Math.min(source.getWidth() - 1, (int) at[0])), y = Math.max(0, Math.min(source.getHeight() - 1, (int) at[1]));
                if (Color.alpha(source.getPixel(x, y)) > 200) solid++;
            }
            return solid >= steps * .9f;
        }

        private static boolean isDarkMark(Bitmap source) {
            int step = Math.max(1, source.getWidth() / 24), solid = 0, all = 0;
            float light = 0;
            for (int y = step / 2; y < source.getHeight(); y += step) for (int x = step / 2; x < source.getWidth(); x += step) {
                int pixel = source.getPixel(x, y);
                all++;
                if (Color.alpha(pixel) < 128) continue;
                solid++;
                light += (Color.red(pixel) * .3f + Color.green(pixel) * .59f + Color.blue(pixel) * .11f) / 255f;
            }
            return solid > 0 && solid < all * .72f && light / solid < .14f;
        }

        private static int dominant(Bitmap source) {
            float red = 0, green = 0, blue = 0, total = 0;
            int step = Math.max(1, source.getWidth() / 24);
            for (int y = step / 2; y < source.getHeight(); y += step) for (int x = step / 2; x < source.getWidth(); x += step) {
                int pixel = source.getPixel(x, y);
                int high = Math.max(Color.red(pixel), Math.max(Color.green(pixel), Color.blue(pixel)));
                int low = Math.min(Color.red(pixel), Math.min(Color.green(pixel), Color.blue(pixel)));
                // Contano i colori vivi: bianco, nero e grigi non dicono di che programma si tratta.
                float weight = (high - low) * Color.alpha(pixel) / 65025f;
                red += Color.red(pixel) * weight; green += Color.green(pixel) * weight; blue += Color.blue(pixel) * weight;
                total += weight;
            }
            return total < 6f ? NexusUi.ACCENT : Color.rgb((int) (red / total), (int) (green / total), (int) (blue / total));
        }
    }

    private final Motion motion;
    private final NexusUi ui;
    private final String name;
    private NexusGlyphDrawable glyph;
    private final int size, tint;
    private int state;
    private final float unit;
    private final Paint rest = new Paint(Paint.ANTI_ALIAS_FLAG), awake = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint picture;
    private final Icon icon;
    private final Matrix fit = new Matrix();
    /** Da dove è partito l'ultimo cambio di stato: grandezza dell'icona, anello, luce della lastra, bordo acceso. */
    private float fromScale, fromRing, fromLight, fromRim;
    private long changedAt, pressedAt;
    private int alpha = 255;
    private boolean pressed;
    private final RectF box = new RectF();
    private final Runnable next = this::invalidateSelf;

    public AppPlateDrawable(NexusUi ui, String glyph, Icon icon, int state) {
        this.ui = ui;
        name = glyph;
        motion = ui.motion();
        size = ui.dp(SIZE_DP);
        unit = size / (float) SIZE_DP;
        this.state = state;
        this.icon = icon;
        tint = icon == null ? NexusUi.ACCENT : icon.tint;
        mark();
        rest.setShader(glass(.42f));
        awake.setShader(glass(.52f));
        if (icon == null) picture = null;
        else {
            picture = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            BitmapShader shader = new BitmapShader(icon.bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            float side = side();
            fit.setRectToRect(new RectF(icon.content), new RectF(side * icon.air, side * icon.air, side * (1f - icon.air), side * (1f - icon.air)), Matrix.ScaleToFit.CENTER);
            if (!icon.full) fit.postTranslate(balance(icon.leanX) * side, balance(icon.leanY) * side);
            if (icon.full) { shader.setLocalMatrix(fit); picture.setShader(shader); }
        }
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeCap(Paint.Cap.ROUND);
        setBounds(0, 0, size, size);
    }

    private LinearGradient glass(float light) {
        boolean pale = icon != null && icon.dark;
        return new LinearGradient(0, 0, 0, size, pale ? Color.rgb(226, 242, 241) : mix(Color.rgb(34, 56, 58), tint, light),
            pale ? Color.rgb(176, 206, 205) : mix(Color.rgb(20, 38, 40), tint, light * .72f), Shader.TileMode.CLAMP);
    }

    private void mark() { glyph = new NexusGlyphDrawable(motion, name.isEmpty() ? "apps" : name, state == CLOSED ? Color.rgb(160, 200, 201) : NexusUi.ACCENT, ui.dp(28)); }

    /** La stessa icona è già qui: basta cambiare stato, senza una lastra nuova. */
    public boolean shows(String glyph, Icon icon) { return name.equals(glyph) && this.icon == icon; }

    /** Nuovo stato sulla stessa lastra: l'anello si chiude e l'icona si posa, o si raccoglie per aspettare. Riparte da dove si trova. */
    public void become(int next) {
        if (next == state) return;
        long now = SystemClock.uptimeMillis();
        fromScale = gathered(now);
        fromRing = ring(now);
        fromLight = eased(now, fromLight, state == CLOSED ? 0f : 1f);
        fromRim = eased(now, fromRim, state == OPEN ? 1f : 0f);
        state = next;
        changedAt = motion.enabled() ? now : 0L;
        mark();
        invalidateSelf();
    }

    /** Centro ottico: si recupera metà dello sbilanciamento, mai tanto da far sembrare storta la forma. */
    private static float balance(float lean) { return Math.max(-.045f, Math.min(.045f, -lean * .5f)); }

    private float side() {
        if (icon == null) return glyph.getIntrinsicWidth();
        if (icon.full) return size - 2 * unit;
        return unit * Math.max(ICON_MIN_DP, Math.min(ICON_MAX_DP, ICON_DP * (float) Math.sqrt(.92f / icon.cover)));
    }

    /** Avanzamento dell'ultimo cambio, da 0 a 1; a riposo sempre 1. */
    private float change(long now) { return changedAt == 0L ? 1f : Math.max(0f, Math.min(1f, (now - changedAt) / CHANGE_MS)); }

    private float eased(long now, float from, float goal) {
        float left = 1f - change(now);
        return goal + (from - goal) * left * left * left;
    }

    private float ring(long now) { return eased(now, fromRing, state == WAITING ? 1f : 0f); }

    /** L'icona si raccoglie calma e si posa superando appena la misura. */
    private float gathered(long now) {
        if (state == WAITING) return eased(now, fromScale, GATHERED);
        float left = change(now) - 1f;
        return fromScale + (1f - fromScale) * (left * left * (2.7f * left + 1.7f) + 1f);
    }

    private static int mix(int base, int color, float amount) {
        return Color.rgb(Math.round(Color.red(base) + (Color.red(color) - Color.red(base)) * amount),
            Math.round(Color.green(base) + (Color.green(color) - Color.green(base)) * amount),
            Math.round(Color.blue(base) + (Color.blue(color) - Color.blue(base)) * amount));
    }

    /** Grandezza dell'icona in questo istante: attesa, atterraggio e tocco sono lo stesso gesto. */
    private float scale(long now) {
        float press = (now - pressedAt) / PRESS_MS, scale = changedAt == 0L ? state == WAITING ? GATHERED : 1f : gathered(now);
        boolean pressing = pressedAt > 0 && press < 1f;
        if (pressing) scale *= 1f - .1f * (float) Math.sin(press * Math.PI);
        if (pressing || change(now) < 1f) scheduleSelf(next, now + 4);
        return scale;
    }

    @Override public boolean isStateful() { return true; }

    @Override protected boolean onStateChange(int[] states) {
        boolean down = false;
        for (int value : states) down |= value == android.R.attr.state_pressed;
        boolean begins = down && !pressed && motion.enabled();
        pressed = down;
        if (begins) { pressedAt = SystemClock.uptimeMillis(); invalidateSelf(); }
        return begins;
    }

    @Override public void draw(Canvas canvas) {
        canvas.save();
        canvas.translate(getBounds().exactCenterX() - size / 2f, getBounds().exactCenterY() - size / 2f);
        float radius = RADIUS_DP * unit;
        box.set(unit, unit, size - unit, size - unit);
        long now = SystemClock.uptimeMillis();
        float light = eased(now, fromLight, state == CLOSED ? 0f : 1f), rim = eased(now, fromRim, state == OPEN ? 1f : 0f), ring = ring(now);
        if (light < 1f) { rest.setAlpha(alpha); canvas.drawRoundRect(box, radius, radius, rest); }
        if (light > 0f) { awake.setAlpha(Math.round(alpha * light)); canvas.drawRoundRect(box, radius, radius, awake); }
        edge.setStrokeWidth(unit);
        int border = Color.argb(Math.round((38 + 112 * rim) * alpha / 255f), Math.round(255 + (Color.red(tint) - 255) * rim),
            Math.round(255 + (Color.green(tint) - 255) * rim), Math.round(255 + (Color.blue(tint) - 255) * rim));
        edge.setColor(border);
        boolean full = picture != null && icon.full;
        if (!full) canvas.drawRoundRect(box, radius, radius, edge);
        if (ring > .01f) {
            boolean waits = state == WAITING, moving = isVisible() && motion.enabled();
            float turn = moving ? (now % (long) TURN_MS) / TURN_MS : .75f;
            edge.setStrokeWidth(2 * unit);
            edge.setColor(Color.argb(Math.round(alpha * Math.min(1f, ring)), Color.red(NexusUi.ACCENT), Color.green(NexusUi.ACCENT), Color.blue(NexusUi.ACCENT)));
            box.inset(3 * unit, 3 * unit);
            // Finita l'attesa l'arco si chiude in un cerchio intero mentre si spegne.
            canvas.drawArc(box, turn * 360f, waits ? ARC * Math.max(.05f, ring) : ARC + (360f - ARC) * (1f - ring), false, edge);
            if (waits && moving) scheduleSelf(next, now + 16);
        }
        float side = side(), inset = (size - side) / 2f, scale = scale(now);
        canvas.translate(inset, inset);
        canvas.scale(scale, scale, side / 2f, side / 2f);
        if (picture == null) { if (!name.isEmpty()) glyph.draw(canvas); }
        else if (full) {
            box.set(0, 0, side, side);
            canvas.drawRoundRect(box, radius - unit, radius - unit, picture);
            if (ring < 1f) {
                edge.setStrokeWidth(unit);
                edge.setColor(Color.argb(Math.round(Color.alpha(border) * (1f - Math.max(0f, ring))), Color.red(border), Color.green(border), Color.blue(border)));
                canvas.drawRoundRect(box, radius - unit, radius - unit, edge);
            }
        } else {
            canvas.clipRect(-inset + unit, -inset + unit, side + inset - unit, side + inset - unit);
            canvas.drawBitmap(icon.bitmap, fit, picture);
        }
        canvas.restore();
    }

    @Override public boolean setVisible(boolean visible, boolean restart) {
        if (!visible) unscheduleSelf(next);
        return super.setVisible(visible, restart);
    }

    @Override public void setAlpha(int alpha) { if (this.alpha == alpha) return; this.alpha = alpha; glyph.setAlpha(alpha); if (picture != null) picture.setAlpha(alpha); invalidateSelf(); }
    @Override public void setColorFilter(ColorFilter filter) { rest.setColorFilter(filter); awake.setColorFilter(filter); glyph.setColorFilter(filter); if (picture != null) picture.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    @Override public int getIntrinsicWidth() { return size; }
    @Override public int getIntrinsicHeight() { return size; }
}
