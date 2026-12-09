package com.kidguard.app;

import android.accessibilityservice.AccessibilityService;
import android.app.ActivityOptions;
import android.app.AppOpsManager;
import android.app.PendingIntent;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityEvent;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Parental-control app gate (R3 §5 / R1 §5).
 *
 * Reads only the foreground package name (canRetrieveWindowContent=false).
 * All decisions are deterministic, offline and rule-based. No network, no AI,
 * no screen-content reading — this is exactly the exception Google Play allows
 * for parental-control apps.
 */
public class AppGateService extends AccessibilityService {
    private static final String PREFS = "kidguard_secure";
    private static final String POLICY_KEY = "kidguard.policy.v1";
    private static final long DEDUP_MS = 400L;

    private SharedPreferences prefs;
    private String lastPkg = "";
    private long lastAt = 0L;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        try {
            MasterKey key = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            prefs = EncryptedSharedPreferences.create(this, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Exception e) {
            prefs = null;
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        CharSequence cs = event.getPackageName();
        if (cs == null) return;
        String pkg = cs.toString();
        if (pkg.isEmpty() || pkg.equals(getPackageName())) return;

        long now = SystemClock.elapsedRealtime();
        if (pkg.equals(lastPkg) && now - lastAt < DEDUP_MS) return;
        lastPkg = pkg;
        lastAt = now;

        String decision = evaluate(pkg, System.currentTimeMillis());
        if (decision != null) {
            // Record the attempt so the parent dashboard can show it. The
            // gate previously blocked without leaving any trace (the JS
            // blockEvents list was wired to a state nothing ever populated).
            KidGuardWatchPlugin.recordEvent(this, "BLOCK_ATTEMPT", pkg, pkg, decision, false);
            // Leave the blocked app first, then present the explanation on top.
            // Reversed order would push the block screen straight to the back.
            // The HOME transition is asynchronous, so the explanation is posted
            // shortly after it instead of immediately: starting BlockActivity in
            // the same frame lets the launcher settle over it, which made the
            // block screen invisible on slower devices.
            performGlobalAction(GLOBAL_ACTION_HOME);
            final String blockedPkg = pkg;
            final String blockedReason = decision;
            new Handler(Looper.getMainLooper()).postDelayed(
                    () -> showBlockScreen(blockedPkg, blockedReason), 400L);
        }
    }

    /** Returns a BlockReason string, or null when the app may be opened. */
    private String evaluate(String pkg, long nowMs) {
        if (prefs == null) return null; // fail open: never lock the child out
        String raw;
        try {
            raw = prefs.getString(POLICY_KEY, null);
        } catch (Exception e) {
            return null;
        }
        if (raw == null) return null;
        try {
            JSONObject p = new JSONObject(raw);
            long expires = p.optLong("expiresAt", 0);
            if (expires != 0 && expires < nowMs) {
                if (!isAlwaysAllowed(p, pkg)) return "POLICY_EXPIRED";
                return null;
            }
            if (isAlwaysAllowed(p, pkg)) return null;

            // Active schedule takes priority.
            JSONArray schedules = p.optJSONArray("schedules");
            if (schedules != null) {
                for (int i = 0; i < schedules.length(); i++) {
                    JSONObject s = schedules.getJSONObject(i);
                    if (!s.optBoolean("enabled", false)) continue;
                    String behavior = s.optString("behavior", "");
                    if (!behavior.equals("BLOCK_ALL") && !behavior.equals("BLOCK_ALL_EXCEPT")) continue;
                    // A schedule with no window never matches, exactly like
                    // scheduleMatches() in JS. matchesWindows() treats an empty
                    // array as "always", which here would block the phone forever.
                    JSONArray schedWindows = s.optJSONArray("windows");
                    if (schedWindows == null || schedWindows.length() == 0) continue;
                    if (!matchesWindows(schedWindows, nowMs)) continue;
                    if (behavior.equals("BLOCK_ALL_EXCEPT")) {
                        JSONArray except = s.optJSONArray("exceptPackages");
                        if (except != null && contains(except, pkg)) return null;
                    }
                    return "SCHEDULE_ACTIVE";
                }
            }

            JSONObject rule = findRule(p.optJSONArray("apps"), pkg);
            String mode = p.optString("mode", "BLOCKLIST");
            if (mode.equals("ALLOWLIST")) {
                if (rule == null || rule.optBoolean("blocked", true)) return "NOT_ALLOWED";
            } else if (rule != null && rule.optBoolean("blocked", false)) {
                return "BLOCKED_BY_PARENT";
            }

            // "Blocked before install" presets and the block-new-installs switch.
            // Both are decided here so a freshly installed app is gated at launch
            // instead of waiting for the parent to reopen KidGuard.
            JSONArray presets = p.optJSONArray("blockPresets");
            if (presets != null && contains(presets, pkg)) return "BLOCKED_BY_PARENT";
            // A parent's explicit allow rule wins over the bulk switch.
            boolean explicitlyAllowed = rule != null && !rule.optBoolean("blocked", true);
            if (p.optBoolean("blockNewApps", false) && !explicitlyAllowed) {
                JSONArray exempt = p.optJSONArray("exemptPackages");
                // An empty snapshot means the switch predates the snapshot fix;
                // fail open rather than lock out every app on the phone.
                if (exempt != null && exempt.length() > 0 && !contains(exempt, pkg)) {
                    return "BLOCKED_BY_PARENT";
                }
            }

            if (rule != null && !matchesWindows(rule.optJSONArray("windows"), nowMs)) {
                return "OUTSIDE_WINDOW";
            }
            // Daily limit comes from aggregate foreground time (UsageStats).
            // Fail open when the parent has not granted usage access.
            if (hasUsageAccess()) {
                long limit = -1;
                long bonus = 0;
                if (rule != null) {
                    limit = rule.optLong("dailyLimitMinutes", -1);
                    // Bonus minutes are a per-day grant: honour them only on the
                    // day they were approved, matching PolicyStore's reset.
                    String bonusDay = rule.optString("bonusDay", "");
                    if (bonusDay.isEmpty() || bonusDay.equals(todayKey())) {
                        bonus = rule.optLong("bonusMinutesToday", 0);
                    }
                }
                if (limit < 0) {
                    JSONObject g = p.optJSONObject("global");
                    if (g != null) limit = g.optLong("defaultDailyLimitMinutes", -1);
                }
                if (limit >= 0) {
                    long usedMinutes = foregroundMinutesToday(pkg);
                    if (usedMinutes >= limit + bonus) return "LIMIT_REACHED";
                }
            }
            return null;
        } catch (Exception e) {
            return null; // malformed policy -> fail open, never trap the device
        }
    }

    /**
     * The same absolute exceptions DecisionEngine applies in JS.
     *
     * Matching must be exact. Substring matching ("phone", "dialer") let any
     * package such as com.foo.phonegame skip every rule, schedules included -
     * a silent hole in the gate, not a convenience.
     */
    private static final String[] CORE_ALWAYS_ALLOWED = {
            "com.kidguard.app",
            "com.android.dialer",
            "com.google.android.dialer",
            "com.android.settings",
            "com.android.systemui",
            "com.google.android.apps.messaging",
    };

    private boolean isAlwaysAllowed(JSONObject policy, String pkg) {
        for (String core : CORE_ALWAYS_ALLOWED) {
            if (core.equals(pkg)) return true;
        }
        try {
            JSONObject g = policy.optJSONObject("global");
            // Custom always-allowed packages only apply while the parent keeps
            // the emergency-call exception on, matching DecisionEngine.isDialer.
            if (g != null && g.optBoolean("allowEmergencyCallsAlways", true)) {
                JSONArray always = g.optJSONArray("alwaysAllowedPackages");
                if (always != null && contains(always, pkg)) return true;
            }
        } catch (Exception ignored) { }
        return false;
    }

    private JSONObject findRule(JSONArray apps, String pkg) {
        if (apps == null) return null;
        for (int i = 0; i < apps.length(); i++) {
            try {
                JSONObject a = apps.getJSONObject(i);
                if (pkg.equals(a.optString("packageName"))) return a;
            } catch (Exception ignored) { }
        }
        return null;
    }

    private boolean contains(JSONArray arr, String value) {
        for (int i = 0; i < arr.length(); i++) {
            if (value.equals(arr.optString(i))) return true;
        }
        return false;
    }

    private boolean matchesWindows(JSONArray windows, long nowMs) {
        if (windows == null || windows.length() == 0) return true; // no window = always
        java.util.Calendar c = java.util.Calendar.getInstance();
        c.setTimeInMillis(nowMs);
        int day = c.get(java.util.Calendar.DAY_OF_WEEK) - 1; // 1=Mon .. 7=Sun
        if (day == 0) day = 7;
        int minute = c.get(java.util.Calendar.HOUR_OF_DAY) * 60 + c.get(java.util.Calendar.MINUTE);
        for (int i = 0; i < windows.length(); i++) {
            try {
                JSONObject w = windows.getJSONObject(i);
                JSONArray days = w.optJSONArray("daysOfWeek");
                if (days != null && days.length() > 0 && !containsInt(days, day)) continue;
                int start = w.optInt("startMinuteOfDay", 0);
                int end = w.optInt("endMinuteOfDay", 0);
                if (start == end) continue;
                if (start < end) {
                    if (minute >= start && minute < end) return true;
                } else {
                    if (minute >= start) return true;
                    if (minute < end) {
                        int prev = day == 1 ? 7 : day - 1;
                        if (days == null || days.length() == 0 || containsInt(days, prev)) return true;
                    }
                }
            } catch (Exception ignored) { }
        }
        return false;
    }

    private boolean containsInt(JSONArray arr, int value) {
        for (int i = 0; i < arr.length(); i++) if (arr.optInt(i) == value) return true;
        return false;
    }

    private boolean hasUsageAccess() {
        try {
            AppOpsManager aom = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (aom == null) return false;
            int mode = aom.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** Local zero-padded YYYY-MM-DD, matching PolicyStore and the approval bridge. */
    private String todayKey() {
        java.util.Calendar c = java.util.Calendar.getInstance();
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d",
                c.get(java.util.Calendar.YEAR), c.get(java.util.Calendar.MONTH) + 1,
                c.get(java.util.Calendar.DAY_OF_MONTH));
    }

    private long foregroundMinutesToday(String pkg) {
        try {
            UsageStatsManager usm =
                    (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return 0;
            java.util.Calendar start = java.util.Calendar.getInstance();
            start.set(java.util.Calendar.HOUR_OF_DAY, 0);
            start.set(java.util.Calendar.MINUTE, 0);
            start.set(java.util.Calendar.SECOND, 0);
            start.set(java.util.Calendar.MILLISECOND, 0);
            java.util.List<UsageStats> stats = usm.queryUsageStats(
                    UsageStatsManager.INTERVAL_DAILY,
                    start.getTimeInMillis(),
                    System.currentTimeMillis());
            if (stats == null) return 0;
            for (UsageStats s : stats) {
                if (pkg.equals(s.getPackageName())) return s.getTotalTimeInForeground() / 60_000L;
            }
        } catch (Throwable ignored) { }
        return 0;
    }

    private void showBlockScreen(String pkg, String reason) {
        Intent intent = new Intent(this, BlockActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
        intent.putExtra("pkg", pkg);
        intent.putExtra("reason", reason);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            // Android 14 BAL: a background service start can be silently
            // suppressed (observed in emulator QA: BAL_BLOCK, launcher shown
            // instead of the block screen). Launch through a PendingIntent
            // with the background-start opt-out so the block screen reliably
            // appears when a child opens a blocked app.
            try {
                ActivityOptions opts = ActivityOptions.makeBasic();
                opts.setPendingIntentBackgroundActivityStartMode(
                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED);
                PendingIntent pi = PendingIntent.getActivity(this, pkg.hashCode(), intent,
                        PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT,
                        opts.toBundle());
                pi.send();
                android.util.Log.i("KidGuardGate", "BlockActivity launched via BAL-opt-out PendingIntent for " + pkg);
                return;
            } catch (Throwable e) {
                android.util.Log.w("KidGuardGate", "BAL PendingIntent launch failed, falling back to startActivity", e);
            }
        }
        startActivity(intent);
    }

    @Override
    public void onInterrupt() { }

    @Override
    public boolean onUnbind(Intent intent) {
        // Accessibility was switched off by the parent or the system. Record it
        // so the dashboard shows the gate is no longer protecting.
        KidGuardWatchPlugin.recordEvent(this, "GATE_DISABLED", getPackageName(),
                "KidGuard", "أُوقفت خدمة إمكانية الوصول", true);
        return super.onUnbind(intent);
    }
}
