import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  LayoutGrid,
  Globe2,
  CalendarClock,
  ShieldCheck,
  Plus,
  Trash2,
  Lock,
  Fingerprint,
  WifiOff,
  Clock3,
  Check,
  AlertTriangle,
  RefreshCw,
  Info,
  ShieldAlert,
} from 'lucide-react';
import {
  AppCategory,
  AppRule,
  BlockEvent,
  FilterCategory,
  PolicyBundle,
  Schedule,
  TimeWindow,
} from '../types/protection';
import { defaultPolicy, blockReasonLabel } from '../services/DecisionEngine';
import { PolicyStore } from '../services/PolicyStore';
import { checkPinGate } from '../services/SecurityUtils';
import { autoApplyBlocks, guessCategory, InstalledApp } from '../services/AppPolicyAutoBlock';
import {
  hasNative,
  KidGuardAdmin,
  KidGuardApps,
  KidGuardGate,
  KidGuardUsage,
  KidGuardWatch,
} from '../services/nativeBridge';
import { AppBlockManager } from './AppBlockManager';
import { Badge, Button, Card, EmptyState, Field, Toggle, inputClass } from './ui/primitives';

type Lang = 'ar' | 'fr' | 'en';
type Tab = 'apps' | 'web' | 'schedules' | 'gate';

const CATEGORY_LABELS: Record<Lang, Record<AppCategory, string>> = {
  ar: {
    GAME: 'ألعاب', SOCIAL: 'تواصل اجتماعي', VIDEO: 'فيديو', EDUCATION: 'تعليم',
    COMMUNICATION: 'اتصالات', SYSTEM: 'نظام', OTHER: 'أخرى',
  },
  fr: {
    GAME: 'Jeux', SOCIAL: 'Réseaux', VIDEO: 'Vidéo', EDUCATION: 'Éducation',
    COMMUNICATION: 'Communication', SYSTEM: 'Système', OTHER: 'Autre',
  },
  en: {
    GAME: 'Games', SOCIAL: 'Social', VIDEO: 'Video', EDUCATION: 'Education',
    COMMUNICATION: 'Communication', SYSTEM: 'System', OTHER: 'Other',
  },
};

// Prominent disclosure shown *before* the parent consents to the two
// sensitive capabilities. Google Play requires an in-app, affirmative
// disclosure for the Accessibility service and for the local VPN; both are
// the same wording used in the store listing so the two can never drift.
const PROMINENT: Record<Lang, Record<'vpn' | 'accessibility', { title: string; body: string; bullet: string }>> = {
  en: {
    vpn: {
      title: 'Before you turn on web filtering',
      body: 'KidGuard creates a VPN connection that stays entirely on this device.',
      bullet: 'It is used only to filter web domains (adult content, your custom block lists and SafeSearch). No browsing history leaves the device and no remote tunnel is created. You can turn it off at any time.',
    },
    accessibility: {
      title: 'Before you enable app blocking',
      body: 'KidGuard uses Android’s Accessibility service to detect when a restricted app is opened and to show the block screen according to your rules.',
      bullet: 'It reads only the name of the foreground app — never screen text, messages or passwords. You can turn it off at any time in Android Settings → Accessibility.',
    },
  },
  ar: {
    vpn: {
      title: 'قبل تفعيل فلترة المواقع',
      body: 'ينشئ KidGuard اتصال VPN يبقى على هذا الجهاز بالكامل.',
      bullet: 'يُستخدم فقط لفلترة نطاقات المواقع (محتوى للبالغين، قوائم الحجب المخصصة، SafeSearch). لا يغادر سجل التصفّح الجهاز ولا يُنشأ نفق بعيد. يمكنك إيقافه في أي وقت.',
    },
    accessibility: {
      title: 'قبل تفعيل حجب التطبيقات',
      body: 'يستخدم KidGuard خدمة إمكانية الوصول في أندرويد لاكتشاف فتح تطبيق محجوب وإظهار شاشة الحجب وفق قواعدك.',
      bullet: 'يقرأ فقط اسم التطبيق في المقدمة — لا نصوص الشاشة ولا الرسائل ولا كلمات المرور. يمكنك إيقافه في أي وقت من إعدادات أندرويد ← إمكانية الوصول.',
    },
  },
  fr: {
    vpn: {
      title: 'Avant d’activer le filtrage web',
      body: 'KidGuard crée une connexion VPN qui reste entièrement sur cet appareil.',
      bullet: 'Elle sert uniquement à filtrer des domaines (contenu adulte, vos listes de blocage et SafeSearch). Aucun historique ne quitte l’appareil et aucun tunnel distant n’est créé. Vous pouvez la désactiver à tout moment.',
    },
    accessibility: {
      title: 'Avant d’activer le blocage des applications',
      body: 'KidGuard utilise le service d’accessibilité Android pour détecter l’ouverture d’une application restreinte et afficher l’écran de blocage selon vos règles.',
      bullet: 'Il lit uniquement le nom de l’application au premier plan — jamais le texte de l’écran, les messages ni les mots de passe. Vous pouvez le désactiver à tout moment dans Paramètres Android → Accessibilité.',
    },
  },
};

const FILTER_LABELS: Record<Lang, Record<FilterCategory, string>> = {
  ar: {
    PORNOGRAPHY: 'إباحية ومحتوى للبالغين', ADS_TRACKING: 'إعلانات وتتبّع',
    GAMBLING: 'مقامرة', VIOLENCE: 'عنف', FILE_SHARING: 'مشاركة ملفات',
    DATING: 'مواعدة', ONLINE_GAMES: 'ألعاب أونلاين',
  },
  fr: {
    PORNOGRAPHY: 'Contenu adulte', ADS_TRACKING: 'Publicité et pistage',
    GAMBLING: 'Jeux d’argent', VIOLENCE: 'Violence', FILE_SHARING: 'Partage de fichiers',
    DATING: 'Rencontres', ONLINE_GAMES: 'Jeux en ligne',
  },
  en: {
    PORNOGRAPHY: 'Adult content', ADS_TRACKING: 'Ads & tracking',
    GAMBLING: 'Gambling', VIOLENCE: 'Violence', FILE_SHARING: 'File sharing',
    DATING: 'Dating', ONLINE_GAMES: 'Online games',
  },
};

const L = {
  ar: {
    title: 'مركز الحماية', subtitle: 'إدارة ما يمكن لطفلك فتحه ومشاهدته',
    apps: 'التطبيقات', web: 'المواقع', schedules: 'الجداول', gate: 'البوابة',
    appsTitle: 'حجب التطبيقات ووقت الاستخدام',
    appsHint: 'اختر وضع القائمة، ثم حدّد لكل تطبيق وقته اليومي ونوافذه المسموحة.',
    advancedTitle: 'حدود الوقت لكل تطبيق',
    advancedHint: 'يظهر هنا فقط التطبيقات التي لها حد يومي أو نافذة وقت. الحجب نفسه يُدار من القائمة أعلاه.',
    modeTitle: 'الوضع الافتراضي',
    modeHint: '«السماح للجميع» يبقي كل تطبيق متاحاً إلا ما تحجبه. «حجب الجميع» يسمح فقط بما لم تحجبه.',
    addLimit: 'أضف حدّاً لتطبيق', addLimitPick: 'اختر تطبيقاً...',
    removeLimit: 'إزالة الحد',
    noLimits: 'لا توجد حدود زمنية بعد', noLimitsHint: 'التطبيقات بدون حد متاحة دائماً (إلا إن كانت محجوبة).',
    limitNeedsUsage: 'الحد اليومي يتطلب صلاحية «الاستخدام». لن يُحسب الوقت قبل منحها.',
    allowAll: 'السماح للجميع إلا المحجوب', allowOnly: 'حجب الجميع إلا المسموح',
    noSchedules: 'لا توجد جداول بعد',
    dailyLimit: 'الحد اليومي (دقيقة)', unlimited: 'بلا حد',
    windows: 'النوافذ المسموحة', addWindow: 'إضافة نافذة',
    from: 'من', to: 'إلى', days: 'الأيام',
    saved: 'تم الحفظ', saveFailed: 'تعذّر الحفظ على الجهاز — حاول مجدداً', gateChecking: 'جاري التحقق من حالة الخدمة…', healthPending: 'غير معروف بعد', invalidDomain: 'صيغة نطاق غير صالحة', blocked: 'محجوب', allowed: 'مسموح', bonus: 'وقت إضافي اليوم',
    bonusTitle: 'طلبات وقت إضافي', bonusHint: 'طلبات واردة من شاشة الحجب على هذا الجهاز.',
    bonusApprove: 'موافقة', bonusDeny: 'رفض', bonusGranted: 'تم منح الوقت', bonusEmpty: 'لا توجد طلبات معلّقة',
    webTitle: 'فلترة المواقع', webHint: 'تحدث محلياً على الجهاز — لا يُرسل أي سجل تصفّح إلينا.',
    domain: 'نطاق', addDomain: 'إضافة نطاق', removeDomain: 'حذف النطاق', blockedDomains: 'نطاقات محجوبة',
    allowedDomains: 'نطاقات مسموحة (استثناء)', safeSearch: 'فرض البحث الآمن',
    blockDoh: 'حجب DNS المشفّر (DoH)', blockQuic: 'حجب QUIC لمنع الالتفاف',
    sensitive: 'حسّاس — لا يُطفأ', scheduleTitle: 'الجداول الزمنية',
    scheduleHint: 'يعمل الجدول تلقائياً عند فتح أي تطبيق — لا يحتاج منبّهاً دقيقاً.',
    bed: 'النوم', school: 'المدرسة', addSchedule: 'جدول جديد',
    name: 'الاسم', behavior: 'السلوك', blockAll: 'حجب كل التطبيقات',
    blockExcept: 'حجب الكل إلا المسموح', internetOnly: 'قطع الإنترنت فقط',
    noLimitCounting: 'لا يحتسب من الوقت المحدد',
    scheduleOn: 'مفعّل', scheduleOff: 'موقوف',
    pauseSchedule: 'أوقف جدول',
    resumeSchedule: 'فعّل جدول',
    deleteSchedule: 'احذف جدول',
    gateTitle: 'بوابة الوالد', gateHint: 'تحمي الإعدادات ببصمة الجهاز أو رمز PIN.',
    biometrics: 'بصمة / قفل الجهاز', pin: 'رمز PIN', setPin: 'تعيين PIN',
    verifyPin: 'تحقق', pinOk: 'تم التحقق', pinBad: 'رمز غير صحيح',
    lockout: 'محاولات كثيرة — انتظر قليلاً', events: 'محاولات الحجب',
    noEvents: 'لا توجد محاولات حجب مسجّلة',
    disclosureTitle: 'إفصاح شفاف', disclosure: 'يستخدم KidGuard إمكانية الوصول لمنع فتح التطبيقات المحجوبة بناءً على إعداداتك، واتصال VPN محلي لفلترة المواقع على الجهاز. لا تتم قراءة محتوى الشاشة ولا إرسال سجل التصفح.',
    policyExpiry: 'صلاحية السياسة', renew: 'تجديد 30 يوماً', noExpiry: 'بلا انتهاء',
    mode: 'الوضع', category: 'الفئة', label: 'الاسم',
    usage: 'وقت الاستخدام اليوم', usagePermission: 'الوصول إلى إحصائيات الاستخدام',
    usagePermissionHint: 'يسمح للوالد بتطبيق الحد اليومي على التطبيقات. يُقرأ إجمالي الوقت فقط — لا تُقرأ محتويات الشاشة.',
    usageGrant: 'منح الإذن', usageGranted: 'ممنوح', usageOpenSettings: 'فتح الإعدادات',
    usageMinutes: (n: number) => `${n} دقيقة اليوم`, usageUnknown: 'الوقت غير متاح',
    scheduleHint2: 'قطع الإنترنت فقط يعمل عبر VPN المحلي عند تفعيل فلترة المواقع.',
    watchTitle: 'إشارات الحماية (رصد محلي)',
    watchHint: 'تثبيت/إزالة التطبيقات، وسحب صلاحيات الحماية. رصد محلي فقط — القرار لك.',
    watchEmpty: 'لا توجد إشارات جديدة',
    watchClear: 'مسح السجل',
    healthTitle: 'حالة الخدمات الآن',
    healthGate: 'حجب التطبيقات',
    healthUsage: 'إحصاءات الاستخدام',
    healthVpn: 'فلترة المواقع (VPN)',
    healthDev: 'وضع المطوّر مفعّل',
    healthUnknown: 'تثبيت من مصادر غير معروفة مفعّل',
    on: 'يعمل', off: 'متوقف', warn: 'انتبه',
    adminTitle: 'قفل الشاشة عن بُعد (اختياري)',
    adminHint: 'يُفعّل بإذن صريح من إعدادات Android. الصلاحية الوحيدة: قفل الشاشة. لا مسح بيانات ولا تغيير كلمة مرور.',
    adminEnable: 'تفعيل', adminActive: 'مفعّل', adminLock: 'قفل الشاشة الآن',
    watchTypes: {
      PACKAGE_INSTALLED: 'تثبيت تطبيق',
      PACKAGE_REMOVED: 'إزالة تطبيق',
      PACKAGE_UPDATED: 'تحديث تطبيق',
      GATE_DISABLED: 'إيقاف بوابة الحجب',
      VPN_REVOKED: 'إيقاف فلترة المواقع',
    } as Record<string, string>,
  },
  fr: {
    title: 'Centre de protection', subtitle: 'Gérez ce que votre enfant peut ouvrir et voir',
    apps: 'Applications', web: 'Sites web', schedules: 'Plannings', gate: 'Accès parent',
    appsTitle: 'Blocage des apps et temps d’écran',
    appsHint: 'Choisissez un mode, puis définissez la limite quotidienne et les plages autorisées.',
    advancedTitle: 'Limites de temps par application',
    advancedHint: 'Seules les applis avec une limite ou une plage horaire apparaissent ici. Le blocage se gère dans la liste ci-dessus.',
    modeTitle: 'Mode par défaut',
    modeHint: '« Tout autoriser » laisse chaque appli disponible sauf celles que vous bloquez. « Tout bloquer » n’autorise que ce que vous ne bloquez pas.',
    addLimit: 'Ajouter une limite', addLimitPick: 'Choisir une application...',
    removeLimit: 'Retirer la limite',
    noLimits: 'Aucune limite de temps', noLimitsHint: 'Une appli sans limite reste disponible, sauf si elle est bloquée.',
    limitNeedsUsage: 'La limite quotidienne nécessite l’accès « Utilisation ». Le temps ne sera pas compté avant.',
    allowAll: 'Tout autoriser sauf la liste', allowOnly: 'Tout bloquer sauf la liste',
    noApps: 'Aucune application gérée',
    noSchedules: 'Aucun planning pour l’instant',
    dailyLimit: 'Limite quotidienne (min)', unlimited: 'Sans limite',
    windows: 'Plages autorisées', addWindow: 'Ajouter une plage',
    from: 'De', to: 'À', days: 'Jours', saved: 'Enregistré', saveFailed: 'Échec de l’enregistrement sur l’appareil — réessayez', gateChecking: 'Vérification de l’état du service…', healthPending: 'Pas encore connu', invalidDomain: 'Format de domaine invalide',
    blocked: 'Bloquée', allowed: 'Autorisée', bonus: 'Temps bonus aujourd’hui',
    bonusTitle: 'Demandes de temps bonus', bonusHint: 'Demandes venant de l’écran de blocage de cet appareil.',
    bonusApprove: 'Accepter', bonusDeny: 'Refuser', bonusGranted: 'Temps accordé', bonusEmpty: 'Aucune demande en attente',
    webTitle: 'Filtrage web', webHint: 'Filtrage local — aucun historique n’est envoyé.',
    domain: 'Domaine', addDomain: 'Ajouter un domaine', removeDomain: 'Supprimer le domaine', blockedDomains: 'Domaines bloqués',
    allowedDomains: 'Domaines autorisés (exception)', safeSearch: 'Recherche sécurisée',
    blockDoh: 'Bloquer DNS chiffré (DoH)', blockQuic: 'Bloquer QUIC',
    sensitive: 'Sensible — ne pas désactiver', scheduleTitle: 'Plannings',
    scheduleHint: 'Le planning s’applique à chaque ouverture d’application.',
    bed: 'Nuit', school: 'École', addSchedule: 'Nouveau planning',
    name: 'Nom', behavior: 'Comportement', blockAll: 'Bloquer toutes les apps',
    blockExcept: 'Tout bloquer sauf', internetOnly: 'Couper Internet seulement',
    noLimitCounting: 'Ne compte pas dans le temps limité',
    scheduleOn: 'Actif', scheduleOff: 'En pause',
    pauseSchedule: 'Mettre en pause le planning',
    resumeSchedule: 'Reprendre le planning',
    deleteSchedule: 'Supprimer le planning',
    gateTitle: 'Accès parent', gateHint: 'Protégez les réglages par biométrie ou PIN.',
    biometrics: 'Biométrie / verrouillage', pin: 'Code PIN', setPin: 'Définir le PIN',
    verifyPin: 'Vérifier', pinOk: 'Vérifié', pinBad: 'Code incorrect',
    lockout: 'Trop de tentatives — patientez', events: 'Tentatives de blocage',
    noEvents: 'Aucune tentative enregistrée',
    disclosureTitle: 'Transparence', disclosure: 'KidGuard utilise l’accessibilité pour bloquer les applications selon vos réglages, et un VPN local pour filtrer les sites sur l’appareil. Aucun contenu d’écran n’est lu et aucun historique n’est envoyé.',
    policyExpiry: 'Expiration de la politique', renew: 'Renouveler 30 jours', noExpiry: 'Sans expiration',
    mode: 'Mode', category: 'Catégorie', label: 'Nom',
    usage: 'Temps d’écran aujourd’hui', usagePermission: 'Accès aux statistiques d’utilisation',
    usagePermissionHint: 'Nécessaire pour appliquer la limite quotidienne. Seule la durée totale est lue — aucun contenu d’écran.',
    usageGrant: 'Accorder', usageGranted: 'Accordé', usageOpenSettings: 'Ouvrir les réglages',
    usageMinutes: (n: number) => `${n} min aujourd’hui`, usageUnknown: 'Temps indisponible',
    scheduleHint2: 'Couper Internet seulement fonctionne via le VPN local quand le filtrage web est actif.',
    watchTitle: 'Signaux de protection (R5)',
    watchHint: 'Installations, désinstallations et retrait des protections. Détection seulement — vous décidez.',
    watchEmpty: 'Aucun nouveau signal',
    watchClear: 'Effacer',
    healthTitle: 'État des services',
    healthGate: 'Blocage des apps',
    healthUsage: 'Statistiques d’usage',
    healthVpn: 'Filtrage web (VPN)',
    healthDev: 'Mode développeur activé',
    healthUnknown: 'Installation de sources inconnues activée',
    on: 'Actif', off: 'Inactif', warn: 'Attention',
    adminTitle: 'Verrouillage à distance (optionnel)',
    adminHint: 'Activé via l’écran Android, avec votre accord explicite. Seule permission : verrouiller l’écran. Pas d’effacement, pas de mot de passe.',
    adminEnable: 'Activer', adminActive: 'Activé', adminLock: 'Verrouiller maintenant',
    watchTypes: {
      PACKAGE_INSTALLED: 'Application installée',
      PACKAGE_REMOVED: 'Application retirée',
      PACKAGE_UPDATED: 'Application mise à jour',
      GATE_DISABLED: 'Blocage désactivé',
      VPN_REVOKED: 'Filtrage web arrêté',
    } as Record<string, string>,
  },
  en: {
    title: 'Protection Center', subtitle: 'Control what your child can open and view',
    apps: 'Apps', web: 'Web', schedules: 'Schedules', gate: 'Parent gate',
    appsTitle: 'App blocking & screen time',
    appsHint: 'Choose a mode, then set a daily limit and allowed windows per app.',
    advancedTitle: 'Per-app time limits',
    advancedHint: 'Only apps with a daily limit or a time window appear here. Blocking itself is handled in the list above.',
    modeTitle: 'Default mode',
    modeHint: '“Allow all” keeps every app available except the ones you block. “Block all” allows only what you do not block.',
    addLimit: 'Add a limit for an app', addLimitPick: 'Pick an app...',
    removeLimit: 'Remove limit',
    noLimits: 'No time limits yet', noLimitsHint: 'An app without a limit stays available unless it is blocked.',
    limitNeedsUsage: 'Daily limits need “Usage access”. Time is not counted until it is granted.',
    allowAll: 'Allow all except blocked', allowOnly: 'Block all except allowed',
    noApps: 'No managed apps yet',
    noSchedules: 'No schedules yet',
    dailyLimit: 'Daily limit (min)', unlimited: 'Unlimited',
    windows: 'Allowed windows', addWindow: 'Add window',
    from: 'From', to: 'To', days: 'Days', saved: 'Saved', saveFailed: 'Could not save on this device — try again', gateChecking: 'Checking service status…', healthPending: 'Not known yet', invalidDomain: 'Invalid domain format',
    blocked: 'Blocked', allowed: 'Allowed', bonus: 'Bonus time today',
    bonusTitle: 'Extra-time requests', bonusHint: 'Requests coming from the block screen on this device.',
    bonusApprove: 'Approve', bonusDeny: 'Deny', bonusGranted: 'Time granted', bonusEmpty: 'No pending requests',
    webTitle: 'Web filtering', webHint: 'On-device only — no browsing history is sent.',
    domain: 'Domain', addDomain: 'Add domain', removeDomain: 'Remove domain', blockedDomains: 'Blocked domains',
    allowedDomains: 'Allowed domains (exceptions)', safeSearch: 'Enforce SafeSearch',
    blockDoh: 'Block encrypted DNS (DoH)', blockQuic: 'Block QUIC bypass',
    sensitive: 'Sensitive — do not disable', scheduleTitle: 'Schedules',
    scheduleHint: 'Schedules apply on every app launch — no exact alarm needed.',
    bed: 'Bedtime', school: 'School', addSchedule: 'New schedule',
    name: 'Name', behavior: 'Behavior', blockAll: 'Block all apps',
    blockExcept: 'Block all except', internetOnly: 'Cut internet only',
    noLimitCounting: 'Does not count toward the limit',
    scheduleOn: 'Active', scheduleOff: 'Paused',
    pauseSchedule: 'Pause schedule',
    resumeSchedule: 'Resume schedule',
    deleteSchedule: 'Delete schedule',
    gateTitle: 'Parent gate', gateHint: 'Protect settings with device biometrics or a PIN.',
    biometrics: 'Biometrics / device lock', pin: 'PIN', setPin: 'Set PIN',
    verifyPin: 'Verify', pinOk: 'Verified', pinBad: 'Incorrect PIN',
    lockout: 'Too many attempts — wait', events: 'Block attempts',
    noEvents: 'No block attempts recorded',
    disclosureTitle: 'Transparency', disclosure: 'KidGuard uses accessibility to block apps per your settings, and a local VPN to filter sites on the device. No screen content is read and no browsing history is sent.',
    policyExpiry: 'Policy expiry', renew: 'Renew 30 days', noExpiry: 'No expiry',
    mode: 'Mode', category: 'Category', label: 'Name',
    usage: 'Screen time today', usagePermission: 'Usage access',
    usagePermissionHint: 'Needed to apply daily limits. Only total duration is read — no screen content.',
    usageGrant: 'Grant access', usageGranted: 'Granted', usageOpenSettings: 'Open settings',
    usageMinutes: (n: number) => `${n} min today`, usageUnknown: 'Time unavailable',
    scheduleHint2: 'Cut internet only works through the local VPN when web filtering is enabled.',
    watchTitle: 'Protection signals (R5)',
    watchHint: 'App installs, removals and protection being switched off. Detection only — you decide.',
    watchEmpty: 'No new signals',
    watchClear: 'Clear log',
    healthTitle: 'Service status now',
    healthGate: 'App blocking',
    healthUsage: 'Usage stats',
    healthVpn: 'Web filtering (VPN)',
    healthDev: 'Developer mode enabled',
    healthUnknown: 'Unknown-source installs enabled',
    on: 'Active', off: 'Inactive', warn: 'Attention',
    adminTitle: 'Remote screen lock (optional)',
    adminHint: 'Activated through Android’s own dialog with your explicit consent. Only permission: lock the screen. No wipe, no password change.',
    adminEnable: 'Enable', adminActive: 'Enabled', adminLock: 'Lock screen now',
    watchTypes: {
      PACKAGE_INSTALLED: 'App installed',
      PACKAGE_REMOVED: 'App removed',
      PACKAGE_UPDATED: 'App updated',
      GATE_DISABLED: 'App blocking disabled',
      VPN_REVOKED: 'Web filtering stopped',
    } as Record<string, string>,
  },
};

const DAY_LABELS: Record<Lang, string[]> = {
  ar: ['أحد', 'إثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'],
  fr: ['D', 'L', 'M', 'M', 'J', 'V', 'S'],
  en: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
};

function minuteLabel(m: number): string {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

interface Props {
  lang: Lang;
  onPinChange?: (hash: string) => void;
  pinHash?: string;
  onVpnToggle?: (enabled: boolean) => Promise<boolean> | boolean;
  onAccessibilityCheck?: () => boolean | null | Promise<boolean | null>;
  blockEvents?: BlockEvent[];
}

export const ProtectionCenter: React.FC<Props> = ({
  lang,
  onPinChange,
  pinHash,
  onVpnToggle,
  onAccessibilityCheck,
  blockEvents = [],
}) => {
  const t = L[lang];
  const store = PolicyStore.getInstance();
  const [policy, setPolicy] = useState<PolicyBundle>(defaultPolicy());
  const policyRef = useRef(policy);
  useEffect(() => { policyRef.current = policy; }, [policy]);
  const [tab, setTab] = useState<Tab>('apps');
  const [limitPicker, setLimitPicker] = useState('');
  const [installed, setInstalled] = useState<InstalledApp[]>([]);
  const [installedLoading, setInstalledLoading] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [pinStatus, setPinStatus] = useState<'idle' | 'ok' | 'bad' | 'locked'>('idle');
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [domainError, setDomainError] = useState(false);
  const [bonusError, setBonusError] = useState(false);
  const [newAllowedDomain, setNewAllowedDomain] = useState('');
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
  }, []);
  const [nativeGate, setNativeGate] = useState<boolean | null>(null);
  const [usageGranted, setUsageGranted] = useState<boolean | null>(null);
  const [usageMinutes, setUsageMinutes] = useState<Record<string, number>>({});
  const [watchEvents, setWatchEvents] = useState<
    Array<{ id: string; type: string; label: string; detail: string; warning: boolean; at: number }>
  >([]);
  const [health, setHealth] = useState<Record<string, boolean | number> | null>(null);
  const [bonusRequests, setBonusRequests] = useState<
    Array<{ id: string; packageName: string; label: string; requestedMinutes: number; at: number }>
  >([]);
  const [adminActive, setAdminActive] = useState<boolean | null>(null);
  const [disclosure, setDisclosure] = useState<'vpn' | 'accessibility' | null>(null);
  const [consent, setConsent] = useState<{ vpn: boolean; a11y: boolean }>(() => {
    try {
      return {
        vpn: localStorage.getItem('kg.disclosure.vpn') === '1',
        a11y: localStorage.getItem('kg.disclosure.a11y') === '1',
      };
    } catch {
      return { vpn: false, a11y: false };
    }
  });
  const rememberConsent = (kind: 'vpn' | 'a11y') => {
    setConsent((c) => ({ ...c, [kind]: true }));
    try {
      localStorage.setItem(kind === 'vpn' ? 'kg.disclosure.vpn' : 'kg.disclosure.a11y', '1');
    } catch {
      /* storage unavailable — consent only lasts this session */
    }
  };

  const adminBridge = () => (hasNative('KidGuardAdmin') ? KidGuardAdmin : null);

  const refreshAdmin = () => {
    if (!Capacitor.isNativePlatform()) return;
    void adminBridge()?.status().then((s) => setAdminActive(s.active)).catch(() => setAdminActive(null));
  };

  const watchBridge = () => (hasNative('KidGuardWatch') ? KidGuardWatch : null);

  const refreshWatch = () => {
    if (!Capacitor.isNativePlatform()) return;
    const bridge = watchBridge();
    if (!bridge) return;
    void bridge
      .events()
      .then(({ events }) => {
        setWatchEvents(
          (events ?? [])
            .filter((e) => typeof e.id === 'string')
            .map((e) => ({
              id: String(e.id),
              type: String(e.type ?? ''),
              label: String(e.label ?? ''),
              detail: String(e.detail ?? ''),
              warning: Boolean(e.warning),
              at: Number(e.at ?? 0),
            }))
            .slice(0, 30)
        );
      })
      .catch(() => undefined);
    void bridge.health().then(setHealth).catch(() => setHealth(null));
    void bridge
      .bonusRequests()
      .then(({ requests }) => {
        setBonusRequests(
          (requests ?? [])
            .filter((r) => String(r.status) === 'PENDING')
            .map((r) => ({
              id: String(r.id),
              packageName: String(r.packageName ?? ''),
              label: String(r.label ?? ''),
              requestedMinutes: Number(r.requestedMinutes ?? 15),
              at: Number(r.at ?? 0),
            }))
        );
      })
      .catch(() => setBonusRequests([]));
  };

  const refreshUsage = () => {
    if (!Capacitor.isNativePlatform()) return;
    const bridge = hasNative('KidGuardUsage') ? KidGuardUsage : null;
    if (!bridge) return;
    void bridge.status()
      .then(async ({ granted }) => {
        setUsageGranted(granted);
        if (!granted) return;
        const data = await bridge.today();
        const minutes: Record<string, number> = {};
        for (const [pkg, value] of Object.entries(data)) {
          if (pkg !== 'granted' && typeof value === 'number') minutes[pkg] = value;
        }
        setUsageMinutes(minutes);
      })
      .catch(() => setUsageGranted(false));
  };

  useEffect(() => {
    store.load().then(setPolicy).catch(() => undefined);
    let alive = true;
    const checkGate = () => {
      Promise.resolve(handlersRef.current.checkGate())
        .then((v) => { if (alive) setNativeGate(v ?? null); })
        .catch(() => { if (alive) setNativeGate(null); });
    };
    checkGate();
    handlersRef.current.refreshUsage();
    handlersRef.current.refreshWatch();
    handlersRef.current.refreshAdmin();
    void handlersRef.current.refreshInstalled();
    // Pick up newly installed apps when the parent returns to the app or while
    // the panel stays open. Local bridge only — no network call.
    const onVisible = () => {
      if (alive && document.visibilityState === 'visible') {
        void handlersRef.current.refreshInstalled();
        checkGate();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => {
      if (!alive) return;
      handlersRef.current.refreshWatch();
      handlersRef.current.refreshAdmin();
      void handlersRef.current.refreshInstalled();
      checkGate();
    }, 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const commit = (next: PolicyBundle) => {
    policyRef.current = next;
    setPolicy(next);
  };

  /** Every UI mutation goes through here — no unsaved policy edits. The
   *  "Saved" badge only shows after the encrypted write actually succeeds;
   *  failures surface instead of silently losing the policy on restart. */
  const persist = (next: PolicyBundle) => {
    commit(next);
    void store
      .save(next)
      .then(() => {
        setSaveError(false);
        setSaved(true);
        if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
        savedTimerRef.current = window.setTimeout(() => setSaved(false), 1200);
      })
      .catch(() => {
        setSaved(false);
        setSaveError(true);
      });
  };

  /** Reads the live policy, never the render closure: a 15 s background
   *  refresh or a fast second keystroke would otherwise persist an older
   *  snapshot and silently drop the edit that just happened. */
  const patchApp = (pkg: string, changes: Partial<AppRule>) => {
    const base = policyRef.current;
    const next = {
      ...base,
      apps: base.apps.map((a) => (a.packageName === pkg ? { ...a, ...changes } : a)),
    };
    persist(next);
  };

  const refreshInstalled = async () => {
    setInstalledLoading(true);
    try {
      const bridge = hasNative('KidGuardApps') ? KidGuardApps : null;
      const res = await bridge?.list({ icons: true });
      const list = res?.apps ?? [];
      setInstalled(list);
      const base = policyRef.current;
      const withFreshIcons = base.apps.map((a) => {
        const found = list.find((i) => i.packageName === a.packageName);
        return found ? { ...a, label: found.label, icon: found.icon ?? a.icon } : a;
      });
      const next = autoApplyBlocks({ ...base, apps: withFreshIcons }, list);
      // The refresh runs on a timer, so it must not write unless something the
      // policy actually stores changed. A new object identity is not a change.
      const changed =
        next.apps.length !== base.apps.length ||
        next.apps.some((a, i) => {
          const prev = base.apps[i];
          return (
            !prev ||
            prev.packageName !== a.packageName ||
            prev.blocked !== a.blocked ||
            prev.auto !== a.auto ||
            prev.label !== a.label ||
            prev.icon !== a.icon
          );
        });
      if (changed) persist(next);
    } catch {
      // Keep the last known list; the native bridge may be unavailable in a web preview.
    } finally {
      setInstalledLoading(false);
    }
  };

  // The polling effect below mounts once and used to close over the first
  // render's handler copies (empty dep array + eslint-disable). refreshInstalled
  // reads policyRef so policy writes were safe, but bridge/gate handlers would
  // go stale after a prop change. The live ref always calls the current ones.
  const handlersRef = useRef({ checkGate: () => onAccessibilityCheck?.(), refreshUsage, refreshWatch, refreshAdmin, refreshInstalled });
  handlersRef.current = { checkGate: () => onAccessibilityCheck?.(), refreshUsage, refreshWatch, refreshAdmin, refreshInstalled };

  /** Only apps that carry a limit or an allowed window need an advanced card. */
  const limitedApps = useMemo(
    () =>
      policy.apps.filter(
        (a) => a.dailyLimitMinutes != null || (a.windows?.length ?? 0) > 0
      ),
    [policy.apps]
  );

  /** Apps that can still get a limit: everything installed and not already limited. */
  const limitCandidates = useMemo(() => {
    const limited = new Set(limitedApps.map((a) => a.packageName));
    const merged = new Map<string, string>();
    for (const a of installed) if (!limited.has(a.packageName)) merged.set(a.packageName, a.label);
    for (const a of policy.apps) if (!limited.has(a.packageName) && !merged.has(a.packageName)) merged.set(a.packageName, a.label);
    return [...merged.entries()]
      .map(([packageName, label]) => ({ packageName, label }))
      .sort((x, y) => x.label.localeCompare(y.label, lang === 'ar' ? 'ar' : lang));
  }, [installed, policy.apps, limitedApps, lang]);

  const addLimit = (pkg: string) => {
    setLimitPicker('');
    if (!pkg) return;
    const known = installed.find((i) => i.packageName === pkg);
    const base = policyRef.current;
    const existing = base.apps.find((a) => a.packageName === pkg);
    if (existing) {
      patchApp(pkg, { dailyLimitMinutes: existing.dailyLimitMinutes ?? 60 });
      return;
    }
    const rule: AppRule = {
      packageName: pkg,
      label: known?.label ?? pkg.split('.').pop() ?? pkg,
      icon: known?.icon,
      blocked: false,
      dailyLimitMinutes: 60,
      windows: [],
      bonusMinutesToday: 0,
      category: guessCategory(pkg, known?.label),
      addedAt: Date.now(),
    };
    persist({ ...base, apps: [...base.apps, rule] });
  };

  /** Removing the limit keeps the block rule — it stays under Allowed/Blocked. */
  const removeLimit = (pkg: string) => {
    patchApp(pkg, { dailyLimitMinutes: null, windows: [] });
  };

  const normalizeDomain = (raw: string): string | null => {
    let v = raw.trim().toLowerCase();
    if (!v) return null;
    // Strip a pasted scheme/path so the VPN receives a bare hostname.
    v = v.replace(/^[a-z]+:\/\//, '').split('/')[0].split('?')[0];
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v) || v.startsWith('.') || v.endsWith('.')) return null;
    return v;
  };

  const addBlockedDomain = (raw: string) => {
    const domain = normalizeDomain(raw);
    if (!domain) {
      setDomainError(true);
      return false;
    }
    setDomainError(false);
    const base = policyRef.current;
    if (base.webFilter.customBlockedDomains.includes(domain)) {
      setNewDomain('');
      return true;
    }
    persist({
      ...base,
      webFilter: {
        ...base.webFilter,
        customBlockedDomains: [...base.webFilter.customBlockedDomains, domain],
      },
    });
    setNewDomain('');
    return true;
  };

  const addAllowedDomain = (raw: string) => {
    const domain = normalizeDomain(raw);
    if (!domain) {
      setDomainError(true);
      return false;
    }
    setDomainError(false);
    const base = policyRef.current;
    if (base.webFilter.customAllowedDomains.includes(domain)) {
      setNewAllowedDomain('');
      return true;
    }
    persist({
      ...base,
      webFilter: {
        ...base.webFilter,
        customAllowedDomains: [...base.webFilter.customAllowedDomains, domain],
      },
    });
    setNewAllowedDomain('');
    return true;
  };

  const tabs: { id: Tab; icon: React.ReactNode; label: string }[] = [
    { id: 'apps', icon: <LayoutGrid className="h-4 w-4" />, label: t.apps },
    { id: 'web', icon: <Globe2 className="h-4 w-4" />, label: t.web },
    { id: 'schedules', icon: <CalendarClock className="h-4 w-4" />, label: t.schedules },
    { id: 'gate', icon: <Lock className="h-4 w-4" />, label: t.gate },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 pb-[env(safe-area-inset-bottom)]">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="truncate text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {t.title}
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t.subtitle}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {saved && (
            <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
              <Check className="h-3 w-3" aria-hidden="true" />
              {t.saved}
            </span>
          )}
          {saveError && (
            <span className="flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-1 text-[10px] font-bold text-red-600 dark:text-red-300">
              {t.saveFailed}
            </span>
          )}
          {/* 0 is the native "never expires" sentinel — printing an epoch date
              here contradicted PolicyStore.isExpired() and showed 1970. */}
          <Badge tone={!policy.expiresAt || policy.expiresAt > Date.now() ? 'success' : 'danger'}>
            {policy.expiresAt ? new Date(policy.expiresAt).toLocaleDateString() : t.noExpiry}
          </Badge>
          <button
            type="button"
            onClick={() => {
              void store
                .renew()
                .then((p) => {
                  commit(p);
                  setSaveError(false);
                })
                .catch(() => setSaveError(true));
            }}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-[11px] font-bold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {t.renew}
          </button>
        </div>
      </div>

      {/* Transparency notice — required by policy, collapsible */}
      <details className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900 dark:bg-blue-950/30">
        <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Info className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          {t.disclosureTitle}
        </summary>
        <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">{t.disclosure}</p>
      </details>

      {/* Usage access — required only for daily screen-time limits */}
      {Capacitor.isNativePlatform() && usageGranted === false && (
        <Card tone="accent">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.usagePermission}</p>
                <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{t.usagePermissionHint}</p>
              </div>
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                if (!hasNative('KidGuardUsage')) return;
                void KidGuardUsage.openSettings().catch(() => undefined);
              }}
            >
              {t.usageGrant}
            </Button>
          </div>
        </Card>
      )}

      {/* Tabs */}
      <nav aria-label={t.title} className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-700 dark:bg-slate-800/60">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setTab(x.id)}
            aria-current={tab === x.id ? 'page' : undefined}
            className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              tab === x.id
                ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {x.icon}
            {x.label}
          </button>
        ))}
      </nav>

      {/* APPS TAB */}
      {tab === 'apps' && (
        <div className="space-y-4">
          {bonusRequests.length > 0 && (
            <Card tone="accent">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.bonusTitle}</h3>
              <p className="mt-1 text-[11px] text-slate-500">{t.bonusHint}</p>
              {bonusError && (
                <p className="mt-2 text-[11px] font-semibold text-red-600">{t.saveFailed}</p>
              )}
              <ul className="mt-3 space-y-2">
                {bonusRequests.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {r.label}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-slate-500" dir="ltr">
                        {r.packageName} · {r.requestedMinutes}m
                      </span>
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void watchBridge()
                          ?.resolveBonusRequest({ id: r.id, approve: false })
                          .then(() => {
                            setBonusError(false);
                            refreshWatch();
                            void store.load().then(setPolicy).catch(() => setSaveError(true));
                          })
                          .catch(() => setBonusError(true));
                      }}
                    >
                      {t.bonusDeny}
                    </Button>
                    <Button
                      onClick={() => {
                        void watchBridge()
                          ?.resolveBonusRequest({ id: r.id, approve: true, minutes: r.requestedMinutes })
                          .then(() => {
                            setBonusError(false);
                            refreshWatch();
                            void store.load().then(setPolicy).catch(() => setSaveError(true));
                          })
                          .catch(() => setBonusError(true));
                      }}
                    >
                      {t.bonusApprove}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <AppBlockManager
            lang={lang}
            installed={installed}
            loading={installedLoading}
            policy={policy}
            onChange={persist}
            onRefresh={() => void refreshInstalled()}
            embedded
          />

          {/* Advanced — per-app limits. Collapsed: the manager above is the primary UI. */}
          <details className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/60">
            <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-200">
              <Clock3 className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              {t.advancedTitle}
              {limitedApps.length > 0 && (
                <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-bold text-blue-600 dark:text-blue-300">
                  {limitedApps.length}
                </span>
              )}
            </summary>
            <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
              {t.advancedHint}
            </p>

            <div className="mt-3 space-y-3">
              <Card>
                <label className="block">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.addLimit}</span>
                  <select
                    value={limitPicker}
                    onChange={(e) => addLimit(e.target.value)}
                    className={`${inputClass} mt-2`}
                  >
                    <option value="">{t.addLimitPick}</option>
                    {limitCandidates.map((a) => (
                      <option key={a.packageName} value={a.packageName}>{a.label}</option>
                    ))}
                  </select>
                </label>
                {Capacitor.isNativePlatform() && usageGranted === false && (
                  <p className="mt-2 text-[11px] leading-5 text-amber-600 dark:text-amber-300">
                    {t.limitNeedsUsage}
                  </p>
                )}
              </Card>

              {limitedApps.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={<Clock3 className="h-9 w-9" />}
                    title={t.noLimits}
                    hint={t.noLimitsHint}
                  />
                </Card>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {limitedApps.map((app) => (
                    <Card key={app.packageName} className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-50">
                            {app.label}
                          </p>
                          <p className="truncate font-mono text-[11px] text-slate-400" dir="ltr">
                            {app.packageName}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`${t.removeLimit}: ${app.label}`}
                          onClick={() => {
                            const msg =
                              lang === 'ar'
                                ? `إزالة حدّ الاستخدام لـ«${app.label}»؟ سيُفتح التطبيق بلا حد يومي.`
                                : lang === 'fr'
                                ? `Retirer la limite de « ${app.label} » ? L'application s'ouvrira sans limite quotidienne.`
                                : `Remove the daily limit for “${app.label}”? The app will open without a daily limit.`;
                            if (!window.confirm(msg)) return;
                            removeLimit(app.packageName);
                          }}
                          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                          {t.usage}
                        </span>
                        <button
                          type="button"
                          onClick={refreshUsage}
                          aria-label={t.usage}
                          className="min-h-[44px] rounded-lg px-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40"
                        >
                          {usageMinutes[app.packageName] != null
                            ? t.usageMinutes(Math.round(usageMinutes[app.packageName]))
                            : t.usageUnknown}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <Field label={t.dailyLimit}>
                          <input
                            type="number"
                            min={0}
                            max={1440}
                            value={app.dailyLimitMinutes ?? ''}
                            placeholder={t.unlimited}
                            onChange={(e) =>
                              patchApp(app.packageName, {
                                dailyLimitMinutes: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className={inputClass}
                          />
                        </Field>
                        <Field label={t.category}>
                          <select
                            value={app.category}
                            onChange={(e) =>
                              patchApp(app.packageName, { category: e.target.value as AppCategory })
                            }
                            className={inputClass}
                          >
                            {(Object.keys(CATEGORY_LABELS[lang]) as AppCategory[]).map((c) => (
                              <option key={c} value={c}>{CATEGORY_LABELS[lang][c]}</option>
                            ))}
                          </select>
                        </Field>
                      </div>

                      <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t.windows}
                        </p>
                        {app.windows.map((w, i) => (
                          <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                            <select
                              aria-label={t.from}
                              value={w.startMinuteOfDay}
                              onChange={(e) => {
                                const windows = [...app.windows];
                                windows[i] = { ...w, startMinuteOfDay: Number(e.target.value) };
                                patchApp(app.packageName, { windows });
                              }}
                              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
                            >
                              {Array.from({ length: 24 }, (_, h) => h * 60).map((m) => (
                                <option key={m} value={m}>{minuteLabel(m)}</option>
                              ))}
                            </select>
                            <select
                              aria-label={t.to}
                              value={w.endMinuteOfDay}
                              onChange={(e) => {
                                const windows = [...app.windows];
                                windows[i] = { ...w, endMinuteOfDay: Number(e.target.value) };
                                patchApp(app.packageName, { windows });
                              }}
                              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
                            >
                              {Array.from({ length: 24 }, (_, h) => h * 60).map((m) => (
                                <option key={m} value={m}>{minuteLabel(m)}</option>
                              ))}
                            </select>
                            <div className="flex gap-0.5">
                              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  aria-label={`${t.days} ${DAY_LABELS[lang][d - 1]}`}
                                  onClick={() => {
                                    const days = w.daysOfWeek.includes(d as any)
                                      ? w.daysOfWeek.filter((x) => x !== d)
                                      : [...w.daysOfWeek, d as any];
                                    const windows = [...app.windows];
                                    windows[i] = { ...w, daysOfWeek: days.sort() };
                                    patchApp(app.packageName, { windows });
                                  }}
                                  className={`min-h-[44px] min-w-[44px] rounded-md text-[10px] font-bold ${
                                    w.daysOfWeek.includes(d as any)
                                      ? 'bg-blue-600 text-white'
                                      : 'bg-slate-200 text-slate-500 dark:bg-slate-700'
                                  }`}
                                >
                                  {DAY_LABELS[lang][d - 1]}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              aria-label={t.removeLimit}
                              onClick={() =>
                                patchApp(app.packageName, {
                                  windows: app.windows.filter((_, j) => j !== i),
                                })
                              }
                              className="ms-auto flex min-h-[44px] min-w-[44px] items-center justify-center text-red-500 hover:text-red-700"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                        <Button
                          variant="ghost"
                          onClick={() => {
                            const w: TimeWindow = {
                              startMinuteOfDay: 16 * 60,
                              endMinuteOfDay: 19 * 60,
                              daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
                            };
                            patchApp(app.packageName, { windows: [...app.windows, w] });
                          }}
                        >
                          <Plus className="h-4 w-4" /> {t.addWindow}
                        </Button>
                        <p className="text-[11px] text-slate-500">
                          {t.bonus}: {app.bonusMinutesToday}
                        </p>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      {/* WEB TAB */}
      {tab === 'web' && (
        <div className="space-y-4">
          <Card>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">{t.webTitle}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{t.webHint}</p>
              </div>
              <Toggle
                checked={policy.webFilter.enabled}
                onChange={async (v) => {
                  if (v && !consent.vpn) {
                    // Show the required prominent disclosure first; the toggle
                    // stays off until the parent explicitly agrees.
                    setDisclosure('vpn');
                    return;
                  }
                  if (onVpnToggle) {
                    const ok = await onVpnToggle(v);
                    if (ok !== true) {
                      // Tunnel did not actually start: keep the toggle off
                      // and surface the failure instead of claiming filtering.
                      setSaveError(true);
                      return;
                    }
                  }
                  const base = policyRef.current;
                  const next = { ...base, webFilter: { ...base.webFilter, enabled: v } };
                  persist(next);
                }}
                label={t.webTitle}
              />
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {(Object.keys(FILTER_LABELS[lang]) as FilterCategory[]).map((cat) => (
                <div
                  key={cat}
                  className="rounded-xl border border-slate-200 px-3 dark:border-slate-700"
                >
                  {/* The label lives inside Toggle; rendering it here as well
                      duplicated the category name in the row. */}
                  <Toggle
                    checked={policy.webFilter.categories[cat]}
                    onChange={(v) => {
                      const base = policyRef.current;
                      const wf = { ...base.webFilter, categories: { ...base.webFilter.categories, [cat]: v } };
                      persist({ ...base, webFilter: wf });
                    }}
                    label={FILTER_LABELS[lang][cat]}
                    description={
                      cat === 'PORNOGRAPHY' ? (
                        <span className="text-red-500">{t.sensitive}</span>
                      ) : undefined
                    }
                  />
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Toggle
                checked={policy.webFilter.safeSearch}
                onChange={(v) => {
                  const base = policyRef.current;
                  persist({ ...base, webFilter: { ...base.webFilter, safeSearch: v } });
                }}
                label={t.safeSearch}
              />
              <Toggle
                checked={policy.webFilter.blockDoh}
                onChange={(v) => {
                  const base = policyRef.current;
                  persist({ ...base, webFilter: { ...base.webFilter, blockDoh: v } });
                }}
                label={t.blockDoh}
              />
              <Toggle
                checked={policy.webFilter.blockQuic}
                onChange={(v) => {
                  const base = policyRef.current;
                  persist({ ...base, webFilter: { ...base.webFilter, blockQuic: v } });
                }}
                label={t.blockQuic}
              />
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.blockedDomains}</h4>
              <div className="mt-3 flex gap-2">
                <input
                  value={newDomain}
                  onChange={(e) => { setNewDomain(e.target.value); setDomainError(false); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addBlockedDomain(newDomain);
                  }}
                  placeholder="example.com"
                  aria-label={t.domain}
                  dir="ltr"
                  className={`${inputClass} text-left`}
                />
                <Button
                  variant="secondary"
                  onClick={() => addBlockedDomain(newDomain)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {domainError && (
                <p className="mt-2 text-xs font-semibold text-red-600">{t.invalidDomain}</p>
              )}
              <ul className="mt-3 space-y-1">
                {policy.webFilter.customBlockedDomains.map((d) => (
                  <li key={d} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60" dir="ltr">
                    <span className="font-mono text-slate-700 dark:text-slate-300">{d}</span>
                    <button
                      type="button"
                      aria-label={`${t.removeDomain} ${d}`}
                      onClick={() => {
                        const base = policyRef.current;
                        persist({
                          ...base,
                          webFilter: {
                            ...base.webFilter,
                            customBlockedDomains: base.webFilter.customBlockedDomains.filter((x) => x !== d),
                          },
                        });
                      }}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.allowedDomains}</h4>
              <div className="mt-3 flex gap-2">
                <input
                  value={newAllowedDomain}
                  onChange={(e) => { setNewAllowedDomain(e.target.value); setDomainError(false); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addAllowedDomain(newAllowedDomain);
                  }}
                  placeholder="example.com"
                  aria-label={t.domain}
                  dir="ltr"
                  className={`${inputClass} text-left`}
                />
                <Button
                  variant="secondary"
                  onClick={() => addAllowedDomain(newAllowedDomain)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {domainError && (
                <p className="mt-2 text-xs font-semibold text-red-600">{t.invalidDomain}</p>
              )}
              <ul className="mt-3 space-y-1">
                {policy.webFilter.customAllowedDomains.map((d) => (
                  <li key={d} className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-xs dark:bg-emerald-950/30" dir="ltr">
                    <span className="font-mono text-emerald-800 dark:text-emerald-300">{d}</span>
                    <button
                      type="button"
                      aria-label={`${t.removeDomain} ${d}`}
                      onClick={() => {
                        const base = policyRef.current;
                        persist({
                          ...base,
                          webFilter: {
                            ...base.webFilter,
                            customAllowedDomains: base.webFilter.customAllowedDomains.filter((x) => x !== d),
                          },
                        });
                      }}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
                {policy.webFilter.customAllowedDomains.length === 0 && (
                  <li className="py-2 text-xs text-slate-400">—</li>
                )}
              </ul>
            </Card>
          </div>
        </div>
      )}

      {/* SCHEDULES TAB */}
      {tab === 'schedules' && (
        <Card>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">{t.scheduleTitle}</h3>
              <p className="mt-1 text-xs text-slate-500">{t.scheduleHint}</p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{t.scheduleHint2}</p>
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                const base = policyRef.current;
                const s: Schedule = {
                  id: `sch_${Date.now()}`,
                  name: t.bed,
                  windows: [{ startMinuteOfDay: 21 * 60 + 30, endMinuteOfDay: 6 * 60 + 30, daysOfWeek: [1, 2, 3, 4, 5, 6, 7] }],
                  behavior: 'BLOCK_ALL',
                  enabled: true,
                  exceptPackages: ['com.kidguard.app'],
                };
                persist({ ...base, schedules: [...base.schedules, s] });
              }}
            >
              <Plus className="h-4 w-4" /> {t.addSchedule}
            </Button>
          </div>
          <div className="mt-4 space-y-3">
            {policy.schedules.length === 0 && (
              <EmptyState icon={<CalendarClock className="h-9 w-9" />} title={t.noSchedules} hint={t.scheduleHint} />
            )}
            {policy.schedules.map((s) => (
              <div key={s.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <input
                      value={s.name}
                      aria-label={t.name}
                      onChange={(e) => {
                        const base = policyRef.current;
                        persist({
                          ...base,
                          schedules: base.schedules.map((x) => x.id === s.id ? { ...x, name: e.target.value } : x),
                        });
                      }}
                      className="min-h-[44px] w-40 rounded-lg border border-slate-300 bg-white px-2 text-sm font-bold dark:border-slate-600 dark:bg-slate-800"
                    />
                    <Badge tone={s.enabled ? 'success' : 'neutral'}>
                      {s.enabled ? t.scheduleOn : t.scheduleOff}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={s.behavior}
                      aria-label={t.behavior}
                      onChange={(e) => {
                        const base = policyRef.current;
                        persist({
                          ...base,
                          schedules: base.schedules.map((x) =>
                            x.id === s.id ? { ...x, behavior: e.target.value as Schedule['behavior'] } : x
                          ),
                        });
                      }}
                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
                    >
                      <option value="BLOCK_ALL">{t.blockAll}</option>
                      <option value="BLOCK_ALL_EXCEPT">{t.blockExcept}</option>
                      <option value="BLOCK_INTERNET_ONLY">{t.internetOnly}</option>
                      <option value="NO_LIMIT_COUNTING">{t.noLimitCounting}</option>
                    </select>
                    <Toggle
                      checked={s.enabled}
                      onChange={(v) => {
                        const base = policyRef.current;
                        persist({
                          ...base,
                          schedules: base.schedules.map((x) => x.id === s.id ? { ...x, enabled: v } : x),
                        });
                      }}
                      label={s.name}
                      ariaLabel={`${s.enabled ? t.pauseSchedule : t.resumeSchedule} · ${s.name}`}
                    />
                    <button
                      type="button"
                      aria-label={`${t.deleteSchedule} ${s.name}`}
                      onClick={() => {
                        const msg =
                          lang === 'ar'
                            ? `حذف الجدولة «${s.name}»؟ لا يمكن التراجع.`
                            : lang === 'fr'
                            ? `Supprimer la planification « ${s.name} » ? Action irréversible.`
                            : `Delete the schedule “${s.name}”? This cannot be undone.`;
                        if (!window.confirm(msg)) return;
                        const base = policyRef.current;
                        persist({ ...base, schedules: base.schedules.filter((x) => x.id !== s.id) });
                      }}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center text-red-500 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {s.windows.map((w, i) => (
                    <span key={i} className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300" dir="ltr">
                      {minuteLabel(w.startMinuteOfDay)}–{minuteLabel(w.endMinuteOfDay)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* GATE TAB */}
      {tab === 'gate' && (
        <div className="space-y-4">
          <Card>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">{t.gateTitle}</h3>
            <p className="mt-1 text-xs text-slate-500">{t.gateHint}</p>
            <div className="mt-4 space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-blue-200 p-3 dark:border-blue-800">
                <Fingerprint className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.biometrics}</p>
                  <p className="text-[11px] text-slate-500">BiometricPrompt · DEVICE_CREDENTIAL</p>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinDraft}
                  onChange={(e) => { setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 12)); setPinStatus('idle'); }}
                  placeholder="4–12"
                  aria-label={t.pin}
                  className={inputClass}
                />
                <Button
                  variant="secondary"
                  disabled={pinDraft.length < 4 || !pinHash}
                  onClick={async () => {
                    const res = await checkPinGate('settings', pinDraft, pinHash ?? '');
                    if (res.ok === false) {
                      setPinStatus(res.retryAfterMs > 0 ? 'locked' : 'bad');
                      return;
                    }
                    setPinStatus('ok');
                    if (res.needsUpgrade) onPinChange?.(res.needsUpgrade);
                    setPinDraft('');
                  }}
                >
                  {t.verifyPin}
                </Button>
              </div>
              {!pinHash && (
                <p className="text-[11px] leading-5 text-slate-500">
                  {lang === 'ar'
                    ? 'عيّن رمز PIN أولاً من الإعدادات لتفعيل التحقق.'
                    : lang === 'fr'
                    ? 'Définissez d’abord un code PIN dans les réglages.'
                    : 'Set a PIN in Settings first to enable verification.'}
                </p>
              )}
              {pinStatus !== 'idle' && (
                <p className={`text-xs font-semibold ${
                  pinStatus === 'ok' ? 'text-emerald-600' : pinStatus === 'locked' ? 'text-amber-600' : 'text-red-600'
                }`}>
                  {pinStatus === 'ok' ? t.pinOk : pinStatus === 'locked' ? t.lockout : t.pinBad}
                </p>
              )}
              <p className="text-[11px] leading-5 text-slate-500">
                PBKDF2-HMAC-SHA256 · 210,000 iterations · 16-byte salt · constant-time compare
              </p>
            </div>
          </Card>

          <Card>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.events}</h3>
            {blockEvents.length === 0 ? (
              <EmptyState icon={<ShieldAlert className="min-h-[44px] min-w-[44px]" />} title={t.noEvents} hint={t.disclosure} />
            ) : (
              <ul className="mt-3 space-y-2">
                {blockEvents.slice(0, 20).map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-700">
                    <span className="truncate font-mono" dir="ltr">{e.packageName}</span>
                    <Badge tone="warning">{blockReasonLabel(e.reason, lang)}</Badge>
                    <span className="shrink-0 text-slate-400">{new Date(e.at).toLocaleTimeString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card tone={nativeGate === null ? 'accent' : nativeGate === false ? 'danger' : 'success'}>
            <div className="flex items-start gap-3">
              {nativeGate === null ? (
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              ) : nativeGate === false ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              ) : (
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              )}
              <div>
                <p className="text-sm font-semibold">
                  {nativeGate === null
                    ? t.gateChecking
                    : nativeGate === false
                    ? lang === 'ar'
                      ? 'خدمة إمكانية الوصول غير مفعّلة'
                      : lang === 'fr'
                      ? 'Service d’accessibilité désactivé'
                      : 'Accessibility service is off'
                    : lang === 'ar'
                    ? 'خدمة إمكانية الوصول مفعّلة'
                    : lang === 'fr'
                    ? 'Service d’accessibilité activé'
                    : 'Accessibility service is on'}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {nativeGate === null
                    ? t.gateChecking
                    : nativeGate === false
                    ? lang === 'ar'
                      ? 'فعّلها من إعدادات Android ← إمكانية الوصول ← KidGuard. التطبيق لا يقرأ نصوص الشاشة، بل اسم التطبيق في المقدمة فقط.'
                      : lang === 'fr'
                      ? 'Activez-la dans Paramètres Android → Accessibilité → KidGuard. Le service lit uniquement le nom de l’application au premier plan.'
                      : 'Enable it in Android Settings → Accessibility → KidGuard. It reads only the foreground app name, never screen text.'
                    : lang === 'ar'
                    ? 'حجب التطبيقات يعمل — لا يُقرأ أي نص من الشاشة. يمكنك إيقاف الخدمة في أي وقت من إعدادات النظام.'
                    : lang === 'fr'
                    ? 'Le blocage des apps est actif — aucun texte d’écran n’est lu. Désactivez le service à tout moment dans les paramètres.'
                    : 'App blocking is active — no screen text is read. Turn the service off any time in system settings.'}
                </p>
                {nativeGate === false && (
                  <Button
                    variant="secondary"
                    className="mt-3"
                    onClick={() => {
                      if (!hasNative('KidGuardGate')) return;
                      if (!consent.a11y) {
                        // Prominent disclosure + explicit consent before opening
                        // the system Accessibility settings.
                        setDisclosure('accessibility');
                        return;
                      }
                      void KidGuardGate.openSettings().catch(() => undefined);
                    }}
                  >
                    {lang === 'ar' ? 'فتح إعدادات إمكانية الوصول' : lang === 'fr' ? 'Ouvrir les paramètres d’accessibilité' : 'Open accessibility settings'}
                  </Button>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.watchTitle}</h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">{t.watchHint}</p>
              </div>
              {watchEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    void watchBridge()?.clear().then(refreshWatch).catch(() => undefined);
                  }}
                  className="min-h-[44px] shrink-0 rounded-lg px-3 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t.watchClear}
                </button>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              <span className={`rounded-lg px-2 py-1.5 font-semibold ${
                health == null ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' : health.gateEnabled ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
              }`}>
                {t.healthGate}: {health == null ? t.healthPending : health.gateEnabled ? t.on : t.off}
              </span>
              <span className={`rounded-lg px-2 py-1.5 font-semibold ${
                health == null ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' : health.vpnConfigured ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}>
                {t.healthVpn}: {health == null ? t.healthPending : health.vpnConfigured ? t.on : t.off}
              </span>
              <span className={`rounded-lg px-2 py-1.5 font-semibold ${
                health == null ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' : health.usageAccess ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}>
                {t.healthUsage}: {health == null ? t.healthPending : health.usageAccess ? t.on : t.off}
              </span>
              {health?.developerMode ? (
                <span className="rounded-lg bg-amber-50 px-2 py-1.5 font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  {t.healthDev}
                </span>
              ) : null}
              {health?.unknownSources ? (
                <span className="rounded-lg bg-amber-50 px-2 py-1.5 font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  {t.healthUnknown}
                </span>
              ) : null}
            </div>

            {watchEvents.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700">
                {t.watchEmpty}
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {watchEvents.slice(0, 12).map((e) => (
                  <li
                    key={e.id}
                    className={`rounded-lg border p-2 text-xs ${
                      e.warning
                        ? 'border-amber-200 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {t.watchTypes[e.type] ?? e.type}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {e.at ? new Date(e.at).toLocaleString() : ''}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-slate-600 dark:text-slate-300" dir="auto">
                      {e.label}
                    </p>
                    {e.detail && (
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{e.detail}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.adminTitle}</h3>
            <p className="mt-1 text-[11px] leading-5 text-slate-500">{t.adminHint}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {adminActive ? (
                <>
                  <Badge tone="success">{t.adminActive}</Badge>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void adminBridge()?.lockNow().then(refreshAdmin).catch(() => undefined);
                    }}
                  >
                    {t.adminLock}
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    void adminBridge()?.request().catch(() => undefined);
                  }}
                >
                  {t.adminEnable}
                </Button>
              )}
            </div>
          </Card>

          <Card tone="accent">
            <div className="flex items-start gap-3">
              <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
              <div>
                <p className="text-sm font-semibold">{t.webTitle}</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {lang === 'ar'
                    ? 'إن لم يعمل الفلترة، تحقّق أن "DNS الخاص" مضبوط على "إيقاف" في إعدادات Android.'
                    : lang === 'fr'
                    ? 'Si le filtrage ne fonctionne pas, désactivez le DNS privé dans les paramètres Android.'
                    : 'If filtering fails, set Private DNS to “Off” in Android settings.'}
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}
      {disclosure && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/85 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={PROMINENT[lang][disclosure].title}
        >
          <div className={`w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
            <h2 className="text-lg font-bold text-slate-50">{PROMINENT[lang][disclosure].title}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-200">{PROMINENT[lang][disclosure].body}</p>
            <p className="mt-2 text-xs leading-5 text-slate-400">{PROMINENT[lang][disclosure].bullet}</p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setDisclosure(null)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-700 px-3 text-sm text-slate-300"
              >
                {lang === 'ar' ? 'إلغاء' : lang === 'fr' ? 'Annuler' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (disclosure === 'vpn') {
                    rememberConsent('vpn');
                    let ok = true;
                    if (onVpnToggle) {
                      const res = await onVpnToggle(true);
                      // Only an explicit `true` means the tunnel is up. A void or
                      // non-boolean handler must not mark filtering as enabled.
                      ok = res === true;
                    }
                    if (!ok) {
                      setSaveError(true);
                      return;
                    }
                    const cur = policyRef.current;
                    const next = { ...cur, webFilter: { ...cur.webFilter, enabled: true } };
                    persist(next);
                  } else {
                    rememberConsent('a11y');
                    if (hasNative('KidGuardGate')) {
                      void KidGuardGate.openSettings().catch(() => undefined);
                    }
                  }
                  setDisclosure(null);
                }}
                className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white"
              >
                {lang === 'ar' ? 'أوافق، تابع' : lang === 'fr' ? 'J’accepte, continuer' : 'I agree, continue'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
