package com.kidguard.app;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Calm, explanatory block screen (R3 §9). Never a threat, never a trap. */
public class BlockActivity extends Activity {

    private static final String[] REASONS_AR = {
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

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(Color.rgb(15, 23, 42));
        }

        String pkg = getIntent().getStringExtra("pkg") != null
                ? getIntent().getStringExtra("pkg") : "";
        String reason = getIntent().getStringExtra("reason") != null
                ? getIntent().getStringExtra("reason") : "BLOCKED_BY_PARENT";
        String label = resolveLabel(pkg);

        int dp = (int) getResources().getDisplayMetrics().density;
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.rgb(15, 23, 42));
        root.setPadding(24 * dp, 32 * dp, 24 * dp, 32 * dp);

        TextView icon = new TextView(this);
        icon.setText("🛡");
        icon.setTextSize(40);
        icon.setGravity(Gravity.CENTER);
        root.addView(icon);

        TextView title = new TextView(this);
        title.setText("هذا التطبيق غير متاح الآن");
        title.setTextColor(Color.rgb(248, 250, 252));
        title.setTextSize(20);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, 16 * dp, 0, 8 * dp);
        root.addView(title);

        TextView appName = new TextView(this);
        appName.setText(label);
        appName.setTextColor(Color.rgb(96, 165, 250));
        appName.setTextSize(16);
        appName.setGravity(Gravity.CENTER);
        root.addView(appName);

        TextView detail = new TextView(this);
        detail.setText(reasonLabel(reason));
        detail.setTextColor(Color.rgb(203, 213, 225));
        detail.setTextSize(14);
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, 24 * dp, 0, 8 * dp);
        root.addView(detail);

        TextView hint = new TextView(this);
        hint.setText("يمكنك طلب وقت إضافي من والدك عبر تطبيق KidGuard.");
        hint.setTextColor(Color.rgb(148, 163, 184));
        hint.setTextSize(12);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, 4 * dp, 0, 24 * dp);
        root.addView(hint);

        Button back = new Button(this);
        back.setText("رجوع");
        back.setBackgroundColor(Color.rgb(37, 99, 235));
        back.setTextColor(Color.WHITE);
        back.setMinHeight(48 * dp);
        back.setOnClickListener(v -> finish());
        root.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        setContentView(root);
    }

    @Override
    public void onBackPressed() {
        // Returning would immediately reopen the blocked app; go home instead.
        finish();
    }

    private String resolveLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return pm.getApplicationLabel(ai).toString();
        } catch (Exception e) {
            return pkg;
        }
    }

    private String reasonLabel(String reason) {
        for (int i = 0; i < REASONS_AR.length; i++) {
            if (REASONS_AR[i].equals(reason)) return LABELS_AR[i];
        }
        return LABELS_AR[1];
    }
}
