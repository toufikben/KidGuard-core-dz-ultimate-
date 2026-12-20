import React, { useState } from 'react'
import { Capacitor } from '@capacitor/core';
import {
  Settings,
  Globe,
  Sun,
  Moon,
  Monitor,
  BellRing,
  Smartphone,
  Check,
  ShieldAlert,
  Volume2,
  Vibrate,
  Save,
  Activity,
  Heart,
  Mail,
  MessageCircle,
  HelpCircle,
  Key,
  ExternalLink,
  CheckCircle,
  X,
  Send,
  Loader2,
} from 'lucide-react';
import { AlertPolicyConfig, HealthStatus, DeviceRole } from '../types';
import { Language, translations } from '../translations';
import { PLAY_STORE_URL } from '../config';
import QRCode from 'qrcode';
import { hashPin } from '../services/SecurityUtils';
import { privacyDataService } from '../services/PrivacyDataService';
import { AlertPolicyManager } from '../services/AlertPolicyManager';
import { SmsService } from '../services/SmsService';
import { EmailService } from '../services/EmailService';
import { shareText } from '../services/NativeShareService';
import { storedChildName } from '../services/childName';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  setLang: (lang: Language) => void;
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  alertPolicy: AlertPolicyConfig;
  onUpdateAlertPolicy: (newConfig: Partial<AlertPolicyConfig>) => void;
  healthStatus?: HealthStatus;
  role: DeviceRole;
  onReplayOnboarding?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  lang,
  setLang,
  theme,
  setTheme,
  alertPolicy,
  onUpdateAlertPolicy,
  healthStatus,
  role,
  onReplayOnboarding,
}) => {
  const t = translations[lang];
  /** Local ar/fr/en selector — this modal has many strings that are not in
   *  the shared translations table, so they are resolved here.
   */
  const tr = (ar: string, fr: string, en: string) =>
    lang === 'fr' ? fr : lang === 'en' ? en : ar;
  const [qrDataUrl, setQrDataUrl] = React.useState('');
  const [copyStatus, setCopyStatus] = React.useState('');

  React.useEffect(() => {
    void QRCode.toDataURL(PLAY_STORE_URL, { width: 220, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, []);

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(PLAY_STORE_URL);
      } else {
        const el = document.createElement('textarea');
        el.value = PLAY_STORE_URL;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        el.remove();
      }
      setCopyStatus(lang === 'ar' ? 'تم نسخ الرابط' : lang === 'fr' ? 'Lien copié' : 'Link copied');
    } catch {
      setCopyStatus(lang === 'ar' ? 'تعذّر نسخ الرابط' : lang === 'fr' ? 'Copie impossible' : 'Could not copy link');
    }
  };

  // Local state for policy form
  const [parentPhone, setParentPhone] = useState(alertPolicy.parentPhone);
  const [childName, setChildName] = useState(
    storedChildName(alertPolicy.childName)
  );
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [smsEnabled, setSmsEnabled] = useState(alertPolicy.smsEnabled);
  const [firstExitAlertEnabled, setFirstExitAlertEnabled] = useState(
    alertPolicy.firstExitAlertEnabled
  );
  const [triggerEmergencyOnExit, setTriggerEmergencyOnExit] = useState(
    alertPolicy.triggerEmergencyOnExit ?? true
  );
  const [instant1mExitEmergency, setInstant1mExitEmergency] = useState(
    alertPolicy.instant1mExitEmergency ?? false
  );
  const [exitConfirmationsRequired, setExitConfirmationsRequired] = useState(
    alertPolicy.exitConfirmationsRequired ?? 3
  );
  const [exitConfirmationDelayMinutes, setExitConfirmationDelayMinutes] = useState(
    alertPolicy.exitConfirmationDelayMinutes ?? 0
  );
  const [autoSmsLocationOnExit] = useState(false);
  const [smsMode] = useState<'CONFIRM'>('CONFIRM');
  const [emailEnabled, setEmailEnabled] = useState(alertPolicy.emailEnabled ?? false);
  const [emailRecipient, setEmailRecipient] = useState(alertPolicy.emailRecipient ?? '');
  const [showEmailHelp, setShowEmailHelp] = useState(false);
  const [isTestingEmail, setIsTestingEmail] = useState(false);
  const [batterySmsEnabled, setBatterySmsEnabled] = useState(alertPolicy.batterySmsEnabled ?? true);
  const [batteryAlertThreshold, setBatteryAlertThreshold] = useState(alertPolicy.batteryAlertThreshold ?? 15);
  const [followUpIntervalMinutes, setFollowUpIntervalMinutes] = useState(
    alertPolicy.followUpIntervalMinutes
  );
  const [maxFollowUpAlerts, setMaxFollowUpAlerts] = useState(
    alertPolicy.maxFollowUpAlerts
  );
  const [resetOnReturn] = useState(alertPolicy.resetOnReturn);
  const [soundAlertEnabled, setSoundAlertEnabled] = useState(
    alertPolicy.soundAlertEnabled
  );
  const [vibrationEnabled, setVibrationEnabled] = useState(
    alertPolicy.vibrationEnabled
  );

  const [savedSuccess, setSavedSuccess] = useState(false);
  const savedTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => () => {
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
  }, []);
  const [privacyStatus, setPrivacyStatus] = useState('');
  const [showSmsRationale, setShowSmsRationale] = useState(false);

  const handleExportData = async () => {
    try {
    const payload = JSON.stringify(await privacyDataService.exportData(), null, 2);
    const filename = `kidguard-data-export-${new Date().toISOString().slice(0, 10)}.json`;
    if (Capacitor.isNativePlatform()) {
      // A blob: download inside the Android WebView silently goes nowhere
      // (no DownloadListener), yet the old code claimed the file was saved.
      // Use the native share sheet and report honestly from its result.
      const ok = await shareText('KidGuard', payload, filename);
      setPrivacyStatus(
        ok
          ? lang === 'ar'
            ? 'تم تجهيز ملف التصدير المنقّح ومشاركته.'
            : lang === 'fr'
            ? 'L’export expurgé a été préparé et partagé.'
            : 'The redacted export was prepared and shared.'
          : lang === 'ar'
            ? 'تعذّرت مشاركة ملف التصدير — لم يُحفظ شيء.'
            : lang === 'fr'
            ? 'Partage de l’export impossible — rien n’a été enregistré.'
            : 'Could not share the export — nothing was saved.'
      );
      return;
    }
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    setPrivacyStatus(tr('تم تجهيز ملف التصدير المنقّح وحفظه على جهازك.', 'L’export expurgé a été préparé et enregistré sur cet appareil.', 'The redacted export was prepared and saved on this device.'));
    } catch {
      setPrivacyStatus(
        lang === 'ar'
          ? 'تعذّر تصدير البيانات.'
          : lang === 'fr'
          ? 'Export impossible.'
          : 'Could not export data.',
      );
    }
  };

  const handleDeleteLocalData = async () => {
    const confirmed = window.confirm(
      lang === 'ar'
        ? 'سيحذف هذا كل بيانات KidGuard المحلية، بما فيها المناطق والسجل. هل تريد المتابعة؟'
        : lang === 'fr'
        ? 'Cela supprimera toutes les données locales de KidGuard, y compris les zones et l’historique. Continuer ?'
        : 'This deletes all local KidGuard data, including zones and history. Continue?'
    );
    if (!confirmed) return;
    try {
      await privacyDataService.deleteLocalData();
    } catch {
      setPrivacyStatus(
        lang === 'ar'
          ? 'تعذّر حذف البيانات كاملة — حاول مجدداً.'
          : lang === 'fr'
          ? 'Suppression incomplète — réessayez.'
          : 'Could not fully delete data — try again.',
      );
      return;
    }
    window.alert(tr('تم حذف البيانات المحلية. سيُعاد تشغيل التطبيق.', 'Données locales supprimées. L’application va se recharger.', 'Local data deleted. The app will reload.'));
    window.location.reload();
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin || confirmPin) {
      // hashPin/checkPinGate accept 4–12 digits; capping the UI at 8 silently
      // truncated longer PINs instead of rejecting them.
      if (!/^\d{4,12}$/.test(newPin) || newPin !== confirmPin) {
        window.alert(
          lang === 'ar'
            ? 'يجب أن يكون PIN من 4 إلى 12 رقماً وأن يتطابق الحقلان.'
            : lang === 'fr'
            ? 'Le PIN doit comporter 4 à 12 chiffres et les deux champs doivent correspondre.'
            : 'PIN must be 4–12 digits and both fields must match.',
        );
        return;
      }
    }
    if (parentPhone.trim() && !AlertPolicyManager.isValidAlgeriaPhone(parentPhone)) {
      // The manager rejects malformed numbers silently, so the exit alert used
      // to be dropped with no feedback and the parent believed SMS was armed.
      window.alert(
        lang === 'ar'
          ? 'رقم هاتف الوالد غير صالح. استعمل المنصة الجزائرية مثل +213555123456 أو 0555123456.'
          : lang === 'fr'
          ? 'Numéro de parent invalide. Utilisez un numéro mobile algérien, ex. +213555123456.'
          : 'Invalid parent phone. Use an Algerian mobile number, e.g. +213555123456.',
      );
      return;
    }
    if (emailEnabled && !emailRecipient.trim()) {
      // Enabling e-mail hand-off with no recipient stored a config that looks
      // armed but can never fire; the parent saw "saved" and heard nothing.
      window.alert(
        lang === 'ar'
          ? 'أدخل بريد الوالد أو أوقف خيار الإرسال بالبريد.'
          : lang === 'fr'
          ? "Saisissez l'e-mail du parent ou désactivez l'envoi par e-mail."
          : 'Enter the parent e-mail, or turn e-mail sending off.',
      );
      return;
    }
    if (emailEnabled && emailRecipient.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailRecipient.trim())) {
      window.alert(
        lang === 'ar'
          ? 'بريد الوالد غير صالح.'
          : lang === 'fr'
          ? 'Adresse e-mail du parent invalide.'
          : 'Invalid parent email address.',
      );
      return;
    }
    onUpdateAlertPolicy({
      parentPhone: parentPhone.trim(),
      childName: storedChildName(childName),
      smsEnabled,
      firstExitAlertEnabled,
      triggerEmergencyOnExit,
      instant1mExitEmergency,
      exitConfirmationsRequired,
      exitConfirmationDelayMinutes,
      autoSmsLocationOnExit: false,
      smsMode: 'CONFIRM',
      emailEnabled,
      emailMode: 'MAILTO',
      emailRecipient: emailRecipient.trim(),
      batterySmsEnabled,
      batteryAlertThreshold,
      followUpIntervalMinutes,
      maxFollowUpAlerts,
      resetOnReturn,
      soundAlertEnabled,
      vibrationEnabled,
      ...(newPin ? { parentPinHash: await hashPin(newPin) } : {}),
    });
    setNewPin('');
    setConfirmPin('');
    setSavedSuccess(true);
    setPrivacyStatus(tr('تم حفظ الإعدادات محليًا على هذا الجهاز.', 'Paramètres enregistrés localement sur cet appareil.', 'Settings saved locally on this device.'));
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => {
      savedTimerRef.current = null;
      setSavedSuccess(false);
    }, 2500);
  };

  const handleTestEmail = async () => {
    if (!emailRecipient) {
      window.alert(tr('يرجى إدخال بريد الوالد أولاً.', 'Saisissez d’abord l’e-mail du parent.', 'Please enter parent email first.'));
      return;
    }
    setIsTestingEmail(true);
    try {
      const success = await EmailService.getInstance().sendEmail(
        emailRecipient,
        tr('رسالة تجربة KidGuard', 'Message de test KidGuard', 'KidGuard Test Message'),
        tr('رسالة تجريبية للتأكد من إعدادات البريد.', 'Message de test pour vérifier la configuration e-mail.', 'Test message to verify email settings.')
      );
      window.alert(success
        ? tr('تم فتح تطبيق البريد. اضغط إرسال هناك لإتمام التجربة.', 'Application e-mail ouverte. Touchez Envoyer pour terminer le test.', 'Mail app opened. Tap Send there to complete the test.')
        : tr('تعذّر فتح تطبيق البريد.', 'Impossible d’ouvrir l’application e-mail.', 'Could not open the mail app.'));
    } catch (error) {
      console.error('Test email error', error);
      // Without this the button silently did nothing on any thrown error.
      window.alert(
        lang === 'ar'
          ? 'تعذّر فتح تطبيق البريد. تأكد من تثبيت تطبيق بريد على الجهاز.'
          : lang === 'fr'
          ? "Impossible d'ouvrir l'application de messagerie. Vérifiez qu'une application e-mail est installée."
          : 'Could not open the mail app. Make sure a mail app is installed.'
      );
    } finally {
      setIsTestingEmail(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-slate-100">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-800 bg-slate-900/90 sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Settings className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                {lang === 'ar' ? 'إعدادات التطبيق والتنبيهات' : lang === 'fr' ? 'Paramètres de l\'application' : 'App Settings & Policies'}
              </h2>
              <p className="text-xs text-slate-400">
                {lang === 'ar'
                  ? 'التحكم في لغة التطبيق، المظهر، وسلوك التنبيهات المباشرة'
                  : lang === 'fr'
                  ? 'Langue de l’application, apparence, et comportement des alertes'
                  : 'Customize app language, theme appearance, and live alerts'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : lang === 'fr' ? 'Fermer' : 'Close'}
            className="p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-all active:scale-95"
            title={lang === 'ar' ? 'إغلاق' : lang === 'fr' ? 'Fermer' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body Scrollable */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 text-sm">

          {/* SECTION 1: Language & Theme Controls */}
          <div className="bg-slate-800/60 border border-slate-700/60 rounded-2xl p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-bold text-emerald-400 flex items-center gap-2 border-b border-slate-700/60 pb-2.5">
              <Globe className="w-4 h-4 text-emerald-400" />
              <span>{tr('تخصيص اللغة والمظهر', 'Langue et apparence', 'Language & Appearance')}</span>
            </h3>

            {/* Language Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                {tr('اختر لغة واجهة التطبيق:', 'Choisissez la langue d’affichage :', 'Select Display Language:')}
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setLang('ar')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-2 ${
                    lang === 'ar'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-md ring-2 ring-emerald-500/30'
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span className="text-sm">🇩🇿</span>
                  <span>العربية</span>
                  {lang === 'ar' && <Check className="w-3.5 h-3.5 ml-auto text-emerald-200" />}
                </button>

                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-2 ${
                    lang === 'en'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-md ring-2 ring-emerald-500/30'
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span className="text-sm">🇬🇧</span>
                  <span>English</span>
                  {lang === 'en' && <Check className="w-3.5 h-3.5 ml-auto text-emerald-200" />}
                </button>

                <button
                  type="button"
                  onClick={() => setLang('fr')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-2 ${
                    lang === 'fr'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-md ring-2 ring-emerald-500/30'
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span className="text-sm">🇫🇷</span>
                  <span>Français</span>
                  {lang === 'fr' && <Check className="w-3.5 h-3.5 ml-auto text-emerald-200" />}
                </button>
              </div>
            </div>

            {/* Theme Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                {tr('اختر مظهر التطبيق (الثيم):', 'Choisissez le thème :', 'Select Theme:')}
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                    theme === 'dark'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Moon className="w-4 h-4 text-emerald-300" />
                  <span>{tr('داكن', 'Sombre', 'Dark')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                    theme === 'light'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Sun className="w-4 h-4 text-amber-400" />
                  <span>{tr('فاتح', 'Clair', 'Light')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTheme('system')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                    theme === 'system'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                      : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Monitor className="w-4 h-4 text-blue-400" />
                  <span>{tr('تلقائي', 'Système', 'System')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 2: Policy & Phone Settings Form */}
          <form onSubmit={handleSavePolicy} className="bg-slate-800/60 border border-slate-700/60 rounded-2xl p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-bold text-amber-400 flex items-center gap-2 border-b border-slate-700/60 pb-2.5">
              <BellRing className="w-4 h-4 text-amber-400" />
              <span>{t.alertPolicyTitle}</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t.childNameLabel}
                </label>
                <input
                  type="text"
                  required
                  value={childName}
                  onChange={(e) => setChildName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-white text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t.parentPhoneLabel}
                </label>
                <input
                  type="tel"
                  required
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder="+213555123456"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-white font-mono text-center text-sm focus:outline-none focus:border-emerald-500 tracking-wider"
                />
                <span className="text-[10px] text-slate-400 block mt-1 text-center">
                  {t.phoneDirNotice}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">{lang === 'ar' ? 'PIN الوالد الجديد (اختياري)' : lang === 'fr' ? 'Nouveau PIN parent (optionnel)' : 'New parent PIN (optional)'}</label>
                <input type="password" inputMode="numeric" autoComplete="new-password" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder={lang === 'ar' ? '4-12 رقماً' : lang === 'fr' ? '4-12 chiffres' : '4-12 digits'} className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-white font-mono text-center text-sm focus:outline-none focus:border-amber-500" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">{lang === 'ar' ? 'تأكيد PIN الوالد' : lang === 'fr' ? 'Confirmer le PIN parent' : 'Confirm parent PIN'}</label>
                <input type="password" inputMode="numeric" autoComplete="new-password" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder={lang === 'ar' ? 'أعد الإدخال' : lang === 'fr' ? 'Ressaisissez' : 'Re-enter'} className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-white font-mono text-center text-sm focus:outline-none focus:border-amber-500" />
              </div>
            </div>

            {/* Toggle Switches */}
            <div className="space-y-3 pt-2">
              {/* Option 1: Full Emergency / Danger Mode Trigger */}
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-red-950/50 border border-red-500/50 cursor-pointer hover:border-red-400 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-red-500/20 text-red-400 border border-red-500/30 shrink-0">
                    <ShieldAlert className="w-5 h-5 text-red-400 animate-pulse" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-red-200 block">
                      {lang === 'ar' ? 'تفعيل / إطفاء وضع الخطر الكامل وصفارة SOS عند الخروج' : lang === 'fr' ? 'Activer/désactiver le mode danger complet et la sirène SOS à la sortie' : 'Turn full danger mode & SOS siren on/off on exit'}
                    </span>
                    <span className="text-[10px] text-red-300/80 block mt-0.5">
                      {triggerEmergencyOnExit
                        ? lang === 'ar' ? 'مفعّل حالياً: إطلاق حالة الخطر وصفارة SOS تلقائياً فور الخروج من المنطقة' : lang === 'fr' ? 'Activé : danger et sirène SOS déclenchés automatiquement à la sortie' : 'On: danger state and SOS siren triggered automatically on exit'
                        : lang === 'ar' ? 'معطّل (منطفئ): لن يتم إطلاق صفارة SOS تلقائياً، سيكون التنبيه هادئاً' : lang === 'fr' ? 'Désactivé : pas de sirène SOS automatique, alerte discrète' : 'Off: SOS siren will not trigger automatically; quiet alert'}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={triggerEmergencyOnExit}
                  onChange={(e) => setTriggerEmergencyOnExit(e.target.checked)}
                  className="w-5 h-5 rounded text-red-600 focus:ring-red-500 bg-slate-800 border-red-700 shrink-0 cursor-pointer"
                />
              </label>

              {/* Option 2: Instant 1m Exit Emergency Mode */}
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-orange-950/40 border border-orange-500/40 cursor-pointer hover:border-orange-400 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-orange-500/20 text-orange-400 border border-orange-500/30 shrink-0">
                    <ShieldAlert className="w-5 h-5 text-orange-400" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-orange-200 block">
                      {lang === 'ar' ? 'تفعيل وضع الخطر المباشر فوراً عند الابتعاد بـ 1 متر' : lang === 'fr' ? 'Mode danger immédiat dès 1 mètre franchi' : 'Immediate danger mode as soon as 1 metre out'}
                    </span>
                    <span className="text-[10px] text-orange-300/80 block mt-0.5">
                      {instant1mExitEmergency
                        ? lang === 'ar' ? 'مفعّل: التحول الفوري لوضع الخطر بمجرد كسر حدود المنطقة الآمنة بـ 1 متر' : lang === 'fr' ? 'Activé : passage immédiat en danger dès 1 mètre franchi' : 'On: immediate danger as soon as the safe-zone boundary is crossed by 1 m'
                        : lang === 'ar' ? 'معطّل (منطفئ): يتطلب التأكد لعدة ثوانٍ قبل التحول لخطر' : lang === 'fr' ? 'Désactivé : confirmation sur plusieurs secondes requise' : 'Off: requires confirmation over several seconds before danger'}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={instant1mExitEmergency}
                  onChange={(e) => setInstant1mExitEmergency(e.target.checked)}
                  className="w-5 h-5 rounded text-orange-600 focus:ring-orange-500 bg-slate-800 border-orange-700 shrink-0 cursor-pointer"
                />
              </label>

              <div className="rounded-xl border border-blue-500/30 bg-blue-950/30 p-3 space-y-3">
                <p className="text-xs font-bold text-blue-200">{lang === 'ar' ? 'تأكيد الخروج من المنطقة الآمنة' : lang === 'fr' ? 'Confirmation de sortie de zone sûre' : 'Safe-zone exit confirmation'}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/60 p-2.5 text-[11px]">{lang === 'ar' ? 'عدد القراءات الموثوقة' : lang === 'fr' ? 'Lectures fiables requises' : 'Trusted readings required'}<input type="number" min={1} max={10} value={exitConfirmationsRequired} onChange={(e) => setExitConfirmationsRequired(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} className="w-16 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-center" /></label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/60 p-2.5 text-[11px]">{lang === 'ar' ? 'مدة التأكيد بالدقائق' : lang === 'fr' ? 'Délai de confirmation (min)' : 'Confirmation delay (min)'}<input type="number" min={0} max={30} value={exitConfirmationDelayMinutes} onChange={(e) => setExitConfirmationDelayMinutes(Math.min(30, Math.max(0, Number(e.target.value) || 0)))} className="w-16 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-center" /></label>
                </div>
                <p className="text-[10px] leading-5 text-blue-200/70">{lang === 'ar' ? 'يمكنك الزيادة أو النقصان. يستعمل التطبيق قراءة واحدة على الأقل و10 كحد أقصى، ومدة من 0 إلى 30 دقيقة لتقليل الإنذارات الكاذبة.' : lang === 'fr' ? 'Ajustez librement : 1 à 10 lectures et 0 à 30 minutes pour réduire les fausses alertes.' : 'Adjust freely: 1–10 readings and 0–30 minutes to reduce false alarms.'}</p>
              </div>

              <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Mail className="w-5 h-5 text-emerald-400" />
                    <div><p className="text-xs font-bold text-emerald-200">{lang === 'ar' ? 'إرسال الموقع بالبريد الإلكتروني' : lang === 'fr' ? 'Envoyer la position par e-mail' : 'Send location by e-mail'}</p><p className="text-[10px] text-emerald-300/80">{lang === 'ar' ? 'إرسال تلقائي عند تأكيد الخروج أو فتح تطبيق البريد يدوياً' : lang === 'fr' ? 'Envoi automatique à la sortie confirmée ou ouverture manuelle du mail' : 'Automatic on confirmed exit, or manual mail-app open'}</p></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowEmailHelp(!showEmailHelp)}
                      aria-label={lang === 'ar' ? 'شرح البريد' : lang === 'fr' ? 'Aide e-mail' : 'Email help'}
                      aria-expanded={showEmailHelp}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center"
                      title={lang === 'ar' ? 'شرح البريد' : lang === 'fr' ? 'Aide e-mail' : 'Email help'}
                    >
                      <HelpCircle className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                    </button>
                    <input
                      type="checkbox"
                      checked={emailEnabled}
                      onChange={(e) => setEmailEnabled(e.target.checked)}
                      aria-label={lang === 'ar' ? 'إرسال الموقع بالبريد الإلكتروني' : lang === 'fr' ? 'Envoyer la position par e-mail' : 'Send location by e-mail'}
                      className="w-5 h-5 rounded text-emerald-600 bg-slate-800"
                    />
                  </div>
                </div>
                {showEmailHelp && <div className="rounded-lg border border-cyan-400/30 bg-cyan-950/30 p-3 text-[11px] leading-5 text-cyan-100">
                  {lang === 'ar' ? 'لا يوجد إرسال تلقائي: يفتح KidGuard تطبيق البريد برسالة جاهزة، وأنت تضغط إرسال.' : lang === 'fr' ? 'Aucun envoi automatique : KidGuard ouvre l’application mail avec un message prêt, et vous appuyez sur Envoyer.' : 'No automatic sending: KidGuard opens the mail app with a ready message; you tap Send.'}
                </div>}
                {emailEnabled && <>
                  <div className="space-y-2">
                    <input type="email" value={emailRecipient} onChange={(e) => setEmailRecipient(e.target.value)} placeholder={tr('بريد الوالد المستلم', 'E-mail du parent', 'Recipient Email')} aria-label={tr('بريد الوالد', 'E-mail du parent', 'Parent email')} className="min-h-[44px] w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs" />
                  </div>

                  <button
                    type="button"
                    onClick={handleTestEmail}
                    disabled={isTestingEmail}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold hover:bg-slate-750 transition-all disabled:opacity-50"
                  >
                    {isTestingEmail ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {tr('إرسال رسالة تجريبية للتحقق', 'Envoyer un e-mail de test', 'Send Test Verification Email')}
                  </button>
                </>}
              </div>


              <label className="flex items-center justify-between p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 cursor-pointer hover:border-amber-400 transition-colors">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-4 h-4 text-amber-400" />
                  <div>
                    <span className="text-xs font-bold text-amber-200 block">{lang === 'ar' ? 'تنبيه البطارية المنخفضة عبر SMS' : lang === 'fr' ? 'Alerte batterie faible par SMS' : 'Low-battery SMS alert'}</span>
                    <span className="text-[10px] text-amber-200/70 block">{lang === 'ar' ? 'إرسال تنبيه مرة كل 6 ساعات عند بلوغ العتبة' : lang === 'fr' ? 'Alerte toutes les 6 h au seuil atteint' : 'Alert every 6 hours once the threshold is reached'}</span>
                  </div>
                </div>
                <input type="checkbox" checked={batterySmsEnabled} onChange={(e) => setBatterySmsEnabled(e.target.checked)} className="w-4 h-4 rounded text-amber-600 bg-slate-800 border-amber-700" />
              </label>

              {batterySmsEnabled && (
                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/80 border border-slate-700/60">
                  <span className="text-xs font-bold text-slate-200">{lang === 'ar' ? 'عتبة تنبيه البطارية (%)' : lang === 'fr' ? 'Seuil d’alerte batterie (%)' : 'Battery alert threshold (%)'}</span>
                  <input type="number" min={5} max={50} value={batteryAlertThreshold} onChange={(e) => setBatteryAlertThreshold(Math.min(50, Math.max(5, Number(e.target.value) || 15)))} className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-sm font-mono text-white" />
                </label>
              )}

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/80 border border-slate-700/60 cursor-pointer hover:border-slate-600 transition-colors">
                <div className="flex items-center gap-2.5">
                  <Volume2 className="w-4 h-4 text-amber-400" />
                  <div>
                    <span className="text-xs font-bold text-slate-200 block">
                      {lang === 'ar' ? 'صوت الإنذار الصوتي المباشر' : lang === 'fr' ? 'Sirène sonore directe' : 'Direct audible siren'}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      {lang === 'ar' ? 'تشغيل نغمة إنذار عند كسر الجدار الجغرافي' : lang === 'fr' ? 'Jouer une sirène au franchissement de zone' : 'Play an alarm tone on zone exit'}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={soundAlertEnabled}
                  onChange={(e) => setSoundAlertEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 bg-slate-800 border-slate-700"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900/80 border border-slate-700/60 cursor-pointer hover:border-slate-600 transition-colors">
                <div className="flex items-center gap-2.5">
                  <Vibrate className="w-4 h-4 text-purple-400" />
                  <div>
                    <span className="text-xs font-bold text-slate-200 block">
                      {lang === 'ar' ? 'الاهتزاز عند الخطر' : lang === 'fr' ? 'Vibration en danger' : 'Vibrate on danger'}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      {lang === 'ar' ? 'اهتزاز الجهاز للتنبيه أثناء الخروج' : lang === 'fr' ? 'Vibrer l’appareil lors d’une sortie' : 'Vibrate the device on exit'}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={vibrationEnabled}
                  onChange={(e) => setVibrationEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 bg-slate-800 border-slate-700"
                />
              </label>
            </div>

            {/* Save Button */}
            <div className="pt-2 flex items-center justify-between gap-3">
              {savedSuccess ? (
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 bg-emerald-500/10 px-3 py-2 rounded-xl border border-emerald-500/30">
                  <Check className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تم حفظ الإعدادات والسياسة بنجاح!' : lang === 'fr' ? 'Paramètres et politique enregistrés !' : 'Settings and policy saved!'}</span>
                </div>
              ) : <div />}

              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 transition-all active:scale-95 shadow-lg shadow-emerald-950/50"
              >
                <Save className="w-4 h-4" />
                <span>{lang === 'ar' ? 'حفظ التغييرات' : lang === 'fr' ? 'Enregistrer' : 'Save changes'}</span>
              </button>
            </div>
          </form>

          {/* SECTION 3: System Diagnostics Info */}
          {healthStatus && (
            <div className="bg-slate-800/40 border border-slate-700/40 rounded-2xl p-4 text-xs space-y-2 text-slate-400">
              <div className="flex items-center justify-between text-slate-300 font-bold border-b border-slate-700/60 pb-2">
                <span className="flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-blue-400" />
                  <span>{lang === 'ar' ? 'حالة النظام (محلي)' : lang === 'fr' ? 'État du système (local)' : 'System status (local)'}</span>
                </span>
                <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                  {lang === 'ar' ? 'محلي بالكامل' : lang === 'fr' ? '100 % local' : 'LOCAL ONLY'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                <div>{lang === 'ar' ? 'نسبة البطارية' : lang === 'fr' ? 'Batterie' : 'Battery'}: <span className="font-mono font-bold text-white">{healthStatus.batteryKnown ? `${healthStatus.batteryLevel}%` : '—'}</span></div>
                <div>{lang === 'ar' ? 'آخر تحديث محلي' : lang === 'fr' ? 'Dernière maj locale' : 'Last local update'}: <span className="font-mono font-bold text-white">{healthStatus.lastSyncTime ? new Date(healthStatus.lastSyncTime).toLocaleTimeString() : '—'}</span></div>
              </div>
            </div>
          )}


          {/* SECTION 3b: Play Store link + QR + onboarding replay */}
          <section className="bg-slate-800/60 border border-slate-700/60 rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-emerald-400 border-b border-slate-700/60 pb-2.5">
              {lang === 'ar' ? 'التطبيق على Google Play' : lang === 'fr' ? 'L’application sur Google Play' : 'KidGuard on Google Play'}
            </h3>
            <div className="flex flex-col sm:flex-row items-center gap-4">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={tr('رمز QR لرابط التطبيق', 'Code QR du lien de l’application', 'QR code for the app link')} className="h-32 w-32 rounded-lg bg-white p-1.5" />
              ) : (
                <div className="h-32 w-32 rounded-lg bg-white/10" aria-hidden="true" />
              )}
              <div className="flex-1 space-y-2 text-center sm:text-start">
                <p className="break-all font-mono text-[11px] text-slate-300">{PLAY_STORE_URL}</p>
                <div className="flex flex-wrap justify-center sm:justify-start gap-2">
                  <button type="button" onClick={() => void handleCopyLink()} className="min-h-[44px] rounded-xl bg-emerald-600/20 border border-emerald-500/40 px-4 text-xs font-bold text-emerald-200">
                    {copyStatus || (lang === 'ar' ? 'نسخ الرابط' : lang === 'fr' ? 'Copier le lien' : 'Copy link')}
                  </button>
                  <a href={PLAY_STORE_URL} target="_blank" rel="noreferrer" className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-sky-600/20 border border-sky-500/40 px-4 text-xs font-bold text-sky-200">
                    <ExternalLink className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'فتح المتجر' : lang === 'fr' ? 'Ouvrir' : 'Open'}
                  </a>
                </div>
                {onReplayOnboarding && (
                  <button type="button" onClick={onReplayOnboarding} className="min-h-[44px] rounded-xl border border-slate-600 px-4 text-xs font-bold text-slate-300">
                    {lang === 'ar' ? 'إعادة عرض شرح التطبيق' : lang === 'fr' ? 'Revoir la présentation' : 'Replay intro'}
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* SECTION 4: Privacy & data controls */}
          <section className="bg-slate-800/60 border border-slate-700/60 rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-sky-400 border-b border-slate-700/60 pb-2.5">
              {tr('الخصوصية والتحكم بالبيانات', 'Confidentialité et données', 'Privacy & Data Controls')}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {lang === 'ar'
                ? 'KidGuard محلي بالكامل: لا سيرفر ولا مزامنة. التصدير يستبعد PIN. احذف البيانات قبل تسليم الجهاز لشخص آخر.'
                : lang === 'fr'
                ? 'KidGuard est entièrement local : aucun serveur, aucune synchronisation. L’export exclut le PIN. Supprimez les données avant de confier l’appareil.'
                : 'KidGuard is fully local: no server, no sync. Exports exclude the PIN. Delete data before handing the device to someone else.'}
            </p>
            {privacyStatus && <p className="text-xs text-emerald-200 bg-emerald-950/40 border border-emerald-800/60 rounded-xl p-3">{privacyStatus}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button type="button" onClick={handleExportData} className="py-2.5 rounded-xl bg-sky-600/20 border border-sky-500/40 text-sky-200 text-xs font-bold hover:bg-sky-600/30">
                {tr('تصدير بيانات منقّحة', 'Exporter des données expurgées', 'Export redacted data')}
              </button>
              <button type="button" onClick={handleDeleteLocalData} className="py-2.5 rounded-xl bg-red-600/20 border border-red-500/40 text-red-200 text-xs font-bold hover:bg-red-600/30">
                {tr('حذف كل البيانات المحلية', 'Supprimer toutes les données locales', 'Delete all local data')}
              </button>
            </div>
          </section>

          {/* SECTION 5: About, Dedication & Optional Support */}
          <section className="relative overflow-hidden bg-gradient-to-br from-amber-950/80 via-slate-900 to-emerald-950/50 border-2 border-amber-300/30 ring-1 ring-emerald-400/20 rounded-3xl p-5 sm:p-6 text-center shadow-2xl shadow-amber-950/40">
            <div className="absolute inset-1 rounded-[1.35rem] border border-white/5 pointer-events-none" />
            <div className="absolute -top-16 -left-12 w-44 h-44 rounded-full bg-amber-300/15 blur-3xl" />
            <div className="absolute -bottom-20 -right-12 w-48 h-48 rounded-full bg-emerald-300/15 blur-3xl" />
            <div className="relative space-y-4" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-[10px] font-bold tracking-wide text-amber-100">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-sm shadow-emerald-300" />
                {tr('مساحة تقدير ودعم اختيارية', 'Espace de remerciement et soutien facultatif', 'Optional appreciation & support space')}
              </div>
              <div className="mx-auto flex w-14 h-14 items-center justify-center rounded-2xl border border-amber-200/50 bg-gradient-to-br from-amber-300/25 to-amber-500/5 shadow-lg shadow-amber-950/50 rotate-3">
                <Heart className="w-7 h-7 text-amber-200 -rotate-3" fill="currentColor" />
              </div>
              <div>
                <h3 className="text-lg font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-l from-amber-100 via-yellow-200 to-emerald-200">{tr('حول KidGuard', 'À propos de KidGuard', 'About KidGuard')}</h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-300">{lang === 'ar' ? 'حماية أساسية مجانية دائماً، وميزات Pro اختيارية. بلا إعلانات.' : lang === 'fr' ? 'Protection de base toujours gratuite, fonctions Pro en option. Sans publicité.' : 'Core protection always free, optional Pro extras. No ads.'}</p>
              </div>

              <div className="mx-auto max-w-lg rounded-2xl border border-amber-200/25 bg-gradient-to-br from-amber-400/10 to-slate-950/40 px-4 py-4 space-y-2 text-sm leading-7 text-slate-100 shadow-inner shadow-amber-950/30">
                <div className="flex items-center justify-center gap-2 text-amber-200">
                  <span className="h-px w-10 bg-gradient-to-l from-transparent to-amber-300/60" />
                  <p className="font-bold">{tr('إهداء', 'Dédicace', 'Dedication')}</p>
                  <span className="h-px w-10 bg-gradient-to-r from-transparent to-amber-300/60" />
                </div>
                <p className="text-slate-200">{tr('إلى أمي وإخوتي، وأصدقائي، وجميع المسلمين الموحّدين على نهج السلف الصالح.', 'À ma mère, à mes frères et sœurs, à mes amis, et à tous les musulmans unis sur la voie des pieux prédécesseurs.', 'To my mother, my siblings, my friends, and all Muslims united on the path of the righteous predecessors.')}</p>
              </div>

              <div className="mx-auto max-w-lg rounded-2xl border border-emerald-300/25 bg-gradient-to-br from-emerald-400/10 to-slate-950/40 px-4 py-4 text-start space-y-2 shadow-inner shadow-emerald-950/25">
                <p className="text-xs font-bold text-emerald-200">{tr('رسالة مساعدة', 'Message d’aide', 'Support message')}</p>
                <p className="text-[11px] leading-6 text-slate-300">
                  {tr('من أراد دعم تطوير التطبيق أو تقديم مساعدة مالية اختيارية، يمكنه التواصل مباشرة مع المصمم. المساعدة ليست شرطاً لاستخدام التطبيق.', 'Qui souhaite soutenir le développement de l’application ou apporter une aide financière facultative peut contacter directement le concepteur. Cette aide n’est pas une condition d’utilisation.', 'Anyone who wishes to support the app’s development or offer optional financial help can contact the designer directly. Supporting is not a condition for using the app.')}
                </p>
                <p className="text-[11px] font-bold text-amber-200 pt-1">{tr('المصمم: بن جداه توفيق', 'Concepteur : Ben Djeddah Toufik', 'Designer: Ben Djeddah Toufik')}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-start border-t border-white/10 pt-1" dir="ltr">
                <a
                  href="mailto:toufik.bendjeddah@gmail.com,toufik155@gmail.com"
                  className="flex items-center gap-2 rounded-2xl border border-sky-300/30 bg-gradient-to-br from-sky-400/15 to-slate-950/30 px-3 py-3 text-[10px] text-sky-100 shadow-lg shadow-sky-950/20 hover:border-sky-200/50 hover:bg-sky-400/20 transition-colors"
                >
                  <Mail className="w-4 h-4 text-sky-300 shrink-0" />
                  <span className="min-w-0 break-all">toufik.bendjeddah@gmail.com<br />toufik155@gmail.com</span>
                </a>
                <a
                  href="https://wa.me/213541558675"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-2xl border border-emerald-300/30 bg-gradient-to-br from-emerald-400/15 to-slate-950/30 px-3 py-3 text-[10px] text-emerald-100 shadow-lg shadow-emerald-950/20 hover:border-emerald-200/50 hover:bg-emerald-400/20 transition-colors"
                >
                  <MessageCircle className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span>WhatsApp<br /><strong>+213 541 558 675</strong></span>
                </a>
              </div>
            </div>
          </section>

        </div>

          {/* Modal Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-900 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all"
          >
            {lang === 'ar' ? 'إغلاق' : lang === 'fr' ? 'Fermer' : 'Close'}
          </button>
        </div>

      </div>
    </div>
  );
};
