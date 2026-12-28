package local.nexus.console;

import local.nexus.console.ui.Notice;

import static android.app.Activity.RESULT_OK;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;

/**
 * Ogni comando sensibile (Riavvia, Spegni, Arresta server, Riaccendi server)
 * parte soltanto dopo biometria o credenziale del dispositivo. Senza blocco
 * schermo sicuro l'azione fallisce chiusa: non esiste un ramo che la esegua.
 */
final class DeviceAuthenticator {
    static final int REQUEST_DEVICE_CREDENTIAL = 91;
    private final Activity activity;
    private Runnable pendingAuthenticatedAction;

    DeviceAuthenticator(Activity activity) {
        this.activity = activity;
    }

    /** Basta che il dispositivo sia sbloccato adesso, da chi sa farlo: se è bloccato o non ha un blocco si passa dalla conferma. */
    void unlockedThen(Runnable action, Runnable onCancelled) {
        KeyguardManager keyguard = activity.getSystemService(KeyguardManager.class);
        if (keyguard != null && keyguard.isDeviceSecure() && !keyguard.isDeviceLocked()) action.run(); else authenticateThen(action, onCancelled);
    }

    void authenticateThen(Runnable action) { authenticateThen(action, null); }

    /** Come sopra; onCancelled (facoltativo) quando la conferma non arriva, così l'interfaccia torna a riposo. */
    void authenticateThen(Runnable action, Runnable onCancelled) { authenticateThen("Conferma l’operazione", action, onCancelled); }

    /** Senza una domanda prima, è la finestra dello sblocco a dire che cosa si sta per fare. */
    @SuppressWarnings("deprecation")
    void authenticateThen(String title, Runnable action, Runnable onCancelled) {
        Runnable cancelled = onCancelled == null ? () -> { } : onCancelled;
        // Sugli orologi la finestra biometrica di sistema non offre il PIN: si usa la schermata di sblocco, ugualmente obbligatoria.
        if (android.os.Build.VERSION.SDK_INT < 28 || activity.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_WATCH)) {
            KeyguardManager keyguard = activity.getSystemService(KeyguardManager.class);
            if (keyguard == null || !keyguard.isDeviceSecure()) {
                Notice.show(activity, "Imposta un blocco schermo sicuro per autorizzare l’operazione.");
                cancelled.run();
                return;
            }
            Intent confirm = keyguard.createConfirmDeviceCredentialIntent(title, "NexusNXS Control");
            if (confirm == null) { cancelled.run(); return; }
            pendingCancelled = cancelled;
            pendingAuthenticatedAction = action;
            activity.startActivityForResult(confirm, REQUEST_DEVICE_CREDENTIAL);
            return;
        }
        CancellationSignal cancellation = new CancellationSignal();
        BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
            .setTitle(title)
            .setSubtitle("NexusNXS Control");
        if (android.os.Build.VERSION.SDK_INT >= 29) builder.setDeviceCredentialAllowed(true);
        else builder.setNegativeButton("Annulla", activity.getMainExecutor(), (dialog, which) -> cancelled.run());
        BiometricPrompt prompt = builder.build();
        prompt.authenticate(cancellation, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { action.run(); }
            @Override public void onAuthenticationError(int code, CharSequence message) {
                cancelled.run();
                // Annullare resta silenzioso; ogni altro rifiuto dice perché: prima il tocco non faceva nulla.
                if (code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED) return;
                Notice.show(activity, explain(code, message));
            }
        });
    }

    private Runnable pendingCancelled;

    /** Messaggio in italiano per un rifiuto della conferma: l'azione resta ferma. */
    static String explain(int code, CharSequence message) {
        if (code == 14 /* BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL */ || code == BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT
                || code == BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS || code == BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE)
            return "Imposta un blocco schermo (PIN, segno o impronta) per autorizzare l’operazione. Nulla è stato eseguito.";
        if (code == BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT || code == BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT)
            return "Troppi tentativi: sblocca il dispositivo e riprova. Nulla è stato eseguito.";
        if (code == BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT) return "Conferma scaduta: riprova. Nulla è stato eseguito.";
        return "Conferma non riuscita, nulla è stato eseguito" + (message == null || message.length() == 0 ? "." : ": " + message + ".");
    }

    /** Ritorno dalla credenziale (Android 8 e orologi): true se il risultato era nostro. */
    boolean handleResult(int requestCode, int resultCode) {
        if (requestCode == REQUEST_DEVICE_CREDENTIAL) {
            Runnable action = pendingAuthenticatedAction;
            Runnable cancelled = pendingCancelled;
            pendingAuthenticatedAction = null;
            pendingCancelled = null;
            if (resultCode == RESULT_OK && action != null) action.run();
            else if (cancelled != null) cancelled.run();
            return true;
        }
        return false;
    }

    void cancelPending() { pendingAuthenticatedAction = null; pendingCancelled = null; }
}
