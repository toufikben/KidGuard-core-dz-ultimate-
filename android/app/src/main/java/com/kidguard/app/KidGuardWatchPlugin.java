package com.kidguard.app;

import android.app.AppOpsManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Process;
import android.provider.Settings;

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

    /** Append an event from any native component. */
    static void recordEvent(Context ctx, String type, String packageName, String label,
                            String detail, boolean warning) {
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
            for (int i = 0; i < arr.length() && next.length() < MAX_EVENTS; i++) next.put(arr.get(i));
            p.edit().putString(EVENTS_KEY, next.toString()).apply();
        } catch (Throwable ignored) { }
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
        SharedPreferences p = store();
        String raw = p == null ? null : p.getString(EVENTS_KEY, "[]");
        try {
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

        SharedPreferences p = store();
        if (p != null) {
            long last = p.getLong(HEARTBEAT_KEY, 0L);
            r.put("lastHeartbeat", last);
            p.edit().putLong(HEARTBEAT_KEY, System.currentTimeMillis()).apply();
        }
        call.resolve(r);
    }

    static boolean accessibilityEnabled(Context ctx) {
        String expected = ctx.getPackageName() + "/.AppGateService";
        try {
            String enabled = Settings.Secure.getString(
                    ctx.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            return enabled != null && enabled.contains(expected);
        } catch (Exception e) {
            return false;
        }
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
        // A VPN prepared for this app persists as a package-scoped preference.
        try {
            return android.net.VpnService.prepare(ctx) == null;
        } catch (Throwable ignored) {
            return false;
        }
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

    static int bootCount(Context ctx) {
        SharedPreferences p;
        try {
            MasterKey key = new MasterKey.Builder(ctx)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            p = EncryptedSharedPreferences.create(ctx, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Exception e) {
            return 0;
        }
        int count = p.getInt("kidguard.boot.count", 0) + 1;
        p.edit().putInt("kidguard.boot.count", count).apply();
        return count;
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
        return c.get(Calendar.YEAR) + "-" + (c.get(Calendar.MONTH) + 1) + "-" + c.get(Calendar.DAY_OF_MONTH);
    }
}
