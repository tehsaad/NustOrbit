package io.github.tehsaad.orbit;

import android.os.Build;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Fingerprint / face / screen-lock check for the "hide my CGPA" lock
 * (src/lib/gpa-lock.ts). It only answers "was it the phone's owner?": nothing
 * is stored or sent, and Orbit never sees the fingerprint.
 */
@CapacitorPlugin(name = "OrbitBiometric")
public class OrbitBiometricPlugin extends Plugin {

    private int authenticators() {
        // Screen-lock PIN/pattern as a fallback needs API 30+ when combined with biometrics.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        }
        return BiometricManager.Authenticators.BIOMETRIC_WEAK;
    }

    @PluginMethod
    public void available(PluginCall call) {
        int status = BiometricManager.from(getContext()).canAuthenticate(authenticators());
        JSObject ret = new JSObject();
        ret.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(ret);
    }

    @PluginMethod
    public void verify(PluginCall call) {
        String title = call.getString("title", "Confirm it's you");
        String subtitle = call.getString("subtitle", "");
        FragmentActivity activity = getActivity();
        if (activity == null) {
            call.reject("No activity");
            return;
        }
        activity.runOnUiThread(() -> {
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setAllowedAuthenticators(authenticators());
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) info.setNegativeButtonText("Cancel");
            BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    JSObject ret = new JSObject();
                    ret.put("verified", true);
                    call.resolve(ret);
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errString) {
                    JSObject ret = new JSObject();
                    ret.put("verified", false);
                    ret.put("error", errString.toString());
                    call.resolve(ret);
                }
                // onAuthenticationFailed (one wrong finger) keeps the prompt open, so nothing to do.
            });
            prompt.authenticate(info.build());
        });
    }
}
