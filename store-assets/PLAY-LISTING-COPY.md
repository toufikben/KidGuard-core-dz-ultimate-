# KidGuard — Google Play listing copy (v1.6, code 7)

جاهز للنسخ مباشرة في Play Console. اللغة الافتراضية: العربية. أضف الفرنسية والإنجليزية كترجمات كاملة (لا تترك لغة ناقصة).

> قبل النشر: أكّد حدود الحقول في نموذج Play Console نفسه (القيم أدناه محافظة ومتوافقة مع الإرشادات العامة). لا تستخدم كلمات مثل «لا يمكن إلغاء تثبيته» أو «وضع مخفي» أو «الأفضل/#1» — مخالفة صريحة لسياسة التطبيقات المراقِبة.

## 1) الاسم / App name (≤30)
- ar: `KidGuard — حماية العائلة`
- fr: `KidGuard — Contrôle parental`
- en: `KidGuard — Family Safety`

## 2) وصف قصير / Short description (≤80)
- ar: `تحكم أبوي محلي: حدود وقت، حجب تطبيقات ومواقع، مناطق آمنة وتنبيهات واضحة.`
- fr: `Contrôle parental local : temps d'écran, blocage d'apps et de sites, zones sûres et alertes.`
- en: `Local parental control: screen time, app & web blocking, safe zones, clear alerts.`

## 3) الوصف الكامل / Full description (≤4000)

### العربية
KidGuard أداة تحكم أبوي موجّهة للآباء فقط، للإشراف على أجهزة أطفالهم القاصرين بموافقة واضحة ومعروفة للطفل.

التطبيق يعمل محلياً على الجهاز بقدر الإمكان: سياسة الحماية مخزّنة مشفّرة، وقرارات الحجب تُتخذ على الجهاز دون إرسال سجل التصفّح أو محتوى الشاشة إلى أي خادم.

ما الذي يوفره KidGuard؟
• حدود يومية لكل تطبيق، مع نافذات وقت مسموحة وجداول نوم ومدرسة.
• طلب وقت إضافي من الطفل عبر شاشة حجب واضحة، مع موافقة الوالد أو رفضه من مركز الحماية.
• منتقي تطبيقات مثبّتة بأيقوناتها — لا حاجة لكتابة اسم الحزمة يدوياً.
• فلترة مواقع محلية عبر VPN يعمل على الجهاز فقط: قوائم حجب مخصصة، استثناءات، SafeSearch، وحجب QUIC وDNS المشفّر لتقليل الالتفاف.
• مناطق آمنة (المنزل، المدرسة، النادي) مع تأكيد متعدد قبل أي تنبيه، وعرض آخر موقع موثوق مع عمره ودقته.
• مركز إجراءات استجابة يوفّر مشاركة يدوية لآخر موقع موثوق وتعليمات سلامة، ولا يدّعي منع الاختطاف أو ضمان العثور على طفل.
• إشعار دائم واضح يُظهر الحالة الحقيقية لكل خدمة، مع إيقاف صريح من الوالد في أي وقت. التطبيق لا يخفي نفسه ولا يعمل بصمت.
• إشارات حماية محلية: تثبيت/إزالة التطبيقات، إيقاف البوابة، سحب موافقة VPN، ولقطة حالة الخدمات.
• قفل الشاشة الاختياري (Device Admin بصلاحية force-lock فقط) بقرار الوالد، دون مسح بيانات أو سياسات كلمات مرور.
• حماية إعدادات الوالد برمز PIN مشفّر (PBKDF2) مع قفل مؤقت بعد المحاولات الفاشلة.
• عمل Offline-first مع طابور أحداث محلي وإعادة محاولة عند عودة الاتصال.
• تصدير بيانات منقّح وحذف كامل للبيانات المحلية من الإعدادات.

الخصوصية والشفافية:
KidGuard يستخدم Accessibility لقراءة اسم التطبيق في المقدمة فقط — لا يقرأ نصوص الشاشة أو الرسائل أو كلمات المرور. يستخدم UsageStats لجمع مدة الاستخدام اليومية الإجمالية فقط. يستخدم الموقع لتنبيهات المناطق الآمنة فقط. لا يتم بيع أو مشاركة البيانات مع أطراف ثالثة.

مهم: KidGuard ليس نظام تتبّع سري ولا بديلاً عن الاتصال بالشرطة أو خدمات الطوارئ. إذا اشتبهت باختفاء طفل أو خطر حقيقي، اتصل بالجهات المختصة فوراً.

للحصول على تفاصيل الأذونات والإفصاحات، راجع قسم «الإقرارات» في صفحة التطبيق أو تواصل معنا.

### Français
KidGuard est un outil de contrôle parental destiné uniquement aux parents surveillant l'appareil de leur enfant mineur, de façon visible et consenti.

L'essentiel du traitement est local : la stratégie est chiffrée et les décisions de blocage sont prises sur l'appareil, sans envoyer l'historique de navigation ni le contenu de l'écran à un serveur.

• Limites quotidiennes par application, plages horaires autorisées et plannings sommeil/école.
• Demande de temps supplémentaire depuis l'écran de blocage, avec accord ou refus du parent dans le centre de protection.
• Sélecteur d'applications installées avec icônes — aucun nom de paquet à saisir.
• Filtrage web local via un VPN uniquement local : listes personnalisées, exceptions, SafeSearch, blocage de QUIC et DNS chiffré.
• Zones sûres (maison, école, club) avec confirmation multiple avant alerte, et dernier point fiable avec âge et précision.
• Centre de réponse : partage manuel du dernier point fiable et conseils de sécurité, sans prétendre empêcher un enlèvement.
• Notification permanente affichant l'état réel de chaque service, avec arrêt explicite par le parent. Aucune dissimulation.
• Signaux locaux : installation/suppression d'apps, arrêt du service, révocation VPN et état des services.
• Verrouillage d'écran optionnel (Device Admin, force-lock uniquement), décidé par le parent, sans effacement de données.
• Réglages parents protégés par PIN chiffré (PBKDF2) avec verrouillage temporaire après échecs.
• Fonctionnement hors ligne avec file d'attente et reprise à la reconnexion.
• Export de données expurgé et suppression complète des données locales.

Confidentialité : l'Accessibility ne lit que le nom de l'application au premier plan — ni texte d'écran, ni messages, ni mots de passe. UsageStats ne fournit que la durée quotidienne agrégée. La localisation sert uniquement aux alertes de zones sûres. Aucune donnée n'est vendue ni partagée avec des tiers.

KidGuard n'est pas un outil de surveillance secrète ni un substitut aux services d'urgence. En cas de danger réel, contactez immédiatement les autorités.

### English
KidGuard is a parental-control tool for parents supervising their minor child's device, with visible and explicit consent.

Most processing stays on-device: the policy is encrypted and blocking decisions are made locally, with no browsing history or screen content sent to any server.

• Daily per-app limits, allowed time windows, and bedtime/school schedules.
• Extra-time request from the block screen, approved or denied by the parent in the protection center.
• Installed-app picker with icons — no manual package-name entry.
• Local web filtering through an on-device VPN: custom block lists, exceptions, SafeSearch, QUIC and encrypted-DNS blocking.
• Safe zones (home, school, club) with multi-signal confirmation before an alert, and last known location with age and accuracy.
• Response center with manual sharing of the last reliable location and safety guidance; no claim of preventing abduction.
• Persistent notification showing the real state of each service, with an explicit parent stop action. Never hidden.
• Local protection signals: app install/removal, gate disabled, VPN revoked, and a service-health snapshot.
• Optional screen lock (Device Admin, force-lock only), parent-initiated, with no data wipe or password policy.
• Parent settings protected by an encrypted PIN (PBKDF2) with temporary lockout after failures.
• Offline-first event queue with retry on reconnect.
• Redacted data export and full local-data deletion.

Privacy: Accessibility reads only the foreground app name — never screen text, messages, or passwords. UsageStats provides only aggregate daily duration. Location is used solely for safe-zone alerts. No data is sold or shared with third parties.

KidGuard is not a covert tracking tool and does not replace emergency services. If you suspect real danger, contact local authorities immediately.

## 4) الكلمات المفتاحية / Tags (ASO)
العربية: حماية الاطفال، تحكم ابوي، حد وقت الشاشة، حجب تطبيقات، فلترة مواقع، مناطق آمنة، تتبع موقع الطفل، بحث آمن
Français: contrôle parental, temps d'écran, blocage applications, zones sûres, filtration web
English: parental control, screen time, app blocker, safe zones, web filter, family safety

## 6) KidGuard Pro — الاشتراك (v2.0)

### العربية
KidGuard Pro يضيف ميزات متقدمة للآباء: مناطق آمنة غير محدودة، جداول متقدمة، نطاقات SafeSearch مخصصة، تصدير خط الحادثة، سجل إشارات موسّع، وثيمات/تسمية الطفل. الحماية الأساسية (الموقع، SOS، المناطق الثلاث الأولى، حجب التطبيقات، فلترة المواقع، طلب التحقق، أرقام الطوارئ) تعمل مجاناً دائماً. تجربة مجانية 21 يوماً من أول تشغيل. بعدها: شهري، سنوي، أو دائم (مرة واحدة). الإلغاء في أي وقت من إعدادات Play Store. زر «استعادة المشتريات» متاح داخل التطبيق. عند انتهاء الاشتراك تُحفظ بياناتك ولا تُحذف، وتصبح الإضافات المتقدمة للقراءة فقط.

### Français
KidGuard Pro ajoute des fonctions avancées : zones sûres illimitées, plannings avancés, domaines SafeSearch personnalisés, export de la chronologie, historique étendu et thèmes. La protection de base reste gratuite. Essai gratuit de 21 jours, puis mensuel, annuel ou à vie (achat unique). Annulation à tout moment dans les paramètres Play Store. « Restaurer les achats » disponible dans l’application. À l’expiration, vos données sont conservées et les fonctions avancées deviennent accessibles en lecture seule.

### English
KidGuard Pro adds advanced extras: unlimited safe zones, advanced schedules, custom SafeSearch domains, incident timeline export, extended event history, and themes. Core protection stays free forever. Free 21-day trial, then monthly, yearly, or lifetime (one-time). Cancel anytime in Play Store settings. Restore purchases is available in-app. When the subscription ends, your data is kept and advanced extras become read-only.

## 7) ما يجب ألا يظهر في الوصف أو لقطات الشاشة
- «غير قابل لإلغاء التثبيت» / «لا يمكن تعطيله» / «وضع مخفي» / «تجسس».
- «الأفضل» أو «رقم 1» أو وعود بمنع الاختطاف أو العثور المؤكد على طفل مفقود.
- روابط APK خارج Google Play أو إصدارات «أقوى» من المتجر.
- صور أطفال أو صياغة طفولية في لقطات الشاشة — الجمهور المستهدف 18+ (الآباء).
