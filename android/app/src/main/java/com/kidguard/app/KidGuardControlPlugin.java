package com.kidguard.app;

import android.app.Activity;
import android.content.Intent;
import android.net.VpnService;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;

/** Bridge between the web dashboard and native protection services. */
@CapacitorPlugin(name = "KidGuardVpn")
public class KidGuardControlPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        Intent prepare = VpnService.prepare(getContext());
        if (prepare != null) {
            // Launch the mandatory Android VPN consent dialog. On approval we
            // start the tunnel; on denial we simply leave filtering off.
            startActivityForResult(call, prepare, "vpnConsent");
            return;
        }
        try {
            launchVpn();
        } catch (Exception e) {
            call.reject("VPN start failed: " + e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("started", true);
        call.resolve(r);
    }

    @ActivityCallback
    private void vpnConsent(PluginCall call, ActivityResult result) {
        if (result != null && result.getResultCode() == Activity.RESULT_OK) {
            try {
                launchVpn();
            } catch (Exception e) {
                call.reject("VPN start failed: " + e.getMessage());
                return;
            }
            JSObject r = new JSObject();
            r.put("started", true);
            call.resolve(r);
        } else {
            call.reject("VPN consent denied");
        }
    }

    private void launchVpn() {
        Intent intent = new Intent(getContext(), KidGuardVpnService.class)
                .setAction(KidGuardVpnService.ACTION_START);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }
        // Remember the tunnel was on so BootReceiver can restore it after a
        // reboot (consent persists; the service itself does not).
        getContext().getSharedPreferences("kidguard_protection", android.content.Context.MODE_PRIVATE)
                .edit().putBoolean("vpn_was_enabled", true).apply();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Intent intent = new Intent(getContext(), KidGuardVpnService.class)
                .setAction(KidGuardVpnService.ACTION_STOP);
        // stopService directly: startService from a backgrounded app throws on
        // API 26+ and ACTION_STOP delivery is not guaranteed.
        getContext().stopService(intent);
        getContext().getSharedPreferences("kidguard_protection", android.content.Context.MODE_PRIVATE)
                .edit().putBoolean("vpn_was_enabled", false).apply();
        JSObject r = new JSObject();
        r.put("stopped", true);
        call.resolve(r);
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject r = new JSObject();
        // Real tunnel state, not merely "consent was once granted".
        r.put("enabled", KidGuardVpnService.isRunning());
        call.resolve(r);
    }
}
