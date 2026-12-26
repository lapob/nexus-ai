package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.AbsListView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Le app aperte sul PC, una alla volta: la corona o il dito le fanno passare dal centro, un tocco porta davanti quella
 * scelta. Un solo numero, {@code position}, dice dove si trova ogni lastra; dopo l'ultima si ricomincia dalla prima.
 */
@SuppressLint("ViewConstructor")
final class WatchSwitch extends FrameLayout implements WatchSheet {
    private static final float CENTER = .395f, ABOVE = .28f, BELOW = .465f, PLATE = .34f, SMALL = .43f;

    private final NexusUi ui;
    private final WatchApps apps;
    private final int size;
    private final TextView name, state;
    private final View glow;
    private final GradientDrawable light = new GradientDrawable();
    private final Map<String, ImageView> plates = new HashMap<>();
    /** L'ordine resta quello dell'apertura: portare davanti un'app non rimescola le altre sotto le dita. */
    private final List<String> order = new ArrayList<>();
    private int target, tone;
    private float position;
    private ValueAnimator mover;
    private boolean shown;

    WatchSwitch(NexusUi ui, WatchApps apps, int size, Runnable changed) {
        super(ui.context());
        this.ui = ui;
        this.apps = apps;
        this.size = size;
        light.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        light.setGradientRadius(size * .34f);
        glow = new View(ui.context());
        glow.setBackground(light);
        WatchPages.place(this, glow, size, .5f, CENTER, .68f);
        glow.getLayoutParams().height = Math.round(size * .68f);
        name = line(ui.bold(ui.text("", 16, NexusUi.TEXT)));
        state = line(ui.text("", 12, NexusUi.MUTED));
        state.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        WatchPages.place(this, name, size, .5f, .632f, .74f);
        WatchPages.place(this, state, size, .5f, .712f, .7f);
        addOnAttachStateChangeListener(new OnAttachStateChangeListener() {
            @Override public void onViewAttachedToWindow(View view) { shown = true; changed.run(); }
            @Override public void onViewDetachedFromWindow(View view) { shown = false; changed.run(); }
        });
    }

    private static TextView line(TextView view) {
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    boolean shown() { return shown; }

    @Override public View view() { return this; }
    @Override public AbsListView list() { return null; }

    /** Si parte da ciò che è davanti adesso sul PC. */
    void open() {
        if (mover != null) mover.cancel();
        order.clear();
        target = 0;
        position = 0f;
        refresh();
    }

    /** Stato nuovo dal PC: chi si chiude esce, chi si apre entra in fondo, quella al centro resta al centro. */
    void refresh() {
        String kept = order.isEmpty() ? "" : chosen();
        List<String> now = apps.opened();
        int before = target;
        boolean changed = order.retainAll(now);
        for (String id : now) if (!order.contains(id)) { order.add(id); changed = true; }
        if (changed) {
            if (mover != null) mover.cancel();
            target = Math.max(0, Math.min(order.size() - 1, order.contains(kept) ? order.indexOf(kept) : Math.floorMod(before, Math.max(1, order.size()))));
            position = target;
            plates.entrySet().removeIf(entry -> {
                if (order.contains(entry.getKey())) return false;
                removeView(entry.getValue());
                return true;
            });
        }
        for (String id : order) dress(id);
        layoutPlates();
    }

    private String chosen() { return order.get(Math.floorMod(target, order.size())); }

    private void dress(String id) {
        ImageView plate = plates.get(id);
        if (plate == null) {
            plate = new ImageView(ui.context());
            plate.setScaleType(ImageView.ScaleType.CENTER);
            int side = ui.dp(AppPlateDrawable.SIZE_DP);
            addView(plate, new LayoutParams(side, side));
            plate.setOnClickListener(view -> pick(id));
            plates.put(id, plate);
        }
        AppPlateDrawable old = (AppPlateDrawable) plate.getDrawable();
        AppPlateDrawable.Icon picture = apps.picture(id);
        int look = apps.waiting(id) ? AppPlateDrawable.WAITING : AppPlateDrawable.OPEN;
        if (old != null && old.shows(apps.glyph(id), picture)) old.become(look);
        else plate.setImageDrawable(new AppPlateDrawable(ui, apps.glyph(id), picture, look));
        plate.setContentDescription(apps.label(id) + ", " + apps.spoken(id) + ". Tocca per portarla davanti");
    }

    /** Al centro la porta davanti sul PC; sopra o sotto la chiama al centro. */
    private void pick(String id) {
        float off = offset(order.indexOf(id));
        if (Math.abs(off) > .5f) { step(off > 0 ? 1 : -1); return; }
        WatchTouch.feel(WatchTouch.PRESS);
        apps.bring(id);
    }

    @Override public void step(int direction) {
        if (order.size() < 2) { WatchTouch.feel(WatchTouch.EDGE); return; }
        // Con due sole app ogni scatto porta all'altra, da qualunque parte si giri.
        target = order.size() == 2 ? 1 - target : target + direction;
        WatchTouch.feel(WatchTouch.STEP);
        if (mover != null) mover.cancel();
        if (!ui.motion().enabled()) { position = target; layoutPlates(); return; }
        mover = ValueAnimator.ofFloat(position, target);
        mover.setDuration(ui.motion().duration(NexusMotion.SPRING));
        mover.setInterpolator(ui.motion().spring());
        mover.addUpdateListener(animation -> { position = (float) animation.getAnimatedValue(); layoutPlates(); });
        mover.start();
    }

    /** Distanza dal centro, in posti; da tre app in su il giro è chiuso. */
    private float offset(int index) {
        float away = index - position;
        int count = order.size();
        return count < 3 ? away : away - count * Math.round(away / count);
    }

    /** Solo trasformazioni: nessuna misura rifatta mentre si gira. */
    private void layoutPlates() {
        int half = ui.dp(AppPlateDrawable.SIZE_DP) / 2;
        float full = size * PLATE / (half * 2f), nearest = 2f;
        String middle = "";
        for (int index = 0; index < order.size(); index++) {
            float off = offset(index), away = Math.abs(off);
            ImageView plate = plates.get(order.get(index));
            if (away < nearest) { nearest = away; middle = order.get(index); }
            float alpha = away <= 1f ? 1f - .5f * away : Math.max(0f, .5f - (away - 1f) * 1.1f);
            plate.setVisibility(alpha > .01f ? VISIBLE : INVISIBLE);
            if (alpha <= .01f) continue;
            float scale = full * (1f - (1f - SMALL) * Math.min(1f, away));
            plate.setAlpha(alpha);
            plate.setScaleX(scale);
            plate.setScaleY(scale);
            plate.setTranslationX(size / 2f - half);
            plate.setTranslationY(size * (CENTER + off * (off < 0 ? ABOVE : BELOW)) - half);
        }
        // Le parole lasciano passare la lastra che sale e tornano quando si ferma.
        float words = order.isEmpty() ? 1f : Math.max(0f, 1f - 2.6f * nearest);
        write(middle);
        name.setAlpha(words);
        state.setAlpha(words);
        glow.setAlpha(order.isEmpty() ? 0f : words);
    }

    private void write(String id) {
        set(name, id.isEmpty() ? apps.ready() ? "Nessuna app aperta" : "Leggo…" : apps.label(id));
        set(state, id.isEmpty() ? "" : apps.state(id));
        state.setTextColor(id.isEmpty() ? NexusUi.MUTED : apps.tone(id));
        AppPlateDrawable.Icon picture = id.isEmpty() ? null : apps.picture(id);
        int next = picture == null ? NexusUi.ACCENT : picture.tint();
        if (next == tone) return;
        tone = next;
        light.setColors(new int[] { Color.argb(92, Color.red(tone), Color.green(tone), Color.blue(tone)), Color.argb(0, Color.red(tone), Color.green(tone), Color.blue(tone)) });
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }
}