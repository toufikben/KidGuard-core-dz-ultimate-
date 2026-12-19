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
    public static final String ACTION_START_PROTECTION = "com.kidguard.app.ACTION_START_PROTECTION";
    public static final String ACTION_REFRESH = "com.kidguard.app.ACTION_REFRESH_NOTIFICATION";

    private static final long REFRESH_MS = 30_000L;
    private static final String LANG_KEY = "kidguard_lang";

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
            // Stop the tunnel too: "stop protection" must not leave web
            // filtering running invisibly. App blocking (accessibility gate)
            // can only be turned off in system Settings — the notification
            // text says so, so the stop action is never misleading.
            try { stopService(new Intent(this, KidGuardVpnService.class)); } catch (Exception ignored) { }
            getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                    .edit().putBoolean("vpn_was_enabled", false).apply();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        // Only an explicit resume (the user opening the app) clears the user
        // stop flag. Boot/restart starts must honour it — otherwise
        // user-stopped protection silently resurrects on reboot.
        if (ACTION_START_PROTECTION.equals(action)) {
            getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                    .edit().putBoolean("stopped_by_user", false).apply();
        } else if (getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                .getBoolean("stopped_by_user", false)) {
            stopSelf();
            return START_NOT_STICKY;
        }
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
        boolean vpnRunning = KidGuardVpnService.isRunning();
        boolean vpnConsented = false;
        try {
            vpnConsented = VpnService.prepare(this) == null;
        } catch (Throwable ignored) { }

        String gateText = gate
                ? tr("حجب التطبيقات يعمل", "Le blocage d'applications est actif", "App blocking is on")
                : tr("حجب التطبيقات متوقف", "Le blocage d'applications est arrêté", "App blocking is off");
        String webText;
        if (vpnRunning) {
            webText = tr("فلترة المواقع مفعّلة", "Le filtrage web est actif", "Web filtering is on");
        } else if (vpnConsented) {
            webText = tr("فلترة المواقع متوقفة", "Le filtrage web est arrêté", "Web filtering is off");
        } else {
            webText = tr("فلترة المواقع غير مفعّلة", "Le filtrage web n'est pas activé", "Web filtering is not enabled");
        }

        if (!gate && !vpnRunning) {
            return tr("الحماية متوقفة — افتح التطبيق لتفعيلها",
                    "Protection arrêtée — ouvrez l'application pour l'activer",
                    "Protection is off — open the app to turn it on");
        }
        // Only the gate may be off here (the both-off case returned above), so
        // do not claim "protection missing" while the tunnel carries web
        // filtering — say exactly which half is down.
        return gateText + " · " + webText;
    }

    /** The one place the user language is read for this service. */
    private String userLang() {
        try {
            android.content.SharedPreferences secure = kidguardSecure();
            if (secure != null) {
                String v = secure.getString(LANG_KEY, null);
                if ("ar".equals(v) || "fr".equals(v) || "en".equals(v)) return v;
            }
        } catch (Throwable ignored) { }
        return "ar";
    }

    private String tr(String ar, String fr, String en) {
        String l = userLang();
        if ("fr".equals(l)) return fr;
        if ("en".equals(l)) return en;
        return ar;
    }

    /** Encrypted store shared with the web layer; null when unavailable. */
    private android.content.SharedPreferences kidguardSecure() {
        try {
            androidx.security.crypto.MasterKey key =
                    new androidx.security.crypto.MasterKey.Builder(this)
                            .setKeyScheme(androidx.security.crypto.MasterKey.KeyScheme.AES256_GCM)
                            .build();
            return androidx.security.crypto.EncryptedSharedPreferences.create(
                    this, "kidguard_secure", key,
                    androidx.security.crypto.EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    androidx.security.crypto.EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Throwable ignored) {
            return null;
        }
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
        boolean healthy = gate && KidGuardVpnService.isRunning();

        String body = statusLine();
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(healthy ? android.R.drawable.ic_lock_lock
                        : android.R.drawable.ic_dialog_alert)
                .setContentTitle(healthy
                        ? tr("KidGuard يحمي هذا الجهاز",
                             "KidGuard protège cet appareil",
                             "KidGuard protects this device")
                        : tr("KidGuard — الحماية ناقصة",
                             "KidGuard — protection incomplète",
                             "KidGuard — protection incomplete"))
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle()
                        .bigText(body
                                + "\n" + tr("الموقع: يُستخدم لتنبيهات المناطق الآمنة فقط.",
                                            "Localisation : utilisée uniquement pour les alertes de zones sûres.",
                                            "Location: used only for safe-zone alerts.")
                                + "\n" + tr("زر «إيقاف الحماية» يوقف المراقبة وفلترة المواقع؛ حجب التطبيقات يُعطَّل من إعدادات إمكانية الوصول في النظام.",
                                            "Le bouton « Arrêter la protection » coupe la surveillance et le filtrage web ; le blocage d'applications se désactive dans les réglages d'accessibilité du système.",
                                            "The \u201cStop protection\u201d button stops monitoring and web filtering; app blocking is turned off in the system accessibility settings.")
                                + "\n" + tr("لا تُقرأ الشاشة ولا تُرسل بيانات التصفّح.",
                                            "L'écran n'est pas lu et aucune donnée de navigation n'est envoyée.",
                                            "The screen is not read and no browsing data is sent.")))
                .setContentIntent(openPi)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel,
                        tr("إيقاف الحماية", "Arrêter la protection", "Stop protection"), stopPi)
                .setOngoing(true)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, b.build(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, b.build());
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;
            // Channel name/description are fixed at first creation and cannot be
            // rewritten on an installed build, so create once with the current
            // language and never fight the user's stored channel settings.
            if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    tr("حماية KidGuard المستمرة",
                       "Protection KidGuard continue",
                       "KidGuard continuous protection"),
                    NotificationManager.IMPORTANCE_LOW);
            ch.setDescription(tr("إشعار دائم يُظهر أن KidGuard يحمي الجهاز. لا يمكن إخفاؤه.",
                                 "Notification permanente indiquant que KidGuard protège l'appareil. Elle ne peut pas être masquée.",
                                 "Permanent notice showing that KidGuard protects the device. It cannot be hidden."));
            ch.setShowBadge(false);
            manager.createNotificationChannel(ch);
        }
    }
}
