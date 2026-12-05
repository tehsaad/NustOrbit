package io.github.tehsaad.orbit;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Small device facts for the web side. firebaseConfigured() is true only when the
 * APK was built with a google-services.json (the google-services Gradle plugin
 * then generates the google_app_id resource). Registering for push without it
 * would fail, so the web side checks this first.
 */
@CapacitorPlugin(name = "OrbitDevice")
public class OrbitDevicePlugin extends Plugin {

    @PluginMethod
    public void firebaseConfigured(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("configured", id != 0);
        call.resolve(ret);
    }
}
