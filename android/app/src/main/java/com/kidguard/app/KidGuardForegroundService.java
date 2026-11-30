package com.kidguard.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;

/**
 * Single, always-visible protection notification (R2 §2).
 *
 * It reports the real state of each protection, not a decorative label, and its
 * only action is an honest "stop protection" — the user's right, never hidden.
 */
public class KidGuardForegroundService extends Service {
    private static final String CHANNEL_ID = "KidGuardForegroundChannel";
    private static final int NOTIFICATION_ID = 1337;
    public static final String ACTION_STOP_PROTECTION = "com.kidguard.app.ACTION_STOP_PROTECTION";
    public static final String ACTION_REFRESH = "com.kidguard.app.ACTION_REFRESH_NOTIFICATION";

    private static final long REFRESH_MS = 30_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable refreshTask = new Runnable() {
        @Override
        public void run() {
            showNotification();
            handler.postDelayed(this, REFRESH_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (ACTION_STOP_PROTECTION.equals(action)) {
            // The user asked to stop. Honour it immediately and visibly; the app
            // stays installed and can be reopened to resume protection.
            getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                    .edit().putBoolean("stopped_by_user", true).apply();
            KidGuardWatchPlugin.recordEvent(this, "PROTECTION_STOPPED", getPackageName(),
                    "KidGuard", "أوقف المستخدم الحماية من الإشعار", true);
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        // Any explicit start (app launch / resume) clears the user stop flag.
        getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                .edit().putBoolean("stopped_by_user", false).apply();
        showNotification();
        handler.removeCallbacks(refreshTask);
        handler.postDelayed(refreshTask, REFRESH_MS);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(refreshTask);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                .getBoolean("stopped_by_user", false)) {
            super.onTaskRemoved(rootIntent);
            return;
        }
        Intent restartServiceIntent = new Intent(getApplicationContext(), KidGuardForegroundService.class);
        restartServiceIntent.setPackage(getPackageName());

        PendingIntent restartServicePendingIntent = PendingIntent.getService(
                getApplicationContext(), 1, restartServiceIntent,
                PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE);

        android.app.AlarmManager alarmService =
                (android.app.AlarmManager) getApplicationContext().getSystemService(Context.ALARM_SERVICE);
        if (alarmService != null) {
            // Inexact restart: no SCHEDULE_EXACT_ALARM permission, no battery abuse.
            alarmService.set(
                    android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    android.os.SystemClock.elapsedRealtime() + 1000,
                    restartServicePendingIntent);
        }
        super.onTaskRemoved(rootIntent);
    }

    /** Real per-service state, not a marketing string. */
    private String statusLine() {
        boolean gate = KidGuardWatchPlugin.accessibilityEnabled(this);
        boolean vpnConsented = false;
        try {
            vpnConsented = VpnService.prepare(this) == null;
        } catch (Throwable ignored) { }

        String gateText = gate ? "حجب التطبيقات يعمل" : "حجب التطبيقات متوقف";
        String webText = vpnConsented ? "فلترة المواقع مفعّلة" : "فلترة المواقع غير مفعّلة";

        if (!gate && !vpnConsented) return "الحماية متوقفة — افتح التطبيق لتفعيلها";
        if (!gate) return gateText + " · " + webText;
        return gateText + " · " + webText;
    }

    private void showNotification() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Intent stop = new Intent(this, KidGuardForegroundService.class)
                .setAction(ACTION_STOP_PROTECTION);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stop,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        boolean gate = KidGuardWatchPlugin.accessibilityEnabled(this);
        boolean vpnConsented = false;
        try {
            vpnConsented = VpnService.prepare(this) == null;
        } catch (Throwable ignored) { }
        boolean healthy = gate && vpnConsented;

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(healthy ? android.R.drawable.ic_lock_lock
                        : android.R.drawable.ic_dialog_alert)
                .setContentTitle(healthy ? "KidGuard يحمي هذا الجهاز" : "KidGuard — الحماية ناقصة")
                .setContentText(statusLine())
                .setStyle(new NotificationCompat.BigTextStyle()
                        .bigText(statusLine()
                                + "\nالموقع: يُستخدم لتنبيهات المناطق الآمنة فقط."
                                + "\nلا تُقرأ الشاشة ولا تُرسل بيانات التصفّح."))
                .setContentIntent(openPi)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "إيقاف الحماية", stopPi)
                .setOngoing(true)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, b.build(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                            | ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, b.build(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIFICATION_ID, b.build());
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "حماية KidGuard المستمرة",
                    NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("إشعار دائم يُظهر أن KidGuard يحمي الجهاز. لا يمكن إخفاؤه.");
            ch.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(ch);
        }
    }
}
