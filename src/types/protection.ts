/** Policy model for screen-time, app gating, schedules and web filtering.
 *  Mirrors R3/R4 of the KidGuard research series. All values are local-first. */

export type PolicyMode = 'BLOCKLIST' | 'ALLOWLIST';
export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface TimeWindow {
  startMinuteOfDay: number; // 0..1439
  endMinuteOfDay: number; // 0..1439; may wrap past midnight
  daysOfWeek: DayOfWeek[];
}

export interface AppRule {
  packageName: string;
  label: string;
  icon?: string; // data URI, cached locally
  blocked: boolean;
  dailyLimitMinutes?: number | null;
  windows: TimeWindow[];
  bonusMinutesToday: number;
  /** Local day the bonus was granted (YYYY-M-D). Older grants are ignored. */
  bonusDay?: string;
  category: AppCategory;
  addedAt: number;
  /** True when the parent rule was created automatically from a preset or a newly-installed app. */
  auto?: boolean;
}

export type AppCategory =
  | 'GAME'
  | 'SOCIAL'
  | 'VIDEO'
  | 'EDUCATION'
  | 'COMMUNICATION'
  | 'SYSTEM'
  | 'OTHER';

export type ScheduleBehavior =
  | 'BLOCK_ALL'
  | 'BLOCK_ALL_EXCEPT'
  | 'BLOCK_INTERNET_ONLY'
  | 'NO_LIMIT_COUNTING';

export interface Schedule {
  id: string;
  name: string;
  windows: TimeWindow[];
  behavior: ScheduleBehavior;
  enabled: boolean;
  exceptPackages: string[];
}

export interface GlobalRule {
  defaultDailyLimitMinutes?: number | null;
  graceSecondsAfterLimit: number;
  allowEmergencyCallsAlways: boolean;
  alwaysAllowedPackages: string[];
}

export interface WebFilterConfig {
  enabled: boolean;
  categories: Record<FilterCategory, boolean>;
  customBlockedDomains: string[];
  customAllowedDomains: string[];
  safeSearch: boolean;
  blockDoh: boolean;
  blockQuic: boolean;
  mode: 'OFF' | 'PORNO' | 'STRICT';
}

export type FilterCategory =
  | 'PORNOGRAPHY'
  | 'ADS_TRACKING'
  | 'GAMBLING'
  | 'VIOLENCE'
  | 'FILE_SHARING'
  | 'DATING'
  | 'ONLINE_GAMES';

export interface PolicyBundle {
  version: number;
  issuedAt: number;
  expiresAt: number;
  mode: PolicyMode;
  apps: AppRule[];
  /** Packages blocked in advance — auto-applied when the app later appears on the device. */
  blockPresets?: string[];
  /** When true, every newly detected installed app is added as blocked. */
  blockNewApps?: boolean;
  /** Apps the parent manually unblocked — never auto-blocked again. */
  exemptPackages?: string[];
  schedules: Schedule[];
  global: GlobalRule;
  webFilter: WebFilterConfig;
  signature?: string;
}

export type BlockReason =
  | 'NOT_ALLOWED'
  | 'BLOCKED_BY_PARENT'
  | 'OUTSIDE_WINDOW'
  | 'LIMIT_REACHED'
  | 'SCHEDULE_ACTIVE'
  | 'POLICY_EXPIRED';

export type Decision =
  | { kind: 'ALLOW' }
  | { kind: 'BLOCK'; reason: BlockReason; detail?: string };

export interface UsageRecord {
  packageName: string;
  dayEpoch: number;
  foregroundMs: number;
  updatedAt: number;
}

export interface BlockEvent {
  id: string;
  packageName: string;
  reason: BlockReason;
  at: number;
  synced: boolean;
}
