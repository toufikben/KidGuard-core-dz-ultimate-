# تدقيق المنطق القديم — 2026-11-29

> **تحديث v2.1 (commits c44f395, 58033f2):** كل Findings L-1..L-10 عولجت: حذف طبقة الاقتران/المزامنة، صحة حقيقية من الجسر الأصلي، دبوس خريطة غير قابل للسحب، إخفاء المحاكاة في الإنتاج، صفحات بداية، وإزالة ادعاءي «signed PolicyBundle» و`DirectSms`. التطبيق الآن محلي صادق بلا ادعاء مراقبة عن بُعد.

الحكم: البنية الحالية **نموذج محلي أحادي الجهاز** (local demo/simulator). واجهة الأب/الطفل تعمل، لكن لا يوجد نقل بيانات حقيقي بين جهازين. التصميم منطقي كنموذج، **غير صالح كمنتج مراقبة أب/طفل**.

## L-1 [Critical] لا يوجد ربط بين جهازين
`PairingService.ts:22-69` يقرأ/يكتب `localStorage` على نفس الجهاز فقط. `pairWithCode()` (:84-103) يقارن الرمز بالرمز المخزّن محلياً. لا خادم، لا FCM، لا قناة. نتيجة: تثبيت التطبيق على هاتف الطفل وهاتف الأب = لا تصل أي بيانات. رمز الاقتران «دائري» بلا طرف آخر.

## L-2 [Critical] الخادم الخلفي وهمي وغير قابل للاستخدام
`server/index.mjs`:
- POST فقط، يحفظ في `data/events.json`، **لا GET** لتسليم الأحداث للأب.
- لا يتحقق من `Authorization`/`X-KidGuard-Device` إطلاقاً (الرأس يُرسل من `SyncApiService.ts:31-34` ويُتجاهل).
- `Access-Control-Allow-Origin: *`.
- `VITE_API_BASE_URL` غير معرّف في `.env.example` ولا في CI (`build-release.yml`) ⇒ `getBaseUrl()` يرمي دائماً (`SyncApiService.ts:18`) ⇒ كل الأحداث تبقى في طابور فاشل.

## L-3 [High] تحقق الطفل (check-in) مزيّف
`App.tsx:657-661` `handleRespondCheckIn` يستدعي `respondToCheckIn('CONFIRMED')` **من جهة الأب نفسه**. لا توجد قناة ليستجيب الطفل فعلياً. حتى لو وُجدت قناة (L-1)، الواجهة الحالية تسمح للأب بتأكيد التحقق بنفسه.

## L-4 [High] موقع الطفل قابل للتزوير بالسحب
`MapView.tsx:181-190`: دبوس الطفل `draggable: true`، و`onChildLocationChange` (`App.tsx:572-585`) يكتب الإحداثيات الجديدة في `location` ثم `runEvaluation` → `recordLocation` → يصبح «آخر موقع موثوق» بلا تمييز مصدر أو علامة محاكاة. المسار مقصود للاختبار لكنه متاح في الإنتاج.

## L-5 [High] الصحة تعرض حالة غير حقيقية
`HealthMonitorService.ts:51`: `protectionActive: true` ثابت. `updateLastSyncTime()` (:27) لا يُستدعى من أي مكان ⇒ `lastSyncTime` هو وقت creation الـ singleton. `networkConnected` من `navigator.onLine` لا من حالة الخدمة. بطاقات «صحة الحماية» مضلّلة.

## L-6 [High] السياسة الأصلية غير موقّعة
`AppGateService.java:83` يقرأ `JSONObject` ويستخرج `expiresAt` فقط. لا تحقق Ed25519/runtime signature. الوثائق تدّعي «signed PolicyBundle». `PolicyStore.renew()` ينشئ سياسة بلا توقيع. أي تعديل محلي يغيّر الحجب فوراً.

## L-7 [Medium] انتهاء الاقتران صامت
`PairingService.ts:5` `SESSION_TTL_MS = 30 يوماً`. بعدها `isSessionValid()` false ⇒ كل الـ sync يفشل نهائياً بلا تجديد تلقائي أو تنبيه للمستخدم.

## L-8 [Medium] دوال SMS مباشرة غير موجودة أصلاً
`SmsService.ts:10` يسجّل plugin `DirectSms` لكن لا يوجد `DirectSmsPlugin.java` في المشروع. `requestDirectSmsPermission()` سيفشل دائماً. المسار الفعلي الوحيد هو `CONFIRM` (composer) — متسق مع التعليق في `AlertPolicyManager.ts:195` لكن واجهة الصلاحيات قد تُظهر أزراراً وهمية.

## L-9 [Medium] الصفارة التلقائية تخطئ منطق التأكيدات
`instant1mExitEmergency=false` افتراضياً و`exitConfirmationsRequired=3`، لكن زر المحاكاة يستدعي `resetState()` + `runEvaluation()` واحدة (`App.tsx:870-891`) ⇒ حادثة/صفارة فوراً. سلوك الاختبار يتسرب للإنتاج.

## L-10 [Medium] تبديل الأدوار محلي بلا فصل صلاحيات
`handleRoleChange` (`App.tsx:750-754`) يطلب PIN فقط عند العودة لـ PARENT. على جهاز واحد لا يوجد فصل حسابات: من يملك الجهاز يملك كل البيانات. مقبول لنموذج، غير مقبول كمنتج.

## ما هو سليم
-状态机 الحادثة/التحقق (`ProtectionStateService`) متماسك، مع TTL وانتهاء صلاحية محفوظ بعد إعادة التشغيل (مُختبَر على الجهاز TC-19).
- `DecisionEngine` (16/16 test) يطبّق قواعد الجداول/الحجب محلياً بلا شبكة.
- إزالة المايك نهائياً، الإفصاح ثلاثي اللغات، غياب Device Owner/Kiosk — متوافقة مع Play.

## الخلاصة
التصميم **منطقي داخلياً كتطبيق محلي واحد**، لكنه **لا يحقق الوظيفة الأساسية المعلنة** (مراقبة الطفل من جهاز الأب). إصلاح L-1..L-4 يحتاج معمارية سيرفر/قناة + موافقة واضحة + Data safety جديدة — خارج نطاق خطة Pro الحالية، ويُسجّل كديون تقنية حرجة قبل أي إطلاق كمنتج حقيقي.
