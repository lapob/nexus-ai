package local.nexus.console;

import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PageScrollView;
import local.nexus.motion.NexusMotion;
import local.nexus.motion.NexusSystemBars;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.WindowInsets;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;

import java.util.function.Predicate;

/**
 * Struttura fissa della finestra, senza header, navbar o footer persistenti:
 * un unico scroller edge-to-edge con il contenuto della schermata corrente,
 * la navigazione della dashboard sovrapposta in alto, il dock Riavvia/Spegni
 * in basso, il velo che protegge la status bar.
 *
 * Ogni schermata sostituisce il contenuto con {@link #swapContent}, che
 * applica la stessa transizione direzionale e l'entrata a onda.
 */
final class ConsoleShell {
    interface Host {
        boolean isClosed();
        /** La dashboard è la superficie visibile: navigazione e dock restano. */
        boolean dashboardShowing();
        /** Il segno è uscito dall'intestazione o è rientrato: Indietro lo fa rientrare. */
        void onMarkLifted(boolean out);
    }

    final LinearLayout root;
    final LinearLayout content;
    final LinearLayout navigation;
    final PageScrollView scroll;
    final LinearLayout powerDock;
    final ControlBackdropView backdrop;
    private final local.nexus.console.ui.ReactiveSkyDrawable sky;

    private float telemetryLoad;

    /**
     * Carico del server in [0, 1]: il fondale si accende e si allarga di conseguenza. La GPU arriva a picchi
     * (spesso 0 tra un campione e l'altro), quindi il valore scende a metà a ogni lettura invece di crollare.
     */
    void setServerLoad(float load) {
        telemetryLoad = Math.max(load, telemetryLoad * .5f);
        applySkyLoad();
    }

    private void applySkyLoad() {
        float load = telemetryLoad;
        sky.setLoad(load);
    }
    private final View statusFrostOverlay;
    private final local.nexus.console.ui.ToTopView toTop;
    private final View topVeil;
    private final LiftedMark mark;
    private final Activity activity;
    private final NexusUi ui;
    private final Motion motion;
    private final Host host;
    private int frostedStatusStep = -1;
    private int contentSwapGeneration;
    private boolean reverseContentTransition;
    private boolean enterNextContent;
    private boolean pageDragCandidate, pageDragActive, fingerDown;
    private float dragTouchX, dragTouchY, fingerX, fingerY;
    /** Dito partito dalla fascia laterale: è il gesto Indietro del telefono, non uno scorrimento. */
    private boolean fromEdge;
    private long keyboardGoneAt;
    private static final long KEYBOARD_FALL_MS = 230L;
    private long lastTouchAt;

    ConsoleShell(Activity activity, NexusUi ui, LinearLayout powerDock, Host host) {
        this.activity = activity;
        this.ui = ui;
        this.motion = ui.motion();
        this.powerDock = powerDock;
        this.host = host;
        scroll = new PageScrollView(activity);
        // Con tastiera o tasti fisici Android stende un velo grigio su tutto lo scroller: il fuoco si vede già sul singolo controllo.
        scroll.setDefaultFocusHighlightEnabled(false);
        scroll.setFillViewport(true);
        // Ai due estremi la pagina si tende sotto il dito e torna: un gesto senza risposta sembrava un blocco.
        scroll.setOverScrollMode(Build.VERSION.SDK_INT >= 31 ? View.OVER_SCROLL_ALWAYS : View.OVER_SCROLL_NEVER);
        scroll.setVerticalScrollBarEnabled(false);
        // Lo spazio sicuro appartiene allo scroller, non alla finestra: con
        // clipToPadding disattivato il contenuto in movimento continua dietro
        // status e navigation bar, restando leggibile attraverso il velo Nexus.
        scroll.setClipToPadding(false);
        root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(0, 0, 0, 0);
        sky = new local.nexus.console.ui.ReactiveSkyDrawable(NexusUi.BG, motion);
        root.setBackground(sky);
        content = new LinearLayout(activity);
        content.setOrientation(LinearLayout.VERTICAL);
        // Una pagina è alta molte schermate: a mezza luce si attenua ogni pezzo, senza comporla prima tutta in memoria.
        content.forceHasOverlappingRendering(false);
        content.setPadding(dp(18), dp(6), dp(18), dp(18));
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        FrameLayout viewport = new FrameLayout(activity);
        navigation = new LinearLayout(activity);
        navigation.setOrientation(LinearLayout.VERTICAL);
        navigation.setVisibility(View.GONE);
        // La barra non ha un fondo suo: sfocatura e dissolvenza sotto di lei sono di ControlBackdropView,
        // uguali su ogni bordo. Il padding dello scroller segue la misura reale del titolo.
        viewport.addView(scroll, new FrameLayout.LayoutParams(-1, -1));
        backdrop = new ControlBackdropView(activity, scroll, sky, motion);
        sky.onShift(() -> { backdrop.invalidate(); if (backShowing()) scroll.invalidate(); });
        viewport.addView(backdrop, new FrameLayout.LayoutParams(-1, -1));
        viewport.addView(navigation, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        navigation.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (bottom - top != oldBottom - oldTop) root.requestApplyInsets();
        });
        // Android 15 puo ignorare il colore della status bar nelle finestre
        // edge-to-edge. Un velo interno, non interattivo, mantiene quindi lo
        // stesso contrasto su ogni versione senza acquisire tocchi o focus.
        statusFrostOverlay = new View(activity);
        statusFrostOverlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        statusFrostOverlay.setClickable(false);
        statusFrostOverlay.setFocusable(false);
        viewport.addView(statusFrostOverlay, new FrameLayout.LayoutParams(-1, 0, Gravity.TOP));
        // Il vetro superiore cresce solo mentre del contenuto gli scorre
        // dietro. Ventiquattro livelli evitano invalidazioni ridondanti e
        // mantengono l'effetto continuo anche su GPU meno recenti.
        scroll.setOnScrollChangeListener((view, scrollX, scrollY, oldScrollX, oldScrollY) -> {
            backdrop.postInvalidateOnAnimation();
            barsTarget = Math.min(1f, Math.max(0f, scrollY) / (float) dp(56));
            if (barsEase == null) showBars(barsTarget);
            followTop();
        });
        updateStatusFrost(0f);
        // Scorrere chiude la tastiera, come nelle app di messaggi: prima restava aperta e copriva metà pagina.
        // Lo ScrollView riceve il tocco solo dopo aver preso il trascinamento, quindi i tocchi sul campo non la chiudono.
        // Solo un vero scorrimento verticale: bastava il dito appoggiato al bordo per il gesto Indietro e la tastiera spariva
        // prima ancora che il gesto partisse.
        scroll.setOnTouchListener((view, event) -> {
            // Anche un tocco nel vuoto la chiude: qui arrivano solo i tocchi che nessun controllo ha preso.
            if (imeVisible && !fromEdge) {
                float across = Math.abs(event.getRawX() - fingerX), along = Math.abs(event.getRawY() - fingerY);
                int slop = ViewConfiguration.get(activity).getScaledTouchSlop(), action = event.getActionMasked();
                if (action == MotionEvent.ACTION_MOVE && along > slop && along > across * 1.5f
                    || action == MotionEvent.ACTION_UP && along <= slop && across <= slop) dismissKeyboard();
            }
            return false;
        });
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            int horizontal = activity.getResources().getDisplayMetrics().widthPixels < dp(360) ? dp(12) : dp(18);
            @SuppressWarnings("deprecation") int topInset = insets.getSystemWindowInsetTop();
            @SuppressWarnings("deprecation") int bottomInset = insets.getSystemWindowInsetBottom();
            // Con la tastiera aperta il dock di alimentazione si ritira: non deve salire sopra i tasti né coprire il campo.
            boolean ime = Build.VERSION.SDK_INT >= 30 ? insets.isVisible(WindowInsets.Type.ime()) : bottomInset > dp(160);
            // Subito, nello stesso fotogramma: rimandato di uno, il dock saliva sopra la tastiera e lampeggiava.
            if (ime != imeVisible) { imeVisible = ime; if (!ime) keyboardGoneAt = android.os.SystemClock.uptimeMillis(); applyDock(); followTop(); }
            @SuppressWarnings("deprecation") int barInset = Build.VERSION.SDK_INT >= 30 ? insets.getInsets(WindowInsets.Type.navigationBars()).bottom : ime ? 0 : bottomInset;
            // Orizzontale o telefono piccolo: tra barra e tastiera non resterebbe posto per il campo in cui si scrive.
            stepAside(ime && root.getHeight() - bottomInset - navigation.getHeight() < dp(WRITING_ROOM_DP));
            boolean navigationVisible = navigation.getVisibility() == View.VISIBLE && !navigationAside;
            boolean dockVisible = dockShown, floor = dockVisible && !landscape();
            // Senza il dock sotto, l'ultima riga lascia comunque il posto a «Torna in cima».
            content.setPadding(horizontal, dp(6), horizontal, dp(navigationVisible && !floor ? 18 + TOP_DISC : 18));
            navigation.setPadding(horizontal, topInset + dp(8), horizontal, dp(16));
            int navigationHeight = navigationVisible ? heightOf(navigation) : topInset;
            scroll.setPadding(0, navigationHeight, 0, dp(10) + bottomInset + (floor ? heightOf(powerDock) : 0));
            placeTop(floor ? heightOf(powerDock) - dp(32) : bottomInset);
            // Sfocatura in alto. In basso la dissolvenza è il dock stesso: la banda sfocata a un quarto di
            // risoluzione mostrava sopra i pulsanti chiari una fascia più luminosa con bordo netto.
            navigationBand = navigationVisible ? navigationHeight : 0;
            foldHeader(barsShown);
            backdrop.setVeils(navigationVisible ? horizontal : 0, navigationVisible && landscape() ? dp(36) + bottomInset : 0);
            // Il dock conosce solo la barra di sistema: l'altezza della tastiera non lo sposta mai.
            arrangeDock(horizontal, topInset, barInset);
            FrameLayout.LayoutParams frostParams = (FrameLayout.LayoutParams) statusFrostOverlay.getLayoutParams();
            frostParams.height = topInset + dp(14);
            statusFrostOverlay.setLayoutParams(frostParams);
            return insets;
        });
        root.addView(viewport, new LinearLayout.LayoutParams(-1, 0, 1));
        powerDock.setVisibility(View.GONE);
        viewport.addView(powerDock, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        toTop = new local.nexus.console.ui.ToTopView(ui, dp(TOP_DISC), () -> scroll, () -> {
            root.performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK);
            scroll.rise(motion);
        });
        View veil = new View(activity);
        veil.setBackground(new android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0x00020607, 0xE6020607, 0xFF020607, 0xFF020607 }));
        veil.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        viewport.addView(veil, viewport.indexOfChild(powerDock), new FrameLayout.LayoutParams(-1, 0, Gravity.BOTTOM));
        topVeil = veil;
        toTop.veil(veil);
        viewport.addView(toTop, new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
        viewport.addView(mark = new LiftedMark(ui, new LiftedMark.Home() {
            @Override public View emblem() { return navigation.findViewWithTag("emblem"); }
            @Override public void onLifted(boolean out) {
                // Sotto il segno la pagina non si tocca e non si legge.
                for (View below : new View[] { scroll, navigation, ConsoleShell.this.powerDock }) below.setImportantForAccessibility(out ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                ConsoleShell.this.host.onMarkLifted(out);
            }
            @Override public void explain() { if (neighbours != null) neighbours.explain(); }
        }), new FrameLayout.LayoutParams(-1, -1));
        arrangeDock(dp(18), 0, 0);
        powerDock.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (bottom - top != oldBottom - oldTop) root.requestApplyInsets();
        });
        for (int i = 0; i < powerDock.getChildCount(); i++) powerDock.getChildAt(i).setEnabled(false);
    }

    /** Altezza della barra già per il fotogramma che sta per uscire: con quella vecchia la pagina nasceva più in alto e poi scendeva. */
    private int heightOf(View bar) {
        if (bar.getHeight() > 0 && !bar.isLayoutRequested()) return bar.getHeight();
        // I primi margini arrivano prima della prima misura: allora vale la larghezza della finestra.
        int width = root.getWidth() > 0 ? root.getWidth() : activity.getResources().getDisplayMetrics().widthPixels;
        bar.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        return bar.getMeasuredHeight();
    }

    // #region Torna in cima

    private static final int TOP_DISC = 44, TOP_AFTER_DP = 48;

    /** Il disco sta a dieci punti da ciò che ha sotto: i comandi del PC o il bordo dello schermo. */
    private void placeTop(int below) {
        FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) toTop.getLayoutParams();
        int margin = below + dp(10) - (toTop.size() - dp(TOP_DISC)) / 2;
        if (params.bottomMargin == margin) return;
        params.bottomMargin = margin;
        toTop.setLayoutParams(params);
        ViewGroup.LayoutParams dark = topVeil.getLayoutParams();
        dark.height = below + dp(TOP_DISC + 44);
        topVeil.setLayoutParams(dark);
    }

    /** Compare appena si scende, se la pagina su questo schermo è lunga davvero; mentre si scrive o si cerca lascia tutto lo spazio. */
    private void followTop() { toTop.follow(scroll.isLong() && scroll.getScrollY() > dp(TOP_AFTER_DP) && !imeVisible && !searching && host.dashboardShowing(), scroll.passed()); }

    // #endregion

    private int navigationBand;

    /** Scorrendo, il nome del PC si ritira e restano le schede: la pagina guadagna una riga. Chi esplora con la voce trova sempre tutto. */
    private void foldHeader(float progress) {
        View header = navigation.getChildAt(0);
        android.view.accessibility.AccessibilityManager reader = activity.getSystemService(android.view.accessibility.AccessibilityManager.class);
        boolean folds = header != null && navigationBand > 0 && !landscape() && !(reader != null && reader.isTouchExplorationEnabled());
        int up = folds ? Math.round(header.getHeight() * progress) : 0;
        if (header != null) {
            float shown = folds ? Math.max(0f, 1f - 1.5f * progress) : 1f;
            header.setAlpha(shown);
            header.setVisibility(shown > 0f ? View.VISIBLE : View.INVISIBLE);
        }
        if (!navigationAside) navigation.setTranslationY(-up);
        // Sotto le schede la pagina finisce di dissolversi: negli spazi tra una e l'altra non restano mezze righe.
        backdrop.setBands(navigationBand - (navigationBand > 0 ? up - (folds ? Math.round(dp(16) * progress) : 0) : 0), 0);
    }

    private float barsShown, barsTarget;
    private android.animation.ValueAnimator barsEase;

    /** Vetro dinamico: più contenuto scorre sotto la barra, più la sfocatura si fa profonda. */
    private void showBars(float progress) {
        barsShown = progress;
        backdrop.setDepth(progress);
        foldHeader(progress);
        int step = Math.round(progress * 24f);
        if (step == frostedStatusStep) return;
        frostedStatusStep = step;
        updateStatusFrost(step / 24f);
    }

    /** Cambiando sezione la pagina salta alla sua altezza: le barre ci arrivano insieme al passaggio, non in un fotogramma. */
    void easeBars() {
        if (barsEase != null) barsEase.cancel();
        if (!motion.enabled()) return;
        float from = barsShown;
        android.animation.ValueAnimator ease = android.animation.ValueAnimator.ofFloat(0f, 1f);
        barsEase = ease;
        ease.setDuration(motion.duration(NexusMotion.BACK_COMMIT));
        ease.setInterpolator(motion.standard());
        ease.addUpdateListener(animation -> {
            if (barsEase != ease) return;
            showBars(from + (barsTarget - from) * (float) animation.getAnimatedValue());
            backdrop.invalidate();
        });
        ease.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) {
                if (barsEase != ease) return;
                barsEase = null;
                showBars(barsTarget);
                backdrop.invalidate();
            }
        });
        ease.start();
    }

    int dp(int value) { return ui.dp(value); }

    int contentGeneration() { return contentSwapGeneration; }

    private GateStage gateStage;

    /** Scena d'ingresso condivisa da collegamento, varco offline e «Scollegato». */
    GateStage stage() {
        if (gateStage == null) gateStage = new GateStage(this, ui);
        return gateStage;
    }

    /** La prossima superficie entra con una sola dissolvenza (e, sulla dashboard, l'onda delle schede). */
    void enterNext() { enterNextContent = true; }

    /** La prossima transizione va all'indietro (ritorno da una conferma). */
    void reverseNext() { reverseContentTransition = true; }

    /** Budget grafico cambiato: le viste disegnate rileggono il profilo al prossimo frame. */
    void invalidateMotion() {
        content.invalidate();
        backdrop.invalidate();
    }

    private void updateStatusFrost(float progress) {
        float clamped = Math.max(0f, Math.min(1f, progress));
        float eased = 1f - ((1f - clamped) * (1f - clamped));
        NexusSystemBars.updateFrostedStatus(activity.getWindow(), eased);
        int topAlpha = Math.round(82f + (173f * eased));
        int edgeAlpha = Math.round(34f + (201f * eased));
        int top = Color.argb(topAlpha, 2, 6, 7);
        statusFrostOverlay.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{top, top, top, Color.argb(edgeAlpha, 2, 6, 7), Color.TRANSPARENT}));
    }

    // #region Barre: navigazione della dashboard e dock di alimentazione

    void showNavigation() {
        navigation.setVisibility(View.VISIBLE);
        navigation.getRootView().requestApplyInsets();
    }

    void hideNavigation() {
        if (navigation.getVisibility() == View.GONE) return;
        // La barra si dissolve salendo, invece di sparire: la ricostruisce comunque ogni ingresso nella dashboard.
        if (motion.enabled() && navigation.isLaidOut()) for (View child : children(navigation)) leave(child, 1f, -dp(10), 0, Integer.MAX_VALUE, NexusMotion.EXIT);
        navigation.setVisibility(View.GONE);
        navigation.getRootView().requestApplyInsets();
    }

    /** Spazio minimo per il campo e un risultato intero sopra la tastiera. */
    private static final int WRITING_ROOM_DP = 170;
    private boolean navigationAside;

    /** La barra esce verso l'alto finché si scrive e rientra quando la tastiera scende. */
    private void stepAside(boolean aside) {
        if (navigationAside == aside) return;
        navigationAside = aside;
        navigation.animate().cancel();
        View header = navigation.getChildAt(0);
        float away = aside ? -navigation.getHeight() : header == null || landscape() ? 0f : -header.getHeight() * barsShown;
        if (!motion.enabled()) { navigation.setTranslationY(away); navigation.setAlpha(aside ? 0f : 1f); return; }
        navigation.animate().setStartDelay(0L).translationY(away).alpha(aside ? 0f : 1f)
            .setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.standard()).start();
    }

    /** Altezza dei comandi e larghezza del dock nell'intestazione, con il telefono in orizzontale. */
    static final int HEADER_DOCK_HEIGHT = 44, HEADER_DOCK_WIDTH = 330;

    private boolean landscape() {
        return activity.getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
    }

    /** In verticale il dock sta in basso; in orizzontale sale accanto al titolo e lascia l'altezza ai contenuti. */
    private void arrangeDock(int horizontal, int topInset, int bottomInset) {
        boolean header = landscape();
        FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) powerDock.getLayoutParams();
        int gravity = header ? Gravity.TOP | Gravity.END : Gravity.BOTTOM;
        int width = header ? dp(HEADER_DOCK_WIDTH) + horizontal : -1;
        if (params.gravity != gravity || params.width != width || powerDock.getTag() == null) {
            powerDock.setTag(header);
            params.gravity = gravity;
            params.width = width;
            powerDock.setLayoutParams(params);
            // Dissolvenza morbida a più tappe (curva ease-out): nessun gradino visibile sopra i pulsanti.
            powerDock.setBackground(header ? null : new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.TRANSPARENT, Color.argb(70, 2, 6, 7), Color.argb(165, 2, 6, 7), Color.argb(232, 2, 6, 7), NexusUi.BG, NexusUi.BG, NexusUi.BG, NexusUi.BG}));
            for (int i = 0; i < powerDock.getChildCount(); i++) {
                android.widget.TextView button = (android.widget.TextView) powerDock.getChildAt(i);
                button.setMinHeight(dp(header ? HEADER_DOCK_HEIGHT : 58));
                button.setMinimumHeight(dp(header ? HEADER_DOCK_HEIGHT : 58));
            }
        }
        if (header) powerDock.setPadding(0, topInset + dp(8), horizontal, 0);
        else powerDock.setPadding(horizontal, dp(32), horizontal, dp(8) + bottomInset);
    }

    /** Il dock compare solo sulla dashboard e i comandi solo con sessione e server raggiungibile. */
    void setDock(boolean visible, boolean enabled) {
        dockRequested = visible;
        dockEnabled = enabled;
        applyDock();
    }

    private boolean dockRequested;
    private boolean dockEnabled;
    private boolean imeVisible, searching;

    /** La ricerca usa tutta l'altezza: il dock esce già al tocco sul campo, prima che la tastiera compaia. */
    void setSearching(boolean value) {
        if (searching == value) return;
        searching = value;
        applyDock();
        followTop();
    }

    /**
     * Chiude solo la tastiera: il campo resta selezionato (toccarlo la riapre) e niente clearFocus, che
     * passerebbe il focus al primo elemento e farebbe saltare la pagina in cima.
     */
    private void dismissKeyboard() {
        android.view.inputmethod.InputMethodManager keyboard = activity.getSystemService(android.view.inputmethod.InputMethodManager.class);
        if (keyboard != null) keyboard.hideSoftInputFromWindow(scroll.getWindowToken(), 0);
    }

    private void applyDock() {
        boolean visible = dockRequested && !imeVisible && !searching;
        if (dockShown != visible) {
            dockShown = visible;
            moveDock(visible);
            powerDock.getRootView().requestApplyInsets();
        }
        for (int i = 0; i < powerDock.getChildCount(); i++) powerDock.getChildAt(i).setEnabled(visible && dockEnabled);
    }

    private boolean dockShown;

    /** Il dock sale entrando e scende uscendo; con la tastiera o senza animazioni compare e basta. */
    private void moveDock(boolean visible) {
        powerDock.animate().cancel();
        float away = landscape() ? -dp(12) : dp(30);
        if (!motion.enabled() || imeVisible) {
            powerDock.setAlpha(1f);
            powerDock.setTranslationY(0f);
            powerDock.setVisibility(visible ? View.VISIBLE : View.GONE);
            return;
        }
        if (visible && powerDock.getVisibility() != View.VISIBLE) {
            powerDock.setAlpha(0f);
            powerDock.setTranslationY(away);
        }
        powerDock.setVisibility(View.VISIBLE);
        // Prima finisce di scendere la tastiera, poi salgono i pulsanti: insieme si vedevano uno sopra l'altra.
        long fall = visible ? Math.max(0L, keyboardGoneAt + KEYBOARD_FALL_MS - android.os.SystemClock.uptimeMillis()) : 0L;
        powerDock.animate().setStartDelay(fall).alpha(visible ? 1f : 0f).translationY(visible ? 0f : away)
            .setDuration(motion.duration(visible ? NexusMotion.SPRING : NexusMotion.EXIT))
            .setInterpolator(visible ? motion.spring() : motion.standard())
            .withEndAction(() -> { if (!dockShown) powerDock.setVisibility(View.GONE); }).start();
    }

    /**
     * Un trascinamento verticale scorre la pagina da qualunque punto parta: titolo, campanella, schede e dock sono
     * sovrapposti allo scroller e da soli tratterrebbero il dito. Vale anche per una pagina che sta tutta nello
     * schermo, dove lo scroller ignora i gesti nati su un pulsante. Tocchi e trascinamenti orizzontali restano ai
     * controlli. Restituisce true se l'evento è stato consumato.
     */
    boolean routePageDrag(MotionEvent event, boolean dashboard, Predicate<MotionEvent> dispatchToWindow) {
        int action = event.getActionMasked();
        boolean ends = action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL;
        if (routeMark(event, dashboard, dispatchToWindow)) {
            fingerDown = !ends;
            lastTouchAt = android.os.SystemClock.uptimeMillis();
            return true;
        }
        // Col segno fuori i tocchi sono suoi: la pagina sotto resta ferma.
        if (mark.out()) { fingerDown = !ends; return false; }
        if (routeSideDrag(event, dashboard, dispatchToWindow)) {
            fingerDown = !ends;
            lastTouchAt = android.os.SystemClock.uptimeMillis();
            return true;
        }
        fingerDown = !ends;
        lastTouchAt = android.os.SystemClock.uptimeMillis();
        if (action == MotionEvent.ACTION_DOWN) {
            fingerX = event.getRawX();
            fingerY = event.getRawY();
            fromEdge = fingerX < dp(32) || fingerX > root.getWidth() - dp(32);
            pageDragActive = false;
            dragTouchX = event.getRawX();
            dragTouchY = event.getRawY();
            pageDragCandidate = dashboard && (touches(powerDock) || touches(navigation)
                || !scroll.canScrollVertically(1) && !scroll.canScrollVertically(-1));
        }
        if (pageDragCandidate && action == MotionEvent.ACTION_MOVE && !pageDragActive && !local.nexus.console.ui.CommandKeyView.aimingNow() && event.getPointerCount() == 1) {
            float dx = Math.abs(event.getRawX() - dragTouchX);
            float dy = Math.abs(event.getRawY() - dragTouchY);
            int slop = ViewConfiguration.get(activity).getScaledTouchSlop();
            if (dy > slop && dy > dx) {
                MotionEvent cancel = MotionEvent.obtain(event);
                cancel.setAction(MotionEvent.ACTION_CANCEL);
                dispatchToWindow.test(cancel);
                cancel.recycle();
                if (imeVisible && !fromEdge) dismissKeyboard();
                pageDragActive = true;
                // Lo scroller riceve il gesto dall'inizio, senza passare dai controlli che gli stanno sotto.
                forwardToScroll(event, MotionEvent.ACTION_DOWN, dragTouchX, dragTouchY);
            } else if (dx > slop && dx > dy) pageDragCandidate = false;
        }
        boolean consumed = pageDragActive;
        if (consumed) forwardToScroll(event, event.getAction(), event.getRawX(), event.getRawY());
        if (ends) pageDragCandidate = pageDragActive = false;
        return consumed;
    }

    // Il segno: due dita lo fanno crescere e tornare, un'app sollevata lo segue fino a lui.

    private boolean pinchReady, pinching, carryTaken;
    private float pinchSpan, pinchFrom;

    /** Solleva un'app verso il segno; {@code inPlace} se il dito la lascia dov'era. Falso se nessun dito la tiene (lettore di schermo). */
    boolean liftApp(local.nexus.console.ui.AppPlateDrawable plate, Runnable launch, Runnable inPlace) {
        if (!fingerDown || mark.out() || !host.dashboardShowing()) return false;
        carryTaken = false;
        sideCandidate = pageDragCandidate = false;
        if (imeVisible) dismissKeyboard();
        mark.lift(plate, dragTouchX, dragTouchY, statusFrostOverlay.getHeight(), launch, inPlace);
        return true;
    }

    private static float span(MotionEvent event) { return (float) Math.hypot(event.getX(0) - event.getX(1), event.getY(0) - event.getY(1)); }

    private static void withdraw(MotionEvent event, Predicate<MotionEvent> dispatchToWindow) {
        MotionEvent cancel = MotionEvent.obtain(event);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        dispatchToWindow.test(cancel);
        cancel.recycle();
    }

    private boolean routeMark(MotionEvent event, boolean dashboard, Predicate<MotionEvent> dispatchToWindow) {
        int action = event.getActionMasked();
        if (mark.held()) {
            // La pagina aveva il dito: glielo si toglie una volta, poi il gesto è tutto dell'app sollevata.
            if (!carryTaken) { carryTaken = true; withdraw(event, dispatchToWindow); }
            mark.carry(event);
            return true;
        }
        if (action == MotionEvent.ACTION_DOWN) {
            pinching = false;
            pinchSpan = 0f;
            pinchReady = dashboard && !mark.carrying() && neighbours != null && !imeVisible && !searching && !backShowing() && (mark.out() || neighbours.grows());
        }
        if (action == MotionEvent.ACTION_POINTER_DOWN && event.getPointerCount() == 2 && pinchReady && !sideActive && !pageDragActive) pinchSpan = span(event);
        if (!pinching) {
            if (pinchSpan <= 0f || action != MotionEvent.ACTION_MOVE || event.getPointerCount() != 2) return false;
            float change = span(event) - pinchSpan;
            if (Math.abs(change) < 2 * ViewConfiguration.get(activity).getScaledTouchSlop() || change > 0f == mark.out()) return false;
            withdraw(event, dispatchToWindow);
            pinching = true;
            sideCandidate = pageDragCandidate = false;
            pinchSpan = span(event);
            pinchFrom = mark.out() ? 1f : 0f;
            mark.grow(neighbours.snapshot(), statusFrostOverlay.getHeight(), systemBottom());
            return true;
        }
        if (pinchSpan > 0f && action == MotionEvent.ACTION_MOVE && event.getPointerCount() >= 2) {
            mark.follow(Math.max(0f, Math.min(1.06f, pinchFrom + (span(event) - pinchSpan) / (.38f * Math.min(root.getWidth(), root.getHeight())))));
        } else if (pinchSpan > 0f && action != MotionEvent.ACTION_MOVE) {
            pinchSpan = 0f;
            boolean opens = action != MotionEvent.ACTION_CANCEL && mark.share() > (pinchFrom > 0f ? .75f : .28f);
            root.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
            mark.settle(opens);
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    private int systemBottom() {
        WindowInsets insets = root.getRootWindowInsets();
        return insets == null ? 0 : insets.getSystemWindowInsetBottom();
    }

    LiftedMark mark() { return mark; }

    /** Chi porta di lato la sezione aperta e la sua vicina. */
    interface Neighbours {
        void approach(int step);
        void carry(float share);
        void release(boolean go);
        /** Due dita qui possono far crescere il segno. */
        boolean grows();
        org.json.JSONObject snapshot();
        /** La pagina che spiega chi lavora adesso. */
        void explain();
    }

    private Neighbours neighbours;
    private android.view.VelocityTracker pace;
    private boolean sideCandidate, sideActive;
    private float sideFromX, sideFromY, sideOrigin;
    private int sideStep;
    /** Parte della pagina oltre la quale il passaggio si compie da solo, e velocità del dito (dp al secondo) che basta comunque. */
    private static final float SIDE_SHARE = .34f, SIDE_SPEED_DP = 420f;

    void setNeighbours(Neighbours value) { neighbours = value; }

    /**
     * Trascinando di lato si passa alla scheda vicina. Prima viene chi sta sotto il dito: se una barra, un grafico o
     * una finestra lo prende per sé, la pagina resta ferma. I bordi dello schermo restano al gesto Indietro.
     */
    private boolean routeSideDrag(MotionEvent event, boolean dashboard, Predicate<MotionEvent> dispatchToWindow) {
        int action = event.getActionMasked();
        float x = event.getRawX(), y = event.getRawY();
        if (action == MotionEvent.ACTION_DOWN) {
            sideActive = false;
            dragTouchX = sideFromX = x;
            dragTouchY = sideFromY = y;
            sideCandidate = dashboard && neighbours != null && !imeVisible && !searching && !touches(powerDock)
                && x >= dp(32) && x <= root.getWidth() - dp(32);
            if (pace != null) pace.recycle();
            pace = sideCandidate ? android.view.VelocityTracker.obtain() : null;
        }
        if (!sideCandidate) return false;
        MotionEvent fixed = MotionEvent.obtain(event);
        fixed.setLocation(x, y);
        pace.addMovement(fixed);
        fixed.recycle();
        float dx = x - sideFromX, dy = y - sideFromY;
        if (!sideActive) {
            if (action == MotionEvent.ACTION_DOWN) return false;
            int slop = ViewConfiguration.get(activity).getScaledTouchSlop();
            if (action != MotionEvent.ACTION_MOVE || event.getPointerCount() > 1 || !dashboard || Math.abs(dy) > slop && Math.abs(dy) >= Math.abs(dx)
                || event.getEventTime() - event.getDownTime() > 2L * ViewConfiguration.getLongPressTimeout()
                || local.nexus.console.ui.CommandKeyView.aimingNow()) { sideCandidate = false; return false; }
            if (Math.abs(dx) <= slop || Math.abs(dx) < 1.4f * Math.abs(dy)) return false;
            dispatchToWindow.test(event);
            if (scroll.claimed()) { sideCandidate = false; return true; }
            MotionEvent cancel = MotionEvent.obtain(event);
            cancel.setAction(MotionEvent.ACTION_CANCEL);
            dispatchToWindow.test(cancel);
            cancel.recycle();
            sideActive = true;
            pageDragCandidate = false;
            sideStep = 0;
            // La pagina parte da ferma, non dalla distanza servita a riconoscere il gesto.
            sideOrigin = x;
            return true;
        }
        float share = Math.max(-1f, Math.min(1f, (x - sideOrigin) / Math.max(1f, root.getWidth())));
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL || !dashboard) {
            pace.computeCurrentVelocity(1000);
            float speed = pace.getXVelocity(), enough = dp(1) * SIDE_SPEED_DP;
            boolean thrown = Math.abs(speed) > enough;
            boolean go = action == MotionEvent.ACTION_UP && sideStep != 0 && (thrown ? speed * share > 0f : Math.abs(share) > SIDE_SHARE);
            sideCandidate = sideActive = false;
            neighbours.release(go);
            return true;
        }
        int step = share < 0f ? 1 : share > 0f ? -1 : sideStep;
        if (step != sideStep) { sideStep = step; neighbours.approach(step); }
        if (sideStep != 0) neighbours.carry(share);
        return true;
    }

    private boolean touches(View bar) {
        if (bar.getVisibility() != View.VISIBLE) return false;
        int[] location = new int[2];
        bar.getLocationOnScreen(location);
        return dragTouchX >= location[0] && dragTouchX < location[0] + bar.getWidth()
            && dragTouchY >= location[1] && dragTouchY < location[1] + bar.getHeight();
    }

    private void forwardToScroll(MotionEvent event, int action, float rawX, float rawY) {
        int[] location = new int[2];
        scroll.getLocationOnScreen(location);
        MotionEvent forwarded = MotionEvent.obtain(event);
        forwarded.setAction(action);
        forwarded.setLocation(rawX - location[0], rawY - location[1]);
        scroll.onTouchEvent(forwarded);
        forwarded.recycle();
    }

    /** Il dito è sullo schermo. */
    boolean touched() { return fingerDown; }

    /** Dito sullo schermo o pagina ancora in corsa: in questo momento i contenuti non vanno ricostruiti. */
    boolean scrolling() { return fingerDown || backShowing() || android.os.SystemClock.uptimeMillis() - lastTouchAt < SCROLL_SETTLE_MS; }

    private static final long SCROLL_SETTLE_MS = 1_500L;

    // #endregion

    // #region Transizioni

    private local.nexus.console.ui.BackScene backScene;
    private float gateAway;

    /** Prepara il ritorno a una sezione già pronta; false se il telefono non lo regge o non lo prevede. */
    boolean beginBack(View page, View destination, int at) { return stage(page, destination, false, null, at); }

    /** Passa da una sezione all'altra: verso destra la nuova arriva, verso sinistra quella aperta se ne va. */
    boolean slide(View page, View next, boolean forward, View anchor, int at) {
        if (motion.lowBudget() && anchor == null) {
            // Telefono in affanno o in risparmio: le due pagine scorrono affiancate, senza lastra e senza passare dal vuoto.
            if (next == null || !beside(page, next, forward ? 1 : -1, at)) return false;
            commitBack();
            return true;
        }
        if (!stage(page, next, forward, anchor, 0)) return false;
        if (!forward) commitBack();
        return true;
    }

    /** Affianca alla pagina la sua vicina, pronta a seguire il dito anche col budget ridotto (costa come scorrere); {@code next} null in fondo alla fila. */
    boolean beside(View page, View next, int step, int at) {
        return Build.VERSION.SDK_INT >= 29 && sceneReady(page) && backScene.beside(page, next, step, content.getLeft() + page.getLeft(), content.getTop() + page.getTop(), at);
    }

    void carry(float share) { if (Build.VERSION.SDK_INT >= 29 && backShowing()) backScene.carry(share); }

    private boolean sceneReady(View page) {
        if (Build.VERSION.SDK_INT < 29 || !motion.enabled() || page == null || !page.isShown()) return false;
        if (backScene == null) backScene = new local.nexus.console.ui.BackScene(scroll, motion, sky, backdrop::invalidate);
        return true;
    }

    private boolean stage(View page, View destination, boolean opening, View anchor, int at) {
        if (Build.VERSION.SDK_INT < 29 || destination == null || motion.lowBudget() || !sceneReady(page)) return false;
        int left = content.getLeft() + page.getLeft(), top = content.getTop() + page.getTop();
        return opening ? backScene.open(page, destination, left, top, anchor) : backScene.begin(page, destination, left, top, anchor, at);
    }

    boolean backShowing() { return Build.VERSION.SDK_INT >= 29 && backScene != null && backScene.showing(); }

    void backDrag(float progress, boolean fromLeftEdge, float drift) { if (Build.VERSION.SDK_INT >= 29 && backShowing()) backScene.drag(progress, fromLeftEdge, drift); }

    void commitBack() { if (Build.VERSION.SDK_INT >= 29 && backShowing()) backScene.commit(); }

    void dropBack() { if (Build.VERSION.SDK_INT >= 29 && backShowing()) backScene.finish(); }

    /** Nel varco di un comando l'emblema si raccoglie sotto il dito; vola nel pulsante solo a gesto compiuto, o coprirebbe il titolo. */
    private View returningEmblem() { return gateStage == null || origin == null || host.dashboardShowing() ? null : gateStage.flyingEmblem(); }

    private void leanGate(View core, float away) {
        gateAway = away;
        place(core, 0f, away);
        for (View child : children(content)) child.setAlpha(1f - away);
    }

    /** Gesto Indietro predittivo: il contenuto arretra appena verso il bordo di partenza. */
    void backProgress(float progress, boolean fromLeftEdge) {
        if (!motion.enabled() || backShowing()) return;
        View core = returningEmblem();
        if (core != null) { leanGate(core, .3f * progress); return; }
        content.setScaleX(1f - .025f * progress);
        content.setScaleY(1f - .025f * progress);
        content.setTranslationX(dp(16) * progress * (fromLeftEdge ? 1 : -1));
    }

    void backCancelled() {
        if (Build.VERSION.SDK_INT >= 29 && backShowing()) { backScene.cancel(); return; }
        View core = returningEmblem();
        if (core != null && gateAway > 0f) {
            android.animation.ValueAnimator back = android.animation.ValueAnimator.ofFloat(gateAway, 0f);
            back.setDuration(motion.duration(NexusMotion.SPRING));
            back.setInterpolator(motion.spring());
            back.addUpdateListener(animation -> { if (returningEmblem() == core) leanGate(core, Math.max(0f, (float) animation.getAnimatedValue())); });
            back.start();
            return;
        }
        content.animate().scaleX(1f).scaleY(1f).translationX(0f)
            .setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start();
    }

    /** Nessuna trasformazione residua: usato in pausa e prima di ogni nuova superficie. */
    void settleContent() {
        content.animate().cancel();
        content.setAlpha(1f);
        content.setTranslationY(0f);
        content.setTranslationX(0f);
        content.setScaleX(1f);
        content.setScaleY(1f);
    }

    /** Punto toccato (nel riquadro della finestra) da cui è partito il comando a schermo; null se non c'è. */
    private float[] origin;
    private boolean launchNext, landNext, launched, fromHeader;
    private android.animation.ValueAnimator flight;
    private static final long TOUCH_FRESH_MS = 2_000L;

    /** La prossima superficie nasce dal pulsante appena toccato: la pagina arretra e l'emblema gli vola via. */
    void launchFromTouch() {
        origin = null;
        fromHeader = false;
        launchNext = motion.enabled() && android.os.SystemClock.uptimeMillis() - lastTouchAt < TOUCH_FRESH_MS;
        if (!launchNext) return;
        int[] window = new int[2];
        root.getLocationOnScreen(window);
        origin = new float[] { dragTouchX - window[0], dragTouchY - window[1] };
    }

    /** La prossima scena nasce dal segno accanto al nome del PC: è lui che torna al centro, non un'altra schermata. */
    void launchFromEmblem() {
        View mark = navigation.findViewWithTag("emblem");
        launchNext = fromHeader = motion.enabled() && mark != null && mark.isShown() && mark.isLaidOut();
        origin = launchNext ? centre(mark) : null;
    }

    /** Il centro di una vista nella finestra. */
    private float[] centre(View view) {
        int[] at = new int[2], window = new int[2];
        view.getLocationOnScreen(at);
        root.getLocationOnScreen(window);
        return new float[] { at[0] - window[0] + view.getWidth() / 2f, at[1] - window[1] + view.getHeight() / 2f };
    }

    /** Il ritorno alla dashboard riporta l'emblema nel pulsante da cui era partito. */
    void landOnOrigin() { landNext = origin != null && motion.enabled(); }

    /** L'ultima superficie è nata da un comando. */
    boolean launched() { return launched; }

    private static java.util.List<View> children(ViewGroup parent) {
        java.util.List<View> list = new java.util.ArrayList<>();
        for (int index = 0; index < parent.getChildCount(); index++) if (parent.getChildAt(index).getVisibility() == View.VISIBLE) list.add(parent.getChildAt(index));
        return list;
    }

    private ViewGroup stageArea() { return (ViewGroup) scroll.getParent(); }

    /** Una vista che esce resta disegnata sopra la scena, senza toccare il layout, finché non è svanita. */
    private void leave(View child, float scale, float travel, int hiddenAbove, int hiddenBelow, int baseMs) {
        ViewGroup area = stageArea();
        long duration = motion.duration(baseMs);
        area.getOverlay().add(child);
        if (origin != null) { child.setPivotX(origin[0] - child.getLeft()); child.setPivotY(origin[1] - child.getTop()); }
        // Disegnata sopra tutto, coprirebbe barra e dock mentre escono: si ferma ai loro bordi.
        child.setClipBounds(new android.graphics.Rect(0, Math.max(0, hiddenAbove - child.getTop()), child.getWidth(), Math.min(child.getHeight(), hiddenBelow - child.getTop())));
        child.animate().cancel();
        child.animate().setStartDelay(0L).alpha(0f).scaleX(scale).scaleY(scale).translationY(travel)
            .setDuration(duration).setInterpolator(motion.standard()).start();
        area.postDelayed(() -> area.getOverlay().remove(child), duration + 60L);
    }

    /** Quanto l'emblema è lontano dal suo posto: 1 nel pulsante toccato, 0 al centro della scena. */
    private void place(View core, float away, float gathered) { place(core, origin, away, gathered); }

    private void place(View core, float[] point, float away, float gathered) {
        float x = core.getWidth() / 2f, y = core.getHeight() / 2f;
        for (View view = core; view != null && view != root; view = view.getParent() instanceof View ? (View) view.getParent() : null) {
            x += view.getLeft() - view.getScrollX();
            y += view.getTop() - view.getScrollY();
        }
        x += core.getScrollX();
        y += core.getScrollY();
        core.setTranslationX((point[0] - x) * away);
        core.setTranslationY((point[1] - y) * away);
        // Raccolto è grande quanto il segno nell'intestazione.
        float small = 1f - (1f - dp(30) / (.8f * Math.max(1f, Math.min(core.getWidth(), core.getHeight())))) * gathered;
        core.setScaleX(small);
        core.setScaleY(small);
    }

    private void fly(View core, boolean arriving) {
        // Se il gesto l'aveva già avvicinato al pulsante, il volo prosegue da lì.
        float ahead = arriving ? 0f : gateAway;
        gateAway = 0f;
        if (flight != null) flight.cancel();
        flight = android.animation.ValueAnimator.ofFloat(0f, 1f);
        flight.setDuration(motion.duration(FLIGHT_MS));
        flight.setInterpolator(motion.emphasized());
        // Dall'intestazione non c'è un pulsante a cui tornare con Indietro.
        if (fromHeader) flight.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) { if (fromHeader) { origin = null; fromHeader = false; } }
        });
        flight.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            // La posizione si rilegge a ogni fotogramma: la scena può assestarsi mentre l'emblema è in volo.
            if (origin != null) place(core, arriving ? 1f - t : t, arriving ? 1f - t : ahead + (1f - ahead) * t);
            core.setAlpha(arriving ? Math.min(1f, t * 3f) : 1f - t * t * t * t);
        });
        flight.start();
    }

    /**
     * La sezione che si lascia resta un attimo a schermo e si dissolve dal lato opposto a quella che entra: la pagina
     * non passa mai dal vuoto. È una copia dei comandi di disegno, non un'immagine, e non occupa spazio nel layout.
     */
    void dissolve(View page, int direction) {
        if (android.os.Build.VERSION.SDK_INT < 29 || page == null || !motion.enabled() || motion.lowBudget() || !page.isShown() || page.getHeight() == 0) return;
        int offset = scroll.getScrollY(), width = page.getWidth(), height = scroll.getHeight();
        android.graphics.RenderNode copy = new android.graphics.RenderNode("sezione");
        copy.setPosition(0, 0, width, height);
        android.graphics.RecordingCanvas recording = copy.beginRecording();
        recording.translate(0f, content.getTop() + page.getTop() - offset);
        page.draw(recording);
        copy.endRecording();
        android.graphics.drawable.Drawable ghost = new android.graphics.drawable.Drawable() {
            @Override public void draw(android.graphics.Canvas canvas) {
                if (!canvas.isHardwareAccelerated()) return;
                canvas.save();
                canvas.translate(getBounds().left, scroll.getScrollY());
                ((android.graphics.RecordingCanvas) canvas).drawRenderNode(copy);
                canvas.restore();
            }
            @Override public void setAlpha(int alpha) { copy.setAlpha(alpha / 255f); }
            @Override public void setColorFilter(android.graphics.ColorFilter filter) { }
            @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
        };
        int left = content.getLeft() + page.getLeft();
        ghost.setBounds(left, 0, left + width, height);
        scroll.getOverlay().add(ghost);
        android.animation.ValueAnimator fade = android.animation.ValueAnimator.ofFloat(0f, 1f);
        fade.setDuration(motion.duration(NexusMotion.EXIT));
        fade.setInterpolator(motion.standard());
        fade.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            copy.setAlpha(1f - t);
            copy.setTranslationX(-direction * dp(18) * t);
            scroll.invalidate();
        });
        fade.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) {
                scroll.getOverlay().remove(ghost);
                copy.discardDisplayList();
            }
        });
        fade.start();
    }

    private static final int FLIGHT_MS = 380, SETTLE_MS = 460;

    void flyIn(View core) {
        core.setAlpha(0f);
        core.postOnAnimation(() -> { if (core.isAttachedToWindow() && origin != null) fly(core, true); else core.setAlpha(1f); });
    }

    /** Collegati: il segno al centro va a prendere il suo posto accanto al nome del PC, e sotto di lui compare la pagina. */
    private void settleInHeader(View core) {
        ViewGroup area = stageArea();
        if (flight != null) flight.cancel();
        origin = null;
        fromHeader = false;
        core.animate().cancel();
        for (View child : children(content)) leave(child, 1f, 0f, 0, Integer.MAX_VALUE, NexusMotion.PRESS);
        // Tolto dalla scena e ridisegnato sopra: le pagine cambiano sotto, lui no.
        area.getOverlay().add(core);
        navigation.setAlpha(0f);
        navigation.animate().alpha(1f).setStartDelay(motion.duration(NexusMotion.PRESS)).setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.standard()).start();
        core.postOnAnimation(() -> {
            View mark = navigation.findViewWithTag("emblem");
            if (mark == null) { area.getOverlay().remove(core); return; }
            mark.setAlpha(0f);
            flight = android.animation.ValueAnimator.ofFloat(0f, 1f);
            flight.setDuration(motion.duration(SETTLE_MS));
            flight.setInterpolator(motion.emphasized());
            flight.addUpdateListener(animation -> {
                float t = (float) animation.getAnimatedValue(), last = Math.max(0f, (t - .9f) / .1f);
                place(core, centre(mark), t, t);
                core.setAlpha(1f - last);
                mark.setAlpha(last);
            });
            flight.addListener(new android.animation.AnimatorListenerAdapter() {
                @Override public void onAnimationEnd(android.animation.Animator animation) { mark.setAlpha(1f); area.getOverlay().remove(core); }
            });
            flight.start();
        });
    }

    /** La superficie uscente lascia il posto con un solo gesto, verso il pulsante o dal pulsante. */
    private void clearStage(boolean landing) {
        View core = landing && gateStage != null ? gateStage.flyingEmblem() : null;
        ViewGroup area = stageArea();
        if (core != null) core.animate().cancel();
        int covered = landing ? 0 : navigation.getHeight();
        int floor = landing || powerDock.getHeight() == 0 || landscape() ? Integer.MAX_VALUE : powerDock.getTop() + powerDock.getPaddingTop();
        for (View child : children(content)) leave(child, landing ? 1.02f : .94f, 0f, covered, floor, landing ? NexusMotion.PRESS : NexusMotion.EXIT);
        if (core == null) return;
        // Dopo la scena: tolto da lei e ridisegnato sopra, torna da solo nel pulsante.
        area.getOverlay().add(core);
        fly(core, false);
        area.postDelayed(() -> area.getOverlay().remove(core), motion.duration(FLIGHT_MS) + 60L);
    }

    void swapContent(Runnable render) {
        boolean landing = landNext;
        launched = launchNext;
        launchNext = landNext = false;
        View connected = gateStage != null && enterNextContent && host.dashboardShowing() ? gateStage.flyingEmblem() : null;
        int generation = ++contentSwapGeneration;
        boolean reverse = reverseContentTransition;
        boolean enter = enterNextContent;
        if (enter) enterNextContent = false;
        reverseContentTransition = false;
        // The content container must never remain transparent when a refresh
        // supersedes a pending transition.  Network telemetry can legitimately
        // trigger several swaps in quick succession on resume.
        settleContent();
        mark.drop();
        if (motion.enabled() && (launched || landing)) clearStage(landing);
        else if (motion.enabled() && connected != null) settleInHeader(connected);
        content.removeAllViews();
        render.run();
        if (!host.dashboardShowing()) hideNavigation();
        if (!motion.enabled()) return;
        // L'ingresso da un comando lo disegna la scena: emblema in volo e testi a onda.
        if (launched) return;
        // Entrata breve e continua: la distanza resta minima per evitare
        // scatti anche su telefoni a 60 Hz, mentre opacita e scala ricreano
        // la morbidezza dei pannelli originali. Android disattiva tutto in
        // risparmio energetico o quando le animazioni di sistema sono spente.
        // Mentre il segno sale la pagina aspetta: nulla gli passa sotto.
        boolean settling = connected != null && !landing;
        content.setAlpha(settling ? 0f : landing ? .06f : enter ? .2f : NexusMotion.CONTENT_START_ALPHA);
        content.setScaleX(enter ? 1f : NexusMotion.CONTENT_START_SCALE);
        content.setScaleY(enter ? 1f : NexusMotion.CONTENT_START_SCALE);
        // Tornando da un comando la pagina riemerge da dove era arretrata, senza scorrere di lato.
        boolean still = enter || landing;
        content.setTranslationY(still ? 0f : dp(4));
        content.setTranslationX(still ? 0f : reverse ? -dp(NexusMotion.CONTENT_TRAVEL_DP) : dp(NexusMotion.CONTENT_TRAVEL_DP));
        // Annullando un comando la pagina riemerge intera: con l'onda restava vuota per qualche istante.
        if (enter && !landing && host.dashboardShowing()) cascadeChildren(content, generation, settling ? NexusMotion.EXIT : NexusMotion.PRESS / 2);
        content.postOnAnimation(() -> {
            if (host.isClosed() || generation != contentSwapGeneration) {
                settleContent();
                return;
            }
            content.animate()
                .setStartDelay(settling ? motion.duration(NexusMotion.EXIT) : landing ? motion.duration(NexusMotion.PRESS) * 2 / 3 : 0L)
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .translationX(0f)
                .translationY(0f)
                .setDuration(motion.duration(enter ? NexusMotion.MATERIALIZE : NexusMotion.CONTENT_SWAP))
                .setInterpolator(motion.emphasized())
                .withEndAction(this::settleContent)
                .start();
        });
    }

    /**
     * Entrata a cascata all'apertura di una schermata: solo all'ingresso (non ai
     * refresh della telemetria) e mai con animazioni ridotte; un nuovo swap
     * riporta subito tutto allo stato finale.
     */
    private void cascadeChildren(LinearLayout parent, int generation, int leadMs) {
        // Sul cruscotto l'unico figlio visibile e la sezione attiva: l'onda deve
        // attraversare le sue schede, non il contenitore che le raccoglie.
        ViewGroup target = parent;
        int visible = 0;
        View only = null;
        for (int index = 0; index < parent.getChildCount(); index++) {
            View child = parent.getChildAt(index);
            if (child.getVisibility() == View.VISIBLE) { visible++; only = child; }
        }
        if (visible == 1 && only instanceof LinearLayout && ((LinearLayout) only).getChildCount() > 1) target = (LinearLayout) only;
        motion.waveChildren(target, leadMs, () -> generation == contentSwapGeneration);
    }

    // #endregion
}
