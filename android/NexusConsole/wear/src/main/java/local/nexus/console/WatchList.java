package local.nexus.console;

import local.nexus.console.ui.LevelRingView;
import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.FaderDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.UpdateRadarView;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Foglio con un titolo e un elenco di voci che segue il cerchio: menu, impostazioni e uscite audio sono tutti questo. */
class WatchList implements WatchSheet {
    /** Una voce: senza icona il nome sta al centro, senza azione si legge soltanto. */
    static final class Row {
        final String title;
        String glyph = "", detail = "", hint = "";
        boolean chosen;
        Runnable action;
        AppPlateDrawable.Icon picture;
        boolean plate, lit;
        int radar = -1, level = -1, ring = -1;
        String id = "";
        boolean silent;
        Row(String title) { this.title = title; }
        Row glyph(String value) { glyph = value; return this; }
        Row detail(String value) { detail = value; return this; }
        /** Cosa fa il tocco, per chi ascolta lo schermo. */
        Row action(String spoken, Runnable value) { hint = spoken; action = value; return this; }
        Row chosen(boolean value) { chosen = value; return this; }
        /** Un'app del PC, con la sua lastra al posto del segno; accesa se è già aperta. */
        Row picture(AppPlateDrawable.Icon value, boolean open) { picture = value; plate = true; lit = open; return this; }
        /** Un livello: la voce è una capsula che si riempie, il nome a sinistra e il valore a destra. */
        Row fader(String key, int percent, boolean mute) { id = key; level = percent; silent = mute; return this; }
        /** Quanto è pieno l'anello attorno al segno, da 0 a 100: lo stesso delle tessere del telefono. */
        Row ring(int percent) { ring = percent; return this; }

        /** Il segno è il radar degli aggiornamenti: uno degli stati di {@link UpdateRadarView}. */
        Row radar(int state) { radar = state; return this; }
    }

    private static final int SIDE_PLATE = 34;
    protected final NexusUi ui;
    private final String heading;
    private final ListView list;
    private final Rows adapter = new Rows();
    private List<Row> rows = new ArrayList<>();

    WatchList(NexusUi ui, int size, String heading) {
        this.ui = ui;
        this.heading = heading;
        list = new ListView(ui.context());
        list.setDivider(null);
        list.setSelector(android.R.color.transparent);
        list.setVerticalScrollBarEnabled(false);
        list.setOverScrollMode(View.OVER_SCROLL_NEVER);
        list.setClipToPadding(false);
        list.setVerticalFadingEdgeEnabled(true);
        list.setFadingEdgeLength(Math.round(size * .13f));
        list.setItemsCanFocus(true);
        list.setPadding(Math.round(size * .115f), Math.round(size * .13f), Math.round(size * .115f), Math.round(size * .3f));
        list.setAdapter(adapter);
        list.setOnScrollListener(new AbsListView.OnScrollListener() {
            private int first = -1;
            @Override public void onScrollStateChanged(AbsListView view, int state) { }
            @Override public void onScroll(AbsListView view, int top, int visible, int total) {
                curve(size);
                int middle = list.pointToPosition(size / 2, size / 2);
                if (middle < 0 || middle == first) return;
                if (first >= 0 && list.isShown()) WatchTouch.feel(WatchTouch.STEP);
                first = middle;
            }
        });
    }

    @Override public final View view() { return list; }
    @Override public final AbsListView list() { return list; }
    @Override public final void step(int direction) { }

    final void show(List<Row> value) { rows = value; adapter.notifyDataSetChanged(); }

    /** Il suono di adesso sulle capsule che si vedono: nessuna riga si ricostruisce. */
    final void glow(JSONObject levels) {
        for (int index = 0; index < list.getChildCount(); index++) {
            Object tag = list.getChildAt(index).getTag();
            if (tag instanceof Holder && ((Holder) tag).fader != null) ((Holder) tag).fader.setLive(levels.optInt(((Holder) tag).id));
        }
    }

    /** Si apre sempre dall'inizio, anche se prima era rimasto a metà. */
    final void rewind() { list.post(() -> list.setSelectionFromTop(0, 0)); }

    /** Si apre con questa voce al centro, per quanto l'elenco lo permette. */
    final void center(int row) { list.post(() -> list.setSelectionFromTop(row + 1, list.getHeight() / 2 - ui.dp(27) - list.getPaddingTop())); }

    /** Le righe seguono il cerchio, come nell'elenco delle app. */
    private void curve(int size) {
        for (int index = 0; index < list.getChildCount(); index++) {
            View child = list.getChildAt(index);
            float away = Math.min(1f, Math.abs((child.getTop() + child.getBottom()) / 2f - size / 2f) / (size / 2f)), bend = away * away;
            child.setScaleX(1f - .2f * bend);
            child.setScaleY(1f - .2f * bend);
            child.setAlpha(1f - .45f * bend);
        }
    }

    private TextView line(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    private final class Rows extends BaseAdapter {
        @Override public int getCount() { return rows.size() + 1; }
        @Override public Object getItem(int at) { return at; }
        @Override public long getItemId(int at) { return at; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public int getItemViewType(int at) { return at == 0 ? 0 : 1; }
        @Override public boolean areAllItemsEnabled() { return false; }
        @Override public boolean isEnabled(int at) { return false; }

        @Override public View getView(int at, View old, ViewGroup parent) {
            if (at == 0) {
                if (old != null) return old;
                TextView title = ui.bold(line(13, NexusUi.TEXT));
                title.setText(heading);
                title.setGravity(Gravity.CENTER);
                // Un menu si riconosce da sé: senza titolo resta solo lo spazio per portare la prima voce verso il centro.
                title.setPadding(0, ui.dp(4), 0, ui.dp(heading.isEmpty() ? 0 : 12));
                title.setAccessibilityHeading(!heading.isEmpty());
                return title;
            }
            Holder holder = old == null ? new Holder() : (Holder) old.getTag();
            holder.show(rows.get(at - 1));
            return holder.root;
        }
    }

    private final class Holder {
        final FrameLayout root = new FrameLayout(ui.context());
        private final LinearLayout card = new LinearLayout(ui.context()), words = new LinearLayout(ui.context());
        private final ImageView icon = new ImageView(ui.context());
        private final TextView title = ui.bold(line(14, NexusUi.TEXT)), detail = line(12, NexusUi.MUTED);
        private final UpdateRadarView radar = new UpdateRadarView(ui, ui.dp(SIDE_PLATE));
        private final LevelRingView ring = new LevelRingView(ui, "apps");
        private String look = "", shown = "";
        private FaderDrawable fader;
        private String id = "";

        Holder() {
            root.setTag(this);
            root.setPadding(0, ui.dp(3), 0, ui.dp(3));
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.setClipToPadding(false);
            card.setPadding(ui.dp(16), 0, ui.dp(16), 0);
            LinearLayout.LayoutParams side = new LinearLayout.LayoutParams(ui.dp(SIDE_PLATE), ui.dp(SIDE_PLATE));
            side.setMargins(-ui.dp(7), 0, ui.dp(5), 0);
            card.addView(icon, side);
            LinearLayout.LayoutParams round = new LinearLayout.LayoutParams(ui.dp(SIDE_PLATE), ui.dp(SIDE_PLATE));
            round.setMargins(-ui.dp(7), 0, ui.dp(8), 0);
            card.addView(ring, round);
            LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(ui.dp(SIDE_PLATE), ui.dp(SIDE_PLATE));
            wide.setMargins(-ui.dp(7), 0, ui.dp(5), 0);
            card.addView(radar, wide);
            words.setOrientation(LinearLayout.VERTICAL);
            words.addView(title, new LinearLayout.LayoutParams(-1, -2));
            words.addView(detail, new LinearLayout.LayoutParams(-1, -2));
            words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            card.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
            root.addView(card, new FrameLayout.LayoutParams(-1, ui.dp(48)));
            // La tacca del cursore si abbassa dove c'è scritto il valore.
            detail.addOnLayoutChangeListener((view, left, top, right, bottom, a, b, c, d) -> {
                if (fader != null) fader.setClear(words.getLeft() + left - ui.dp(3), words.getLeft() + right + ui.dp(4));
            });
        }

        void show(Row row) {
            String next = row.glyph + row.chosen + (row.action != null) + (row.plate ? row.title + row.lit + (row.picture != null) : "") + (row.radar >= 0) + (row.level >= 0 ? "|" + row.id + row.silent : "");
            if (!next.equals(look)) { look = next; dress(row); }
            title.setText(row.title);
            if (row.title.equals(shown) && detail.getVisibility() == View.VISIBLE && !row.detail.isEmpty()) ui.motion().reword(detail, row.detail); else ui.motion().say(detail, row.detail);
            shown = row.title;
            if (row.radar >= 0) radar.show(row.radar);
            ring.setLevel(row.ring, NexusUi.ACCENT);
            if (fader != null) fader.setGain(row.level, row.silent);
            detail.setVisibility(row.detail.isEmpty() ? View.GONE : View.VISIBLE);
            card.setContentDescription(row.title + (row.detail.isEmpty() ? "" : ", " + row.detail) + (row.hint.isEmpty() ? "" : ". " + row.hint));
            card.setSelected(row.chosen);
            card.setFocusable(row.action != null);
            card.setOnClickListener(row.action == null ? null : view -> { WatchTouch.feel(WatchTouch.PRESS); row.action.run(); });
            card.setClickable(row.action != null);
        }

        private void dress(Row row) {
            boolean plain = row.glyph.isEmpty() && !row.plate;
            icon.setVisibility(row.plate ? View.VISIBLE : View.GONE);
            ring.setVisibility(plain || row.plate || row.radar >= 0 ? View.GONE : View.VISIBLE);
            if (ring.getVisibility() == View.VISIBLE) { ring.setGlyph(row.glyph); ring.setLit(row.chosen); }
            radar.setVisibility(row.radar >= 0 ? View.VISIBLE : View.GONE);
            if (row.plate) icon.setImageDrawable(new AppPlateDrawable(ui, row.glyph, row.picture, row.lit ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED));
            boolean level = row.level >= 0;
            words.setOrientation(level ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
            words.setGravity(Gravity.CENTER_VERTICAL);
            title.setLayoutParams(new LinearLayout.LayoutParams(level ? 0 : -1, -2, level ? 1 : 0));
            LinearLayout.LayoutParams value = new LinearLayout.LayoutParams(level ? -2 : -1, -2);
            value.setMarginStart(level ? ui.dp(8) : 0);
            detail.setLayoutParams(value);
            if (level) {
                if (fader == null || !row.id.equals(id)) fader = new FaderDrawable(ui, 22);
                id = row.id;
                fader.setLit(row.chosen);
                fader.setWords(detail);
                title.setGravity(Gravity.START);
                title.setTextColor(row.silent ? NexusUi.MUTED : Color.WHITE);
                detail.setTextColor(row.silent ? Color.rgb(246, 205, 160) : Color.rgb(214, 226, 227));
                card.setBackground(fader);
                return;
            }
            fader = null;
            detail.setTranslationX(0f);
            detail.setTextColor(NexusUi.MUTED);
            title.setGravity(plain ? Gravity.CENTER : Gravity.START);
            detail.setGravity(plain ? Gravity.CENTER : Gravity.START);
            title.setTextColor(row.chosen ? Color.WHITE : Color.rgb(214, 226, 227));
            int fill = row.chosen ? Color.rgb(9, 52, 54) : NexusUi.SURFACE;
            // La stessa superficie delle schede del telefono: luce appena sopra e bordo sottile.
            GradientDrawable back = ui.rounded(fill, 22, Color.argb(26, 132, 190, 192));
            if (row.chosen) back.setStroke(Math.max(2, ui.dp(1)), NexusUi.ACCENT);
            Drawable face = row.action == null && !row.chosen ? new ColorDrawable(Color.TRANSPARENT) : ui.pressable(back, NexusUi.lighten(fill, 8), 22, false);
            card.setBackground(face);
        }
    }
}