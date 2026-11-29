# حالة التنفيذ — Phase 0 + Phase 1 + نواة Phase 2/3

التاريخ: 28 نوفمبر 2026

## ما نُفّذ فعلياً في الكود ✅

### Phase 0 — الإطفاء الحريقي
| البند | الحالة | الملف |
|---|---|---|
| `allowBackup=false` + dataExtractionRules | ✅ | `AndroidManifest.xml`, `res/xml/data_extraction_rules.xml` |
| `usesCleartextTraffic=false` + networkSecurityConfig | ✅ | Manifest + `network_security_config.xml` |
| حذف `DirectSmsPlugin.java` | ✅ | حُذف |
| حذف CAMERA / RECORD_AUDIO / STORAGE / MODIFY_AUDIO_SETTINGS | ✅ | Manifest |
| PIN PBKDF2-HMAC-SHA256 (210k) + salt + constant-time + rate limit | ✅ | `src/services/SecurityUtils.ts` |
| هجرة تلقائية من `localStorage` إلى مخزن مشفّر | ✅ | `src/services/SecureStore.ts` + `App.tsx` |
| `isMonitoringTool=child_monitoring` + `isAccessibilityTool=false` | ✅ | Manifest |

### Phase 1 — الأساس الأصلي
| البند | الحالة | الملف |
|---|---|---|
| مخزن مشفر عبر Android Keystore (AES-256-GCM/SIV) | ✅ | `KidGuardSecurePlugin.java` |
| Bridge للتحكم بالـ VPN وفحص حالة الـ gate | ✅ | `KidGuardControlPlugin.java`, `GateStatusPlugin.java` |
| BootReceiver يعيد تشغيل الخدمة عند الإقلاع/التحديث مع إشعار مرئي | ✅ | `BootReceiver.java`, Manifest |
| موافقة VPN إلزامية عبر مربع حوار النظام قبل تشغيل النفق | ✅ | `KidGuardControlPlugin.java` |
| فحص حالة Accessibility + زر فتح إعدادات النظام من الواجهة | ✅ | `GateStatusPlugin.java`, `ProtectionCenter.tsx` |
| FGS بأنواع صحيحة (location\|specialUse) + إشعار VPN دائم | ✅ | `AndroidManifest.xml`, `KidGuardForegroundService.java`, `KidGuardVpnService.java` |
| إزالة `setExact` غير المصرّح به (استُبدل بـ inexact) | ✅ | `KidGuardForegroundService.java` |

### Phase 2/3 — نواة حجب التطبيقات والمواقع
| البند | الحالة | الملف |
|---|---|---|
| نموذج السياسة (apps/windows/schedules/webFilter) | ✅ | `src/types/protection.ts` |
| محرك قرار حتمي قابل للاختبار (12 اختبار ناجح) | ✅ | `src/services/DecisionEngine.ts`, `tests/decision-engine.test.ts` |
| تخزين السياسة + تجديد تلقائي بعد 30 يوماً | ✅ | `src/services/PolicyStore.ts` |
| AccessibilityService يقرأ اسم الحزمة فقط، بلا محتوى شاشة | ✅ | `AppGateService.java`, `res/xml/app_gate_config.xml` |
| شاشة حجب هادئة وصادقة + زر رجوع | ✅ | `BlockActivity.java` |
| VpnService محلي: DNS sinkhole + NXDOMAIN + منع DoH/QUIC | ✅ | `KidGuardVpnService.java` |
| واجهة «مركز الحماية» (تبويبات: تطبيقات/مواقع/جداول/بوابة) | ✅ | `src/components/ProtectionCenter.tsx` |
| تصميم Swiss/Minimal + ألوان #2563EB/#059669 + SVG icons | ✅ | `src/components/ui/primitives.tsx` |
| إفصاح شفاف داخل التطبيق | ✅ | ProtectionCenter + store doc |

## التحقق ✅ (نُفّذ فعلياً، 28 نوفمبر 2026)
- `npm run lint` (tsc --noEmit): نجح
- `npm test` (اختبارات core): نجحت
- `npx tsx tests/decision-engine.test.ts`: 12/12 نجحت
- `npm run build`: نجح (571 kB main bundle)
- `npx cap sync android`: نجح
- `gradlew compileDebugJavaWithJavac` (JDK 21): **BUILD SUCCESSFUL** (84 task)

## ما أُنجز لاحقاً (بعد فحص الجهاز 28 نوفمبر)
- UsageStatsManager عبر `KidGuardUsagePlugin` أصلي: إجمالي وقت الاستخدام اليومي
  يُعرض داخل بطاقة كل تطبيق، ويُستخدم في `AppGateService` لتطبيق الحد اليومي
  والوقت الإضافي (مع فشل آمن مفتوح عند غياب الإذن). إقرار الاستخدام مضاف للـ Play Console.
- ربط `BLOCK_INTERNET_ONLY` بـ VPN المحلي: `App.tsx` يبدأ/يوقف النفق عند تطابق
  الجدول، و`KidGuardVpnService` يسقط كل الحزم أثناء الجدول.
- إصلاح خلل حقيقي: النفق كان يقرأ السياسة من تخزين غير مشفّر بينما `PolicyStore`
  يكتب في `EncryptedSharedPreferences` — النطاقات المخصصة لم تُطبّق أبداً.
- استبدال `window.prompt` لنقطة دخول PIN بحوار داخل التطبيق (متوافق مع WebView).
- زر رجوع أندرويد يتنقل داخل التطبيق بدل إغلاقه فجأة.
- إزالة مسافتين زائدتين من قائمة النطاقات المحجوبة (`porn.com`, `adult.com`).
- SafeSearch CNAME rewrite محلي في النفق: استعلامات Google/Bing/YouTube/DuckDuckGo
  تُجاب محلياً بـ CNAME+A يشيران إلى نقاط البحث الآمنة — لا وكيل، لا سجلات، لا إرسال للخارج.
- 14/14 اختبار DecisionEngine، منها اختبارات جديدة للجدول والحد اليومي.
- R5 محلي (بلا خادم): `PackageWatchReceiver` يرصد التثبيت/الإزالة/التحديث من
  بث `PACKAGE_ADDED`/`PACKAGE_REMOVED` (بلا `QUERY_ALL_PACKAGES`)، ويُسجّل
  إيقاف البوابة (`onUnbind`) وسحب VPN (`onRevoke`) في المخزن المشفّر، ويعرضها
  مركز الحماية تحت «إشارات الحماية» مع لقطة حالة الخدمات وعدّاد الإقلاع.
- Device Admin اختياري بقفل الشاشة فقط (`<force-lock/>`) عبر `KidGuardAdminPlugin`،
  بتفعيل صريح من حوار Android — لا مسح بيانات ولا سياسة كلمات مرور.

## تحديثات ما بعد الإصدار 1.5 (نوفمبر 2026)
- منتقي تطبيقات أصلي بالأيقونات (`KidGuardAppsPlugin`) بدل كتابة اسم الحزمة يدوياً.
  يستخدم `<queries>` لـ MAIN/LAUNCHER فقط — لا `QUERY_ALL_PACKAGES`.
- شاشة حجب مُعاد تصميمها: اسم التطبيق + الأيقونة + السبب + تلميح واضح + زر
  «طلب وقت إضافي». طلبات الوقت تُحفظ مشفّرة ويوافق عليها الوالد في تبويب التطبيقات.
- إصلاح ترتيب حرج: كانت شاشة الحجب تُعرض قبل الرجوع للرئيسية فتُدفع للخلف فوراً.
- انتهاء الوقت الإضافي يومياً في ثلاثة مسارات (واجهة، DecisionEngine، البوابة الأصلية).
- إشعار موحّد يعرض الحالة الحقيقية لكل خدمة مع زر إيقاف صادق وتسجيل الحدث.
- قفل PIN بعد المحاولات الفاشلة أصبح محفوظاً — إعادة تشغيل التطبيق لا تُلغيه.
- نافذة سماح PIN لمدة 60 ثانية فقط بدل فتح دائم لكل الإجراءات المحمية.
- نقل سياسة التنبيهات والمناطق الآمنة والدور واللغة إلى المخزن المشفّر؛
  تصدير/حذف الخصوصية أصبحا غير متزامنين ويشملان المفاتيح المشفّرة.
- 15/15 اختبار DecisionEngine + اختبار قفل PIN في `core.test.ts`.
- الإصدار 1.6 (versionCode 7).

## تحديثات ما بعد الإصدار 1.6 (نوفمبر 2026)
- إزالة زر «تسجيل صوت طوارئ» نهائياً من الواجهة والترجمات والخدمة: الميزة كانت معطّلة
  أصلاً (لا إذن `RECORD_AUDIO` في Manifest) وتخالف سياسة الخصوصية/Play (تسجيل صوت الطفل).
- توحيد مفتاح اليوم `YYYY-MM-DD` بين الواجهة والبوابة الأصلية — كان الوقت الإضافي
  ينتهي فوراً في الأيام ذات الشهر/اليوم أحادي الرقم. اختبار انحدار رقم 16 يمنع عودته.
- مركز الاستجابة أصبح ثلاثي اللغات (ar/fr/en)، ويوفّر أرقام الطوارئ مع تنبيه
  «الأرقام تختلف حسب البلد»، فتح الخرائط، وتصدير خط زمني للحادثة (محلي فقط).
- بدء/إغلاق حادثة يدوي من لوحة الوالد، وعرض حالة `EXPIRED` لطلب التحقق
  بعد انتهاء مهلته دون انتظار رد الطفل.
- 16/16 اختبار DecisionEngine، `npm test` و`npm run lint` ناجحة.
- وثائق المتجر: `PLAY-LISTING-COPY.md` (ar/fr/en)، `metadata.json` مصحّح،
  سياسة خصوصية محدّثة، ودليل `README-CAPTURE.md` للقطات الشاشة الجديدة.
- القطع الأثرية في `store-assets/` ما زالت من واجهة قديمة ويجب إعادة التقاطها
  من نسخة 1.6 على الجهاز قبل الرفع.

## ما لم يُنجز بعد (مراحل لاحقة)
- مراقبة التثبيت/FCM heartbeat عبر خادم (النسخة الحالية محلية بالكامل: الغياب
  يُكتشف من حالة الخدمات وإشارات الإزالة، لا من نبض شبكي).
- رفع AAB الموقّع إلى Play Console (تم البناء في Actions فقط).
- فيديو إفصاح Accessibility + رفع إقرارات Console.
- رفع AAB الموقّع إلى Play Console (تم البناء في Actions فقط).

## ملاحظة أمان مهمة
النفق يحجب `udp/443` كلياً (QUIC) — قد يؤثر على بعض التطبيقات التي لا ترجع
تلقائياً إلى TCP. راقب ذلك أثناء الاختبار الميداني وعدّل إن لزم.
