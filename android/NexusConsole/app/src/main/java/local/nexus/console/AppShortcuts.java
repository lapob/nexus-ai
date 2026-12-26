package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.NexusUi;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.net.Uri;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * App del PC come icone del telefono: le due più usate compaiono tenendo premuta l'icona di Control, le altre si mettono
 * sulla Home a scelta. L'icona porta solo il nome dell'app: il comando parte dentro Control, dopo lo sblocco.
 */
final class AppShortcuts {
    private static final String PREFIX = "pc-app:";
    private static final int MOST = 2, CANVAS_DP = 108, PLATE_DP = 70;
    private static volatile String published = "";

    /** Le app del PC viste da qui: quali si usano di più e che aspetto hanno. */
    interface Source {
        List<String> favourites(int most);
        AppRow.Look look(String id, String label);
        /** Revisione della raccolta: quando cambia possono essere arrivate le icone vere. */
        String revision();
    }

    private AppShortcuts() { }

    /** Le più usate dietro la pressione lunga sull'icona; si riscrivono solo quando cambiano nomi, ordine o icone. */
    static void publish(NexusUi ui, Source host, Map<String, String> names) {
        List<String> ids = host.favourites(MOST);
        String next = host.revision() + ids;
        if (host.revision().isEmpty() || ids.isEmpty() || next.equals(published)) return;
        ShortcutManager manager = ui.context().getSystemService(ShortcutManager.class);
        if (manager == null) return;
        published = next;
        List<ShortcutInfo> infos = new ArrayList<>();
        for (String id : ids) {
            AppRow.Look look = host.look(id, names.getOrDefault(id, id));
            infos.add(info(ui, id, look.label, look.glyph, look.icon, infos.size()));
        }
        // Scrittura su disco: fuori dal filo dell'interfaccia.
        new Thread(() -> {
            try { manager.setDynamicShortcuts(infos); } catch (RuntimeException refused) { published = ""; }
        }, "nexus-shortcuts").start();
    }

    /** {@code refused} se la Home di questo telefono non accetta icone; altrimenti la richiesta la mostra Android. */
    static void pin(NexusUi ui, String id, String label, String glyph, AppPlateDrawable.Icon icon, Runnable refused) {
        ShortcutManager manager = ui.context().getSystemService(ShortcutManager.class);
        ShortcutInfo info = info(ui, id, label, glyph, icon, 0);
        new Thread(() -> {
            boolean asked;
            try { asked = manager != null && manager.isRequestPinShortcutSupported() && manager.requestPinShortcut(info, null); }
            catch (RuntimeException error) { asked = false; }
            if (!asked) refused.run();
        }, "nexus-shortcuts").start();
    }

    private static ShortcutInfo info(NexusUi ui, String id, String label, String glyph, AppPlateDrawable.Icon icon, int rank) {
        Context context = ui.context();
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(ConsoleNotifications.LINK_SECTION_PREFIX + ConsoleNotifications.APP_PATH + id), context, NativeMainActivity.class);
        return new ShortcutInfo.Builder(context, PREFIX + id).setShortLabel(label).setLongLabel("Apri " + label + " sul PC")
            .setIcon(Icon.createWithAdaptiveBitmap(picture(ui, glyph, icon))).setIntent(open).setRank(rank).build();
    }

    /** La stessa lastra delle app in Control, sul fondo scuro dell'icona di Control. */
    private static Bitmap picture(NexusUi ui, String glyph, AppPlateDrawable.Icon icon) {
        int side = ui.dp(CANVAS_DP);
        Bitmap bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.drawColor(Color.rgb(4, 14, 15));
        AppPlateDrawable plate = new AppPlateDrawable(ui, glyph, icon, AppPlateDrawable.CLOSED);
        float scale = ui.dp(PLATE_DP) / (float) plate.getIntrinsicWidth();
        canvas.translate(side / 2f, side / 2f);
        canvas.scale(scale, scale);
        canvas.translate(-plate.getIntrinsicWidth() / 2f, -plate.getIntrinsicHeight() / 2f);
        plate.draw(canvas);
        return bitmap;
    }
}
