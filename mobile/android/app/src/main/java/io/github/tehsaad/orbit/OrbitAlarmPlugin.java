package io.github.tehsaad.orbit;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.AlarmClock;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;

/**
 * Creates alarms in the phone's own Clock app (Samsung Clock included) through
 * Android's standard AlarmClock.ACTION_SET_ALARM intent. Orbit never holds the
 * alarm itself, so it rings even if the app is closed or uninstalled.
 */
@CapacitorPlugin(name = "OrbitAlarm")
public class OrbitAlarmPlugin extends Plugin {

    @PluginMethod
    public void setAlarm(PluginCall call) {
        Integer hour = call.getInt("hour");
        Integer minute = call.getInt("minute");
        if (hour == null || minute == null || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
            call.reject("hour (0-23) and minute (0-59) are required");
            return;
        }
        String message = call.getString("message", "Orbit");
        if (message.length() > 120) message = message.substring(0, 120);

        Intent intent = new Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, hour)
            .putExtra(AlarmClock.EXTRA_MINUTES, minute)
            .putExtra(AlarmClock.EXTRA_MESSAGE, message)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, call.getBoolean("skipUi", true))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        JSArray days = call.getArray("days");
        if (days != null && days.length() > 0) {
            ArrayList<Integer> list = new ArrayList<>();
            try {
                for (int i = 0; i < days.length(); i++) {
                    int d = days.getInt(i);
                    if (d >= 1 && d <= 7) list.add(d); // Calendar.SUNDAY (1) … Calendar.SATURDAY (7)
                }
            } catch (Exception e) {
                call.reject("days must be numbers 1-7 (Sunday-Saturday)");
                return;
            }
            if (!list.isEmpty()) intent.putExtra(AlarmClock.EXTRA_DAYS, list);
        }

        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No clock app on this phone accepts alarms");
        }
    }
}
