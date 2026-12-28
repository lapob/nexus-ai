package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ObjectAnimator;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;
import android.widget.Button;

import java.util.function.IntConsumer;

/**
 * Una scelta tra poche voci affiancate. I pulsanti restano gli stessi: la luce scivola dalla voce vecchia alla nuova e,
 * se cambiano i nomi, il testo riappare sul posto. Nulla viene ricostruito sotto il dito.
 */
public final class ChoiceRow {
    private static final int ON = Color.rgb(211, 242, 241), OFF = Color.rgb(153, 188, 189);
    private final NexusUi ui;
    private final Button[] options;
    private final LiquidLight light;
    private final ButtonRow row;
    private int selected = -1;

    public ChoiceRow(NexusUi ui, int count, IntConsumer choose) {
        this.ui = ui;
        options = new Button[count];
        for (int index = 0; index < count; index++) {
            int position = index;
            Button option = ui.button("", false, false);
            // La superficie la disegna la fila, sotto la luce: la voce porta solo il tocco.
            option.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 19, Color.TRANSPARENT), Color.argb(20, 101, 221, 218), 19, false));
            option.setOnClickListener(view -> { if (position != selected) { select(position); choose.accept(position); } });
            options[index] = option;
        }
        row = ui.buttons(options);
        light = new LiquidLight(ui, row::postInvalidateOnAnimation);
        Drawable rest = ui.withEdgeLight(ui.rounded(Color.rgb(5, 17, 18), 19, Color.argb(26, 132, 190, 192)), 19, false);
        row.setBackground(new Drawable() {
            @Override public void draw(Canvas canvas) {
                for (Button option : options) {
                    rest.setBounds(option.getLeft(), option.getTop(), option.getRight(), option.getBottom());
                    rest.draw(canvas);
                }
                light.draw(canvas, options[0].getHeight(), ui.dp(19));
            }

            @Override public void setAlpha(int alpha) { }
            @Override public void setColorFilter(ColorFilter filter) { }
            @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        });
        row.addOnLayoutChangeListener((view, left, top, right, bottom, wasLeft, wasTop, wasRight, wasBottom) -> { if (right - left != wasRight - wasLeft || bottom - top != wasBottom - wasTop) shine(false); });
    }

    private void shine(boolean slides) {
        if (selected < 0 || options[selected].getWidth() == 0) return;
        View at = options[selected];
        light.walls(options[0].getLeft(), options[options.length - 1].getRight(), 0f);
        if (slides) light.to(at.getLeft(), at.getRight(), at.getTop()); else light.place(at.getLeft(), at.getRight(), at.getTop());
    }

    public ButtonRow view() { return row; }

    /** Nome a schermo e nome letto ad alta voce. */
    public void name(int index, String label, String description) {
        Button option = options[index];
        if (label.contentEquals(option.getText())) return;
        boolean renamed = option.length() > 0;
        option.setText(label);
        option.setContentDescription(description);
        if (renamed) tint(option, option.getCurrentTextColor() & 0x00FFFFFF, index == selected ? ON : OFF);
    }

    public void select(int index) {
        if (index == selected) return;
        int before = selected;
        selected = index;
        for (int each = 0; each < options.length; each++) {
            if (each != before && each != index) continue;
            boolean on = each == index;
            boolean moving = before >= 0 && options[each].isShown() && ui.motion().enabled();
            options[each].setSelected(on);
            if (Build.VERSION.SDK_INT >= 30) options[each].setStateDescription(on ? "Selezionato" : null);
            if (moving) tint(options[each], options[each].getCurrentTextColor(), on ? ON : OFF);
            else options[each].setTextColor(on ? ON : OFF);
        }
        shine(before >= 0 && row.isShown() && ui.motion().enabled());
    }

    private void tint(Button option, int from, int to) {
        if (!option.isShown() || !ui.motion().enabled()) { option.setTextColor(to); return; }
        ObjectAnimator color = ObjectAnimator.ofArgb(option, "textColor", from, to);
        color.setAutoCancel(true);
        color.setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP));
        color.setInterpolator(ui.motion().standard());
        color.start();
    }
}
