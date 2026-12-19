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
    private static final String LANG_KEY = "kidguard_lang";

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
    private static final String[] LABELS_EN = {
            "This app is not allowed by your parent",
            "Your parent blocked this app",
            "Outside this app's allowed hours",
            "Today's time allowance for this app is used up",
            "Protection schedule is active now (sleep/school)",
            "Protection settings expired — your parent must renew them"
    };
    private static final String[] HINTS_EN = {
            "Ask your parent to allow it from the protection centre.",
            "Ask your parent to unblock it from the protection centre.",
            "Come back during the allowed hours, or ask your parent to change them.",
            "You can ask your parent for extra time right now.",
            "The app will work again automatically when the schedule ends.",
            "Ask your parent to renew the settings from the protection centre."
    };
    private static final String[] LABELS_FR = {
            "Cette application n'est pas autorisée par votre parent",
            "Votre parent a bloqué cette application",
            "En dehors des horaires autorisés de cette application",
            "Le temps autorisé aujourd'hui pour cette application est épuisé",
            "La plage de protection est active (sommeil/école)",
            "Les réglages de protection ont expiré — votre parent doit les renouveler"
    };
    private static final String[] HINTS_FR = {
            "Demandez à votre parent de l'autoriser depuis le centre de protection.",
            "Demandez à votre parent de la débloquer depuis le centre de protection.",
            "Revenez pendant les horaires autorisés, ou demandez à votre parent de les modifier.",
            "Vous pouvez demander du temps supplémentaire à votre parent maintenant.",
            "L'application refonctionnera automatiquement à la fin de la plage.",
            "Demandez à votre parent de renouveler les réglages depuis le centre de protection."
    };

    private String pkg = "";
    private int reasonIdx = 1;
    private String lang = "ar";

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
        lang = readLang();
        String label = resolveLabel(pkg);

        int dp = (int) getResources().getDisplayMetrics().density;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.rgb(2, 6, 23));
        root.setPadding(28 * dp, 40 * dp, 28 * dp, 32 * dp);
        // RTL locales must lay the Arabic block screen out right-to-left.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1) {
            root.setLayoutDirection("ar".equals(lang)
                    ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        }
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
        title.setText(tr("هذا التطبيق غير متاح الآن",
                "Cette application n'est pas disponible",
                "This app is not available right now"));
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
            ask.setText(tr("طلب وقت إضافي من الوالد",
                    "Demander du temps supplémentaire",
                    "Ask parent for extra time"));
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
                    Toast.makeText(this, tr("أُرسل الطلب. سيظهر لوالدك في مركز الحماية.",
                                    "Demande envoyée. Votre parent la verra dans le centre de protection.",
                                    "Request sent. Your parent will see it in the protection centre."),
                            Toast.LENGTH_LONG).show();
                    ask.setEnabled(false);
                    ask.setText(tr("تم إرسال الطلب", "Demande envoyée", "Request sent"));
                } else {
                    Toast.makeText(this, tr("تعذّر إرسال الطلب. حاول مرة أخرى.",
                                    "Envoi impossible. Réessayez.",
                                    "Could not send the request. Try again."),
                            Toast.LENGTH_SHORT).show();
                }
            });
            LinearLayout.LayoutParams askParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            askParams.topMargin = 12 * dp;
            root.addView(ask, askParams);
        }

        TextView disclosure = new TextView(this);
        disclosure.setText(tr("KidGuard يحمي هذا الجهاز بموافقة والدك، ويظهر دائماً في الإشعارات.",
                "KidGuard protège cet appareil avec l'accord de votre parent et reste toujours visible dans les notifications.",
                "KidGuard protects this device with your parent's consent and is always visible in the notifications."));
        disclosure.setTextColor(Color.rgb(100, 116, 139));
        disclosure.setTextSize(11);
        disclosure.setGravity(Gravity.CENTER);
        disclosure.setPadding(0, 14 * dp, 0, 22 * dp);
        disclosure.setLineSpacing(3 * dp, 1f);
        root.addView(disclosure);

        Button home = new Button(this);
        home.setText(tr("العودة إلى الشاشة الرئيسية",
                "Retour à l'écran d'accueil",
                "Back to home screen"));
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
        int i = Math.max(0, Math.min(reasonIdx, LABELS_AR.length - 1));
        if ("fr".equals(lang)) return LABELS_FR[i];
        if ("en".equals(lang)) return LABELS_EN[i];
        return LABELS_AR[i];
    }

    private String hintLabel() {
        int i = Math.max(0, Math.min(reasonIdx, HINTS_AR.length - 1));
        if ("fr".equals(lang)) return HINTS_FR[i];
        if ("en".equals(lang)) return HINTS_EN[i];
        return HINTS_AR[i];
    }

    private String tr(String ar, String fr, String en) {
        if ("fr".equals(lang)) return fr;
        if ("en".equals(lang)) return en;
        return ar;
    }

    /** Block-screen language = the language the parent set in KidGuard. */
    private String readLang() {
        try {
            MasterKey key = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            SharedPreferences p = EncryptedSharedPreferences.create(this, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
            String v = p.getString(LANG_KEY, null);
            if ("ar".equals(v) || "fr".equals(v) || "en".equals(v)) return v;
        } catch (Throwable ignored) { }
        return "ar";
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
