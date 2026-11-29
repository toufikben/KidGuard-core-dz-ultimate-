import React from 'react';
import { Lock } from 'lucide-react';
import { Language, translations } from '../translations';

export const BlockedUpsell: React.FC<{ lang: Language; onUpgrade: () => void }> = ({ lang, onUpgrade }) => {
  const t = translations[lang];
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
      <span className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
        <Lock className="h-4 w-4 shrink-0" /> {t.proLocked}
      </span>
      <button
        type="button"
        onClick={onUpgrade}
        className="min-h-[44px] rounded-lg bg-amber-600 px-3 text-xs font-bold text-white"
      >
        {t.proUpgrade}
      </button>
    </div>
  );
};
