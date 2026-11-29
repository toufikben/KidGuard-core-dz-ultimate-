import React, { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  LayoutGrid,
  Globe2,
  CalendarClock,
  ShieldCheck,
  Search,
  Plus,
  Trash2,
  Lock,
  Fingerprint,
  WifiOff,
  Clock3,
  Ban,
  Check,
  AlertTriangle,
  RefreshCw,
  Info,
  ShieldAlert,
  Smartphone,
  ArrowLeft,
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
    allowAll: 'السماح للجميع إلا المحجوب', allowOnly: 'حجب الجميع إلا المسموح',
    search: 'ابحث عن تطبيق...', addApp: 'إضافة تطبيق بالاسم',
    pickerTitle: 'اختر تطبيقاً مثبّتاً',
    pickerHint: 'تُعرض التطبيقات التي لها أيقونة في شاشة الجهاز فقط.',
    pickerEmpty: 'لا توجد تطبيقات مطابقة',
    pickerLoading: 'جارٍ التحميل...', pickerAdded: 'مضاف',
    pickerManual: 'إضافة بحزمة يدوياً', close: 'إغلاق',
    noApps: 'لا توجد تطبيقات مُدارة بعد', noAppsHint: 'أضف تطبيقاً يدوياً أو سيظهر تلقائياً عند أول فتح.',
    dailyLimit: 'الحد اليومي (دقيقة)', unlimited: 'بلا حد',
    windows: 'النوافذ المسموحة', addWindow: 'إضافة نافذة',
    from: 'من', to: 'إلى', days: 'الأيام', save: 'حفظ السياسة',
    saved: 'تم الحفظ', blocked: 'محجوب', allowed: 'مسموح', bonus: 'وقت إضافي اليوم',
    bonusTitle: 'طلبات وقت إضافي', bonusHint: 'طلبات واردة من شاشة الحجب على هذا الجهاز.',
    bonusApprove: 'موافقة', bonusDeny: 'رفض', bonusGranted: 'تم منح الوقت', bonusEmpty: 'لا توجد طلبات معلّقة',
    webTitle: 'فلترة المواقع', webHint: 'تحدث محلياً على الجهاز — لا يُرسل أي سجل تصفّح إلينا.',
    domain: 'نطاق', addDomain: 'إضافة نطاق', blockedDomains: 'نطاقات محجوبة',
    allowedDomains: 'نطاقات مسموحة (استثناء)', safeSearch: 'فرض البحث الآمن',
    blockDoh: 'حجب DNS المشفّر (DoH)', blockQuic: 'حجب QUIC لمنع الالتفاف',
    sensitive: 'حسّاس — لا يُطفأ', scheduleTitle: 'الجداول الزمنية',
    scheduleHint: 'يعمل الجدول تلقائياً عند فتح أي تطبيق — لا يحتاج منبّهاً دقيقاً.',
    bed: 'النوم', school: 'المدرسة', addSchedule: 'جدول جديد',
    name: 'الاسم', behavior: 'السلوك', blockAll: 'حجب كل التطبيقات',
    blockExcept: 'حجب الكل إلا المسموح', internetOnly: 'قطع الإنترنت فقط',
    gateTitle: 'بوابة الوالد', gateHint: 'تحمي الإعدادات ببصمة الجهاز أو رمز PIN.',
    biometrics: 'بصمة / قفل الجهاز', pin: 'رمز PIN', setPin: 'تعيين PIN',
    verifyPin: 'تحقق', pinOk: 'تم التحقق', pinBad: 'رمز غير صحيح',
    lockout: 'محاولات كثيرة — انتظر قليلاً', events: 'محاولات الحجب',
    noEvents: 'لا توجد محاولات حجب مسجّلة',
    disclosureTitle: 'إفصاح شفاف', disclosure: 'يستخدم KidGuard إمكانية الوصول لمنع فتح التطبيقات المحجوبة بناءً على إعداداتك، واتصال VPN محلي لفلترة المواقع على الجهاز. لا تتم قراءة محتوى الشاشة ولا إرسال سجل التصفح.',
    policyExpiry: 'صلاحية السياسة', renew: 'تجديد 30 يوماً',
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
    allowAll: 'Tout autoriser sauf la liste', allowOnly: 'Tout bloquer sauf la liste',
    search: 'Rechercher une app...', addApp: 'Ajouter une app',
    pickerTitle: 'Choisir une application installée',
    pickerHint: 'Seules les applications avec une icône sur l’écran d’accueil sont listées.',
    pickerEmpty: 'Aucune application correspondante',
    pickerLoading: 'Chargement...', pickerAdded: 'Ajoutée',
    pickerManual: 'Ajouter par nom de paquet', close: 'Fermer',
    noApps: 'Aucune application gérée', noAppsHint: 'Ajoutez une application ou elle apparaîtra après la première ouverture.',
    dailyLimit: 'Limite quotidienne (min)', unlimited: 'Sans limite',
    windows: 'Plages autorisées', addWindow: 'Ajouter une plage',
    from: 'De', to: 'À', days: 'Jours', save: 'Enregistrer', saved: 'Enregistré',
    blocked: 'Bloquée', allowed: 'Autorisée', bonus: 'Temps bonus aujourd’hui',
    bonusTitle: 'Demandes de temps bonus', bonusHint: 'Demandes venant de l’écran de blocage de cet appareil.',
    bonusApprove: 'Accepter', bonusDeny: 'Refuser', bonusGranted: 'Temps accordé', bonusEmpty: 'Aucune demande en attente',
    webTitle: 'Filtrage web', webHint: 'Filtrage local — aucun historique n’est envoyé.',
    domain: 'Domaine', addDomain: 'Ajouter un domaine', blockedDomains: 'Domaines bloqués',
    allowedDomains: 'Domaines autorisés (exception)', safeSearch: 'Recherche sécurisée',
    blockDoh: 'Bloquer DNS chiffré (DoH)', blockQuic: 'Bloquer QUIC',
    sensitive: 'Sensible — ne pas désactiver', scheduleTitle: 'Plannings',
    scheduleHint: 'Le planning s’applique à chaque ouverture d’application.',
    bed: 'Nuit', school: 'École', addSchedule: 'Nouveau planning',
    name: 'Nom', behavior: 'Comportement', blockAll: 'Bloquer toutes les apps',
    blockExcept: 'Tout bloquer sauf', internetOnly: 'Couper Internet seulement',
    gateTitle: 'Accès parent', gateHint: 'Protégez les réglages par biométrie ou PIN.',
    biometrics: 'Biométrie / verrouillage', pin: 'Code PIN', setPin: 'Définir le PIN',
    verifyPin: 'Vérifier', pinOk: 'Vérifié', pinBad: 'Code incorrect',
    lockout: 'Trop de tentatives — patientez', events: 'Tentatives de blocage',
    noEvents: 'Aucune tentative enregistrée',
    disclosureTitle: 'Transparence', disclosure: 'KidGuard utilise l’accessibilité pour bloquer les applications selon vos réglages, et un VPN local pour filtrer les sites sur l’appareil. Aucun contenu d’écran n’est lu et aucun historique n’est envoyé.',
    policyExpiry: 'Expiration de la politique', renew: 'Renouveler 30 jours',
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
    allowAll: 'Allow all except blocked', allowOnly: 'Block all except allowed',
    search: 'Search apps...', addApp: 'Add an app',
    pickerTitle: 'Choose an installed app',
    pickerHint: 'Only apps with a launcher icon are listed.',
    pickerEmpty: 'No matching apps',
    pickerLoading: 'Loading...', pickerAdded: 'Added',
    pickerManual: 'Add by package name', close: 'Close',
    noApps: 'No managed apps yet', noAppsHint: 'Add an app, or it will appear after first use.',
    dailyLimit: 'Daily limit (min)', unlimited: 'Unlimited',
    windows: 'Allowed windows', addWindow: 'Add window',
    from: 'From', to: 'To', days: 'Days', save: 'Save policy', saved: 'Saved',
    blocked: 'Blocked', allowed: 'Allowed', bonus: 'Bonus time today',
    bonusTitle: 'Extra-time requests', bonusHint: 'Requests coming from the block screen on this device.',
    bonusApprove: 'Approve', bonusDeny: 'Deny', bonusGranted: 'Time granted', bonusEmpty: 'No pending requests',
    webTitle: 'Web filtering', webHint: 'On-device only — no browsing history is sent.',
    domain: 'Domain', addDomain: 'Add domain', blockedDomains: 'Blocked domains',
    allowedDomains: 'Allowed domains (exceptions)', safeSearch: 'Enforce SafeSearch',
    blockDoh: 'Block encrypted DNS (DoH)', blockQuic: 'Block QUIC bypass',
    sensitive: 'Sensitive — do not disable', scheduleTitle: 'Schedules',
    scheduleHint: 'Schedules apply on every app launch — no exact alarm needed.',
    bed: 'Bedtime', school: 'School', addSchedule: 'New schedule',
    name: 'Name', behavior: 'Behavior', blockAll: 'Block all apps',
    blockExcept: 'Block all except', internetOnly: 'Cut internet only',
    gateTitle: 'Parent gate', gateHint: 'Protect settings with device biometrics or a PIN.',
    biometrics: 'Biometrics / device lock', pin: 'PIN', setPin: 'Set PIN',
    verifyPin: 'Verify', pinOk: 'Verified', pinBad: 'Incorrect PIN',
    lockout: 'Too many attempts — wait', events: 'Block attempts',
    noEvents: 'No block attempts recorded',
    disclosureTitle: 'Transparency', disclosure: 'KidGuard uses accessibility to block apps per your settings, and a local VPN to filter sites on the device. No screen content is read and no browsing history is sent.',
    policyExpiry: 'Policy expiry', renew: 'Renew 30 days',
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
  onVpnToggle?: (enabled: boolean) => void;
  onAccessibilityCheck?: () => boolean | null | Promise<boolean | null>;
  blockEvents?: BlockEvent[];
  onBack?: () => void;
}

export const ProtectionCenter: React.FC<Props> = ({
  lang,
  onPinChange,
  pinHash,
  onVpnToggle,
  onAccessibilityCheck,
  blockEvents = [],
  onBack,
}) => {
  const t = L[lang];
  const store = PolicyStore.getInstance();
  const [policy, setPolicy] = useState<PolicyBundle>(defaultPolicy());
  const [tab, setTab] = useState<Tab>('apps');
  const [query, setQuery] = useState('');
  const [newApp, setNewApp] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [installed, setInstalled] = useState<
    Array<{ packageName: string; label: string; icon?: string }>
  >([]);
  const [installedLoading, setInstalledLoading] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [pinStatus, setPinStatus] = useState<'idle' | 'ok' | 'bad' | 'locked'>('idle');
  const [saved, setSaved] = useState(false);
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

  const adminBridge = () =>
    (window as unknown as {
      KidGuardAdmin?: {
        status: () => Promise<{ active: boolean }>;
        request: () => Promise<void>;
        lockNow: () => Promise<{ locked: boolean; reason?: string }>;
      };
    }).KidGuardAdmin;

  const refreshAdmin = () => {
    if (!Capacitor.isNativePlatform()) return;
    void adminBridge()?.status().then((s) => setAdminActive(s.active)).catch(() => setAdminActive(null));
  };

  const watchBridge = () =>
    (window as unknown as {
      KidGuardWatch?: {
        events: () => Promise<{ events: Array<Record<string, unknown>> }>;
        health: () => Promise<Record<string, boolean | number>>;
        clear: () => Promise<void>;
        bonusRequests: () => Promise<{ requests: Array<Record<string, unknown>> }>;
        resolveBonusRequest: (o: { id: string; approve: boolean; minutes?: number }) => Promise<void>;
      };
    }).KidGuardWatch;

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
    const bridge = (window as unknown as {
      KidGuardUsage?: {
        status: () => Promise<{ granted: boolean }>;
        today: () => Promise<Record<string, boolean | number>>;
        openSettings: () => Promise<void>;
      };
    }).KidGuardUsage;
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
    Promise.resolve(onAccessibilityCheck?.())
      .then((v) => { if (alive) setNativeGate(v ?? null); })
      .catch(() => { if (alive) setNativeGate(null); });
    refreshUsage();
    refreshWatch();
    refreshAdmin();
    // Signals and permission state can change in system settings while the
    // panel is open. Poll at a low rate; cleanup on unmount keeps it safe.
    const timer = window.setInterval(() => {
      if (!alive) return;
      refreshWatch();
      refreshAdmin();
    }, 15_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = async (next: PolicyBundle) => {
    setPolicy(next);
    await store.save(next);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };

  const patchApp = (pkg: string, changes: Partial<AppRule>) => {
    const next = {
      ...policy,
      apps: policy.apps.map((a) => (a.packageName === pkg ? { ...a, ...changes } : a)),
    };
    setPolicy(next);
  };

  const addApp = (name: string) => {
    const pkg = name.trim();
    if (!pkg || policy.apps.some((a) => a.packageName === pkg)) return;
    const known = installed.find((i) => i.packageName === pkg);
    const rule: AppRule = {
      packageName: pkg,
      label: known?.label ?? pkg.split('.').pop() ?? pkg,
      icon: known?.icon,
      blocked: false,
      dailyLimitMinutes: null,
      windows: [],
      bonusMinutesToday: 0,
      category: 'OTHER',
      addedAt: Date.now(),
    };
    setPolicy({ ...policy, apps: [...policy.apps, rule] });
    setNewApp('');
  };

  const openPicker = async () => {
    if (!Capacitor.isNativePlatform()) {
      setPickerOpen(true);
      return;
    }
    setPickerOpen(true);
    if (installed.length > 0) return;
    setInstalledLoading(true);
    try {
      const bridge = (window as unknown as {
        KidGuardApps?: {
          list: (opts?: { icons?: boolean }) => Promise<{
            apps: Array<{ packageName: string; label: string; icon?: string }>;
          }>;
        };
      }).KidGuardApps;
      const res = await bridge?.list({ icons: true });
      setInstalled(res?.apps ?? []);
    } catch {
      setInstalled([]);
    } finally {
      setInstalledLoading(false);
    }
  };

  const filtered = useMemo(
    () => policy.apps.filter((a) => a.label.toLowerCase().includes(query.toLowerCase())),
    [policy.apps, query]
  );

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
    if (!domain) return false;
    if (policy.webFilter.customBlockedDomains.includes(domain)) {
      setNewDomain('');
      return true;
    }
    setPolicy({
      ...policy,
      webFilter: {
        ...policy.webFilter,
        customBlockedDomains: [...policy.webFilter.customBlockedDomains, domain],
      },
    });
    setNewDomain('');
    return true;
  };

  const pickerList = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const managed = new Set(policy.apps.map((a) => a.packageName));
    return installed
      .filter((i) => (q ? i.label.toLowerCase().includes(q) || i.packageName.includes(q) : true))
      .map((i) => ({ ...i, managed: managed.has(i.packageName) }));
  }, [installed, pickerQuery, policy.apps]);

  const tabs: { id: Tab; icon: React.ReactNode; label: string }[] = [
    { id: 'apps', icon: <LayoutGrid className="h-4 w-4" />, label: t.apps },
    { id: 'web', icon: <Globe2 className="h-4 w-4" />, label: t.web },
    { id: 'schedules', icon: <CalendarClock className="h-4 w-4" />, label: t.schedules },
    { id: 'gate', icon: <Lock className="h-4 w-4" />, label: t.gate },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 pb-[env(safe-area-inset-bottom)]">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={lang === 'ar' ? 'العودة للوحة الوالد' : lang === 'fr' ? 'Retour au tableau parent' : 'Back to parent dashboard'}
              className="mb-2 flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              {lang === 'ar' ? '← لوحة الوالد' : lang === 'fr' ? '← Tableau parent' : '← Parent dashboard'}
            </button>
          )}
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {t.title}
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={policy.expiresAt > Date.now() ? 'success' : 'danger'}>
            {t.policyExpiry}: {new Date(policy.expiresAt).toLocaleDateString()}
          </Badge>
          <Button variant="secondary" onClick={() => store.renew().then(setPolicy)}>
            <RefreshCw className="h-4 w-4" /> {t.renew}
          </Button>
          <Button onClick={() => persist(policy)}>
            {saved ? <Check className="h-4 w-4" /> : null} {saved ? t.saved : t.save}
          </Button>
        </div>
      </div>

      {/* Transparency notice — required by policy, collapsible but open by default */}
      <details open className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900 dark:bg-blue-950/30">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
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
                const bridge = (window as unknown as {
                  KidGuardUsage?: { openSettings: () => Promise<void> };
                }).KidGuardUsage;
                void bridge?.openSettings().catch(() => undefined);
              }}
            >
              {t.usageGrant}
            </Button>
          </div>
        </Card>
      )}

      {/* App picker */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/70 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.pickerTitle}
        >
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">{t.pickerTitle}</h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">{t.pickerHint}</p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label={t.close}
                className="min-h-[44px] min-w-[44px] shrink-0 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <input
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder={t.search}
              aria-label={t.search}
              className={`${inputClass} mt-3`}
            />

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
              {installedLoading ? (
                <p className="p-6 text-center text-xs text-slate-500">{t.pickerLoading}</p>
              ) : pickerList.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">{t.pickerEmpty}</p>
              ) : (
                <ul className="space-y-1">
                  {pickerList.map((app) => (
                    <li key={app.packageName}>
                      <button
                        type="button"
                        disabled={app.managed}
                        onClick={() => {
                          addApp(app.packageName);
                          setPickerOpen(false);
                          setPickerQuery('');
                        }}
                        className="flex w-full items-center gap-3 rounded-xl p-2 text-start hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
                      >
                        {app.icon ? (
                          <img src={app.icon} alt="" className="h-9 w-9 shrink-0 rounded-lg" />
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800">
                            <Smartphone className="h-4 w-4" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {app.label}
                          </span>
                          <span className="block truncate font-mono text-[10px] text-slate-500" dir="ltr">
                            {app.packageName}
                          </span>
                        </span>
                        {app.managed && <Badge tone="success">{t.pickerAdded}</Badge>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700">
              <p className="mb-2 text-[11px] font-semibold text-slate-500">{t.pickerManual}</p>
              <div className="flex gap-2">
                <input
                  value={newApp}
                  onChange={(e) => setNewApp(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      addApp(newApp);
                      setPickerOpen(false);
                    }
                  }}
                  placeholder="com.example.app"
                  aria-label={t.pickerManual}
                  dir="ltr"
                  className={`${inputClass} text-left`}
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    addApp(newApp);
                    setPickerOpen(false);
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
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
                            refreshWatch();
                            void store.load().then(setPolicy);
                          })
                          .catch(() => undefined);
                      }}
                    >
                      {t.bonusDeny}
                    </Button>
                    <Button
                      onClick={() => {
                        void watchBridge()
                          ?.resolveBonusRequest({ id: r.id, approve: true, minutes: r.requestedMinutes })
                          .then(() => {
                            refreshWatch();
                            void store.load().then(setPolicy);
                          })
                          .catch(() => undefined);
                      }}
                    >
                      {t.bonusApprove}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">{t.appsTitle}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{t.appsHint}</p>
              </div>
              <div className="flex gap-1 rounded-lg border border-slate-200 p-1 dark:border-slate-700">
                {(['BLOCKLIST', 'ALLOWLIST'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPolicy({ ...policy, mode })}
                    className={`min-h-[40px] rounded-md px-3 text-xs font-bold transition-colors ${
                      policy.mode === mode
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {mode === 'BLOCKLIST' ? t.allowAll : t.allowOnly}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute inset-y-0 left-3 h-4 w-4 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.search}
                  aria-label={t.search}
                  className={`${inputClass} ps-9`}
                />
              </div>
              <Button variant="secondary" onClick={() => void openPicker()} ariaLabel={t.addApp}>
                <Plus className="h-4 w-4" /> {t.addApp}
              </Button>
            </div>
          </Card>

          {filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Smartphone className="h-9 w-9" />}
                title={t.noApps}
                hint={t.noAppsHint}
              />
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filtered.map((app) => (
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
                      aria-label={`${t.blocked}: ${app.label}`}
                      onClick={() =>
                        patchApp(app.packageName, {
                          blocked: !app.blocked,
                        })
                      }
                      className={`min-h-[36px] shrink-0 rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                        app.blocked
                          ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      }`}
                    >
                      {app.blocked ? t.blocked : t.allowed}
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
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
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
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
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
                              className={`h-8 w-8 rounded-md text-[10px] font-bold ${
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
                          aria-label="delete window"
                          onClick={() =>
                            patchApp(app.packageName, {
                              windows: app.windows.filter((_, j) => j !== i),
                            })
                          }
                          className="ms-auto text-red-500 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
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
                onChange={(v) => {
                  const next = { ...policy, webFilter: { ...policy.webFilter, enabled: v } };
                  setPolicy(next);
                  void store.save(next);
                  onVpnToggle?.(v);
                }}
                label={t.webTitle}
              />
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {(Object.keys(FILTER_LABELS[lang]) as FilterCategory[]).map((cat) => (
                <div
                  key={cat}
                  className="flex items-center justify-between rounded-xl border border-slate-200 px-3 dark:border-slate-700"
                >
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {FILTER_LABELS[lang][cat]}
                    {cat === 'PORNOGRAPHY' && (
                      <span className="me-2 text-[10px] text-red-500">{t.sensitive}</span>
                    )}
                  </span>
                  <Toggle
                    checked={policy.webFilter.categories[cat]}
                    onChange={(v) => {
                      const wf = { ...policy.webFilter, categories: { ...policy.webFilter.categories, [cat]: v } };
                      setPolicy({ ...policy, webFilter: wf });
                    }}
                    label={FILTER_LABELS[lang][cat]}
                  />
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Toggle
                checked={policy.webFilter.safeSearch}
                onChange={(v) => setPolicy({ ...policy, webFilter: { ...policy.webFilter, safeSearch: v } })}
                label={t.safeSearch}
              />
              <Toggle
                checked={policy.webFilter.blockDoh}
                onChange={(v) => setPolicy({ ...policy, webFilter: { ...policy.webFilter, blockDoh: v } })}
                label={t.blockDoh}
              />
              <Toggle
                checked={policy.webFilter.blockQuic}
                onChange={(v) => setPolicy({ ...policy, webFilter: { ...policy.webFilter, blockQuic: v } })}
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
                  onChange={(e) => setNewDomain(e.target.value)}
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
              <ul className="mt-3 space-y-1">
                {policy.webFilter.customBlockedDomains.map((d) => (
                  <li key={d} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60" dir="ltr">
                    <span className="font-mono text-slate-700 dark:text-slate-300">{d}</span>
                    <button
                      type="button"
                      aria-label={`delete ${d}`}
                      onClick={() =>
                        setPolicy({
                          ...policy,
                          webFilter: {
                            ...policy.webFilter,
                            customBlockedDomains: policy.webFilter.customBlockedDomains.filter((x) => x !== d),
                          },
                        })
                      }
                      className="text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-50">{t.allowedDomains}</h4>
              <ul className="mt-3 space-y-1">
                {policy.webFilter.customAllowedDomains.map((d) => (
                  <li key={d} className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-xs dark:bg-emerald-950/30" dir="ltr">
                    <span className="font-mono text-emerald-800 dark:text-emerald-300">{d}</span>
                    <button
                      type="button"
                      aria-label={`delete ${d}`}
                      onClick={() =>
                        setPolicy({
                          ...policy,
                          webFilter: {
                            ...policy.webFilter,
                            customAllowedDomains: policy.webFilter.customAllowedDomains.filter((x) => x !== d),
                          },
                        })
                      }
                      className="text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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
                const s: Schedule = {
                  id: `sch_${Date.now()}`,
                  name: t.bed,
                  windows: [{ startMinuteOfDay: 21 * 60 + 30, endMinuteOfDay: 6 * 60 + 30, daysOfWeek: [1, 2, 3, 4, 5, 6, 7] }],
                  behavior: 'BLOCK_ALL',
                  enabled: true,
                  exceptPackages: ['com.kidguard.app'],
                };
                if (!window.confirm(t.addSchedule)) return;
                setPolicy({ ...policy, schedules: [...policy.schedules, s] });
              }}
            >
              <Plus className="h-4 w-4" /> {t.addSchedule}
            </Button>
          </div>
          <div className="mt-4 space-y-3">
            {policy.schedules.length === 0 && (
              <EmptyState icon={<CalendarClock className="h-9 w-9" />} title={t.noApps} hint={t.scheduleHint} />
            )}
            {policy.schedules.map((s) => (
              <div key={s.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <input
                      value={s.name}
                      aria-label={t.name}
                      onChange={(e) =>
                        setPolicy({
                          ...policy,
                          schedules: policy.schedules.map((x) => x.id === s.id ? { ...x, name: e.target.value } : x),
                        })
                      }
                      className="min-h-[36px] w-40 rounded-lg border border-slate-300 bg-white px-2 text-sm font-bold dark:border-slate-600 dark:bg-slate-800"
                    />
                    <Badge tone={s.enabled ? 'success' : 'neutral'}>
                      {s.enabled ? t.allowed : t.blocked}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={s.behavior}
                      aria-label={t.behavior}
                      onChange={(e) =>
                        setPolicy({
                          ...policy,
                          schedules: policy.schedules.map((x) =>
                            x.id === s.id ? { ...x, behavior: e.target.value as Schedule['behavior'] } : x
                          ),
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
                    >
                      <option value="BLOCK_ALL">{t.blockAll}</option>
                      <option value="BLOCK_ALL_EXCEPT">{t.blockExcept}</option>
                      <option value="BLOCK_INTERNET_ONLY">{t.internetOnly}</option>
                      <option value="NO_LIMIT_COUNTING">NO_LIMIT_COUNTING</option>
                    </select>
                    <Toggle
                      checked={s.enabled}
                      onChange={(v) =>
                        setPolicy({
                          ...policy,
                          schedules: policy.schedules.map((x) => x.id === s.id ? { ...x, enabled: v } : x),
                        })
                      }
                      label={`${t.allowed} ${s.name}`}
                    />
                    <button
                      type="button"
                      aria-label={`delete ${s.name}`}
                      onClick={() =>
                        setPolicy({ ...policy, schedules: policy.schedules.filter((x) => x.id !== s.id) })
                      }
                      className="text-red-500 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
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
                  onChange={(e) => { setPinDraft(e.target.value); setPinStatus('idle'); }}
                  placeholder="4–12"
                  aria-label={t.pin}
                  className={inputClass}
                />
                <Button
                  variant="secondary"
                  disabled={pinDraft.length < 4}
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
              <EmptyState icon={<ShieldAlert className="h-8 w-8" />} title={t.noEvents} hint={t.disclosure} />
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

          <Card tone={nativeGate === false ? 'danger' : 'success'}>
            <div className="flex items-start gap-3">
              {nativeGate === false ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              ) : (
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              )}
              <div>
                <p className="text-sm font-semibold">
                  {nativeGate === false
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
                  {nativeGate === false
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
                      const bridge = (window as unknown as {
                        KidGuardGate?: { openSettings: () => Promise<void> };
                      }).KidGuardGate;
                      if (bridge) void bridge.openSettings().catch(() => undefined);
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
                health?.gateEnabled ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
              }`}>
                {t.healthGate}: {health?.gateEnabled ? t.on : t.off}
              </span>
              <span className={`rounded-lg px-2 py-1.5 font-semibold ${
                health?.vpnConfigured ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}>
                {t.healthVpn}: {health?.vpnConfigured ? t.on : t.off}
              </span>
              <span className={`rounded-lg px-2 py-1.5 font-semibold ${
                health?.usageAccess ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}>
                {t.healthUsage}: {health?.usageAccess ? t.on : t.off}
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
    </div>
  );
};
