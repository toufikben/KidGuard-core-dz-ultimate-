import { AppCategory, AppRule, PolicyBundle } from '../types/protection';
import { CORE_ALWAYS_ALLOWED } from './DecisionEngine';

export interface InstalledApp {
  packageName: string;
  label: string;
  icon?: string;
}

/** Best-effort local category from the package name — no network, no store lookup. */
export function guessCategory(pkg: string, label = ''): AppCategory {
  const s = `${pkg} ${label}`.toLowerCase();
  if (/game|play|minecraft|roblox|free|fire|pubg|coc|clash/.test(s)) return 'GAME';
  if (/tiktok|instagram|facebook|snapchat|twitter|youtube|video|tube|netflix/.test(s)) return 'VIDEO';
  if (/school|learn|edu|quran|book|study|kids/.test(s)) return 'EDUCATION';
  if (/whatsapp|telegram|messenger|signal|discord|call|sms|dialer/.test(s)) return 'COMMUNICATION';
  if (/system|android|launcher|settings|provider/.test(s)) return 'SYSTEM';
  if (/social|chat|meet|date|talk/.test(s)) return 'SOCIAL';
  return 'OTHER';
}

function makeRule(app: InstalledApp, auto: boolean): AppRule {
  return {
    packageName: app.packageName,
    label: app.label,
    icon: app.icon,
    blocked: true,
    dailyLimitMinutes: null,
    windows: [],
    bonusMinutesToday: 0,
    category: guessCategory(app.packageName, app.label),
    addedAt: Date.now(),
    auto,
  };
}

/**
 * Enables "block every app installed from now on".
 *
 * The switch must only affect *future* installs. Without snapshotting the
 * current package list, the next scan would block every app already on the
 * phone, which is a lockout, not a preference.
 */
export function enableBlockNewApps(
  policy: PolicyBundle,
  installed: InstalledApp[]
): PolicyBundle {
  const exempt = new Set(policy.exemptPackages ?? []);
  for (const app of installed) exempt.add(app.packageName);
  return { ...policy, blockNewApps: true, exemptPackages: [...exempt] };
}

export function disableBlockNewApps(policy: PolicyBundle): PolicyBundle {
  return { ...policy, blockNewApps: false };
}

/**
 * Applies "block before install" presets and the optional block-new-apps switch
 * to the locally observed launcher apps. Returns the original object when no
 * change is needed so callers can skip an unnecessary encrypted write.
 */
export function autoApplyBlocks(
  policy: PolicyBundle,
  installed: InstalledApp[]
): PolicyBundle {
  const presets = new Set(policy.blockPresets ?? []);
  const exempt = new Set(policy.exemptPackages ?? []);
  if (presets.size === 0 && policy.blockNewApps !== true) return policy;

  let apps = policy.apps;
  let changed = false;

  for (const app of installed) {
    // A manual exemption always wins in the manager (the engines still block
    // presets at runtime; the UI unblock path clears the preset itself).
    if (CORE_ALWAYS_ALLOWED.includes(app.packageName) || exempt.has(app.packageName)) continue;
    const isPreset = presets.has(app.packageName);
    // blockNewApps only auto-creates rules for genuinely new apps. It must
    // never flip an existing explicit allow (blocked:false) — the engines
    // honour explicit allows over the bulk switch, and manager flips here
    // permanently destroyed that parent decision on every scan.
    const isNewAppBlock = policy.blockNewApps === true;
    if (!isPreset && !isNewAppBlock) continue;

    const next = [...apps];
    const idx = next.findIndex((a) => a.packageName === app.packageName);
    if (idx < 0) {
      next.push(makeRule(app, true));
      apps = next;
      changed = true;
    } else if (!next[idx].blocked && isPreset) {
      next[idx] = { ...next[idx], blocked: true, auto: true };
      apps = next;
      changed = true;
    }
  }
  return changed ? { ...policy, apps } : policy;
}
