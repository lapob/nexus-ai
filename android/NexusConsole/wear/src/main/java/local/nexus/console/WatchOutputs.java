package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Da dove esce l'audio del PC: prima l'uscita in uso, poi cuffie e casse vere, uscite virtuali in fondo. Un tocco e cambia. */
final class WatchOutputs implements WatchSheet {
    interface Choice { void use(String id); }

    private final NexusUi ui;
    private final int size;
    private final Choice choice;
    private final ListView list;
    private final Rows rows = new Rows();
    private final List<JSONObject> items = new ArrayList<>();
    private String signature = "", wanted = "";

    WatchOutputs(NexusUi ui, int size, Choice choice) {
        this.ui = ui;
        this.size = size;
        this.choice = choice;
        list = new ListView(ui.context());
        list.setDivider(null);
        list.setSelector(android.R.color.transparent);
        list.setVerticalScrollBarEnabled(false);
        list.setOverScrollMode(View.OVER_SCROLL_NEVER);
        list.setClipToPadding(false);
        list.setPadding(Math.round(size * .115f), Math.round(size * .13f), Math.round(size * .115f), Math.round(size * .3f));
        list.setAdapter(rows);
        list.setOnScrollListener(new AbsListView.OnScrollListener() {
            private int first = -1;
            @Override public void onScrollStateChanged(AbsListView view, int state) { }
            @Override public void onScroll(AbsListView view, int top, int visible, int total) {
                curve();
                int middle = list.pointToPosition(size / 2, size / 2);
                if (middle < 0 || middle == first) return;
                if (first >= 0 && list.isShown()) WatchTouch.feel(WatchTouch.STEP);
                first = middle;
            }
        });
    }

    @Override public View view() { return list; }
    @Override public AbsListView list() { return list; }
    @Override public void step(int direction) { }

    /** Si apre sempre dall'inizio, anche se prima era rimasto a metà. */
    void open() {
        wanted = "";
        rows.notifyDataSetChanged();
        list.post(() -> list.setSelectionFromTop(0, 0));
    }

    void set(JSONArray outputs) {
        String now = String.valueOf(outputs);
        if (now.equals(signature)) return;
        signature = now;
        wanted = "";
        items.clear();
        List<JSONObject> virtual = new ArrayList<>();
        for (int index = 0; outputs != null && index < outputs.length(); index++) {
            JSONObject item = outputs.optJSONObject(index);
            if (item == null) continue;
            if (item.optBoolean("current")) items.add(0, item);
            else if (Formats.virtualOutput(item.optString("name"))) virtual.add(item); else items.add(item);
        }
        items.addAll(virtual);
        rows.notifyDataSetChanged();
    }

    /** Le righe seguono il cerchio, come nell'elenco delle app. */
    private void curve() {
        for (int index = 0; index < list.getChildCount(); index++) {
            View child = list.getChildAt(index);
            float away = Math.min(1f, Math.abs((child.getTop() + child.getBottom()) / 2f - size / 2f) / (size / 2f)), bend = away * away;
            child.setScaleX(1f - .2f * bend);
            child.setScaleY(1f - .2f * bend);
            child.setAlpha(1f - .45f * bend);
        }
    }

    private final class Rows extends BaseAdapter {
        @Override public int getCount() { return items.size() + 1; }
        @Override public Object getItem(int at) { return at; }
        @Override public long getItemId(int at) { return at; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public int getItemViewType(int at) { return at == 0 ? 0 : 1; }
        @Override public boolean areAllItemsEnabled() { return false; }
        @Override public boolean isEnabled(int at) { return false; }

        @Override public View getView(int at, View old, ViewGroup parent) {
            if (at == 0) {
                if (old != null) return old;
                TextView heading = ui.bold(ui.text("Dove si sente", 13, NexusUi.TEXT));
                heading.setGravity(Gravity.CENTER);
                heading.setPadding(0, ui.dp(4), 0, ui.dp(12));
                heading.setAccessibilityHeading(true);
                return heading;
            }
            FrameLayout row = old instanceof FrameLayout ? (FrameLayout) old : row();
            JSONObject item = items.get(at - 1);
            String id = item.optString("id"), name = Formats.audioOutput(item.optString("name"));
            boolean current = wanted.isEmpty() ? item.optBoolean("current") : wanted.equals(id);
            TextView text = (TextView) row.getChildAt(0);
            text.setText(name);
            text.setTextColor(current ? Color.WHITE : Color.rgb(196, 212, 213));
            int fill = current ? Color.rgb(9, 52, 54) : NexusUi.SURFACE;
            GradientDrawable back = new GradientDrawable();
            back.setCornerRadius(ui.dp(22));
            back.setColor(fill);
            if (current) back.setStroke(Math.max(2, ui.dp(1)), NexusUi.ACCENT);
            text.setBackground(ui.pressable(back, NexusUi.lighten(fill, 8), 22, false));
            text.setSelected(current);
            text.setContentDescription(name + (current ? ", in uso" : ". Tocca per usarla"));
            text.setOnClickListener(view -> {
                if (current) return;
                WatchTouch.feel(WatchTouch.PRESS);
                wanted = id;
                notifyDataSetChanged();
                choice.use(id);
            });
            return row;
        }

        private FrameLayout row() {
            FrameLayout row = new FrameLayout(ui.context());
            row.setPadding(0, ui.dp(3), 0, ui.dp(3));
            TextView text = ui.bold(ui.text("", 14, NexusUi.TEXT));
            text.setGravity(Gravity.CENTER);
            text.setMaxLines(1);
            text.setEllipsize(TextUtils.TruncateAt.END);
            text.setPadding(ui.dp(16), 0, ui.dp(16), 0);
            text.setFocusable(true);
            row.addView(text, new FrameLayout.LayoutParams(-1, ui.dp(48)));
            return row;
        }
    }
}
