/**
 * Deterministic, offline decision engine for app gating (R3 §5.3).
 * No network. No AI. Fully unit-testable via injectable clock + usage lookup.
 */
import {
  AppRule,
  BlockReason,
  Decision,
  PolicyBundle,
  Schedule,
  TimeWindow,
  UsageRecord,
} from '../types/protection';

export const CORE_ALWAYS_ALLOWED = [
  'com.kidguard.app',
  'com.android.dialer',
  'com.google.android.dialer',
  'com.android.settings',
  'com.android.systemui',
  'com.google.android.apps.messaging',
  // Permission/installer surfaces must stay reachable or first-run grants
  // and updates deadlock behind our own block screen.
  'com.google.android.permissioncontroller',
  'com.android.packageinstaller',
  'com.coloros.securitypermission',
  'com.oplus.securitypermission',
  // Common home launchers (native also resolves the active home dynamically):
  // blocking the launcher itself locks the whole device, parent included.
  'com.android.launcher',
  'com.google.android.apps.nexuslauncher',
  'com.sec.android.app.launcher',
  'com.miui.home',
  'com.huawei.android.launcher',
  'net.oneplus.launcher',
  'com.oppo.launcher',
];

export function minuteOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Handles windows that wrap past midnight (e.g. 22:00 -> 06:00).
 *  Missing/empty daysOfWeek means every day — identical to the native gate. */
export function windowContains(window: TimeWindow, now: Date): boolean {
  const day = now.getDay() === 0 ? 7 : now.getDay();
  const minute = minuteOfDay(now);
  const { startMinuteOfDay: start, endMinuteOfDay: end, daysOfWeek } = window;
  if (start === end) return false;
  const days: readonly number[] = Array.isArray(daysOfWeek) ? daysOfWeek : [];
  const included = (d: number) => days.length === 0 || days.includes(d as any);
  if (start < end) {
    return included(day) && minute >= start && minute < end;
  }
  // Wraps midnight: the end belongs to the *next* day, whose weekday must
  // also be listed. Checking `day` first would disable Saturday 03:00 for a
  // Friday 22:00→06:00 window.
  const prev = day === 1 ? 7 : day - 1;
  const startsToday = included(day) && minute >= start;
  const endsToday = included(prev) && minute < end;
  return startsToday || endsToday;
}

/** Fill every field the engine/native gate read with defaults, so a stored
 *  policy missing sections (older builds, partial writes) evaluates exactly
 *  like the forgiving native opt*-based reader instead of throwing. */
export function normalizePolicy(p: PolicyBundle | null | undefined): PolicyBundle {
  const d = defaultPolicy();
  if (!p || typeof p !== 'object') return d;
  return {
    ...d,
    ...p,
    apps: Array.isArray(p.apps) ? p.apps : [],
    schedules: Array.isArray(p.schedules) ? p.schedules : [],
    blockPresets: Array.isArray(p.blockPresets) ? p.blockPresets : [],
    exemptPackages: Array.isArray(p.exemptPackages) ? p.exemptPackages : [],
    global: { ...d.global, ...(p.global ?? {}) },
    webFilter: { ...d.webFilter, ...(p.webFilter ?? {}) },
  } as PolicyBundle;
}

export function scheduleMatches(schedule: Schedule, now: Date): boolean {
  if (!schedule.enabled || schedule.windows.length === 0) return false;
  return schedule.windows.some((w) => windowContains(w, now));
}

export interface EngineOptions {
  now?: () => Date;
  usageForPackage?: (pkg: string, dayEpoch: number) => number; // ms today
}

export class DecisionEngine {
  private readonly now: () => Date;
  private readonly usageForPackage: (pkg: string, dayEpoch: number) => number;

  private readonly policy: PolicyBundle;

  constructor(policy: PolicyBundle, options: EngineOptions = {}) {
    this.policy = normalizePolicy(policy);
    this.now = options.now ?? (() => new Date());
    // No production caller instantiates the full JS engine (the native gate
    // is authoritative); the throw keeps missing wiring loud in tests/tools
    // instead of silently failing open on timed rules.
    this.usageForPackage =
      options.usageForPackage ??
      (() => {
        throw new Error('usageForPackage must be provided to evaluate timed rules');
      });
  }

  evaluate(packageName: string): Decision {
    const now = this.now();

    // 1) Policy expiry -> safe mode: only core essentials remain usable.
    // expiresAt 0/null means "no expiry" (native sentinel), never expired.
    if (this.policy.expiresAt && this.policy.expiresAt < now.getTime()) {
      if (CORE_ALWAYS_ALLOWED.includes(packageName) || this.isCustomAlwaysAllowed(packageName)) {
        return { kind: 'ALLOW' };
      }
      return { kind: 'BLOCK', reason: 'POLICY_EXPIRED', detail: 'Policy expired' };
    }

    // 2) Absolute exceptions (hard-coded in the app, not editable by policy).
    if (CORE_ALWAYS_ALLOWED.includes(packageName)) return { kind: 'ALLOW' };
    if (this.policy.global.allowEmergencyCallsAlways !== false && this.isCustomAlwaysAllowedStrict(packageName)) {
      return { kind: 'ALLOW' };
    }

    // 3) Schedules override per-app rules. Only gating behaviors count when
    // selecting the active schedule: a matching BLOCK_INTERNET_ONLY must not
    // shadow a later BLOCK_ALL (native scans past non-gating behaviors).
    const active = this.policy.schedules.find(
      (s) =>
        (s.behavior === 'BLOCK_ALL' || s.behavior === 'BLOCK_ALL_EXCEPT') &&
        scheduleMatches(s, now)
    );
    if (active) {
      if (active.behavior === 'BLOCK_ALL_EXCEPT') {
        if ((active.exceptPackages ?? []).includes(packageName)) return { kind: 'ALLOW' };
        return { kind: 'BLOCK', reason: 'SCHEDULE_ACTIVE', detail: active.name };
      }
      return { kind: 'BLOCK', reason: 'SCHEDULE_ACTIVE', detail: active.name };
    }

    const rule = this.policy.apps.find((a) => a.packageName === packageName);

    // 4) Mode / explicit rule. A missing `blocked` field blocks in ALLOWLIST
    // mode (native optBoolean default true) — only explicit false allows.
    if (this.policy.mode === 'ALLOWLIST') {
      if (!rule || rule.blocked !== false) {
        return { kind: 'BLOCK', reason: 'NOT_ALLOWED', detail: rule?.label };
      }
    } else if (rule?.blocked) {
      return { kind: 'BLOCK', reason: 'BLOCKED_BY_PARENT', detail: rule.label };
    }

    // 4b) Presets ("blocked before install") and the block-new-installs switch.
    // The manager lists a preset app as blocked, so the engine must agree -
    // otherwise the gate lets it run until the parent opens the panel.
    if (this.policy.blockPresets?.includes(packageName)) {
      return { kind: 'BLOCK', reason: 'BLOCKED_BY_PARENT', detail: packageName };
    }
    if (this.policy.blockNewApps === true && !(rule && rule.blocked === false)) {
      // Firebase-style snapshot: apps present when the switch was enabled are
      // exempt. An empty snapshot means the switch was enabled by an older
      // build that never took one - fail open rather than lock out the phone.
      const exempt = this.policy.exemptPackages ?? [];
      if (exempt.length > 0 && !exempt.includes(packageName)) {
        return { kind: 'BLOCK', reason: 'BLOCKED_BY_PARENT', detail: packageName };
      }
    }

    // 5) Allowed time windows.
    if (rule?.windows?.length && !rule.windows.some((w) => windowContains(w, now))) {
      return { kind: 'BLOCK', reason: 'OUTSIDE_WINDOW', detail: rule.label };
    }

    // 6) Daily limit + bonus (bonus only counts on the day it was granted).
    // Negative sentinel = unset locally -> fall back to the global default,
    // and normalize to integer minutes exactly like native optLong coercion.
    const rawLimit = rule?.dailyLimitMinutes ?? this.policy.global.defaultDailyLimitMinutes;
    const effectiveRaw =
      rawLimit != null && Number(rawLimit) < 0
        ? this.policy.global.defaultDailyLimitMinutes
        : rawLimit;
    const limit = effectiveRaw == null ? null : Math.trunc(Number(effectiveRaw));
    if (limit != null && Number.isFinite(limit) && limit >= 0) {
      const dayEpoch = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const usedMs = this.usageForPackage(packageName, dayEpoch);
      const bonus = Math.trunc(Number(bonusForToday(rule, now)) || 0);
      const allowedMinutes = limit + bonus;
      if (usedMs / 60_000 >= allowedMinutes) {
        return { kind: 'BLOCK', reason: 'LIMIT_REACHED', detail: rule?.label };
      }
    }

    return { kind: 'ALLOW' };
  }

  private isCustomAlwaysAllowed(pkg: string): boolean {
    const g = this.policy.global as
      | { allowEmergencyCallsAlways?: boolean; alwaysAllowedPackages?: string[] }
      | undefined;
    if (!g || g.allowEmergencyCallsAlways === false) return false;
    return Array.isArray(g.alwaysAllowedPackages) && g.alwaysAllowedPackages.includes(pkg);
  }

  /**
   * NOTE: despite the historical name this does NOT detect the dialer. It
   * answers "is this package allowed while the emergency-call exception is
   * on?" — a core-allowed package or one the parent whitelisted. Kept
   * behaviour-identical to AppGateService (see the comment there).
   */
  private isCustomAlwaysAllowedStrict(pkg: string): boolean {
    // Exact IDs only. Substring matching would let com.foo.phonegame bypass
    // every parent rule through the emergency-call exception.
    return (
      CORE_ALWAYS_ALLOWED.includes(pkg) ||
      (Array.isArray(this.policy.global?.alwaysAllowedPackages) &&
        this.policy.global.alwaysAllowedPackages.includes(pkg))
    );
  }
}

/** Pure helper used by the web UI and by tests. */
export function defaultPolicy(): PolicyBundle {
  const now = Date.now();
  return {
    version: 1,
    issuedAt: now,
    // Expire after 30 days offline: never lock the child out forever.
    expiresAt: now + 30 * 24 * 60 * 60 * 1000,
    mode: 'BLOCKLIST',
    apps: [],
    blockPresets: [],
    blockNewApps: false,
    exemptPackages: [],
    schedules: [],
    global: {
      graceSecondsAfterLimit: 30,
      allowEmergencyCallsAlways: true,
      alwaysAllowedPackages: [...CORE_ALWAYS_ALLOWED],
    },
    webFilter: {
      enabled: false,
      categories: {
        PORNOGRAPHY: true,
        ADS_TRACKING: false,
        GAMBLING: false,
        VIOLENCE: false,
        FILE_SHARING: false,
        DATING: false,
        ONLINE_GAMES: false,
      },
      customBlockedDomains: [],
      customAllowedDomains: [],
      safeSearch: true,
      blockDoh: true,
      blockQuic: true,
      mode: 'PORNO',
    },
  };
}

export function isInternetBlockingSchedule(policy: PolicyBundle, now: Date): boolean {
  return policy.schedules.some(
    (s) => s.enabled && s.behavior === 'BLOCK_INTERNET_ONLY' && scheduleMatches(s, now)
  );
}

export function usageFromRecords(records: UsageRecord[]) {
  return (pkg: string, dayEpoch: number): number =>
    records
      .filter((r) => r.packageName === pkg && r.dayEpoch === dayEpoch)
      .reduce((sum, r) => sum + r.foregroundMs, 0);
}

/**
 * Bonus minutes count only on the day the parent granted them. A grant without
 * a day stamp is treated as today's (older builds did not stamp it; the daily
 * reset in PolicyStore clears unstamped bonuses on next-day load).
 */
function bonusForToday(rule: AppRule | undefined, now: Date): number {
  if (!rule || !rule.bonusMinutesToday) return 0;
  if (!rule.bonusDay) return rule.bonusMinutesToday;
  const y = now.getFullYear();
  const m = `${now.getMonth() + 1}`.padStart(2, '0');
  const d = `${now.getDate()}`.padStart(2, '0');
  return rule.bonusDay === `${y}-${m}-${d}` ? rule.bonusMinutesToday : 0;
}

export function blockReasonLabel(reason: BlockReason, lang: 'ar' | 'fr' | 'en'): string {
  const labels: Record<'ar' | 'fr' | 'en', Record<BlockReason, string>> = {
    ar: {
      NOT_ALLOWED: 'هذا التطبيق غير مسموح به من قِبل الوالد',
      BLOCKED_BY_PARENT: 'حظر الوالد هذا التطبيق',
      OUTSIDE_WINDOW: 'خارج الوقت المسموح لهذا التطبيق',
      LIMIT_REACHED: 'انتهى الوقت اليومي المحدد لهذا التطبيق',
      SCHEDULE_ACTIVE: 'جدول الحماية مفعّل الآن (نوم/مدرسة)',
      POLICY_EXPIRED: 'انتهت صلاحية إعدادات الحماية — جددها من الوالد',
    },
    fr: {
      NOT_ALLOWED: 'Cette application n’est pas autorisée par le parent',
      BLOCKED_BY_PARENT: 'Application bloquée par le parent',
      OUTSIDE_WINDOW: 'Hors de la plage horaire autorisée',
      LIMIT_REACHED: 'Temps quotidien épuisé pour cette application',
      SCHEDULE_ACTIVE: 'Un calendrier de protection est actif',
      POLICY_EXPIRED: 'La politique de protection a expiré',
    },
    en: {
      NOT_ALLOWED: 'This app is not allowed by your parent',
      BLOCKED_BY_PARENT: 'Blocked by parent',
      OUTSIDE_WINDOW: 'Outside the allowed time window',
      LIMIT_REACHED: 'Daily time limit reached for this app',
      SCHEDULE_ACTIVE: 'A protection schedule is active (bedtime/school)',
      POLICY_EXPIRED: 'Protection settings expired — ask your parent to renew',
    },
  };
  return labels[lang][reason];
}
