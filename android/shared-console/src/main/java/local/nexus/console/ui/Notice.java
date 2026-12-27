package local.nexus.console.ui;

import local.nexus.console.R;

import android.app.Activity;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import local.nexus.motion.NexusMotion;

/**
 * Esito di un comando: una pillola di vetro sopra i pulsanti, al posto dell'avviso bianco di Android. Una sola alla
 * volta, non ferma i tocchi e TalkBack la legge. Fuori dall'app (ricevitori, attività chiusa) resta l'avviso di sistema.
 */
public final class Notice {
    private static final int DOCK_DP = 112;

    private Notice() { }

    /** Il selettore dei file o la conferma del telefono restano davanti un attimo ancora: si aspetta che tocchi a noi. */
    private static final int FOCUS_TRIES = 6;
    private static final long FOCUS_WAIT_MS = 250L;

    /** Un tasto di solo segno, tenuto premuto, dice come si chiama: con l'avviso di Control, non con l'etichetta di Android. */
    public static void names(View key, CharSequence name) {
        key.setOnLongClickListener(view -> { show(view.getContext(), name); return true; });
    }

    public static void show(Context context, CharSequence message) { show(context, message, FOCUS_TRIES); }

    private static void show(Context context, CharSequence message, int tries) {
        Activity activity = activityOf(context);
        if (activity != null && !activity.isFinishing() && !activity.hasWindowFocus() && tries > 0) {
            activity.getWindow().getDecorView().postDelayed(() -> show(context, message, tries - 1), FOCUS_WAIT_MS);
            return;
        }
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
            Toast.makeText(context, message, Toast.LENGTH_LONG).show();
            return;
        }
        ViewGroup window = activity.findViewById(android.R.id.content);
        View before = window.findViewById(R.id.nexus_notice);
        if (before != null) { before.animate().cancel(); window.removeView(before); }

        float density = activity.getResources().getDisplayMetrics().density;
        TextView pill = new TextView(activity);
        pill.setId(R.id.nexus_notice);
        pill.setText(message);
        pill.setTextSize(14);
        pill.setTypeface(activity.getResources().getFont(R.font.geist_variable));
        pill.setTextColor(NexusUi.TEXT);
        pill.setGravity(Gravity.CENTER);
        pill.setPadding(px(18, density), px(12, density), px(18, density), px(12, density));
        pill.setMaxWidth(Math.min(px(420, density), window.getWidth() - px(36, density)));
        GradientDrawable glass = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { Color.rgb(16, 52, 54), Color.rgb(8, 30, 32) });
        glass.setCornerRadius(20 * density);
        glass.setStroke(Math.max(1, px(1, density)), Color.argb(92, 101, 221, 218));
        pill.setBackground(glass);
        pill.setElevation(8 * density);
        pill.setClickable(false);
        pill.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);

        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        boolean landscape = activity.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        place.bottomMargin = bottomInset(window) + px(landscape ? 20 : DOCK_DP, density);
        // Se c'è «Torna in cima», la pillola gli sta sopra senza coprirlo.
        View up = window.findViewById(R.id.nexus_to_top);
        if (up != null && up.isShown()) {
            int[] arrow = new int[2], frame = new int[2];
            up.getLocationInWindow(arrow);
            window.getLocationInWindow(frame);
            place.bottomMargin = Math.max(place.bottomMargin, frame[1] + window.getHeight() - arrow[1]);
        }
        window.addView(pill, place);

        boolean moving = android.animation.ValueAnimator.areAnimatorsEnabled();
        PathInterpolator ease = new PathInterpolator(NexusMotion.EMPHASIZED_X1, NexusMotion.EMPHASIZED_Y1, NexusMotion.EMPHASIZED_X2, NexusMotion.EMPHASIZED_Y2);
        if (moving) {
            pill.setAlpha(0f);
            pill.setTranslationY(14 * density);
            pill.animate().alpha(1f).translationY(0f).setDuration(NexusMotion.CONTENT_SWAP).setInterpolator(ease).start();
        }
        // Il tempo segue la lunghezza: un esito breve sparisce presto, una spiegazione si fa leggere.
        pill.postDelayed(() -> {
            if (pill.getParent() == null) return;
            Runnable remove = () -> { if (pill.getParent() instanceof ViewGroup) ((ViewGroup) pill.getParent()).removeView(pill); };
            if (!moving) { remove.run(); return; }
            pill.animate().alpha(0f).translationY(8 * density).setDuration(NexusMotion.EXIT).withEndAction(remove).start();
        }, Math.min(6_000, 1_700 + message.length() * 38L));
    }

    /** Una scena prende lo schermo: l'esito di prima non le resta sopra. */
    public static void dismiss(View scene) {
        View pill = scene.getRootView().findViewById(R.id.nexus_notice);
        if (pill == null) return;
        pill.animate().cancel();
        ((ViewGroup) pill.getParent()).removeView(pill);
    }

    @SuppressWarnings("deprecation")
    private static int bottomInset(View view) {
        WindowInsets insets = view.getRootWindowInsets();
        return insets == null ? 0 : insets.getSystemWindowInsetBottom();
    }

    private static int px(int dp, float density) { return Math.round(dp * density); }

    private static Activity activityOf(Context context) {
        while (context instanceof ContextWrapper) {
            if (context instanceof Activity) return (Activity) context;
            context = ((ContextWrapper) context).getBaseContext();
        }
        return null;
    }
}
