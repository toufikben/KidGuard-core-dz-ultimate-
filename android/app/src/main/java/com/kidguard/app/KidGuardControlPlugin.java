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
        launchVpn();
        JSObject r = new JSObject();
        r.put("started", true);
        call.resolve(r);
    }

    @ActivityCallback
    private void vpnConsent(PluginCall call, ActivityResult result) {
        if (result.getResultCode() == Activity.RESULT_OK) {
            launchVpn();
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
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Intent intent = new Intent(getContext(), KidGuardVpnService.class)
                .setAction(KidGuardVpnService.ACTION_STOP);
        getContext().startService(intent);
        JSObject r = new JSObject();
        r.put("stopped", true);
        call.resolve(r);
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject r = new JSObject();
        r.put("enabled", VpnService.prepare(getContext()) == null);
        call.resolve(r);
    }
}
