package com.kidguard.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Calm, explanatory block screen (R3 §9). Never a threat, never a trap:
 * it names the app, says why, and offers one concrete way out — asking the
 * parent for extra time. The request stays on the device; the parent approves
 * it in the dashboard, which is the same device's parent section.
 */
public class BlockActivity extends Activity {

    static final String REQUESTS_KEY = "kidguard.bonus.requests.v1";
    static final String PREFS = "kidguard_secure";

    private static final String[] REASONS = {
            "NOT_ALLOWED", "BLOCKED_BY_PARENT", "OUTSIDE_WINDOW",
            "LIMIT_REACHED", "SCHEDULE_ACTIVE", "POLICY_EXPIRED"
    };
    private static final String[] LABELS_AR = {
            "هذا التطبيق غير مسموح به من قِبل الوالد",
            "حظر الوالد هذا التطبيق",
            "خارج الوقت المسموح لهذا التطبيق",
            "انتهى الوقت اليومي المحدد لهذا التطبيق",
            "جدول الحماية مفعّل الآن (نوم/مدرسة)",
            "انتهت صلاحية إعدادات الحماية — جددها من الوالد"
    };
    private static final String[] HINTS_AR = {
            "اطلب من والدك السماح به من مركز الحماية.",
            "اطلب من والدك رفع الحجب من مركز الحماية.",
            "عد خلال الوقت المسموح، أو اطلب من والدك تعديل النافذة.",
            "يمكنك طلب وقت إضافي من والدك الآن.",
            "سيعود التطبيق للعمل تلقائياً بعد انتهاء الجدول.",
            "اطلب من والدك تجديد الصلاحية من مركز الحماية."
    };

    private String pkg = "";
    private int reasonIdx = 1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(Color.rgb(2, 6, 23));
        }

        pkg = getIntent().getStringExtra("pkg") != null
                ? getIntent().getStringExtra("pkg") : "";
        String reason = getIntent().getStringExtra("reason") != null
                ? getIntent().getStringExtra("reason") : "BLOCKED_BY_PARENT";
        reasonIdx = reasonIndex(reason);
        String label = resolveLabel(pkg);

        int dp = (int) getResources().getDisplayMetrics().density;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.rgb(2, 6, 23));
        root.setPadding(28 * dp, 40 * dp, 28 * dp, 32 * dp);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                v.setPadding(28 * dp, bars.top + 32 * dp, 28 * dp, bars.bottom + 24 * dp);
                return insets;
            });
        }

        LinearLayout tile = new LinearLayout(this);
        tile.setGravity(Gravity.CENTER);
        GradientDrawable tileBg = new GradientDrawable();
        tileBg.setColor(Color.rgb(15, 23, 42));
        tileBg.setCornerRadius(28 * dp);
        tile.setBackground(tileBg);
        int tileSize = 88 * dp;
        tile.setLayoutParams(new LinearLayout.LayoutParams(tileSize, tileSize));

        android.graphics.drawable.Drawable d = resolveIcon(pkg);
        if (d != null) {
            ImageView icon = new ImageView(this);
            icon.setImageDrawable(d);
            int s = 56 * dp;
            tile.addView(icon, new LinearLayout.LayoutParams(s, s));
        } else {
            TextView shield = new TextView(this);
            shield.setText("🛡");
            shield.setTextSize(34);
            shield.setGravity(Gravity.CENTER);
            tile.addView(shield);
        }
        root.addView(tile);

        TextView title = new TextView(this);
        title.setText("هذا التطبيق غير متاح الآن");
        title.setTextColor(Color.rgb(248, 250, 252));
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, 22 * dp, 0, 6 * dp);
        root.addView(title);

        TextView appName = new TextView(this);
        appName.setText(label);
        appName.setTextColor(Color.rgb(96, 165, 250));
        appName.setTextSize(17);
        appName.setTypeface(Typeface.DEFAULT_BOLD);
        appName.setGravity(Gravity.CENTER);
        root.addView(appName);

        TextView chip = new TextView(this);
        chip.setText(reasonLabel());
        chip.setTextColor(Color.rgb(253, 230, 138));
        chip.setTextSize(13);
        chip.setGravity(Gravity.CENTER);
        GradientDrawable chipBg = new GradientDrawable();
        chipBg.setColor(Color.rgb(69, 26, 3));
        chipBg.setCornerRadius(20 * dp);
        chip.setBackground(chipBg);
        chip.setPadding(16 * dp, 8 * dp, 16 * dp, 8 * dp);
        LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        chipParams.topMargin = 18 * dp;
        root.addView(chip, chipParams);

        TextView hint = new TextView(this);
        hint.setText(hintLabel());
        hint.setTextColor(Color.rgb(148, 163, 184));
        hint.setTextSize(13);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, 18 * dp, 0, 6 * dp);
        hint.setLineSpacing(4 * dp, 1f);
        root.addView(hint);

        // Only a daily-limit block can be solved with more time.
        if ("LIMIT_REACHED".equals(REASONS[reasonIdx])) {
            Button ask = new Button(this);
            ask.setText("طلب وقت إضافي من الوالد");
            ask.setAllCaps(false);
            ask.setTextSize(15);
            ask.setTypeface(Typeface.DEFAULT_BOLD);
            ask.setTextColor(Color.rgb(15, 23, 42));
            GradientDrawable askBg = new GradientDrawable();
            askBg.setColor(Color.rgb(250, 204, 21));
            askBg.setCornerRadius(16 * dp);
            ask.setBackground(askBg);
            ask.setMinHeight(52 * dp);
            ask.setOnClickListener(v -> {
                if (requestExtraTime()) {
                    Toast.makeText(this, "أُرسل الطلب. سيظهر لوالدك في مركز الحماية.",
                            Toast.LENGTH_LONG).show();
                    ask.setEnabled(false);
                    ask.setText("تم إرسال الطلب");
                } else {
                    Toast.makeText(this, "تعذّر إرسال الطلب. حاول مرة أخرى.",
                            Toast.LENGTH_SHORT).show();
                }
            });
            LinearLayout.LayoutParams askParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            askParams.topMargin = 12 * dp;
            root.addView(ask, askParams);
        }

        TextView disclosure = new TextView(this);
        disclosure.setText("KidGuard يحمي هذا الجهاز بموافقة والدك، ويظهر دائماً في الإشعارات.");
        disclosure.setTextColor(Color.rgb(100, 116, 139));
        disclosure.setTextSize(11);
        disclosure.setGravity(Gravity.CENTER);
        disclosure.setPadding(0, 14 * dp, 0, 22 * dp);
        disclosure.setLineSpacing(3 * dp, 1f);
        root.addView(disclosure);

        Button home = new Button(this);
        home.setText("العودة إلى الشاشة الرئيسية");
        home.setAllCaps(false);
        home.setTextSize(15);
        home.setTypeface(Typeface.DEFAULT_BOLD);
        home.setTextColor(Color.WHITE);
        GradientDrawable homeBg = new GradientDrawable();
        homeBg.setColor(Color.rgb(37, 99, 235));
        homeBg.setCornerRadius(16 * dp);
        home.setBackground(homeBg);
        home.setMinHeight(52 * dp);
        home.setOnClickListener(v -> goHome());
        root.addView(home, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        setContentView(root);
    }

    /**
     * Append a request the parent sees in the dashboard. Local only: the same
     * encrypted store the policy uses, no network call.
     */
    private boolean requestExtraTime() {
        try {
            MasterKey key = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            SharedPreferences p = EncryptedSharedPreferences.create(this, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
            String raw = p.getString(REQUESTS_KEY, "[]");
            JSONArray arr = new JSONArray(raw == null ? "[]" : raw);
            long now = System.currentTimeMillis();
            // One open request per package per hour.
            for (int i = 0; i < arr.length(); i++) {
                JSONObject e = arr.getJSONObject(i);
                if (pkg.equals(e.optString("packageName"))
                        && "PENDING".equals(e.optString("status"))
                        && now - e.optLong("at") < 3_600_000L) {
                    return true;
                }
            }
            JSONObject req = new JSONObject();
            req.put("id", "bonus_" + now);
            req.put("packageName", pkg);
            req.put("label", resolveLabel(pkg));
            req.put("requestedMinutes", 15);
            req.put("at", now);
            req.put("status", "PENDING");
            JSONArray next = new JSONArray();
            next.put(req);
            for (int i = 0; i < arr.length() && next.length() < 50; i++) next.put(arr.get(i));
            p.edit().putString(REQUESTS_KEY, next.toString()).apply();
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    private void goHome() {
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(home);
        } catch (Exception ignored) { }
        finish();
    }

    @Override
    public void onBackPressed() {
        goHome();
    }

    private int reasonIndex(String reason) {
        for (int i = 0; i < REASONS.length; i++) {
            if (REASONS[i].equals(reason)) return i;
        }
        return 1;
    }

    private String reasonLabel() {
        return LABELS_AR[Math.max(0, Math.min(reasonIdx, LABELS_AR.length - 1))];
    }

    private String hintLabel() {
        return HINTS_AR[Math.max(0, Math.min(reasonIdx, HINTS_AR.length - 1))];
    }

    private String resolveLabel(String p) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(p, 0);
            CharSequence label = pm.getApplicationLabel(ai);
            return label == null ? p : label.toString();
        } catch (Exception e) {
            return p;
        }
    }

    private android.graphics.drawable.Drawable resolveIcon(String p) {
        try {
            return getPackageManager().getApplicationIcon(p);
        } catch (Exception e) {
            return null;
        }
    }
}
