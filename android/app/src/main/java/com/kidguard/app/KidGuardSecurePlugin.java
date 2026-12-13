package com.kidguard.app;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Encrypted key/value store for policy, safe zones and PIN hash (R6 §2). */
@CapacitorPlugin(name = "KidGuardSecure")
public class KidGuardSecurePlugin extends Plugin {
    private SharedPreferences prefs;

    private SharedPreferences prefs() throws Exception {
        if (prefs == null) {
            Context ctx = getContext();
            MasterKey key = new MasterKey.Builder(ctx)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build();
            try {
                prefs = EncryptedSharedPreferences.create(
                        ctx,
                        "kidguard_secure",
                        key,
                        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
                );
                android.util.Log.d("KGDIAG", "secure prefs opened");
            } catch (Exception e) {
                android.util.Log.w("KGDIAG", "secure prefs FAILED", e);
                throw e;
            }
        }
        return prefs;
    }

    @PluginMethod
    public void put(PluginCall call) {
        try {
            String key = call.getString("key");
            String value = call.getString("value");
            if (key == null || value == null) {
                call.reject("key and value are required");
                return;
            }
            // commit(): policy/PIN writes must survive an immediate process kill.
            prefs().edit().putString(key, value).commit();
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception e) {
            prefs = null; // keystore may have been invalidated: recreate next call
            call.reject("Secure write failed", e);
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        try {
            String key = call.getString("key");
            if (key == null) {
                call.reject("key is required");
                return;
            }
            JSObject result = new JSObject();
            result.put("value", prefs().getString(key, null));
            call.resolve(result);
        } catch (Exception e) {
            prefs = null;
            call.reject("Secure read failed", e);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        try {
            String key = call.getString("key");
            if (key == null) {
                call.reject("key is required");
                return;
            }
            prefs().edit().remove(key).commit();
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception e) {
            prefs = null;
            call.reject("Secure delete failed", e);
        }
    }
}
