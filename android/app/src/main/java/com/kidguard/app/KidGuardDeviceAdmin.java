package com.kidguard.app;

import android.app.admin.DeviceAdminReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Optional Device Admin, force-lock only (R2 §6).
 *
 * Deliberately minimal: no wipe-data, no password policy, no camera policy.
 * It exists so a parent can lock the screen from the on-device parent panel.
 * Activation is always an explicit, visible system dialog the parent accepts.
 */
public class KidGuardDeviceAdmin extends DeviceAdminReceiver {

    @Override
    public void onEnabled(Context context, Intent intent) {
        KidGuardWatchPlugin.recordEvent(context, "ADMIN_ENABLED", context.getPackageName(),
                "KidGuard", "فُعّل قفل الشاشة عن بُعد", false);
    }

    @Override
    public void onDisabled(Context context, Intent intent) {
        KidGuardWatchPlugin.recordEvent(context, "ADMIN_DISABLED", context.getPackageName(),
                "KidGuard", "أُوقف قفل الشاشة عن بُعد", true);
    }
}
