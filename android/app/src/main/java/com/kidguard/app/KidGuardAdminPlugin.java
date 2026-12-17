package com.kidguard.app;

import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge for the optional force-lock Device Admin (R2 §6).
 *
 * The parent activates it from Android's own dialog. KidGuard never locks the
 * screen on its own decision: lockNow() is only reachable from an explicit tap.
 */
@CapacitorPlugin(name = "KidGuardAdmin")
public class KidGuardAdminPlugin extends Plugin {

    private ComponentName admin() {
        return new ComponentName(getContext(), KidGuardDeviceAdmin.class);
    }

    private DevicePolicyManager dpm() {
        return (DevicePolicyManager) getContext().getSystemService(Context.DEVICE_POLICY_SERVICE);
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        DevicePolicyManager dpm = dpm();
        boolean active = false;
        try {
            active = dpm != null && dpm.isAdminActive(admin());
        } catch (Throwable ignored) { }
        r.put("active", active);
        call.resolve(r);
    }

    @PluginMethod
    public void request(PluginCall call) {
        Intent intent = new Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN);
        intent.putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin());
        intent.putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                "يُستخدم فقط لقفل الشاشة عند طلب الوالد. لا يمسح البيانات ولا يغيّر كلمة المرور.");
        // Launch from the Activity when one is attached, so Android does not
        // require NEW_TASK and the system DeviceAdminAdd dialog stays in this
        // task. Falling back to the plugin context would otherwise throw
        // AndroidRuntimeException on devices without an active activity.
        try {
            android.app.Activity activity = getActivity();
            if (activity != null) {
                activity.startActivity(intent, null);
            } else {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
        } catch (Exception e) {
            call.reject("cannot open device admin dialog");
            return;
        }
        call.resolve();
    }

    /** Explicit, parent-initiated screen lock. */
    @PluginMethod
    public void lockNow(PluginCall call) {
        DevicePolicyManager dpm = dpm();
        JSObject r = new JSObject();
        try {
            if (dpm == null || !dpm.isAdminActive(admin())) {
                r.put("locked", false);
                r.put("reason", "NOT_ADMIN");
                call.resolve(r);
                return;
            }
            dpm.lockNow();
            r.put("locked", true);
        } catch (Throwable e) {
            r.put("locked", false);
            r.put("reason", "FAILED");
        }
        call.resolve(r);
    }
}
