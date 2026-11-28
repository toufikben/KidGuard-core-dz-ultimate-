package com.kidguard.app;

import android.content.Intent;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Reports accessibility service state to the parent dashboard. */
@CapacitorPlugin(name = "KidGuardGate")
public class GateStatusPlugin extends Plugin {
    @PluginMethod
    public void isEnabled(PluginCall call) {
        String expected = getContext().getPackageName() + "/.AppGateService";
        String enabled;
        try {
            enabled = Settings.Secure.getString(
                    getContext().getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        } catch (Exception e) {
            enabled = null;
        }
        JSObject r = new JSObject();
        r.put("enabled", enabled != null && enabled.contains(expected));
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
