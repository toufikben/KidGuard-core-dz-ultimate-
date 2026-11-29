import React from 'react';
import { ShieldCheck, Smartphone, EyeOff, Handshake, ArrowLeft, ArrowRight } from 'lucide-react';
import { Language } from '../translations';

interface OnboardingProps {
  lang: Language;
  onDone: () => void;
}

const COPY = {
  ar: {
    next: 'التالي',
    gotIt: 'فهمت',
    back: 'رجوع',
    pages: [
      {
        icon: ShieldCheck,
        title: 'ما يفعله التطبيق',
        body: 'يحجب التطبيقات والمواقع ويفلتر الويب ويضبط الجداول والمناطق الآمنة — كل ذلك على هذا الجهاز فقط.',
      },
      {
        icon: EyeOff,
        title: 'ما لا يفعله التطبيق',
        body: 'لا مراقبة عن بُعد، لا تجسس، لا قراءة رسائل أو مكالمات أو كاميرا أو مايكروفون، لا تتبع حي لجهاز آخر.',
      },
      {
        icon: Handshake,
        title: 'موافقة وإفصاح واضح',
        body: 'التطبيق مخصص للآباء (18+) مع إعلام النشاط الظاهر وأيقونة ظاهرة. يجب إعلام الطفل ومراعاة القانون المحلي.',
      },
    ],
  },
  en: {
    next: 'Next',
    gotIt: 'Got it',
    back: 'Back',
    pages: [
      {
        icon: ShieldCheck,
        title: 'What it does',
        body: 'Blocks apps and sites, filters the web, and applies schedules and safe zones — all on this device only.',
      },
      {
        icon: EyeOff,
        title: 'What it does not do',
        body: 'No remote monitoring, no spying, no reading messages, calls, camera or microphone, no live tracking of another device.',
      },
      {
        icon: Handshake,
        title: 'Consent and disclosure',
        body: 'For parents (18+) with a visible ongoing notification and a visible app icon. The child must be informed and local law respected.',
      },
    ],
  },
  fr: {
    next: 'Suivant',
    gotIt: 'Compris',
    back: 'Retour',
    pages: [
      {
        icon: ShieldCheck,
        title: 'Ce que fait l’application',
        body: 'Bloque les applications et les sites, filtre le web, applique des plannings et des zones sûres — uniquement sur cet appareil.',
      },
      {
        icon: EyeOff,
        title: 'Ce qu’elle ne fait pas',
        body: 'Aucune surveillance à distance, aucun espionnage, aucune lecture des messages, appels, caméra ou micro, aucun suivi en direct d’un autre appareil.',
      },
      {
        icon: Handshake,
        title: 'Consentement et transparence',
        body: 'Destinée aux parents (18+) avec notification permanente visible et icône visible. L’enfant doit être informé et la loi locale respectée.',
      },
    ],
  },
};

export const Onboarding: React.FC<OnboardingProps> = ({ lang, onDone }) => {
  const [step, setStep] = React.useState(0);
  const c = COPY[lang];
  const page = c.pages[step];
  const Icon = page.icon;
  const isLast = step === c.pages.length - 1;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950 p-5" role="dialog" aria-modal="true" aria-label={page.title}>
      <div className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-5 flex items-center gap-2">
          {c.pages.map((_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-emerald-500' : 'bg-slate-700'}`} />
          ))}
        </div>
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2 className="mt-5 text-xl font-bold text-slate-50">{page.title}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-300">{page.body}</p>
        <div className="mt-7 flex gap-3">
          {step > 0 && (
            <button
              onClick={() => setStep((s) => s - 1)}
              className="flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-700 px-4 text-sm font-semibold text-slate-300"
            >
              {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
              {c.back}
            </button>
          )}
          <button
            onClick={() => (isLast ? onDone() : setStep((s) => s + 1))}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white"
          >
            {isLast ? c.gotIt : c.next}
            {!isLast && (lang === 'ar' ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />)}
          </button>
        </div>
      </div>
    </div>
  );
};
