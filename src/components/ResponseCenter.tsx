import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  MapPin,
  PhoneCall,
  ShieldCheck,
} from 'lucide-react';
import { LastKnownLocation, ProtectionIncident } from '../types';
import { Language } from '../translations';

interface ResponseCenterProps {
  lastKnownLocation: LastKnownLocation | null;
  activeIncident: ProtectionIncident | null;
  childName: string;
  lang: Language;
}

const COPY = {
  ar: {
    title: 'مركز إجراءات الاستجابة',
    subtitle: 'مساعدة عملية، وليست بديلًا عن الاتصال بالجهات المختصة.',
    badge: 'مراقبة حادثة',
    noLocation: 'آخر موقع موثوق غير متوفر.',
    location: (name: string, lat: number, lng: number, acc: number) =>
      `${name} — آخر موقع موثوق: ${lat.toFixed(5)}, ${lng.toFixed(5)} (دقة تقريبية ±${Math.round(acc)}م).`,
    fresh: 'تم الالتقاط حديثًا.',
    stale: 'الموقع قديم وليس حيًا.',
    share: 'مشاركة آخر موقع موثوق',
    shareTitle: 'KidGuard — آخر موقع موثوق',
    emergencyTitle: 'أرقام الطوارئ',
    emergencyNote: 'الأرقام تختلف حسب البلد. تحقق من رقمك المحلي قبل الاعتماد عليه.',
    police: 'الشرطة',
    civilDefense: 'الحماية المدنية',
    openMaps: 'فتح في الخرائط',
    safety: 'تعليمات السلامة',
    exportTimeline: 'تصدير خط الحادثة',
    statusIncident: 'مراقبة حادثة',
    statusNormal: 'مراقبة عادية',
    shareNote: 'تنبيه: هذه مشاركة يدوية لآخر موقع محفوظ وليست تتبعًا حيًا.',
    shareDone: 'تم تجهيز المشاركة لمدة قصيرة؛ تحقّق من المستلم قبل الإرسال.',
    shareCancelled: 'أُلغيت المشاركة ولم تُرسل أي بيانات.',
    exportDone: 'تم تجهيز خط زمني محلي للحادثة — راجعه قبل المشاركة.',
    promptCopy: 'انسخ النص يدويًا:',
    safetyItems: [
      'إذا كان الخطر حقيقيًا، اتصل فورًا بالشرطة أو خدمات الطوارئ المحلية، ولا تعتمد على التطبيق وحده.',
      'تحقق من آخر موقع ووقت الالتقاط، اتصل بالطفل أو المدرسة، وشارك البيانات يدويًا فقط مع شخص موثوق.',
      'لا تواجه شخصًا مشتبهًا به ولا تنشر موقع الطفل علنًا. احتفظ بسجل الأوقات والرسائل للجهات المختصة.',
    ],
  },
  fr: {
    title: 'Centre de réponse',
    subtitle: 'Une aide concrète, pas un remplacement des services d’urgence.',
    badge: 'Incident suivi',
    noLocation: 'Aucune dernière position fiable disponible.',
    location: (name: string, lat: number, lng: number, acc: number) =>
      `${name} — dernière position fiable : ${lat.toFixed(5)}, ${lng.toFixed(5)} (précision ±${Math.round(acc)} m).`,
    fresh: 'Relevée récemment.',
    stale: 'Position ancienne, pas en direct.',
    share: 'Partager la dernière position',
    shareTitle: 'KidGuard — dernière position fiable',
    emergencyTitle: 'Numéros d’urgence',
    emergencyNote:
      'Les numéros varient selon le pays. Vérifiez votre numéro local avant de vous y fier.',
    police: 'Police',
    civilDefense: 'Protection civile',
    openMaps: 'Ouvrir dans la carte',
    safety: 'Consignes de sécurité',
    exportTimeline: 'Exporter la chronologie',
    statusIncident: 'Incident suivi',
    statusNormal: 'Suivi normal',
    shareNote: 'Attention : partage manuel d’une position enregistrée, pas un suivi en direct.',
    shareDone: 'Partage préparé pour une courte durée ; vérifiez le destinataire avant l’envoi.',
    shareCancelled: 'Partage annulé, aucune donnée envoyée.',
    exportDone: 'Chronologie locale préparée — relisez-la avant de la partager.',
    promptCopy: 'Copiez le texte manuellement :',
    safetyItems: [
      'En cas de danger réel, appelez immédiatement la police ou les secours locaux ; ne comptez pas sur l’application seule.',
      'Vérifiez la dernière position et l’heure du relevé, appelez l’enfant ou l’école, et ne partagez les données qu’avec une personne de confiance.',
      'N’affrontez pas une personne suspecte et ne publiez pas la position de l’enfant. Conservez les horaires et messages pour les autorités.',
    ],
  },
  en: {
    title: 'Response action center',
    subtitle: 'Practical help — not a replacement for contacting the authorities.',
    badge: 'Incident monitoring',
    noLocation: 'No reliable last location available.',
    location: (name: string, lat: number, lng: number, acc: number) =>
      `${name} — last reliable location: ${lat.toFixed(5)}, ${lng.toFixed(5)} (±${Math.round(acc)} m accuracy).`,
    fresh: 'Captured recently.',
    stale: 'Old reading, not live.',
    share: 'Share last reliable location',
    shareTitle: 'KidGuard — last reliable location',
    emergencyTitle: 'Emergency numbers',
    emergencyNote: 'Numbers differ by country. Confirm your local number before relying on it.',
    police: 'Police',
    civilDefense: 'Civil protection',
    openMaps: 'Open in maps',
    safety: 'Safety guidance',
    exportTimeline: 'Export incident timeline',
    statusIncident: 'Incident monitoring',
    statusNormal: 'Normal monitoring',
    shareNote: 'Note: this is a manual share of a stored location, not live tracking.',
    shareDone: 'Share prepared for a short period; check the recipient before sending.',
    shareCancelled: 'Share cancelled. Nothing was sent.',
    exportDone: 'Local timeline prepared — review it before sharing.',
    promptCopy: 'Copy the text manually:',
    safetyItems: [
      'If there is real danger, call the police or local emergency services immediately. Do not rely on the app alone.',
      'Check the last location and when it was captured, call the child or the school, and share data manually only with a trusted person.',
      'Do not confront a suspect and do not post the child’s location publicly. Keep a record of times and messages for the authorities.',
    ],
  },
} as const;

export const ResponseCenter: React.FC<ResponseCenterProps> = ({
  lastKnownLocation,
  activeIncident,
  childName,
  lang,
}) => {
  const c = COPY[lang];
  const [shareStatus, setShareStatus] = useState('');
  const [showSafety, setShowSafety] = useState(false);

  const locationText = useMemo(() => {
    if (!lastKnownLocation) return c.noLocation;
    const { latitude, longitude, accuracy } = lastKnownLocation.point;
    return `${c.location(childName, latitude, longitude, accuracy)} ${
      lastKnownLocation.isStale ? c.stale : c.fresh
    }`;
  }, [c, childName, lastKnownLocation]);

  const mapsHref = lastKnownLocation
    ? `https://www.google.com/maps/search/?api=1&query=${lastKnownLocation.point.latitude},${lastKnownLocation.point.longitude}`
    : null;

  const exportIncidentTimeline = () => {
    if (!activeIncident) return;
    const i = activeIncident;
    const loc = i.lastKnownLocation;
    const lines = [
      'KidGuard — incident timeline (local export)',
      `generated: ${new Date().toISOString()}`,
      `incident_id: ${i.id}`,
      `status: ${i.status}`,
      `started: ${new Date(i.startedAt).toISOString()}`,
      `updated: ${new Date(i.updatedAt).toISOString()}`,
      `reason: ${i.reason}`,
      `last_location: ${
        loc
          ? `${loc.point.latitude.toFixed(5)}, ${loc.point.longitude.toFixed(5)} (±${Math.round(
              loc.point.accuracy
            )}m, ${loc.source}, ${new Date(loc.capturedAt).toISOString()}, stale=${loc.isStale})`
          : 'unavailable'
      }`,
      `check_in: ${
        i.checkIn
          ? `${i.checkIn.status} @ ${new Date(i.checkIn.requestedAt).toISOString()}${
              i.checkIn.respondedAt ? ` -> ${new Date(i.checkIn.respondedAt).toISOString()}` : ''
            }`
          : 'none'
      }`,
      '',
      'Note: times are device-local. Ready for handoff to trusted adults or authorities.',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kidguard-incident-${i.id}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoking synchronously can cancel the download inside a WebView.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setShareStatus(c.exportDone);
  };

  const shareTemporaryLocation = async () => {
    const text = `${locationText}\n${activeIncident ? c.statusIncident : c.statusNormal}\n${c.shareNote}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: c.shareTitle, text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      } else {
        window.prompt(c.promptCopy, text);
      }
      setShareStatus(c.shareDone);
    } catch {
      setShareStatus(c.shareCancelled);
    }
  };

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-3xl p-5 text-white shadow-xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black">{c.title}</h2>
            <p className="text-[11px] text-slate-400">{c.subtitle}</p>
          </div>
        </div>
        {activeIncident && (
          <span className="text-[10px] px-2 py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30">
            {c.badge}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={shareTemporaryLocation}
          disabled={!lastKnownLocation}
          className="flex min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-sky-600/20 border border-sky-500/40 text-sky-100 text-xs font-bold disabled:opacity-40"
        >
          {typeof navigator !== 'undefined' && navigator.share ? (
            <ExternalLink className="w-4 h-4" />
          ) : (
            <Copy className="w-4 h-4" />
          )}
          {c.share}
        </button>
        <a
          href={mapsHref ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!mapsHref}
          onClick={(e) => {
            if (!mapsHref) e.preventDefault();
          }}
          className={`flex min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-slate-800/70 border border-slate-700 text-slate-100 text-xs font-bold ${
            mapsHref ? '' : 'pointer-events-none opacity-40'
          }`}
        >
          <MapPin className="w-4 h-4" /> {c.openMaps}
        </a>
        <button
          type="button"
          onClick={() => setShowSafety((value) => !value)}
          aria-expanded={showSafety}
          className="flex min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-100 text-xs font-bold"
        >
          <BookOpen className="w-4 h-4" /> {c.safety}
        </button>
        <button
          type="button"
          onClick={exportIncidentTimeline}
          disabled={!activeIncident}
          className="flex min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-amber-600/20 border border-amber-500/40 text-amber-100 text-xs font-bold disabled:opacity-40"
        >
          <Download className="w-4 h-4" /> {c.exportTimeline}
        </button>
      </div>

      <div className="rounded-2xl border border-red-900/60 bg-red-950/30 p-3 space-y-2">
        <p className="flex items-center gap-2 text-[11px] font-bold text-red-200">
          <PhoneCall className="w-4 h-4" /> {c.emergencyTitle}
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="tel:17"
            className="flex min-h-[44px] items-center justify-center rounded-xl border border-red-500/40 bg-red-600/20 px-4 text-xs font-bold text-red-100"
          >
            17 · {c.police}
          </a>
          <a
            href="tel:14"
            className="flex min-h-[44px] items-center justify-center rounded-xl border border-red-500/40 bg-red-600/20 px-4 text-xs font-bold text-red-100"
          >
            14 · {c.civilDefense}
          </a>
        </div>
        <p className="text-[10px] leading-4 text-red-200/70">{c.emergencyNote}</p>
      </div>

      {shareStatus && (
        <p className="text-[11px] text-sky-200 bg-sky-950/40 border border-sky-900 rounded-xl p-3">
          {shareStatus}
        </p>
      )}
      {showSafety && (
        <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-2 text-xs text-slate-300 leading-relaxed">
          {c.safetyItems.map((item, index) => (
            <p key={item} className="flex gap-2">
              {index === 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              ) : (
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
              )}
              <span>{item}</span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
};
