package com.kidguard.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

public class BootReceiver extends BroadcastReceiver {
    private static final String TAG = "KidGuardBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        boolean boot = Intent.ACTION_BOOT_COMPLETED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON".equals(action)
                || "com.htc.intent.action.QUICKBOOT_POWERON".equals(action);
        boolean replaced = Intent.ACTION_MY_PACKAGE_REPLACED.equals(action);
        if (!boot && !replaced) return;

        Log.i(TAG, "Received broadcast intent action: " + action);
        if (boot) KidGuardWatchPlugin.noteBoot(context);

        SharedPreferences prot = context.getSharedPreferences("kidguard_protection", Context.MODE_PRIVATE);
        if (prot.getBoolean("stopped_by_user", false)) {
            // The user explicitly stopped protection: never resurrect it on
            // boot. Reopening the app (ACTION_START_PROTECTION) resumes it.
            Log.i(TAG, "Protection stopped by user; not auto-starting.");
            return;
        }

        // No MainActivity launch on boot: auto-opening UI is disruptive and
        // background activity starts are silently dropped on modern Android.
        // The visible foreground-service notification is the boot signal.
        // The service is specialUse (no location type), so no location
        // permission gate applies.
        try {
            Intent serviceIntent = new Intent(context, KidGuardForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to start Foreground Service on boot: " + e.getMessage(), e);
        }

        // Restore the tunnel natively when it was on before shutdown (consent
        // persists across reboots). Previously this depended on the activity
        // launch + JS effect, which OEM background-launch suppression broke.
        if (prot.getBoolean("vpn_was_enabled", false)) {
            try {
                Intent vpnIntent = new Intent(context, KidGuardVpnService.class)
                        .setAction(KidGuardVpnService.ACTION_START);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(vpnIntent);
                } else {
                    context.startService(vpnIntent);
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed to start VPN on boot: " + e.getMessage(), e);
            }
        }
    }
}
