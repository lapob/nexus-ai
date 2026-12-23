package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ObjectAnimator;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.TransitionDrawable;
import android.os.Build;
import android.widget.Button;

import java.util.function.IntConsumer;

/**
 * Una scelta tra poche voci affiancate. I pulsanti restano gli stessi: la luce passa dalla voce vecchia alla nuova e,
 * se cambiano i nomi, il testo riappare sul posto. Nulla viene ricostruito sotto il dito.
 */
public final class ChoiceRow {
    private static final int ON = Color.rgb(211, 242, 241), OFF = Color.rgb(153, 188, 189);
    private final NexusUi ui;
    private final Button[] options;
    private final TransitionDrawable[] lights;
    private final ButtonRow row;
    private int selected = -1;

    public ChoiceRow(NexusUi ui, int count, IntConsumer choose) {
        this.ui = ui;
        options = new Button[count];
        lights = new TransitionDrawable[count];
        for (int index = 0; index < count; index++) {
            int position = index;
            Button option = ui.button("", false, false);
            lights[index] = new TransitionDrawable(new Drawable[] {
                ui.withEdgeLight(ui.rounded(Color.rgb(5, 17, 18), 19, Color.argb(26, 132, 190, 192)), 19, false),
                ui.withEdgeLight(ui.rounded(Color.rgb(11, 58, 60), 19, Color.argb(150, 101, 221, 218)), 19, true) });
            option.setBackground(ui.pressable(lights[index], Color.rgb(16, 66, 68), 19, false));
            option.setOnClickListener(view -> { if (position != selected) { select(position); choose.accept(position); } });
            options[index] = option;
        }
        row = ui.buttons(options);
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
            int time = moving ? (int) ui.motion().duration(NexusMotion.CONTENT_SWAP) : 0;
            if (on) lights[each].startTransition(time); else lights[each].reverseTransition(time);
            options[each].setSelected(on);
            if (Build.VERSION.SDK_INT >= 30) options[each].setStateDescription(on ? "Selezionato" : null);
            if (moving) tint(options[each], options[each].getCurrentTextColor(), on ? ON : OFF);
            else options[each].setTextColor(on ? ON : OFF);
        }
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
