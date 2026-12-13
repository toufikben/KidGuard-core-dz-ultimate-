package com.kidguard.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;

import java.io.OutputStream;

/** Native share sheet for incident timeline. Never reports success unless the
 *  user actually completes a share (ACTION_SEND chooser). */
@CapacitorPlugin(name = "KidGuardShare")
public class KidGuardSharePlugin extends Plugin {

    @PluginMethod
    public void shareText(PluginCall call) {
        String title = call.getString("title", "KidGuard");
        String text = call.getString("text");
        String filename = call.getString("filename", "kidguard.txt");
        if (text == null) { call.reject("text is required"); return; }

        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_SUBJECT, title);
        send.putExtra(Intent.EXTRA_TEXT, text);
        Intent chooser = Intent.createChooser(send, title);
        startActivityForResult(call, chooser, "handleShareResult");
    }

    @ActivityCallback
    private void handleShareResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject out = new JSObject();
        // The ACTION_SEND chooser returns RESULT_OK on user selection with
        // null data on most builds; requiring data reported every successful
        // share as cancelled.
        boolean ok = result != null
                && result.getResultCode() == Activity.RESULT_OK;
        out.put("ok", ok);
        out.put("cancelled", !ok);
        call.resolve(out);
    }
}
