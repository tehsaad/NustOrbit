package io.github.tehsaad.orbit;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.MessageDigest;

/**
 * Small device facts for the web side. firebaseConfigured() is true only when the
 * APK was built with a google-services.json (the google-services Gradle plugin
 * then generates the google_app_id resource). Registering for push without it
 * would fail, so the web side checks this first.
 */
@CapacitorPlugin(name = "OrbitDevice")
public class OrbitDevicePlugin extends Plugin {

    /**
     * SHA-256 of the certificate this app was signed with (hex). The web side
     * compares it with the published build to know whether an update installs
     * over the top or needs the old app removed first.
     */
    @PluginMethod
    public void appSignature(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            Signature[] sigs;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                sigs = info.signingInfo.hasMultipleSigners() ? info.signingInfo.getApkContentsSigners() : info.signingInfo.getSigningCertificateHistory();
            } else {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                sigs = info.signatures;
            }
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(sigs[sigs.length - 1].toByteArray());
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) hex.append(String.format("%02x", b));
            JSObject ret = new JSObject();
            ret.put("sha256", hex.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not read the app signature");
        }
    }

    @PluginMethod
    public void firebaseConfigured(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("configured", id != 0);
        call.resolve(ret);
    }
}
