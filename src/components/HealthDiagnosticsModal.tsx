import React from 'react';
import {
  Activity,
  ShieldCheck,
  Navigation,
  Wifi,
  BatteryCharging,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { HealthStatus, LastKnownLocation, ProtectionIncident } from '../types';
import { Language, translations } from '../translations';

interface HealthDiagnosticsModalProps {
  health: HealthStatus;
  lang: Language;
  lastKnownLocation?: LastKnownLocation | null;
  activeIncident?: ProtectionIncident | null;
}

export const HealthDiagnosticsModal: React.FC<HealthDiagnosticsModalProps> = ({
  health,
  lang,
  lastKnownLocation = null,
  activeIncident = null,
}) => {
  const t = translations[lang];

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-white space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <Activity className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h2 className="text-lg font-bold">{t.systemHealth}</h2>
            <p className="text-xs text-slate-400">
              {lang === 'ar' ? 'تشخيص خدمات الحماية على هذا الجهاز فقط' : lang === 'fr' ? 'État des services de protection sur cet appareil uniquement' : 'On-device protection diagnostics only'}
            </p>
          </div>
        </div>
        <div className={`flex items-center gap-1.5 px-3 py-1 border border-emerald-500/20 rounded-full text-xs font-semibold ${health.protectionActive ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
          <ShieldCheck className="w-4 h-4" />
          <span>{health.protectionActive ? (lang === 'ar' ? 'الحماية مفعّلة' : lang === 'fr' ? 'Protection active' : 'Protection active') : (lang === 'ar' ? 'الحماية غير مفعّلة' : lang === 'fr' ? 'Protection inactive' : 'Protection inactive')}</span>
        </div>
        <div className="text-left sm:text-right text-[11px] text-slate-400">
          <p>{activeIncident && activeIncident.status !== 'RESOLVED' ? 'حادثة قيد المتابعة محليًا' : 'لا توجد حادثة نشطة'}</p>
          <p className="mt-1">{lastKnownLocation ? `آخر موقع قبل ${Math.max(0, Math.round((Date.now() - lastKnownLocation.capturedAt) / 60000))} دقيقة${lastKnownLocation.isStale ? ' · قديم' : ''}` : 'لا يوجد آخر موقع محفوظ'}</p>
        </div>
      </div>

      {/* Security Alerts Banner if detected */}
      {(health.mockLocationDetected || health.tamperDetected) && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-bold">{t.tamperAlert}</p>
            {health.mockLocationDetected && <p>• {t.mockLocationAlert}</p>}
          </div>
        </div>
      )}

      {/* Health Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Background Service */}
        <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400">{t.protectionActive}</p>
              <p className={`text-sm font-bold ${health.protectionActive ? 'text-emerald-400' : 'text-amber-400'}`}>{health.protectionActive ? (lang === 'ar' ? 'مفعّلة' : lang === 'fr' ? 'Active' : 'Active') : (lang === 'ar' ? 'غير مفعّلة' : lang === 'fr' ? 'Inactive' : 'Inactive')}</p>
            </div>
          </div>
          <span className={`w-2.5 h-2.5 rounded-full ${health.protectionActive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        </div>

        {/* GPS Sensor */}
        <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400">
              <Navigation className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400">{t.gpsStatus}</p>
              <p className={`text-sm font-bold ${health.gpsActive ? 'text-emerald-400' : 'text-amber-400'}`}>
                {health.gpsActive ? (lang === 'ar' ? 'مسموح' : lang === 'fr' ? 'Autorisé' : 'Allowed') : (lang === 'ar' ? 'غير مسموح' : lang === 'fr' ? 'Non autorisé' : 'Not allowed')}
              </p>
            </div>
          </div>
          <span className={`w-2.5 h-2.5 rounded-full ${health.gpsActive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        </div>

        {/* Network status */}
        <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-purple-500/20 text-purple-400">
              <Wifi className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400">{t.networkStatus}</p>
              <p className="text-sm font-bold text-slate-300">
                {lang === 'ar' ? 'غير مطلوب (محلي)' : lang === 'fr' ? 'Non requis (local)' : 'Not required (local)'}
              </p>
            </div>
          </div>
          <span className={`w-2.5 h-2.5 rounded-full ${health.networkConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        </div>

        {/* Battery Engine */}
        <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <BatteryCharging className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400">{t.batteryOptimization}</p>
              <p className="text-sm font-bold text-white">
                {health.batteryKnown ? `${health.batteryLevel}% (${health.batteryState})` : (lang === 'ar' ? 'غير متاح بعد' : lang === 'fr' ? 'Pas encore disponible' : 'Not available yet')}
              </p>
            </div>
          </div>
        </div>

        {/* Trusted last-known location */}
        <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between col-span-1 sm:col-span-2">
          <div>
            <p className="text-xs text-slate-400">آخر موقع موثوق</p>
            <p className="text-sm font-bold text-slate-200 mt-1">{lastKnownLocation ? `${lastKnownLocation.point.latitude.toFixed(5)}, ${lastKnownLocation.point.longitude.toFixed(5)}` : 'غير متوفر'}</p>
            {lastKnownLocation && <p className="text-[10px] text-slate-500 mt-1">المصدر: {lastKnownLocation.source} · الدقة ±{Math.round(lastKnownLocation.point.accuracy)}م</p>}
          </div>
          <span className={`px-2 py-1 rounded-lg text-[10px] font-bold ${lastKnownLocation && !lastKnownLocation.isStale ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{lastKnownLocation && !lastKnownLocation.isStale ? 'موثوق حديث' : 'يتطلب تحقق'}</span>
        </div>

        {/* Local-only notice — no network, no remote queue */}
        <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center gap-3 col-span-1 sm:col-span-2">
          <div className="p-2 rounded-lg bg-teal-500/20 text-teal-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-200">{t.localOnlyTitle}</p>
            <p className="text-xs text-slate-400">{t.localOnlyBody}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
