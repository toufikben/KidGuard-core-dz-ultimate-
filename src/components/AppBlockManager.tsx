import React, { useMemo, useState } from 'react';
import { ArrowRight, Ban, Check, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { PolicyBundle } from '../types/protection';
import { InstalledApp, guessCategory } from '../services/AppPolicyAutoBlock';

type Lang = 'ar' | 'fr' | 'en';

const COPY: Record<Lang, {
  manageApps: string; dragHint: string; allowedApps: string; blockedApps: string;
  moveToBlocked: string; moveToAllowed: string; refreshApps: string;
  autoBlockNew: string; presetsTitle: string; presetsHint: string;
  newBadge: string; noAppsHere: string; close: string; search: string;
  add: string; remove: string; beforeInstall: string; autoAdded: string; loading: string;
}> = {
  ar: {
    manageApps: 'إدارة التطبيقات بالسحب', dragHint: 'اسحب التطبيق بين القائمتين أو اضغط زر النقل — يُحفظ فوراً',
    allowedApps: 'التطبيقات المسموحة', blockedApps: 'التطبيقات المحجوبة',
    moveToBlocked: 'حظر', moveToAllowed: 'إلغاء الحظر', refreshApps: 'تحديث القائمة',
    autoBlockNew: 'حظر كل تطبيق جديد تلقائياً', presetsTitle: 'محظورة قبل التثبيت',
    presetsHint: 'أضف اسم حزمة ليُحظر تلقائياً فور تثبيته لاحقاً',
    newBadge: 'جديد', noAppsHere: 'لا توجد تطبيقات هنا', close: 'إغلاق',
    search: 'ابحث عن تطبيق', add: 'إضافة', remove: 'إزالة', beforeInstall: 'قبل التثبيت', autoAdded: 'تلقائي', loading: 'جارٍ التحميل...',
  },
  fr: {
    manageApps: 'Gérer les applis par glisser-déposer', dragHint: 'Glissez l’appli entre les listes ou appuyez sur le bouton — enregistré immédiatement',
    allowedApps: 'Applis autorisées', blockedApps: 'Applis bloquées',
    moveToBlocked: 'Bloquer', moveToAllowed: 'Débloquer', refreshApps: 'Actualiser',
    autoBlockNew: 'Bloquer automatiquement chaque nouvelle appli', presetsTitle: 'Bloquées avant installation',
    presetsHint: 'Ajoutez un nom de paquet : elle sera bloquée dès son installation',
    newBadge: 'Nouveau', noAppsHere: 'Aucune application ici', close: 'Fermer',
    search: 'Rechercher une appli', add: 'Ajouter', remove: 'Retirer', beforeInstall: 'Avant installation', autoAdded: 'Auto', loading: 'Chargement...',
  },
  en: {
    manageApps: 'Drag & drop app manager', dragHint: 'Drag an app between lists or tap the move button — saved instantly',
    allowedApps: 'Allowed apps', blockedApps: 'Blocked apps',
    moveToBlocked: 'Block', moveToAllowed: 'Unblock', refreshApps: 'Refresh',
    autoBlockNew: 'Auto-block every newly installed app', presetsTitle: 'Blocked before install',
    presetsHint: 'Add a package name; it will be blocked as soon as it is installed',
    newBadge: 'New', noAppsHere: 'No apps here', close: 'Close',
    search: 'Search apps', add: 'Add', remove: 'Remove', beforeInstall: 'Before install', autoAdded: 'Auto', loading: 'Loading...',
  },
};

interface Props {
  lang: Lang;
  installed: InstalledApp[];
  loading: boolean;
  policy: PolicyBundle;
  onChange: (next: PolicyBundle) => void;
  onRefresh: () => void;
  onClose?: () => void;
  embedded?: boolean;
}

export const AppBlockManager: React.FC<Props> = ({
  lang, installed, loading, policy, onChange, onRefresh, onClose, embedded = false,
}) => {
  const c = COPY[lang];
  const [query, setQuery] = useState('');
  const [presetDraft, setPresetDraft] = useState('');
  const [dragOver, setDragOver] = useState<'allowed' | 'blocked' | null>(null);

  const presets = policy.blockPresets ?? [];
  const installedNames = useMemo(() => new Set(installed.map((a) => a.packageName)), [installed]);
  const blockedRules = useMemo(() => {
    const rules = policy.apps.filter((a) => a.blocked).map((a) => ({ ...a }));
    // Presets with no installed app yet still appear in the blocked column.
    for (const pkg of presets) {
      if (installedNames.has(pkg) || rules.some((a) => a.packageName === pkg)) continue;
      rules.push({
        packageName: pkg, label: pkg, blocked: true, windows: [],
        bonusMinutesToday: 0, category: 'OTHER', addedAt: 0, auto: true,
      });
    }
    return rules;
  }, [policy.apps, presets, installedNames]);
  const blockedNames = useMemo(() => new Set(blockedRules.map((a) => a.packageName)), [blockedRules]);
  const newCount = useMemo(
    () => installed.filter((a) => !policy.apps.some((r) => r.packageName === a.packageName)).length,
    [installed, policy.apps]
  );

  const allowed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return installed
      .filter((a) => !blockedNames.has(a.packageName))
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [installed, blockedNames, query]);

  const blocked = useMemo(() => {
    const q = query.trim().toLowerCase();
    return blockedRules
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [blockedRules, query]);


  const setBlocked = (pkg: string, block: boolean) => {
    const found = installed.find((a) => a.packageName === pkg);
    const existing = policy.apps.find((a) => a.packageName === pkg);
    let apps;
    if (block) {
      const rule = existing
        ? { ...existing, blocked: true, auto: false, label: found?.label ?? existing.label, icon: found?.icon ?? existing.icon }
        : found
          ? { packageName: found.packageName, label: found.label, icon: found.icon, blocked: true, dailyLimitMinutes: null, windows: [], bonusMinutesToday: 0, category: guessCategory(found.packageName, found.label), addedAt: Date.now(), auto: false }
          : null;
      apps = rule ? [...policy.apps.filter((a) => a.packageName !== pkg), rule] : policy.apps;
    } else {
      apps = policy.apps.map((a) => (a.packageName === pkg ? { ...a, blocked: false, auto: false } : a));
    }
    const exempt = new Set(policy.exemptPackages ?? []);
    if (block) exempt.delete(pkg);
    else exempt.add(pkg);
    // A manual unblock also clears any preset so the next scan cannot re-apply it.
    const nextPresets = block
      ? presets
      : presets.filter((p) => p !== pkg);
    onChange({ ...policy, apps, exemptPackages: [...exempt], blockPresets: nextPresets });
  };

  const addPreset = () => {
    const pkg = presetDraft.trim().toLowerCase();
    if (!pkg || presets.includes(pkg)) return;
    onChange({ ...policy, blockPresets: [...presets, pkg] });
    setPresetDraft('');
  };

  const removePreset = (pkg: string) => {
    const installedApp = installed.find((a) => a.packageName === pkg);
    // Removing a preset must release apps that were only blocked by that
    // preset; a parent-placed manual rule stays untouched.
    const apps = policy.apps.map((a) =>
      a.packageName === pkg && a.auto
        ? { ...a, blocked: false, auto: false }
        : a
    );
    const exempt = new Set(policy.exemptPackages ?? []);
    if (installedApp) exempt.add(pkg);
    onChange({
      ...policy,
      apps,
      blockPresets: presets.filter((p) => p !== pkg),
      exemptPackages: [...exempt],
    });
  };

  const onDrop = (target: 'allowed' | 'blocked') => (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    const pkg = e.dataTransfer.getData('text/plain');
    if (pkg) setBlocked(pkg, target === 'blocked');
  };

  const row = (app: { packageName: string; label: string; icon?: string; auto?: boolean }, isBlocked: boolean) => (
    <li
      key={app.packageName}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', app.packageName)}
      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 p-2.5 active:scale-[0.99] transition-transform"
    >
      {app.icon ? (
        <img src={app.icon} alt="" className="h-10 w-10 shrink-0 rounded-xl bg-white/10 object-contain" />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
          <Ban className="h-4 w-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-slate-900 dark:text-slate-100">{app.label}</span>
        <span className="block truncate font-mono text-[10px] text-slate-500 dark:text-slate-400" dir="ltr">{app.packageName}</span>
        {app.auto && <span className="mt-0.5 inline-block rounded bg-amber-500/15 px-1.5 text-[9px] font-bold text-amber-300">{c.autoAdded}</span>}
      </span>
      <button
        type="button"
        onClick={() => setBlocked(app.packageName, !isBlocked)}
        aria-label={isBlocked ? c.moveToAllowed : c.moveToBlocked}
        className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${
          isBlocked
            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
            : 'border-red-500/40 bg-red-500/15 text-red-300'
        }`}
      >
        {isBlocked ? <Check className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
      </button>
    </li>
  );

  const stats = (
    <div className="mt-2 flex flex-wrap gap-1.5">
      <span className="rounded-lg bg-slate-100 px-2 py-1 dark:bg-slate-800 text-[10px] font-bold text-slate-300">{installed.length} {lang === 'ar' ? 'مثبّت' : lang === 'fr' ? 'installées' : 'installed'}</span>
      <span className="rounded-lg bg-red-500/15 px-2 py-1 text-[10px] font-bold text-red-300">{blocked.length} {c.blockedApps}</span>
      {newCount > 0 && <span className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-300">{newCount} {c.newBadge}</span>}
      {presets.length > 0 && <span className="rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-300">{presets.length} {c.beforeInstall}</span>}
    </div>
  );

  return (
    <div
      className={embedded ? 'w-full' : 'fixed inset-0 z-[95] flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4'}
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? undefined : c.manageApps}
    >
      <div className={embedded
        ? 'flex w-full flex-col rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white shadow-lg sm:p-5'
        : 'flex max-h-[92vh] w-full max-w-3xl flex-col rounded-t-3xl border border-slate-200 bg-white p-4 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white shadow-2xl sm:rounded-2xl sm:p-5'}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-black">{c.manageApps}</h3>
            <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400">{c.dragHint}</p>
            {stats}
          </div>
          {!embedded && (
            <button type="button" onClick={onClose} aria-label={c.close} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute inset-y-0 start-3 h-4 w-4 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={c.search}
              aria-label={c.search}
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-white ps-9 pe-3 text-sm text-slate-900 dark:bg-slate-800 dark:text-white outline-none focus:border-emerald-500"
            />
          </div>
          <button type="button" onClick={onRefresh} className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> {c.refreshApps}
          </button>
        </div>

        <label className="mt-3 flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
          <input type="checkbox" checked={policy.blockNewApps === true} onChange={(e) => onChange({ ...policy, blockNewApps: e.target.checked })} className="h-4 w-4 accent-emerald-500" />
          {c.autoBlockNew}
        </label>

        <div className="mt-3 grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver('allowed'); }}
            onDragLeave={() => setDragOver(null)}
            onDrop={onDrop('allowed')}
            className={`flex min-h-[240px] flex-col rounded-2xl border p-2.5 ${dragOver === 'allowed' ? 'border-emerald-500 bg-emerald-500/5' : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950/40'}`}
          >
            <h4 className="mb-2 flex items-center gap-2 text-xs font-black text-emerald-300"><Check className="h-4 w-4" /> {c.allowedApps} <span className="ms-auto rounded bg-slate-100 px-1.5 dark:bg-slate-800 text-[10px]">{allowed.length}</span></h4>
            <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
              {loading && installed.length === 0 ? <li className="p-4 text-center text-xs text-slate-500">{c.loading}</li>
                : allowed.length === 0 ? <li className="p-4 text-center text-xs text-slate-500">{c.noAppsHere}</li>
                : allowed.map((a) => row(a, false))}
            </ul>
          </div>

          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver('blocked'); }}
            onDragLeave={() => setDragOver(null)}
            onDrop={onDrop('blocked')}
            className={`flex min-h-[240px] flex-col rounded-2xl border p-2.5 ${dragOver === 'blocked' ? 'border-red-500 bg-red-500/5' : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950/40'}`}
          >
            <h4 className="mb-2 flex items-center gap-2 text-xs font-black text-red-300"><Ban className="h-4 w-4" /> {c.blockedApps} <span className="ms-auto rounded bg-slate-100 px-1.5 dark:bg-slate-800 text-[10px]">{blocked.length}</span></h4>
            <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
              {blocked.length === 0 ? <li className="p-4 text-center text-xs text-slate-500">{c.noAppsHere}</li>
                : blocked.map((a) => row({ ...a, icon: a.icon }, true))}
            </ul>
          </div>
        </div>

        <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40">
          <h4 className="text-xs font-black text-amber-300">{c.presetsTitle}</h4>
          <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{c.presetsHint}</p>
          <div className="mt-2 flex gap-2">
            <input
              value={presetDraft}
              onChange={(e) => setPresetDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addPreset(); }}
              placeholder="com.example.app"
              dir="ltr"
              aria-label={c.presetsTitle}
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white outline-none focus:border-amber-500"
            />
            <button type="button" onClick={addPreset} className="flex min-h-[44px] items-center gap-1 rounded-xl bg-amber-500/20 px-3 text-xs font-bold text-amber-200"><Plus className="h-4 w-4" /> {c.add}</button>
          </div>
          {presets.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {presets.map((pkg) => (
                <li key={pkg} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300" dir="ltr">
                  {pkg}
                  {!installedNames.has(pkg) && <span className="rounded bg-amber-500/15 px-1 text-[9px] text-amber-300">{c.beforeInstall}</span>}
                  <button type="button" onClick={() => removePreset(pkg)} aria-label={`${c.remove} ${pkg}`} className="ms-1 text-slate-500 hover:text-red-300"><Trash2 className="h-3 w-3" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {!embedded && (
          <div className="mt-3 flex justify-end">
            <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl bg-emerald-600 px-6 text-sm font-bold text-white">{c.close}</button>
          </div>
        )}
      </div>
    </div>
  );
};
