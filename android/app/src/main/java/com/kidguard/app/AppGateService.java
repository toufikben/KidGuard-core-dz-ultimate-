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
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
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
    private static final String REQUESTS_KEY = "kidguard.bonus.requests.v1";
    private static final String LANG_KEY = "kidguard_lang";
    private static final long DEDUP_MS = 400L;

    // Block-screen copy, mirrored from BlockActivity (single source of the
    // reason strings the overlay shows).
    private static final String[] REASONS = {
            "NOT_ALLOWED", "BLOCKED_BY_PARENT", "OUTSIDE_WINDOW",
            "LIMIT_REACHED", "SCHEDULE_ACTIVE", "POLICY_EXPIRED"
    };
    private static final String[] LABELS_AR = {
            "هذا التطبيق غير مسموح به من قِبل الوالد",
            "حظر الوالد هذا التطبيق",
            "خارج الوقت المسموح لهذا التطبيق",
            "انتهى الوقت اليومي المحدد لهذا التطبيق",
            "جدول الحماية مفعّل الآن (نوم/مدرسة)",
            "انتهت صلاحية إعدادات الحماية — جددها من الوالد"
    };
    private static final String[] HINTS_AR = {
            "اطلب من والدك السماح به من مركز الحماية.",
            "اطلب من والدك رفع الحجب من مركز الحماية.",
            "عد خلال الوقت المسموح، أو اطلب من والدك تعديل النافذة.",
            "يمكنك طلب وقت إضافي من والدك الآن.",
            "سيعود التطبيق للعمل تلقائياً بعد انتهاء الجدول.",
            "اطلب من والدك تجديد الصلاحية من مركز الحماية."
    };
    private static final String[] LABELS_EN = {
            "This app is not allowed by your parent",
            "Your parent blocked this app",
            "Outside this app's allowed hours",
            "Today's time allowance for this app is used up",
            "Protection schedule is active now (sleep/school)",
            "Protection settings expired — your parent must renew them"
    };
    private static final String[] HINTS_EN = {
            "Ask your parent to allow it from the protection centre.",
            "Ask your parent to unblock it from the protection centre.",
            "Come back during the allowed hours, or ask your parent to change them.",
            "You can ask your parent for extra time right now.",
            "The app will work again automatically when the schedule ends.",
            "Ask your parent to renew the settings from the protection centre."
    };
    private static final String[] LABELS_FR = {
            "Cette application n'est pas autorisée par votre parent",
            "Votre parent a bloqué cette application",
            "En dehors des horaires autorisés de cette application",
            "Le temps autorisé aujourd'hui pour cette application est épuisé",
            "La plage de protection est active (sommeil/école)",
            "Les réglages de protection ont expiré — votre parent doit les renouveler"
    };
    private static final String[] HINTS_FR = {
            "Demandez à votre parent de l'autoriser depuis le centre de protection.",
            "Demandez à votre parent de la débloquer depuis le centre de protection.",
            "Revenez pendant les horaires autorisés, ou demandez à votre parent de les modifier.",
            "Vous pouvez demander du temps supplémentaire à votre parent maintenant.",
            "L'application refonctionnera automatiquement à la fin de la plage.",
            "Demandez à votre parent de renouveler les réglages depuis le centre de protection."
    };

    private SharedPreferences prefs;
    private Runnable pendingBlock;
    private long overlayShownAt = 0;
    private volatile String lastGoodRaw;
    private volatile JSONObject lastGoodPolicy;
    private long lastPolicyFailLogAt = 0;
    private String lastPkg = "";
    private long lastAt = 0L;
    private View overlayView = null;
    private WindowManager overlayWm = null;
    /** Live MainActivity context (window token donor for the block overlay). */
    static volatile java.lang.ref.WeakReference<Context> activityContextRef;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable overlayRemoveRunnable = this::removeBlockOverlay;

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
            android.util.Log.w("KGDIAG", "gate prefs init failed (fail-open)", e);
        }
        if (prefs == null) onPolicyUnavailable("store init failed");
        if (prefs != null) {
            try {
                String raw = prefs.getString(POLICY_KEY, null);
                android.util.Log.d("KGDIAG", "gate connected, policy "
                        + (raw == null ? "MISSING (fail-open)" : "len=" + raw.length()));
            } catch (Exception e) {
                android.util.Log.w("KGDIAG", "gate policy read failed", e);
            }
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        CharSequence cs = event.getPackageName();
        if (cs == null) return;
        String pkg = cs.toString();
        if (pkg.isEmpty()) return;
        if (pkg.equals(getPackageName())) {
            // Parent opened KidGuard itself: cancel any pending block screen
            // from the previous foreground app so it cannot land on top here.
            // But our own block overlay appearing generates this same event —
            // never tear down an overlay that was just presented.
            if (pendingBlock != null) {
                mainHandler.removeCallbacks(pendingBlock);
                pendingBlock = null;
            }
            if (overlayView == null
                    || android.os.SystemClock.elapsedRealtime() - overlayShownAt > 1500) {
                removeBlockOverlay();
            }
            return;
        }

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
            if (pendingBlock != null) mainHandler.removeCallbacks(pendingBlock);
            pendingBlock = () -> showBlockScreen(blockedPkg, blockedReason);
            mainHandler.postDelayed(pendingBlock, 400L);
        } else {
            // A launcher event right after our own HOME action must not cancel
            // the pending block screen (posted 400ms later): the launcher is
            // always allowed, so its event would otherwise erase the block
            // explanation before it appears. Only a genuine move to another
            // allowed app cancels it.
            if (!isHomeLauncher(pkg)) {
                if (pendingBlock != null) {
                    mainHandler.removeCallbacks(pendingBlock);
                    pendingBlock = null;
                }
                removeBlockOverlay();
            }
        }
    }

    private void onPolicyUnavailable(String why) {
        long now = System.currentTimeMillis();
        if (now - lastPolicyFailLogAt < 60_000) return;
        lastPolicyFailLogAt = now;
        android.util.Log.w("KGDIAG", "gate policy unavailable: " + why);
        try {
            KidGuardWatchPlugin.recordEvent(this, "GATE_POLICY_UNAVAILABLE",
                    getPackageName(), "KidGuard", why, true);
        } catch (Exception ignored) { }
    }

    /** Parsed policy with a last-good cache: a transient decrypt/parse failure
     *  reuses the last good policy instead of silently opening every app, and
     *  surfaces a parent-visible event either way. */
    private JSONObject loadPolicy() {
        if (prefs == null) {
            onPolicyUnavailable("store unavailable");
            return lastGoodPolicy;
        }
        String raw;
        try {
            raw = prefs.getString(POLICY_KEY, null);
        } catch (Exception e) {
            onPolicyUnavailable("store read failed");
            return lastGoodPolicy;
        }
        if (raw == null) {
            onPolicyUnavailable("policy missing");
            return lastGoodPolicy;
        }
        if (raw.equals(lastGoodRaw) && lastGoodPolicy != null) return lastGoodPolicy;
        try {
            JSONObject parsed = new JSONObject(raw);
            lastGoodRaw = raw;
            lastGoodPolicy = parsed;
            return parsed;
        } catch (Exception e) {
            onPolicyUnavailable("policy parse failed");
            return lastGoodPolicy;
        }
    }

    @Override
    public void onDestroy() {
        removeBlockOverlay();
        mainHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    /** Returns a BlockReason string, or null when the app may be opened. */
    private String evaluate(String pkg, long nowMs) {
        JSONObject p = loadPolicy();
        if (p == null) return null; // fail open: never lock the child out
        try {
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
                // The rule's windows narrow when it applies, for both modes:
                // outside them the app is not available.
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
                    if (bonusDay.equals(todayKey())) {
                        bonus = rule.optLong("bonusMinutesToday", 0);
                    } else if (bonusDay.isEmpty()) {
                        // Legacy unstamped grant: honour only on the policy's
                        // issue day. Otherwise it would never expire while the
                        // UI stays closed (JS clears unstamped bonuses on
                        // next-day load; the gate can run without the UI).
                        long issuedAt = p.optLong("issuedAt", 0);
                        if (issuedAt > 0) {
                            java.util.Calendar ic = java.util.Calendar.getInstance();
                            ic.setTimeInMillis(issuedAt);
                            String issuedDay = String.format(java.util.Locale.ROOT, "%04d-%02d-%02d",
                                    ic.get(java.util.Calendar.YEAR), ic.get(java.util.Calendar.MONTH) + 1,
                                    ic.get(java.util.Calendar.DAY_OF_MONTH));
                            if (issuedDay.equals(todayKey())) {
                                bonus = rule.optLong("bonusMinutesToday", 0);
                            }
                        }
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
            onPolicyUnavailable("evaluate failed: " + e.getClass().getSimpleName());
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
            // Permission/installer surfaces must stay reachable or first-run
            // grants and updates deadlock behind our own block screen.
            "com.google.android.permissioncontroller",
            "com.android.packageinstaller",
            "com.coloros.securitypermission",
            "com.oplus.securitypermission",
            // Common home launchers: blocking the launcher itself locks the
            // whole device (parent included) behind the block screen.
            "com.android.launcher",
            "com.google.android.apps.nexuslauncher",
            "com.sec.android.app.launcher",
            "com.miui.home",
            "com.huawei.android.launcher",
            "net.oneplus.launcher",
            "com.oppo.launcher",
    };

    private volatile String homeLauncherPkg;

    /** The currently-resolved home launcher is always allowed: apps are gated
     *  individually at launch, and a blocked launcher traps everyone. */
    private boolean isHomeLauncher(String pkg) {
        String cached = homeLauncherPkg;
        if (cached == null) {
            try {
                android.content.Intent home = new android.content.Intent(android.content.Intent.ACTION_MAIN);
                home.addCategory(android.content.Intent.CATEGORY_HOME);
                android.content.pm.ResolveInfo ri = getPackageManager().resolveActivity(home, 0);
                if (ri != null && ri.activityInfo != null) cached = ri.activityInfo.packageName;
            } catch (Exception ignored) { }
            homeLauncherPkg = cached;
        }
        return pkg.equals(cached);
    }

    private boolean isAlwaysAllowed(JSONObject policy, String pkg) {
        for (String core : CORE_ALWAYS_ALLOWED) {
            if (core.equals(pkg)) return true;
        }
        if (isHomeLauncher(pkg)) return true;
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
                boolean anyDay = days == null || days.length() == 0;
                int start = w.optInt("startMinuteOfDay", 0);
                int end = w.optInt("endMinuteOfDay", 0);
                if (start == end) continue;
                if (start < end) {
                    if ((anyDay || containsInt(days, day)) && minute >= start && minute < end) return true;
                } else {
                    // Wraps midnight: mirror DecisionEngine.windowContains exactly.
                    // Filtering by today's weekday first made the prev-day branch
                    // unreachable (e.g. Mon 22:00-06:00 never matched Tue 01:00).
                    int prev = day == 1 ? 7 : day - 1;
                    boolean startsToday = (anyDay || containsInt(days, day)) && minute >= start;
                    boolean endsToday = (anyDay || containsInt(days, prev)) && minute < end;
                    if (startsToday || endsToday) return true;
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
            long dayStart = start.getTimeInMillis();
            java.util.List<UsageStats> stats = usm.queryUsageStats(
                    UsageStatsManager.INTERVAL_DAILY,
                    dayStart,
                    System.currentTimeMillis());
            if (stats == null) return 0;
            for (UsageStats s : stats) {
                if (!pkg.equals(s.getPackageName())) continue;
                long ms = s.getTotalTimeInForeground();
                // INTERVAL_DAILY hands back one bucket per package that can span
                // several days. Counting it whole made the gate fire
                // LIMIT_REACHED while the dashboard still showed time left, so
                // clip to today exactly like KidGuardUsagePlugin does.
                long first = s.getFirstTimeStamp();
                long last = s.getLastTimeStamp();
                if (last > 0 && first > 0) {
                    long span = last - first;
                    if (span > 0) {
                        long begin = Math.max(first, dayStart);
                        long overlap = Math.max(0L,
                                Math.min(last, System.currentTimeMillis()) - begin);
                        ms = (long) (ms * (overlap / (double) span));
                    }
                }
                return ms / 60_000L;
            }
        } catch (Throwable ignored) { }
        return 0;
    }

    private void showBlockScreen(String pkg, String reason) {
        // Android 14 BAL can silently suppress the activity launch from a
        // background service (emulator QA: pi.send() succeeded yet the
        // launcher stayed visible). An accessibility overlay needs no
        // launch permission, so present the block UI as an overlay first
        // and fall back to the activity when the overlay cannot attach.
        try {
            if (showBlockOverlay(pkg, reason)) return;
        } catch (Throwable e) {
            android.util.Log.w("KidGuardGate", "overlay failed, falling back to activity", e);
        }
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

    // ---- Block overlay (TYPE_ACCESSIBILITY_OVERLAY) -------------------------
    // Mirrors BlockActivity's UI/copy. Attached by the accessibility service
    // itself, so no background-activity-start permission is involved.

    private int reasonIndex(String reason) {
        for (int i = 0; i < REASONS.length; i++) {
            if (REASONS[i].equals(reason)) return i;
        }
        return 1;
    }

    /** Block-screen language = the language the parent chose in KidGuard
     *  (kidguard_lang). The child must read the reason in their own tongue. */
    private String currentLang() {
        try {
            if (prefs != null) {
                String v = prefs.getString(LANG_KEY, null);
                if ("ar".equals(v) || "fr".equals(v) || "en".equals(v)) return v;
            }
        } catch (Exception ignored) { }
        return "ar";
    }

    private String reasonLabel(int idx) {
        String l = currentLang();
        if ("fr".equals(l)) return LABELS_FR[idx];
        if ("en".equals(l)) return LABELS_EN[idx];
        return LABELS_AR[idx];
    }

    private String hintLabel(int idx) {
        String l = currentLang();
        if ("fr".equals(l)) return HINTS_FR[idx];
        if ("en".equals(l)) return HINTS_EN[idx];
        return HINTS_AR[idx];
    }

    private String tr(String ar, String fr, String en) {
        String l = currentLang();
        if ("fr".equals(l)) return fr;
        if ("en".equals(l)) return en;
        return ar;
    }

    private String resolveLabel(String p) {
        try {
            return String.valueOf(getPackageManager().getApplicationLabel(
                    getPackageManager().getApplicationInfo(p, 0)));
        } catch (Exception e) {
            return p;
        }
    }

    private TextView overlayText(Context ctx, String text, float sizeSp, int color, boolean bold) {
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(color);
        tv.setTextSize(sizeSp);
        tv.setGravity(Gravity.CENTER);
        if (bold) tv.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        return tv;
    }

    private boolean showBlockOverlay(String pkg, String reason) {
        removeBlockOverlay();
        // Views must be built in a WINDOW context for the overlay type: a
        // plain service context has no valid window token and addView threw
        // BadTokenException in emulator QA (3 of 4 attempts). API 30+ offers
        // createWindowContext for exactly this; below that, activity only.
        // Token strategy: a live activity context carries a valid window
        // token (service contexts have none on API 34 - BadTokenException in
        // emulator QA). Fall back to a display window context (30+), then to
        // the activity launch path in showBlockScreen.
        Context winCtx = activityContextRef != null ? activityContextRef.get() : null;
        if (winCtx == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.hardware.display.DisplayManager dm =
                    (android.hardware.display.DisplayManager) getSystemService(DISPLAY_SERVICE);
            android.view.Display disp = dm != null ? dm.getDisplay(android.view.Display.DEFAULT_DISPLAY) : null;
            if (disp != null) {
                winCtx = createWindowContext(disp,
                        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, null);
            }
        }
        if (winCtx == null) return false;
        int reasonIdx = reasonIndex(reason);
        int dp = (int) getResources().getDisplayMetrics().density;

        LinearLayout root = new LinearLayout(winCtx);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.rgb(2, 6, 23));
        root.setPadding(28 * dp, 40 * dp, 28 * dp, 32 * dp);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.JELLY_BEAN_MR1) {
            root.setLayoutDirection("ar".equals(currentLang())
                    ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        }

        LinearLayout tile = new LinearLayout(winCtx);
        tile.setGravity(Gravity.CENTER);
        GradientDrawable tileBg = new GradientDrawable();
        tileBg.setColor(Color.rgb(15, 23, 42));
        tileBg.setCornerRadius(28 * dp);
        tile.setBackground(tileBg);
        int tileSize = 88 * dp;
        tile.setLayoutParams(new LinearLayout.LayoutParams(tileSize, tileSize));
        try {
            Drawable d = getPackageManager().getApplicationIcon(pkg);
            if (d != null) {
                ImageView icon = new ImageView(winCtx);
                icon.setImageDrawable(d);
                int s = 56 * dp;
                tile.addView(icon, new LinearLayout.LayoutParams(s, s));
            }
        } catch (Exception ignored) { }
        root.addView(tile);

        TextView title = overlayText(winCtx, tr("هذا التطبيق غير متاح الآن",
                "Cette application n'est pas disponible",
                "This app is not available right now"), 22, Color.rgb(248, 250, 252), true);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        titleLp.topMargin = 22 * dp;
        title.setLayoutParams(titleLp);
        root.addView(title);

        root.addView(overlayText(winCtx, resolveLabel(pkg), 17, Color.rgb(96, 165, 250), true));

        TextView chip = overlayText(winCtx, reasonLabel(reasonIdx), 13, Color.rgb(253, 230, 138), false);
        GradientDrawable chipBg = new GradientDrawable();
        chipBg.setColor(Color.rgb(69, 26, 3));
        chipBg.setCornerRadius(20 * dp);
        chip.setBackground(chipBg);
        chip.setPadding(16 * dp, 8 * dp, 16 * dp, 8 * dp);
        LinearLayout.LayoutParams chipLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        chipLp.topMargin = 18 * dp;
        chip.setLayoutParams(chipLp);
        root.addView(chip);

        TextView hint = overlayText(winCtx, hintLabel(reasonIdx), 13, Color.rgb(148, 163, 184), false);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        hintLp.topMargin = 18 * dp;
        hint.setLayoutParams(hintLp);
        root.addView(hint);

        if ("LIMIT_REACHED".equals(REASONS[reasonIdx])) {
            Button ask = new Button(winCtx);
            ask.setText(tr("طلب وقت إضافي من الوالد",
                    "Demander du temps supplémentaire",
                    "Ask parent for extra time"));
            ask.setAllCaps(false);
            ask.setTextSize(15);
            ask.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
            ask.setTextColor(Color.rgb(15, 23, 42));
            GradientDrawable askBg = new GradientDrawable();
            askBg.setColor(Color.rgb(250, 204, 21));
            askBg.setCornerRadius(16 * dp);
            ask.setBackground(askBg);
            ask.setMinHeight(52 * dp);
            ask.setOnClickListener(v -> {
                if (requestExtraTimeOverlay(pkg)) {
                    try {
                        Toast.makeText(this, tr("أُرسل الطلب. سيظهر لوالدك في مركز الحماية.",
                                        "Demande envoyée. Votre parent la verra dans le centre de protection.",
                                        "Request sent. Your parent will see it in the protection centre."),
                                Toast.LENGTH_LONG).show();
                    } catch (Throwable ignored) { }
                    ask.setEnabled(false);
                    ask.setText(tr("تم إرسال الطلب", "Demande envoyée", "Request sent"));
                } else {
                    try {
                        Toast.makeText(this, tr("تعذّر إرسال الطلب. حاول مرة أخرى.",
                                        "Envoi impossible. Réessayez.",
                                        "Could not send the request. Try again."),
                                Toast.LENGTH_SHORT).show();
                    } catch (Throwable ignored) { }
                }
            });
            LinearLayout.LayoutParams askLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            askLp.topMargin = 12 * dp;
            ask.setLayoutParams(askLp);
            root.addView(ask);
        }

        TextView disclosure = overlayText(winCtx,
                tr("KidGuard يحمي هذا الجهاز بموافقة والدك، ويظهر دائماً في الإشعارات.",
                        "KidGuard protège cet appareil avec l'accord de votre parent et reste toujours visible dans les notifications.",
                        "KidGuard protects this device with your parent's consent and is always visible in the notifications."),
                11, Color.rgb(100, 116, 139), false);
        LinearLayout.LayoutParams discLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        discLp.topMargin = 14 * dp;
        disclosure.setLayoutParams(discLp);
        root.addView(disclosure);

        Button home = new Button(winCtx);
        home.setText(tr("العودة إلى الشاشة الرئيسية",
                "Retour à l'écran d'accueil",
                "Back to home screen"));
        home.setAllCaps(false);
        home.setTextSize(15);
        home.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        home.setTextColor(Color.WHITE);
        GradientDrawable homeBg = new GradientDrawable();
        homeBg.setColor(Color.rgb(37, 99, 235));
        homeBg.setCornerRadius(16 * dp);
        home.setBackground(homeBg);
        home.setMinHeight(52 * dp);
        home.setOnClickListener(v -> {
            removeBlockOverlay();
            performGlobalAction(GLOBAL_ACTION_HOME);
        });
        root.addView(home, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        WindowManager wm = (WindowManager) winCtx.getSystemService(WINDOW_SERVICE);
        if (wm == null) return false;
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.CENTER;
        wm.addView(root, lp);
        overlayView = root;
        overlayShownAt = android.os.SystemClock.elapsedRealtime();
        overlayWm = wm;
        // Never strand the child behind a forgotten overlay.
        mainHandler.postDelayed(overlayRemoveRunnable, 90_000L);
        android.util.Log.i("KidGuardGate", "Block overlay shown for " + pkg + " (" + reason + ")");
        return true;
    }

    private void removeBlockOverlay() {
        mainHandler.removeCallbacks(overlayRemoveRunnable);
        if (overlayView == null) return;
        try {
            WindowManager wm = overlayWm != null ? overlayWm
                    : (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm != null) wm.removeViewImmediate(overlayView);
        } catch (Throwable ignored) { }
        overlayView = null;
        overlayWm = null;
    }

    private boolean requestExtraTimeOverlay(String pkg) {
        try {
            MasterKey key = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            SharedPreferences p = EncryptedSharedPreferences.create(this, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
            String raw = p.getString(REQUESTS_KEY, "[]");
            JSONArray arr = new JSONArray(raw == null ? "[]" : raw);
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject e = arr.getJSONObject(i);
                if (pkg.equals(e.optString("packageName"))
                        && "PENDING".equals(e.optString("status"))
                        && now - e.optLong("at") < 3_600_000L) {
                    return true;
                }
            }
            JSONObject req = new JSONObject();
            req.put("id", "bonus_" + now);
            req.put("packageName", pkg);
            req.put("label", resolveLabel(pkg));
            req.put("requestedMinutes", 15);
            req.put("at", now);
            req.put("status", "PENDING");
            JSONArray next = new JSONArray();
            next.put(req);
            for (int i = 0; i < arr.length() && next.length() < 50; i++) next.put(arr.get(i));
            p.edit().putString(REQUESTS_KEY, next.toString()).apply();
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    @Override
    public void onInterrupt() { }

    @Override
    public boolean onUnbind(Intent intent) {
        removeBlockOverlay();
        mainHandler.removeCallbacksAndMessages(null);
        // Accessibility was switched off by the parent or the system. Record it
        // so the dashboard shows the gate is no longer protecting.
        KidGuardWatchPlugin.recordEvent(this, "GATE_DISABLED", getPackageName(),
                "KidGuard", "أُوقفت خدمة إمكانية الوصول", true);
        return super.onUnbind(intent);
    }
}
