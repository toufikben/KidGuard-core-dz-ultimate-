package com.kidguard.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.util.Log;

/**
 * R5 §4: install / removal signals.
 *
 * PACKAGE_ADDED / PACKAGE_REMOVED broadcasts are delivered to every app that
 * declares the filter — no QUERY_ALL_PACKAGES, no package enumeration. We only
 * look at the package named in the broadcast itself.
 */
public class PackageWatchReceiver extends BroadcastReceiver {
    private static final String TAG = "KidGuardPackageWatch";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getData() == null) return;
        String action = intent.getAction();
        String pkg = intent.getData().getSchemeSpecificPart();
        if (pkg == null || pkg.isEmpty()) return;
        if (pkg.equals(context.getPackageName())) return;

        boolean replacing = intent.getBooleanExtra(Intent.EXTRA_REPLACING, false);

        try {
            if (Intent.ACTION_PACKAGE_ADDED.equals(action)) {
                if (replacing) {
                    KidGuardWatchPlugin.recordEvent(context, "PACKAGE_UPDATED", pkg,
                            KidGuardWatchPlugin.labelOf(context, pkg),
                            "تحديث تطبيق قائم", false);
                    return;
                }
                PackageManager pm = context.getPackageManager();
                String installer;
                try {
                    // getInstallerPackageName is deprecated and unreliable on
                    // API 30+; getInstallSourceInfo is the supported source.
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                        installer = pm.getInstallSourceInfo(pkg).getInstallingPackageName();
                    } else {
                        installer = pm.getInstallerPackageName(pkg);
                    }
                } catch (Exception e) {
                    installer = null;
                }
                boolean knownStore = installer != null && (
                        installer.startsWith("com.android.vending")
                                || installer.startsWith("com.google.android.packageinstaller")
                                || installer.startsWith("com.samsung.android"));
                String label = KidGuardWatchPlugin.labelOf(context, pkg);
                String detail = knownStore
                        ? "مصدر معروف: متجر التطبيقات"
                        : "مصدر غير معروف أو تثبيت يدوي (APK)";
                KidGuardWatchPlugin.recordEvent(context, "PACKAGE_INSTALLED", pkg, label, detail, !knownStore);
            } else if (Intent.ACTION_PACKAGE_REMOVED.equals(action)
                    || Intent.ACTION_PACKAGE_FULLY_REMOVED.equals(action)) {
                if (replacing) return; // update, not a removal
                KidGuardWatchPlugin.recordEvent(context, "PACKAGE_REMOVED", pkg, pkg,
                        "أُزيل تطبيق قائم", true);
            }
        } catch (Exception e) {
            Log.e(TAG, "package watch failed: " + e.getMessage(), e);
        }
    }
}
