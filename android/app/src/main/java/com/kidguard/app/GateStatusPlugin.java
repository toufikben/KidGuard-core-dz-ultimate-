package com.kidguard.app;

import android.content.ComponentName;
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
        // Compare PARSED components, not substrings: the secure setting may
        // store the fully-qualified class name
        // ("com.kidguard.app/com.kidguard.app.AppGateService", as written by
        // adb/settings tooling) instead of the short flattened form, and a
        // substring check for the short form then reports OFF forever while
        // the service is actually bound and blocking.
        boolean on = false;
        if (enabled != null) {
            for (String flat : enabled.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(flat.trim());
                if (cn != null && expected.equals(cn.flattenToShortString())) {
                    on = true;
                    break;
                }
            }
        }
        JSObject r = new JSObject();
        r.put("enabled", on);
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
