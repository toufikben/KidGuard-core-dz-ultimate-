package com.kidguard.app;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Reads the real device battery level. No mock value is used in release builds. */
@CapacitorPlugin(name = "KidGuardBattery")
public class KidGuardBatteryPlugin extends Plugin {

    @PluginMethod
    public void level(PluginCall call) {
        Context ctx = getContext();
        Intent battery = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery == null) {
            call.reject("battery status unavailable");
            return;
        }
        int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        if (level < 0 || scale <= 0) {
            call.reject("battery level unavailable");
            return;
        }
        JSObject result = new JSObject();
        result.put("level", Math.round(level * 100f / scale));
        result.put("charging", battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1) == BatteryManager.BATTERY_STATUS_CHARGING);
        call.resolve(result);
    }
}
