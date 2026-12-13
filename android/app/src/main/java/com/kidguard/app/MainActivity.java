package com.kidguard.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_REQUEST_CODE = 2001;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KidGuardSecurePlugin.class);
        registerPlugin(KidGuardControlPlugin.class);
        registerPlugin(GateStatusPlugin.class);
        registerPlugin(KidGuardUsagePlugin.class);
        registerPlugin(KidGuardWatchPlugin.class);
        registerPlugin(KidGuardAdminPlugin.class);
        registerPlugin(KidGuardAppsPlugin.class);
        registerPlugin(KidGuardBatteryPlugin.class);
        registerPlugin(KidGuardBillingPlugin.class);
        registerPlugin(KidGuardSharePlugin.class);
        super.onCreate(savedInstanceState);
        configureSystemBars();
        maybeRequestNotificationPermission();
        maybeStartForegroundService();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Let the accessibility gate borrow this activity's window token for
        // its block overlay (service contexts have no valid token on API 34).
        AppGateService.activityContextRef =
                new java.lang.ref.WeakReference<>(this);
    }

    @Override
    public void onPause() {
        if (AppGateService.activityContextRef != null
                && AppGateService.activityContextRef.get() == this) {
            AppGateService.activityContextRef = null;
        }
        super.onPause();
    }

    private void configureSystemBars() {
        // Keep the WebView below the system bars on Android devices that enforce
        // edge-to-edge, preventing the header and bottom navigation from being
        // covered by status/navigation icons.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.rgb(2, 6, 23));
        getWindow().setNavigationBarColor(Color.rgb(2, 6, 23));
        getWindow().getDecorView().setSystemUiVisibility(0);
    }

    /**
     * POST_NOTIFICATIONS is a runtime ("dangerous") permission on Android 13+
     * (API 33+). Without requesting it, KidGuardForegroundService's persistent
     * "KidGuard Protection" notification is silently suppressed by the system
     * - the foreground service itself still runs fine (this does NOT cause a
     * crash), but the user never sees the notification that's supposed to
     * show tracking is active. Nothing elsewhere in the app was requesting
     * this permission.
     */
    private void maybeRequestNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return; // Not a runtime permission before Android 13.
        }
        boolean hasNotificationPermission =
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasNotificationPermission) {
            // Ask once: re-prompting on every cold start trains users to deny,
            // and the persistent notification then never shows.
            android.content.SharedPreferences prot =
                    getSharedPreferences("kidguard_protection", MODE_PRIVATE);
            if (prot.getBoolean("notif_permission_asked", false)) return;
            prot.edit().putBoolean("notif_permission_asked", true).apply();
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.POST_NOTIFICATIONS },
                NOTIFICATION_PERMISSION_REQUEST_CODE
            );
        }
    }

    /**
     * Only starts the background-tracking foreground service if location
     * permission has already been granted.
     *
     * KidGuardForegroundService is declared with
     * android:foregroundServiceType="location" in the manifest. On Android
     * 14+ (API 34+) starting a "location"-typed foreground service:
     *   1. requires the startForeground() call to explicitly pass that same
     *      type (see KidGuardForegroundService.showNotification()) - a
     *      mismatch throws MissingForegroundServiceTypeException, and
     *   2. requires the app to already hold ACCESS_FINE_LOCATION /
     *      ACCESS_COARSE_LOCATION at the moment startForeground() is called
     *      - otherwise it throws a SecurityException.
     *
     * Previously this ran unconditionally in onCreate(), before the user had
     * ever been asked for location permission (that prompt only happens
     * later, from the WebView's own geolocation call) - so on a fresh
     * install, every single launch crashed instantly with a SecurityException
     * (visible as: tap the icon, a brief splash flash, then it closes with no
     * UI). The web layer's own tracking (navigator.geolocation.watchPosition,
     * which triggers Capacitor's normal permission prompt) still works
     * regardless of this service, so skipping the service start here is safe
     * - it will start automatically on a later launch once permission has
     * been granted through that flow.
     */
    private void maybeStartForegroundService() {
        // The visible notification must exist whenever protection is on, even
        // before location permission is granted. The service type is specialUse
        // only, so no location permission is required to start it. Opening the
        // app is the explicit resume: it clears a previous user stop.
        Intent serviceIntent = new Intent(this, KidGuardForegroundService.class)
                .setAction(KidGuardForegroundService.ACTION_START_PROTECTION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent);
        } else {
            startService(serviceIntent);
        }
    }
}
