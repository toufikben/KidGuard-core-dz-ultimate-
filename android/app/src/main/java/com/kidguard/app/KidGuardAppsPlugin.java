package com.kidguard.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Lists apps the parent can choose from.
 *
 * Uses the standard &lt;queries&gt; MAIN/LAUNCHER visibility declaration — the same
 * one every launcher uses. No QUERY_ALL_PACKAGES: KidGuard only ever sees apps
 * that present a launcher icon, never the full installed-package list.
 */
@CapacitorPlugin(name = "KidGuardApps")
public class KidGuardAppsPlugin extends Plugin {

    @PluginMethod
    public void list(PluginCall call) {
        boolean withIcons = call.getBoolean("icons", true) != null
                ? Boolean.TRUE.equals(call.getBoolean("icons", true)) : true;
        // Package queries + icon rasterization for hundreds of apps must not
        // run on the plugin/main thread (picker freeze/ANR).
        new Thread(() -> listOnWorker(call, withIcons), "kidguard-apps-list").start();
    }

    private void listOnWorker(PluginCall call, boolean withIcons) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN, null);
        main.addCategory(Intent.CATEGORY_LAUNCHER);

        List<ResolveInfo> resolved;
        try {
            resolved = pm.queryIntentActivities(main, 0);
        } catch (Exception e) {
            call.reject("query failed");
            return;
        }

        List<JSONObject> items = new ArrayList<>();
        String self = ctx.getPackageName();
        for (ResolveInfo ri : resolved) {
            if (ri.activityInfo == null) continue;
            String pkg = ri.activityInfo.packageName;
            if (pkg == null || pkg.equals(self)) continue;
            try {
                JSONObject o = new JSONObject();
                o.put("packageName", pkg);
                CharSequence label = ri.loadLabel(pm);
                o.put("label", label == null ? pkg : label.toString());
                if (withIcons) {
                    String icon = iconDataUri(ri.loadIcon(pm));
                    if (icon != null) o.put("icon", icon);
                }
                items.add(o);
            } catch (Exception ignored) { }
        }

        Collections.sort(items, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return a.optString("label").compareToIgnoreCase(b.optString("label"));
            }
        });

        JSArray arr = new JSArray();
        for (JSONObject o : items) arr.put(o);
        JSObject r = new JSObject();
        r.put("apps", arr);
        call.resolve(r);
    }

    /** 64px PNG data URI — the policy bundle is encrypted and size-bounded. */
    private String iconDataUri(Drawable drawable) {
        try {
            int size = 64;
            Bitmap bmp;
            if (drawable instanceof BitmapDrawable && ((BitmapDrawable) drawable).getBitmap() != null) {
                bmp = Bitmap.createScaledBitmap(((BitmapDrawable) drawable).getBitmap(), size, size, true);
            } else {
                bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                drawable.setBounds(0, 0, size, size);
                drawable.draw(canvas);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
            byte[] png = out.toByteArray();
            // Keep the policy bundle small: skip unusually heavy icons.
            if (png.length > 6144) return null;
            return "data:image/png;base64," + Base64.encodeToString(png, Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return null;
        }
    }

    /** Opens the system app-info page so the parent can review an app. */
    @PluginMethod
    public void openInfo(PluginCall call) {
        String pkg = call.getString("packageName");
        if (pkg == null) { call.reject("packageName required"); return; }
        try {
            Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(android.net.Uri.parse("package:" + pkg));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("cannot open settings");
        }
    }
}
