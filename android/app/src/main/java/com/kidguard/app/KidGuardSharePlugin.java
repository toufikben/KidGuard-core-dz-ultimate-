package com.kidguard.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Native share sheet for the redacted data export and the incident timeline.
 *
 * The JSON export is written to the FileProvider cache dir and shared as a real
 * file (the parent asked for a file, and the UI says "file"). When the filename
 * is absent the payload is shared as plain text instead. Never reports success
 * unless the chooser actually returned RESULT_OK.
 */
@CapacitorPlugin(name = "KidGuardShare")
public class KidGuardSharePlugin extends Plugin {

    @PluginMethod
    public void shareText(PluginCall call) {
        String title = call.getString("title", "KidGuard");
        String text = call.getString("text");
        String filename = call.getString("filename");
        if (text == null) { call.reject("text is required"); return; }

        Intent chooser;
        try {
            if (filename != null && !filename.trim().isEmpty()) {
                Uri uri = writeExport(filename, text);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(guessMime(filename));
                send.putExtra(Intent.EXTRA_SUBJECT, title);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooser = Intent.createChooser(send, title);
            } else {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_SUBJECT, title);
                send.putExtra(Intent.EXTRA_TEXT, text);
                chooser = Intent.createChooser(send, title);
            }
        } catch (Exception e) {
            // Do not claim a file exists when the cache write failed.
            call.reject("could not prepare export: " + e.getMessage());
            return;
        }
        try {
            startActivityForResult(call, chooser, "handleShareResult");
        } catch (Exception e) {
            call.reject("no app available to share the export");
        }
    }

    /**
     * Opens an external URI (sms:, mailto:, tel:) and reports whether a handler
     * actually exists. A WebView anchor click resolves to nothing when no app
     * handles the scheme, yet the old code returned success and the UI told the
     * parent the composer had opened.
     */
    @PluginMethod
    public void openUri(PluginCall call) {
        String uri = call.getString("uri");
        JSObject out = new JSObject();
        if (uri == null || uri.trim().isEmpty()) {
            out.put("opened", false);
            call.resolve(out);
            return;
        }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            android.content.pm.ResolveInfo ri = getContext().getPackageManager()
                    .resolveActivity(view, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
            if (ri == null) {
                out.put("opened", false);
                call.resolve(out);
                return;
            }
            getContext().startActivity(view);
            out.put("opened", true);
            call.resolve(out);
        } catch (Exception e) {
            out.put("opened", false);
            call.resolve(out);
        }
    }

    private Uri writeExport(String filename, String text) throws Exception {
        // file_paths.xml exposes only cache/exports/, so the name is reduced to
        // a basename to prevent path traversal into other cache directories.
        String safe = new File(filename).getName();
        if (safe.isEmpty()) safe = "kidguard-export.txt";
        File dir = new File(getContext().getCacheDir(), "exports");
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("cannot create exports dir");
        File out = new File(dir, safe);
        try (OutputStream os = new FileOutputStream(out)) {
            os.write(text.getBytes(StandardCharsets.UTF_8));
            os.flush();
        }
        return FileProvider.getUriForFile(getContext(),
                getContext().getPackageName() + ".fileprovider", out);
    }

    private static String guessMime(String filename) {
        String lower = filename.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".csv")) return "text/csv";
        return "text/plain";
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
