package com.kidguard.app;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.util.Log;
import android.view.accessibility.AccessibilityManager;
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
        Context ctx = getContext();
        String pkg = ctx.getPackageName();
        boolean on = false;
        String enabled = null;
        try {
            enabled = Settings.Secure.getString(
                    ctx.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        } catch (Exception e) {
            Log.w("KGDIAG", "secure-settings read failed: " + e);
        }
        // Compare PARSED components, not substrings: the secure setting may
        // store the fully-qualified class name
        // ("com.kidguard.app/com.kidguard.app.AppGateService", as written by
        // adb/settings tooling and by ColorOS) instead of the short flattened
        // form, and a substring check for the short form then reports OFF
        // forever while the service is actually bound and blocking.
        if (enabled != null) {
            for (String flat : enabled.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(flat.trim());
                if (cn != null && pkg.equals(cn.getPackageName())
                        && cn.getClassName() != null
                        && cn.getClassName().endsWith(".AppGateService")) {
                    on = true;
                    break;
                }
            }
        }
        if (!on) {
            // Canonical fallback: ask the accessibility manager directly. Some
            // OEM builds restrict/empty the secure-setting read for apps.
            try {
                AccessibilityManager am = (AccessibilityManager)
                        ctx.getSystemService(Context.ACCESSIBILITY_SERVICE);
                if (am != null) {
                    for (AccessibilityServiceInfo info : am.getEnabledAccessibilityServiceList(
                            AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
                        if (info.getResolveInfo() != null
                                && pkg.equals(info.getResolveInfo().serviceInfo.packageName)
                                && (pkg + ".AppGateService").equals(
                                        info.getResolveInfo().serviceInfo.name)) {
                            on = true;
                            break;
                        }
                    }
                }
            } catch (Exception e) {
                Log.w("KGDIAG", "manager list check failed: " + e);
            }
        }
        Log.d("KGDIAG", "isEnabled=" + on + " listLen=" + (enabled == null ? -1 : enabled.length()));
        JSObject r = new JSObject();
        r.put("enabled", on);
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (Exception e) {
            call.reject("cannot open accessibility settings");
            return;
        }
        call.resolve();
    }
}
