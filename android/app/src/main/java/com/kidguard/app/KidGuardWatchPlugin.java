package com.kidguard.app;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.AppOpsManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Process;
import android.provider.Settings;
import android.view.accessibility.AccessibilityManager;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/**
 * R5 detection layer: install/removal signals and service health.
 *
 * Everything here is detection only — the parent decides what to do. Nothing
 * leaves the device: events are stored in the same encrypted store the policy
 * uses and are read back by the dashboard.
 */
@CapacitorPlugin(name = "KidGuardWatch")
public class KidGuardWatchPlugin extends Plugin {

    static final String PREFS = "kidguard_secure";
    static final String EVENTS_KEY = "kidguard.watch.events.v1";
    static final String HEARTBEAT_KEY = "kidguard.watch.heartbeat.v1";
    static final int MAX_EVENTS = 200;

    private static final Object EVENTS_LOCK = new Object();
    private static final java.util.concurrent.ExecutorService EVENT_EXEC =
            java.util.concurrent.Executors.newSingleThreadExecutor();

    /** Append an event from any native component. Async + serialized: callers
     *  include the accessibility-event path, where a fresh MasterKey and an
     *  encrypted read-modify-write per event janked the main thread and raced
     *  concurrent writers. Warnings commit() so tamper evidence survives an
     *  immediate process death; the 200-cap trim keeps warnings first so a
     *  BLOCK_ATTEMPT flood cannot evict security events. */
    static void recordEvent(Context ctx, String type, String packageName, String label,
                            String detail, boolean warning) {
        EVENT_EXEC.execute(() -> {
            synchronized (EVENTS_LOCK) {
                try {
                    MasterKey key = new MasterKey.Builder(ctx)
                            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
                    SharedPreferences p = EncryptedSharedPreferences.create(ctx, PREFS, key,
                            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
                    String raw = p.getString(EVENTS_KEY, "[]");
                    JSONArray arr = new JSONArray(raw == null ? "[]" : raw);
                    JSONObject e = new JSONObject();
                    e.put("id", "ev_" + System.currentTimeMillis() + "_" + Math.abs(packageName.hashCode()));
                    e.put("type", type);
                    e.put("packageName", packageName);
                    e.put("label", label);
                    e.put("detail", detail);
                    e.put("warning", warning);
                    e.put("at", System.currentTimeMillis());
                    JSONArray next = new JSONArray();
                    next.put(e);
                    for (int pass = 0; pass < 2 && next.length() < MAX_EVENTS; pass++) {
                        for (int i = 0; i < arr.length() && next.length() < MAX_EVENTS; i++) {
                            JSONObject old = arr.optJSONObject(i);
                            if (old == null) continue;
                            boolean isWarning = old.optBoolean("warning", false);
                            if (pass == 0 ? isWarning : !isWarning) next.put(old);
                        }
                    }
                    if (warning) p.edit().putString(EVENTS_KEY, next.toString()).commit();
                    else p.edit().putString(EVENTS_KEY, next.toString()).apply();
                } catch (Throwable t) {
                    android.util.Log.w("KGDIAG", "recordEvent failed: " + t);
                }
            }
        });
    }

    private SharedPreferences store() {
        try {
            MasterKey key = new MasterKey.Builder(getContext())
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            return EncryptedSharedPreferences.create(getContext(), PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Exception e) {
            return null;
        }
    }

    /** Signals the dashboard renders. */
    @PluginMethod
    public void events(PluginCall call) {
        JSObject r = new JSObject();
        try {
            SharedPreferences p = store();
            String raw = p == null ? null : p.getString(EVENTS_KEY, "[]");
            r.put("events", new JSArray(raw == null ? "[]" : raw));
        } catch (Exception e) {
            r.put("events", new JSArray());
        }
        call.resolve(r);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        SharedPreferences p = store();
        if (p != null) p.edit().remove(EVENTS_KEY).apply();
        call.resolve();
    }

    /** Extra-time requests raised by the child from the block screen. */
    @PluginMethod
    public void bonusRequests(PluginCall call) {
        JSObject r = new JSObject();
        try {
            SharedPreferences p = store();
            String raw = p == null ? null : p.getString("kidguard.bonus.requests.v1", "[]");
            r.put("requests", new JSArray(raw == null ? "[]" : raw));
        } catch (Exception e) {
            r.put("requests", new JSArray());
        }
        call.resolve(r);
    }

    /**
     * Resolve a request. Approval grants minutes by raising bonusMinutesToday on
     * the matching app rule inside the policy bundle, so the native gate picks
     * it up on the next launch without a second source of truth.
     */
    @PluginMethod
    public void resolveBonusRequest(PluginCall call) {
        String id = call.getString("id");
        Boolean approve = call.getBoolean("approve");
        Integer minutes = call.getInt("minutes");
        if (id == null || approve == null) {
            call.reject("id and approve are required");
            return;
        }
        int granted = minutes == null ? 15 : Math.max(1, Math.min(minutes, 180));
        SharedPreferences p = store();
        if (p == null) { call.reject("store unavailable"); return; }

        boolean approved = approve;
        try {
            JSONArray arr;
            try {
                arr = new JSONArray(p.getString("kidguard.bonus.requests.v1", "[]"));
            } catch (Exception corrupt) {
                // A truncated/corrupt array used to throw on every resolve,
                // permanently blocking approvals. Reset to empty and let the
                // caller re-request; no grant is fabricated.
                p.edit().putString("kidguard.bonus.requests.v1", "[]").commit();
                call.reject("request store was corrupt and has been reset");
                return;
            }
            JSONObject entry = null;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject e = arr.getJSONObject(i);
                if (id.equals(e.optString("id"))) { entry = e; break; }
            }
            if (entry == null) { call.reject("request not found"); return; }
            // Re-resolving must never re-grant: only PENDING requests resolve.
            if (!"PENDING".equals(entry.optString("status", "PENDING"))) {
                call.reject("request already resolved");
                return;
            }
            String pkg = entry.optString("packageName");

            JSONObject policy = null;
            if (approved) {
                String rawPolicy = p.getString("kidguard.policy.v1", null);
                if (rawPolicy == null) { call.reject("policy unavailable"); return; }
                policy = new JSONObject(rawPolicy);
                JSONArray apps = policy.optJSONArray("apps");
                boolean ruleFound = false;
                if (apps != null) {
                    for (int i = 0; i < apps.length(); i++) {
                        JSONObject a = apps.getJSONObject(i);
                        if (pkg.equals(a.optString("packageName"))) {
                            int bonus = a.optInt("bonusMinutesToday", 0) + granted;
                            a.put("bonusMinutesToday", bonus);
                            a.put("bonusDay", KidGuardWatchPlugin.todayKey());
                            ruleFound = true;
                            break;
                        }
                    }
                }
                if (!ruleFound) { call.reject("app rule not found"); return; }
                policy.put("version", policy.optInt("version", 0) + 1);
            }

            entry.put("status", approved ? "APPROVED" : "DENIED");
            entry.put("resolvedAt", System.currentTimeMillis());
            entry.put("grantedMinutes", approved ? granted : 0);
            SharedPreferences.Editor editor = p.edit()
                    .putString("kidguard.bonus.requests.v1", arr.toString());
            if (approved && policy != null) {
                editor.putString("kidguard.policy.v1", policy.toString());
            }
            editor.commit();
        } catch (Exception e) {
            call.reject("failed to resolve");
            return;
        }
        call.resolve();
    }

    /**
     * Snapshot used as the local heartbeat: are the protections still running?
     * The parent's dashboard shows this instead of waiting for a server.
     */
    @PluginMethod
    public void health(PluginCall call) {
        Context ctx = getContext();
        JSObject r = new JSObject();
        r.put("at", System.currentTimeMillis());
        r.put("gateEnabled", accessibilityEnabled(ctx));
        r.put("usageAccess", usageAccess(ctx));
        r.put("vpnConfigured", vpnConfigured(ctx));
        r.put("developerMode", developerMode(ctx));
        r.put("unknownSources", unknownSourcesEnabled(ctx));
        r.put("bootCount", bootCount(ctx));

        try {
            SharedPreferences p = store();
            if (p != null) {
                long last = p.getLong(HEARTBEAT_KEY, 0L);
                r.put("lastHeartbeat", last);
                p.edit().putLong(HEARTBEAT_KEY, System.currentTimeMillis()).apply();
            }
        } catch (Exception ignored) {
            r.put("lastHeartbeat", 0);
        }
        call.resolve(r);
    }

    static boolean accessibilityEnabled(Context ctx) {
        String pkg = ctx.getPackageName();
        String fqcn = pkg + ".AppGateService";
        // The secure setting may store the FQCN form
        // ("com.kidguard.app/com.kidguard.app.AppGateService", as ColorOS does)
        // instead of the short form — a substring check for the short form then
        // reports OFF forever. Compare parsed components instead.
        try {
            String enabled = Settings.Secure.getString(
                    ctx.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            if (enabled != null) {
                for (String flat : enabled.split(":")) {
                    ComponentName cn = ComponentName.unflattenFromString(flat.trim());
                    if (cn != null && pkg.equals(cn.getPackageName())
                            && cn.getClassName() != null
                            && cn.getClassName().endsWith(".AppGateService")) {
                        return true;
                    }
                }
            }
        } catch (Exception ignored) {
            // fall through to the manager list below
        }
        try {
            AccessibilityManager am = (AccessibilityManager)
                    ctx.getSystemService(Context.ACCESSIBILITY_SERVICE);
            if (am != null) {
                for (AccessibilityServiceInfo info : am.getEnabledAccessibilityServiceList(
                        AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
                    if (info.getResolveInfo() != null
                            && pkg.equals(info.getResolveInfo().serviceInfo.packageName)
                            && fqcn.equals(info.getResolveInfo().serviceInfo.name)) {
                        return true;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    static boolean usageAccess(Context ctx) {
        try {
            AppOpsManager aom = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            if (aom == null) return false;
            int mode = aom.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(), ctx.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    static boolean vpnConfigured(Context ctx) {
        // Report the tunnel's REAL state: prepare()==null only means consent
        // was once granted, not that filtering is running right now.
        return KidGuardVpnService.isRunning();
    }

    static boolean developerMode(Context ctx) {
        try {
            return Settings.Global.getInt(ctx.getContentResolver(),
                    Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1;
        } catch (Throwable ignored) {
            return false;
        }
    }

    static boolean unknownSourcesEnabled(Context ctx) {
        try {
            return Settings.Secure.getInt(ctx.getContentResolver(),
                    Settings.Secure.INSTALL_NON_MARKET_APPS, 0) == 1;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static SharedPreferences watchStore(Context ctx) throws Exception {
        MasterKey key = new MasterKey.Builder(ctx)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
        return EncryptedSharedPreferences.create(ctx, PREFS, key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
    }

    /** Read-only: incremented only by BootReceiver on real boots. */
    static int bootCount(Context ctx) {
        try {
            return watchStore(ctx).getInt("kidguard.boot.count", 0);
        } catch (Exception e) {
            return 0;
        }
    }

    static void noteBoot(Context ctx) {
        try {
            SharedPreferences p = watchStore(ctx);
            int count = p.getInt("kidguard.boot.count", 0) + 1;
            p.edit().putInt("kidguard.boot.count", count).commit();
        } catch (Exception ignored) { }
    }

    /** Label lookup for a package that just appeared, without QUERY_ALL_PACKAGES. */
    static String labelOf(Context ctx, String pkg) {
        try {
            PackageManager pm = ctx.getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            return label == null ? pkg : label.toString();
        } catch (Exception e) {
            return pkg;
        }
    }

    static String todayKey() {
        Calendar c = Calendar.getInstance();
        // Zero-padded to match PolicyStore.dayKey() (YYYY-MM-DD).
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d",
                c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }
}
