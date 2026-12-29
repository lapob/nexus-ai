package local.nexus.console;

import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;

import android.Manifest;
import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

/**
 * L’assistente: la propria AI, a voce, che risponde e fa lavorare il PC. Una cosa a sé dentro Control, sopra la sua pagina, con
 * lo stesso accesso firmato. Il microfono è aperto solo mentre l’assistente è davanti: ascolta, e mentre
 * parla si accorge se lo si interrompe.
 */
abstract class AssistantStage extends Activity implements ConsoleSession.Host, AssistantTalk.Room, AssistantHands.Body {
    /** Domanda che l’assistente lascia a Control. Resta dentro l'app: nessun altro programma può farla comparire. */
    private static String owed = "";
    private static final int ASK_MICROPHONE = 71;
    private static final long FIRST_WORD_MS = 160L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean foreground = true, closed;
    private boolean leaving;
    private final Motion motion = new Motion(() -> foreground && !closed);
    private FrameBudgetMonitor frames;
    private ConsoleSession session;
    private DeviceAuthenticator authenticator;
    private AssistantScene scene;
    private AssistantTalk talk;

    /** Le preferenze di Control su questo dispositivo: stessa chiave, stesso server. */
    abstract String preferences();
    abstract boolean round();
    abstract Class<? extends Activity> control();

    /** La domanda lasciata dall’assistente, una volta sola; vuota se non c'è. */
    static String takeOwed() { String action = owed; owed = ""; return action; }

    /** Control è aperto e tranquillo: si prepara ora ciò che altrimenti rallenterebbe la nascita dell’assistente. */
    static void warm(android.content.Context context) {
        android.content.Context app = context.getApplicationContext();
        Thread early = new Thread(() -> local.nexus.console.ui.CosmosView.prepare(app), "nexus-assistant-warm");
        early.setPriority(Thread.MIN_PRIORITY);
        early.start();
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        motion.configure(this, false);
        frames = new FrameBudgetMonitor(this, (constrained, slow) -> motion.setFrameConstrained(constrained));
        session = new ConsoleSession(this, getSharedPreferences(preferences(), MODE_PRIVATE), this);
        // Mai collegato: prima si passa da Control.
        if (!session.signedIn()) { startActivity(new Intent(this, control())); finish(); return; }
        authenticator = new DeviceAuthenticator(this);
        scene = new AssistantScene(new NexusUi(this, motion), round(), () -> talk.onCore());
        talk = new AssistantTalk(this, scene, session, new AssistantLink(session, this), new AssistantHands(session, this), main, this);
        setContentView(scene);
        if (Build.VERSION.SDK_INT >= 34) followBack(); else if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::close);
        // Prima la nascita, poi il resto: il primo fotogramma non aspetta né la firma né il microfono.
        scene.post(() -> {
            scene.enter();
            if (leaving) return;
            scene.postOnAnimation(talk::open);
            // Aperto per parlare: ascolta subito.
            if (saved == null) main.postDelayed(() -> { if (present() && !leaving) talk.greet(); }, FIRST_WORD_MS);
        });
    }

    @TargetApi(34)
    private void followBack() {
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, new android.window.OnBackAnimationCallback() {
            @Override public void onBackProgressed(android.window.BackEvent event) { scene.retreat(event.getProgress()); }
            @Override public void onBackCancelled() { scene.stay(); }
            @Override public void onBackInvoked() { close(); }
        });
    }

    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { close(); }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (frames != null) frames.start();
        if (talk != null) talk.guard();
        motion.stir();
    }

    @Override protected void onPause() {
        foreground = false;
        if (frames != null) frames.stop();
        // L'orologio passa davanti per un istante e torna: l’assistente finisce la frase.
        if (talk != null && android.os.SystemClock.uptimeMillis() > passingUntil) talk.rest();
        super.onPause();
    }

    @Override protected void onDestroy() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        if (authenticator != null) authenticator.cancelPending();
        if (talk != null) talk.shutdown();
        if (session != null) session.shutdown();
        super.onDestroy();
    }

    @Override public void onUserInteraction() { super.onUserInteraction(); motion.stir(); }

    @SuppressWarnings("deprecation")
    @Override public void close() {
        if (closed) return;
        leaving = true;
        talk.halt();
        scene.leave(() -> { finish(); overridePendingTransition(0, 0); });
    }

    // #region Microfono e sblocco

    @Override public boolean present() { return foreground && !closed && !isFinishing(); }

    @Override public boolean canListen() { return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED; }

    @Override public boolean mayListen() {
        if (canListen()) return true;
        requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, ASK_MICROPHONE);
        return false;
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != ASK_MICROPHONE || results.length == 0) return;
        if (results[0] == PackageManager.PERMISSION_GRANTED) { main.postDelayed(() -> talk.listen(), 250L); return; }
        // Negato per sempre: Android non lo chiede più, si può solo dalle sue impostazioni.
        boolean forever = !shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO);
        scene.ask("Senza microfono non ti sento", true, "mic", "Consenti il microfono", () -> {
            if (forever) startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
            else talk.listen();
        }, null);
    }

    @Override public void confirmThen(Runnable action, Runnable refused) { authenticator.authenticateThen(action, refused); }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (authenticator != null) authenticator.handleResult(request, result);
    }

    // #endregion
    // #region Lavoro

    /** La domanda è di Control: l’assistente si ritira e Control la mostra. */
    @Override public void handOver(String action) {
        owed = action;
        if (getCallingActivity() == null) startActivity(new Intent(this, control()));
        close();
    }

    private long passingUntil;

    @Override public boolean toClock(Intent request) {
        passingUntil = android.os.SystemClock.uptimeMillis() + 1_500L;
        try { startActivity(request); return true; } catch (android.content.ActivityNotFoundException | SecurityException none) { return false; }
    }

    @Override public boolean toMaps(String place) {
        return toClock(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(place))));
    }

    @Override public boolean torch(boolean on) {
        android.hardware.camera2.CameraManager camera = getSystemService(android.hardware.camera2.CameraManager.class);
        try {
            for (String id : camera == null ? new String[0] : camera.getCameraIdList()) {
                if (!Boolean.TRUE.equals(camera.getCameraCharacteristics(id).get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE))) continue;
                camera.setTorchMode(id, on);
                return true;
            }
        } catch (android.hardware.camera2.CameraAccessException | RuntimeException busy) { /* la sta usando un'altra app */ }
        return false;
    }

    @Override public void approve(String title, Runnable yes) { talk.approve(title, yes); }
    @Override public void onStep(int index) { talk.onStep(index); }
    @Override public void onDone(String result, String trouble) { talk.onDone(result, trouble); }
    @Override public void onWaking() { talk.onWaking(); }

    // #endregion
    // #region Collegamento

    @Override public boolean isForeground() { return foreground; }
    @Override public boolean isClosed() { return closed; }
    @Override public void runOnUi(Runnable action) { if (!closed) runOnUiThread(() -> { if (!closed) action.run(); }); }
    @Override public void onConnectionLost() { }
    @Override public void onSignedIn() { talk.open(); }
    @Override public void onUserDisconnected() { finish(); }

    // #endregion
}