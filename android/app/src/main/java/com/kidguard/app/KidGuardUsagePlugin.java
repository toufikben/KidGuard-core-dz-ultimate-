package com.kidguard.app;

import android.app.AppOpsManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.os.Process;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Calendar;
import java.util.List;

/**
 * Screen-time source for the parent's daily limits (R3 §5.3).
 *
 * Reads only aggregate foreground duration per package for the current day.
 * No app names are sent anywhere, no window content is read. The permission is
 * a special Android setting that the parent grants explicitly in-app.
 */
@CapacitorPlugin(name = "KidGuardUsage")
public class KidGuardUsagePlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", isAuthorized());
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (Exception e) {
            call.reject("cannot open usage access settings");
            return;
        }
        call.resolve();
    }

    /** Map of packageName -> foreground minutes today. */
    @PluginMethod
    public void today(PluginCall call) {
        // queryUsageStats is an IPC that can block; keep it off the plugin thread.
        new Thread(() -> todayOnWorker(call), "kidguard-usage").start();
    }

    private void todayOnWorker(PluginCall call) {
        JSObject r = new JSObject();
        if (!isAuthorized()) {
            r.put("granted", false);
            call.resolve(r);
            return;
        }
        r.put("granted", true);
        UsageStatsManager usm =
                (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
        if (usm == null) {
            call.resolve(r);
            return;
        }
        Calendar start = Calendar.getInstance();
        start.set(Calendar.HOUR_OF_DAY, 0);
        start.set(Calendar.MINUTE, 0);
        start.set(Calendar.SECOND, 0);
        start.set(Calendar.MILLISECOND, 0);

        List<UsageStats> stats = usm.queryUsageStats(
                UsageStatsManager.INTERVAL_DAILY,
                start.getTimeInMillis(),
                System.currentTimeMillis());
        if (stats == null) {
            call.resolve(r);
            return;
        }
        // INTERVAL_DAILY returns one aggregated bucket per package that may span
        // the whole 24h interval, not "from start". The native gate compares
        // whole minutes for today, so both sides must clip to today's start or
        // the dashboard shows more screen time than the gate counts.
        long dayStart = start.getTimeInMillis();
        for (UsageStats s : stats) {
            long ms = s.getTotalTimeInForeground();
            if (ms <= 0) continue;
            long begin = Math.max(s.getFirstTimeStamp(), dayStart);
            long end = s.getLastTimeStamp();
            if (end > 0 && begin > 0) {
                // Scale the aggregate to the part that falls inside today.
                long span = end - s.getFirstTimeStamp();
                if (span > 0) {
                    long overlap = Math.max(0L, Math.min(end, System.currentTimeMillis()) - begin);
                    ms = (long) (ms * (overlap / (double) span));
                }
            }
            long minutes = ms / 60_000L;
            if (minutes <= 0) continue;
            r.put(s.getPackageName(), minutes);
        }
        call.resolve(r);
    }

    private boolean isAuthorized() {
        try {
            AppOpsManager aom =
                    (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            if (aom == null) return false;
            int mode = aom.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    getContext().getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Throwable ignored) {
            return false;
        }
    }
}
