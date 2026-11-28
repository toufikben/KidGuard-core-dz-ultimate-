package com.kidguard.app;

import android.app.Activity;
import android.content.Intent;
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

/**
 * Calm, explanatory block screen (R3 §9). Never a threat, never a trap:
 * it names the app, says why, and gives one clear way out.
 */
public class BlockActivity extends Activity {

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
            "يمكنك طلب وقت إضافي من والدك عبر تطبيق KidGuard.",
            "سيعود التطبيق للعمل تلقائياً بعد انتهاء الجدول.",
            "اطلب من والدك تجديد الصلاحية من مركز الحماية."
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(Color.rgb(2, 6, 23));
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(true);
        }

        String pkg = getIntent().getStringExtra("pkg") != null
                ? getIntent().getStringExtra("pkg") : "";
        String reason = getIntent().getStringExtra("reason") != null
                ? getIntent().getStringExtra("reason") : "BLOCKED_BY_PARENT";
        int idx = reasonIndex(reason);
        String label = resolveLabel(pkg);

        int dp = (int) getResources().getDisplayMetrics().density;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.rgb(2, 6, 23));
        root.setPadding(28 * dp, 40 * dp, 28 * dp, 32 * dp);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars());
                v.setPadding(28 * dp, bars.top + 32 * dp, 28 * dp, bars.bottom + 24 * dp);
                return insets;
            });
        }

        // App icon inside a soft rounded tile
        LinearLayout tile = new LinearLayout(this);
        tile.setGravity(Gravity.CENTER);
        GradientDrawable tileBg = new GradientDrawable();
        tileBg.setColor(Color.rgb(15, 23, 42));
        tileBg.setCornerRadius(28 * dp);
        tile.setBackground(tileBg);
        int tileSize = 88 * dp;
        tile.setLayoutParams(new LinearLayout.LayoutParams(tileSize, tileSize));

        ImageView icon = new ImageView(this);
        android.graphics.drawable.Drawable d = resolveIcon(pkg);
        if (d != null) {
            icon.setImageDrawable(d);
        } else {
            TextView shield = new TextView(this);
            shield.setText("🛡");
            shield.setTextSize(34);
            shield.setGravity(Gravity.CENTER);
            tile.addView(shield);
        }
        if (d != null) {
            int s = 56 * dp;
            tile.addView(icon, new LinearLayout.LayoutParams(s, s));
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

        // Reason chip
        TextView chip = new TextView(this);
        chip.setText(reasonLabel(idx));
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
        hint.setText(hintLabel(idx));
        hint.setTextColor(Color.rgb(148, 163, 184));
        hint.setTextSize(13);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, 18 * dp, 0, 6 * dp);
        hint.setLineSpacing(4 * dp, 1f);
        root.addView(hint);

        TextView disclosure = new TextView(this);
        disclosure.setText("KidGuard يحمي هذا الجهاز بموافقة والدك، ويظهر دائماً في الإشعارات.");
        disclosure.setTextColor(Color.rgb(100, 116, 139));
        disclosure.setTextSize(11);
        disclosure.setGravity(Gravity.CENTER);
        disclosure.setPadding(0, 10 * dp, 0, 26 * dp);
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

    /** Home, not finish(): finishing would land back on the blocked app and loop. */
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

    private String reasonLabel(int idx) {
        return LABELS_AR[Math.max(0, Math.min(idx, LABELS_AR.length - 1))];
    }

    private String hintLabel(int idx) {
        return HINTS_AR[Math.max(0, Math.min(idx, HINTS_AR.length - 1))];
    }

    private String resolveLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(ai);
            return label == null ? pkg : label.toString();
        } catch (Exception e) {
            return pkg;
        }
    }

    private android.graphics.drawable.Drawable resolveIcon(String pkg) {
        try {
            return getPackageManager().getApplicationIcon(pkg);
        } catch (Exception e) {
            return null;
        }
    }
}
