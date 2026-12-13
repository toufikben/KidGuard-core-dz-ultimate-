import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  ChevronDown,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { PolicyBundle } from '../types/protection';
import { InstalledApp, enableBlockNewApps, disableBlockNewApps, guessCategory } from '../services/AppPolicyAutoBlock';
import { CORE_ALWAYS_ALLOWED } from '../services/DecisionEngine';

type Lang = 'ar' | 'fr' | 'en';

const COPY: Record<
  Lang,
  {
    title: string;
    subtitle: string;
    allowed: string;
    blocked: string;
    allowedHint: string;
    blockedHint: string;
    block: string;
    unblock: string;
    refresh: string;
    autoBlockNew: string;
    autoBlockNewHint: string;
    presets: string;
    presetsHint: string;
    presetInvalid: string;
    newBadge: string;
    emptyAllowed: string;
    emptyBlocked: string;
    close: string;
    search: string;
    add: string;
    remove: string;
    beforeInstall: string;
    autoAdded: string;
    loading: string;
    installed: string;
    blockedCount: string;
    protectedCore: string;
    searchAllowed: string;
    searchBlocked: string;
    showAll: string;
    showLess: string;
    tapToBlock: string;
    tapToUnblock: string;
    packages: string;
    mode: string;
    modeAllow: string;
    modeBlock: string;
  }
> = {
  ar: {
    title: 'التطبيقات المسموحة والمحجوبة',
    subtitle: 'كل تطبيق على الجهاز يبدأ مسموحاً. احجب ما تريد فقط.',
    allowed: 'مسموحة',
    blocked: 'محجوبة',
    allowedHint: 'اضغط أيقونة الحجب لتحجب التطبيق',
    blockedHint: 'اضغط أيقونة السماح لإرجاع التطبيق',
    block: 'احجب',
    unblock: 'اسمح',
    refresh: 'تحديث القائمة',
    autoBlockNew: 'احجب كل تطبيق يُثبَّت لاحقاً',
    autoBlockNewHint: 'التطبيقات الموجودة الآن تبقى كما هي — يُحجب فقط ما يُثبَّت بعد التفعيل',
    presets: 'محظورة قبل التثبيت',
    presetsHint: 'اسم حزمة يُحجب تلقائياً فور تثبيته', presetInvalid: 'اسم حزمة غير صالح — مثال: com.example.app',
    newBadge: 'جديد',
    emptyAllowed: 'لا توجد تطبيقات مسموحة',
    emptyBlocked: 'لا توجد تطبيقات محجوبة بعد',
    close: 'إغلاق',
    search: 'ابحث باسم التطبيق',
    add: 'إضافة',
    remove: 'إزالة',
    beforeInstall: 'قبل التثبيت',
    autoAdded: 'تلقائي',
    loading: 'جارٍ تحميل التطبيقات...',
    installed: 'مثبّت',
    blockedCount: 'محجوب',
    protectedCore: 'محمية دائماً',
    searchAllowed: 'بحث في المسموحة',
    searchBlocked: 'بحث في المحجوبة',
    showAll: 'عرض الكل',
    showLess: 'عرض أقل',
    tapToBlock: 'احجب',
    tapToUnblock: 'اسمح',
    packages: 'حزمة',
    mode: 'الوضع',
    modeAllow: 'الكل مسموح',
    modeBlock: 'الكل محجوب',
  },
  fr: {
    title: 'Applications autorisées et bloquées',
    subtitle: 'Toutes les applis sont autorisées au départ. Bloquez seulement ce que vous voulez.',
    allowed: 'Autorisées',
    blocked: 'Bloquées',
    allowedHint: 'Appuyez sur l’icône pour bloquer',
    blockedHint: 'Appuyez sur l’icône pour autoriser',
    block: 'Bloquer',
    unblock: 'Autoriser',
    refresh: 'Actualiser',
    autoBlockNew: 'Bloquer chaque appli installée plus tard',
    autoBlockNewHint: 'Les applis déjà présentes restent inchangées — seules les nouvelles installations sont bloquées',
    presets: 'Bloquées avant installation',
    presetsHint: 'Un nom de paquet sera bloqué dès son installation', presetInvalid: 'Nom de paquet invalide — ex. : com.example.app',
    newBadge: 'Nouveau',
    emptyAllowed: 'Aucune appli autorisée',
    emptyBlocked: 'Aucune appli bloquée',
    close: 'Fermer',
    search: 'Rechercher une appli',
    add: 'Ajouter',
    remove: 'Retirer',
    beforeInstall: 'Avant installation',
    autoAdded: 'Auto',
    loading: 'Chargement des applis...',
    installed: 'installées',
    blockedCount: 'bloquées',
    protectedCore: 'toujours autorisées',
    searchAllowed: 'Chercher dans les autorisées',
    searchBlocked: 'Chercher dans les bloquées',
    showAll: 'Tout afficher',
    showLess: 'Réduire',
    tapToBlock: 'Bloquer',
    tapToUnblock: 'Autoriser',
    packages: 'paquets',
    mode: 'Mode',
    modeAllow: 'Tout autorisé',
    modeBlock: 'Tout bloqué',
  },
  en: {
    title: 'Allowed and blocked apps',
    subtitle: 'Every app starts allowed. Block only what you want.',
    allowed: 'Allowed',
    blocked: 'Blocked',
    allowedHint: 'Tap the block icon to block',
    blockedHint: 'Tap the allow icon to unblock',
    block: 'Block',
    unblock: 'Allow',
    refresh: 'Refresh list',
    autoBlockNew: 'Block every app installed from now on',
    autoBlockNewHint: 'Apps already on the phone are left as they are — only later installs are blocked',
    presets: 'Blocked before install',
    presetsHint: 'A package name is blocked as soon as it is installed', presetInvalid: 'Invalid package name — e.g. com.example.app',
    newBadge: 'New',
    emptyAllowed: 'No allowed apps',
    emptyBlocked: 'No blocked apps yet',
    close: 'Close',
    search: 'Search apps',
    add: 'Add',
    remove: 'Remove',
    beforeInstall: 'Before install',
    autoAdded: 'Auto',
    loading: 'Loading apps...',
    installed: 'installed',
    blockedCount: 'blocked',
    protectedCore: 'always allowed',
    searchAllowed: 'Search allowed',
    searchBlocked: 'Search blocked',
    showAll: 'Show all',
    showLess: 'Show less',
    tapToBlock: 'Block',
    tapToUnblock: 'Allow',
    packages: 'packages',
    mode: 'Mode',
    modeAllow: 'All allowed',
    modeBlock: 'All blocked',
  },
};

export const PAGE_SIZE = 30;

export interface AppBlockColumns {
  allowed: InstalledApp[];
  blocked: Array<{ packageName: string; label: string; icon?: string; auto?: boolean; blocked?: boolean }>;
}

/**
 * Splits installed apps into the two columns the manager shows.
 *
 * The split must agree with DecisionEngine: in ALLOWLIST mode an app with no
 * rule is blocked, so leaving it under "Allowed" would promise access the
 * engine never grants. Pure so the mapping can be tested without a DOM.
 */
export function splitAppColumns(
  policy: PolicyBundle,
  installed: InstalledApp[],
  lang: Lang
): AppBlockColumns {
  const presets = policy.blockPresets ?? [];
  const sorted = (a: { label: string }, b: { label: string }) =>
    a.label.localeCompare(b.label, lang === 'ar' ? 'ar' : lang);

  const blockedRules: Array<{
    packageName: string;
    label: string;
    icon?: string;
    auto?: boolean;
    blocked?: boolean;
  }> = policy.apps.filter((a) => a.blocked).map((a) => ({ ...a }));

  for (const pkg of presets) {
    if (blockedRules.some((a) => a.packageName === pkg)) continue;
    // A preset blocks the package whether or not it is installed yet - the
    // engine checks blockPresets before any rule, so the column must match.
    const found = installed.find((a) => a.packageName === pkg);
    blockedRules.push({
      packageName: pkg,
      label: found?.label ?? pkg,
      icon: found?.icon,
      blocked: true,
      auto: true,
    });
  }

  const blockedNames = new Set(blockedRules.map((a) => a.packageName));
  const explicitAllowed = new Set(
    policy.apps.filter((a) => !a.blocked).map((a) => a.packageName)
  );

  // The block-new-installs switch blocks anything outside its snapshot, so the
  // columns must show it as blocked even before the next scan writes a rule.
  const newAppSnapshot = policy.blockNewApps === true ? policy.exemptPackages ?? [] : [];
  const blocksNewApps = newAppSnapshot.length > 0;
  const isNewlyBlocked = (pkg: string) =>
    blocksNewApps &&
    !newAppSnapshot.includes(pkg) &&
    !CORE_ALWAYS_ALLOWED.includes(pkg) &&
    !explicitAllowed.has(pkg);

  const allowed = installed
    .filter((a) => !blockedNames.has(a.packageName) && !isNewlyBlocked(a.packageName))
    .filter((a) =>
      policy.mode === 'ALLOWLIST'
        ? explicitAllowed.has(a.packageName) || CORE_ALWAYS_ALLOWED.includes(a.packageName)
        : true
    )
    .sort(sorted);

  const blocked = blockedRules.slice();
  if (policy.mode === 'ALLOWLIST') {
    for (const app of installed) {
      if (blockedNames.has(app.packageName) || explicitAllowed.has(app.packageName)) continue;
      if (CORE_ALWAYS_ALLOWED.includes(app.packageName)) continue;
      blocked.push({
        packageName: app.packageName,
        label: app.label,
        icon: app.icon,
        blocked: true,
      });
    }
  } else {
    for (const app of installed) {
      if (blockedNames.has(app.packageName) || !isNewlyBlocked(app.packageName)) continue;
      blocked.push({
        packageName: app.packageName,
        label: app.label,
        icon: app.icon,
        blocked: true,
        auto: true,
      });
    }
  }

  return { allowed, blocked: blocked.sort(sorted) };
}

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
  lang,
  installed,
  loading,
  policy,
  onChange,
  onRefresh,
  onClose,
  embedded = false,
}) => {
  const c = COPY[lang];
  const [query, setQuery] = useState('');
  const [presetDraft, setPresetDraft] = useState('');
  const [presetError, setPresetError] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [allowedLimit, setAllowedLimit] = useState(PAGE_SIZE);
  const [blockedLimit, setBlockedLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    setAllowedLimit(PAGE_SIZE);
    setBlockedLimit(PAGE_SIZE);
  }, [query]);

  const presets = policy.blockPresets ?? [];
  const installedNames = useMemo(() => new Set(installed.map((a) => a.packageName)), [installed]);

  const columns = useMemo(
    () => splitAppColumns(policy, installed, lang),
    [policy, installed, lang]
  );
  const blockedNames = useMemo(
    () => new Set(columns.blocked.map((a) => a.packageName)),
    [columns]
  );

  const newCount = useMemo(
    () => installed.filter((a) => !policy.apps.some((r) => r.packageName === a.packageName)).length,
    [installed, policy.apps]
  );

  const coreCount = useMemo(
    () => installed.filter((a) => CORE_ALWAYS_ALLOWED.includes(a.packageName)).length,
    [installed]
  );

  const allowed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return columns.allowed.filter(
      (a) => !q || a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
    );
  }, [columns, query]);

  const blocked = useMemo(() => {
    const q = query.trim().toLowerCase();
    return columns.blocked.filter(
      (a) => !q || a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
    );
  }, [columns, query]);

  const setBlocked = (pkg: string, block: boolean) => {
    const found = installed.find((a) => a.packageName === pkg);
    const existing = policy.apps.find((a) => a.packageName === pkg);
    let apps;
    if (block) {
      const rule = existing
        ? { ...existing, blocked: true, auto: false, label: found?.label ?? existing.label, icon: found?.icon ?? existing.icon }
        : found
          ? {
              packageName: found.packageName,
              label: found.label,
              icon: found.icon,
              blocked: true,
              dailyLimitMinutes: null,
              windows: [],
              bonusMinutesToday: 0,
              category: guessCategory(found.packageName, found.label),
              addedAt: Date.now(),
              auto: false,
            }
          : null;
      apps = rule ? [...policy.apps.filter((a) => a.packageName !== pkg), rule] : policy.apps;
    } else {
      const allowRule = existing
        ? { ...existing, blocked: false, auto: false }
        : found
          ? {
              packageName: found.packageName,
              label: found.label,
              icon: found.icon,
              blocked: false,
              dailyLimitMinutes: null,
              windows: [],
              bonusMinutesToday: 0,
              category: guessCategory(found.packageName, found.label),
              addedAt: Date.now(),
              auto: false,
            }
          : null;
      // In ALLOWLIST mode an app is only reachable through an explicit allow rule,
      // so unblocking must create one instead of editing a non-existent rule.
      apps = allowRule
        ? [...policy.apps.filter((a) => a.packageName !== pkg), allowRule]
        : policy.apps;
    }
    const exempt = new Set(policy.exemptPackages ?? []);
    if (block) exempt.delete(pkg);
    else exempt.add(pkg);
    // A manual unblock also clears any preset so the next scan cannot re-apply it.
    const nextPresets = block ? presets : presets.filter((p) => p !== pkg);
    onChange({ ...policy, apps, exemptPackages: [...exempt], blockPresets: nextPresets });
  };

  const presetsRef = useRef<string[]>(presets);
  presetsRef.current = presets;

  const addPreset = () => {
    const pkg = presetDraft.trim().toLowerCase();
    if (!pkg) return;
    if (!/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(pkg)) {
      setPresetError(true);
      return;
    }
    setPresetError(false);
    // Synchronous ref guard: Enter+click in the same tick both saw the stale
    // prop list and appended the same preset twice.
    if (presetsRef.current.includes(pkg)) return;
    presetsRef.current = [...presetsRef.current, pkg];
    onChange({ ...policy, blockPresets: [...presetsRef.current] });
    setPresetDraft('');
  };

  const removePreset = (pkg: string) => {
    const installedApp = installed.find((a) => a.packageName === pkg);
    const apps = policy.apps.map((a) =>
      a.packageName === pkg && a.auto ? { ...a, blocked: false, auto: false } : a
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

  /**
   * "Block every newly installed app" must mean *newly installed*, not
   * "everything on the phone right now". Turning it on snapshots the current
   * package list into exemptPackages, so only later installs get blocked.
   */
  const setBlockNewApps = (enabled: boolean) => {
    onChange(
      enabled ? enableBlockNewApps(policy, installed) : disableBlockNewApps(policy)
    );
  };

  /** Row used in both columns. Whole row is the action target (min 56px). */
  const row = (
    app: { packageName: string; label: string; icon?: string; auto?: boolean; blocked?: boolean },
    isBlocked: boolean
  ) => {
    const isCore = CORE_ALWAYS_ALLOWED.includes(app.packageName);
    const isNew = !policy.apps.some((r) => r.packageName === app.packageName) && !isBlocked;
    return (
      <li key={app.packageName}>
        <button
          type="button"
          disabled={isCore}
          onClick={() => setBlocked(app.packageName, !isBlocked)}
          aria-label={`${isBlocked ? c.tapToUnblock : c.tapToBlock} ${app.label}`}
          className={`group flex w-full min-h-[60px] items-center gap-3 rounded-xl border p-2.5 text-start transition-all ${
            isCore
              ? 'cursor-default border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40'
              : isBlocked
                ? 'border-red-300 bg-red-50 hover:border-red-400 dark:border-red-900/70 dark:bg-red-950/30'
                : 'border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-emerald-600'
          } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}
        >
          {app.icon ? (
            <img
              src={app.icon}
              alt=""
              aria-hidden="true"
              className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain shadow-sm dark:bg-slate-900"
            />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </span>
          )}

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                {app.label}
              </span>
              {isNew && (
                <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold text-blue-600 dark:text-blue-300">
                  {c.newBadge}
                </span>
              )}
            </span>
            <span
              className="mt-0.5 block truncate font-mono text-[10px] text-slate-500 dark:text-slate-400"
              dir="ltr"
            >
              {app.packageName}
            </span>
          </span>

          {isCore ? (
            <span className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-1 text-[9px] font-bold text-emerald-600 dark:text-emerald-300">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              {c.protectedCore}
            </span>
          ) : (
            <span
              aria-hidden="true"
              className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border transition-colors ${
                isBlocked
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-500 dark:text-red-300 group-hover:bg-red-500/20'
              }`}
            >
              {isBlocked ? <Check className="h-5 w-5" /> : <Ban className="h-5 w-5" />}
            </span>
          )}
        </button>
      </li>
    );
  };

  const column = (
    kind: 'allowed' | 'blocked',
    items: Array<{ packageName: string; label: string; icon?: string; auto?: boolean; blocked?: boolean }>
  ) => {
    const isBlockedCol = kind === 'blocked';
    const total = items.length;
    const colLimit = isBlockedCol ? blockedLimit : allowedLimit;
    const setColLimit = isBlockedCol ? setBlockedLimit : setAllowedLimit;
    const visible = items.slice(0, colLimit);
    return (
      <section
        aria-label={isBlockedCol ? c.blocked : c.allowed}
        className={`flex min-h-[280px] flex-col rounded-2xl border p-3 ${
          isBlockedCol
            ? 'border-red-200 bg-red-50/40 dark:border-red-900/50 dark:bg-red-950/10'
            : 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/10'
        }`}
      >
        <header className="mb-2 flex items-center gap-2">
          <span
            className={`flex h-8 w-8 items-center justify-center rounded-lg ${
              isBlockedCol
                ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
            }`}
          >
            {isBlockedCol ? (
              <Ban className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Check className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">
            {isBlockedCol ? c.blocked : c.allowed}
          </h3>
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-300">
            {total}
          </span>
        </header>
        <p className="mb-2 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
          {isBlockedCol ? c.blockedHint : c.allowedHint}
        </p>

        <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pe-0.5">
          {kind === 'allowed' && loading && installed.length === 0 ? (
            <li className="p-6 text-center text-xs text-slate-500">{c.loading}</li>
          ) : total === 0 ? (
            <li className="p-6 text-center text-xs text-slate-500">
              {isBlockedCol ? c.emptyBlocked : c.emptyAllowed}
            </li>
          ) : (
            visible.map((a) => row(a, isBlockedCol))
          )}
        </ul>

        {total > colLimit && (
          <button
            type="button"
            onClick={() => setColLimit((v) => (v >= total ? PAGE_SIZE : total))}
            className="mt-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform ${colLimit >= total ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
            {colLimit >= total ? c.showLess : `${c.showAll} (${total})`}
          </button>
        )}
      </section>
    );
  };

  return (
    <div
      className={
        embedded
          ? 'w-full'
          : 'fixed inset-0 z-[95] flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4'
      }
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? undefined : c.title}
    >
      <div
        className={
          embedded
            ? 'flex w-full flex-col gap-3'
            : 'flex max-h-[92vh] w-full max-w-4xl flex-col gap-3 overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl sm:rounded-2xl sm:p-5 dark:border-slate-700 dark:bg-slate-900 dark:text-white'
        }
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-slate-50">
              <ShieldCheck className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              {c.title}
            </h2>
            <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400">{c.subtitle}</p>
          </div>
          {!embedded && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={c.close}
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Summary chips */}
        <div className="flex flex-wrap gap-1.5">
          <span className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {installed.length} {c.installed}
          </span>
          <span className="rounded-lg bg-red-500/15 px-2 py-1 text-[10px] font-bold text-red-600 dark:text-red-300">
            {blocked.length} {c.blockedCount}
          </span>
          {newCount > 0 && (
            <span className="rounded-lg bg-blue-500/15 px-2 py-1 text-[10px] font-bold text-blue-600 dark:text-blue-300">
              {newCount} {c.newBadge}
            </span>
          )}
          {coreCount > 0 && (
            <span className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
              {coreCount} {c.protectedCore}
            </span>
          )}
          {presets.length > 0 && (
            <span className="rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-600 dark:text-amber-300">
              {presets.length} {c.beforeInstall}
            </span>
          )}
        </div>

        {/* Search + refresh */}
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search
              className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={c.search}
              aria-label={c.search}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white ps-9 pe-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {c.refresh}
          </button>
        </div>

        {/* Mode — explains why an app sits on the left or right side */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800/60">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {c.mode}
          </span>
          <div className="flex flex-1 gap-1" role="group" aria-label={c.mode}>
            {(['BLOCKLIST', 'ALLOWLIST'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={policy.mode === m}
                onClick={() => onChange({ ...policy, mode: m })}
                className={`min-h-[40px] flex-1 rounded-lg px-2 text-[11px] font-bold transition-colors ${
                  policy.mode === m
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {m === 'BLOCKLIST' ? c.modeAllow : c.modeBlock}
              </button>
            ))}
          </div>
        </div>

        {/* Auto-block-new */}
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-slate-700 dark:bg-slate-800/60">
          <input
            type="checkbox"
            checked={policy.blockNewApps === true}
            onChange={(e) => setBlockNewApps(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-emerald-600"
          />
          <span className="min-w-0">
            <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{c.autoBlockNew}</span>
            <span className="block text-[10px] leading-4 text-slate-500 dark:text-slate-400">{c.autoBlockNewHint}</span>
          </span>
        </label>

        {/* Two columns */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {column('allowed', allowed)}
          {column('blocked', blocked)}
        </div>

        {/* Presets (collapsed by default — secondary feature) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setShowPresets((v) => !v)}
            aria-expanded={showPresets}
            className="flex min-h-[44px] w-full items-center gap-2 px-3 text-xs font-black text-slate-700 dark:text-slate-200"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform ${showPresets ? '' : '-rotate-90'}`}
              aria-hidden="true"
            />
            {c.presets}
            {presets.length > 0 && (
              <span className="rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                {presets.length}
              </span>
            )}
          </button>
          {showPresets && (
            <div className="border-t border-slate-200 p-3 dark:border-slate-700">
              <p className="text-[10px] leading-4 text-slate-500 dark:text-slate-400">{c.presetsHint}</p>
              <div className="mt-2 flex gap-2">
                <input
                  value={presetDraft}
                  onChange={(e) => { setPresetDraft(e.target.value); setPresetError(false); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addPreset();
                  }}
                  placeholder="com.example.app"
                  dir="ltr"
                  aria-label={c.presets}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-left font-mono text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={addPreset}
                  className="flex min-h-[44px] items-center gap-1 rounded-xl bg-amber-500/20 px-3 text-xs font-bold text-amber-700 dark:text-amber-200"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {c.add}
                </button>
              </div>
              {presetError && (
                <p className="mt-2 text-[11px] font-semibold text-red-600">{c.presetInvalid}</p>
              )}
              {presets.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {presets.map((pkg) => (
                    <li
                      key={pkg}
                      className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      dir="ltr"
                    >
                      {pkg}
                      {!installedNames.has(pkg) && (
                        <span className="rounded bg-amber-500/15 px-1 text-[9px] text-amber-600 dark:text-amber-300">
                          {c.beforeInstall}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removePreset(pkg)}
                        aria-label={`${c.remove} ${pkg}`}
                        className="ms-1 flex h-6 w-6 items-center justify-center text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {!embedded && onClose && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl bg-blue-600 px-6 text-sm font-bold text-white hover:bg-blue-700"
            >
              {c.close}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
