import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, RotateCcw, Sparkles } from 'lucide-react';
import { Language, translations } from '../translations';
import { EntitlementService, EntitlementState } from '../services/EntitlementService';
import { hasNative, KidGuardBilling } from '../services/nativeBridge';

interface Props {
  lang: Language;
  state: EntitlementState | null;
  onPurchase: (planId: 'pro_monthly' | 'pro_yearly' | 'pro_lifetime') => Promise<void>;
  onRestore: () => Promise<void>;
  onBack: () => void;
}

const PLANS = [
  { id: 'pro_monthly' as const, label: 'proMonthly', noteKey: 'proMonthlyNote' },
  { id: 'pro_yearly' as const, label: 'proYearly', noteKey: 'proYearlyNote' },
  { id: 'pro_lifetime' as const, label: 'proLifetime', noteKey: 'proLifetimeNote' },
];

export const ProScreen: React.FC<Props> = ({ lang, state, onPurchase, onRestore, onBack }) => {
  const t = translations[lang];
  const status = state?.status ?? 'NONE';
  const days = state ? EntitlementService.getInstance().remainingTrialDays(state) : 0;
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasNative('KidGuardBilling')) return;
    let alive = true;
    KidGuardBilling.getProducts()
      .then(({ products }) => {
        if (!alive) return;
        const map: Record<string, string> = {};
        for (const p of products) {
          const id = String(p.productId ?? '');
          const price = typeof p.price === 'string' ? p.price : '';
          if (id && price) map[id] = price;
        }
        setPrices(map);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const statusLabel =
    ({
      NONE: t.proStatusNone,
      TRIAL: t.proStatusTrial,
      ACTIVE: t.proStatusActive,
      GRACE: t.proStatusGrace,
      EXPIRED: t.proStatusExpired,
    } as Record<string, string>)[status] ?? status;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4 pb-[env(safe-area-inset-bottom)]" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.proBack}
          className="flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" /> {t.proBack}
        </button>
        <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-100">
          {statusLabel}
        </span>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Sparkles className="h-6 w-6 shrink-0 text-blue-600 dark:text-blue-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">{t.proTitle}</h2>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t.proSubtitle}</p>
        {status === 'TRIAL' && (
          <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            {t.proTrial} — {t.proTrialLeft(days)}
          </p>
        )}
        {status === 'EXPIRED' && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            {t.proExpired}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {PLANS.map((plan) => (
          <button
            key={plan.id}
            type="button"
            disabled={busy}
            onClick={() => void run(() => onPurchase(plan.id))}
            className="flex min-h-[44px] flex-col items-start gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-start shadow-sm hover:border-blue-400 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900"
          >
            <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-50">
              <Check className="h-4 w-4 shrink-0 text-emerald-500" />
              {(t as unknown as Record<string, string>)[plan.label]}
            </span>
            {prices[plan.id] ? (
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{prices[plan.id]}</span>
            ) : null}
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {(t as unknown as Record<string, string>)[plan.noteKey]}
            </span>
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void run(onRestore)}
        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
      >
        <RotateCcw className="h-4 w-4 shrink-0" /> {t.proRestore}
      </button>

      <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">{t.proFree}</p>
      <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">{t.proCancel}</p>
    </div>
  );
};
