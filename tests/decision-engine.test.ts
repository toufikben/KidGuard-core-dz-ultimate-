import assert from 'node:assert/strict';
import {
  DecisionEngine,
  defaultPolicy,
  windowContains,
  scheduleMatches,
  usageFromRecords,
  isInternetBlockingSchedule,
} from '../src/services/DecisionEngine';
import { PolicyBundle, Schedule, TimeWindow, UsageRecord } from '../src/types/protection';

const MON = new Date(2026, 10, 23, 10, 0, 0); // Monday 10:00 local
const NIGHT = new Date(2026, 10, 23, 22, 30, 0);
const MORNING = new Date(2026, 10, 24, 3, 0, 0);

function policy(overrides: Partial<PolicyBundle> = {}): PolicyBundle {
  return { ...defaultPolicy(), issuedAt: MON.getTime(), expiresAt: MON.getTime() + 86_400_000, ...overrides };
}

function eng(p: PolicyBundle, now: Date, usageMs = 0) {
  return new DecisionEngine(p, {
    now: () => now,
    usageForPackage: () => usageMs,
  });
}

console.log('DecisionEngine tests');

// 1) Core always-allowed packages win over everything.
{
  const p = policy({
    mode: 'ALLOWLIST',
    expiresAt: MON.getTime() - 1,
  });
  assert.deepEqual(eng(p, MON).evaluate('com.android.dialer'), { kind: 'ALLOW' });
  assert.equal(eng(p, MON).evaluate('com.game.x').kind, 'BLOCK');
}

// 2) Dialer remains available even when not in the policy list.
{
  const p = policy({ mode: 'ALLOWLIST', apps: [] });
  assert.deepEqual(eng(p, MON).evaluate('com.google.android.dialer'), { kind: 'ALLOW' });
}

// 3) ALLOWLIST blocks unknown apps.
{
  const p = policy({ mode: 'ALLOWLIST' });
  const d = eng(p, MON).evaluate('com.unknown.app');
  assert.equal(d.kind, 'BLOCK');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'NOT_ALLOWED');
}

// 4) BLOCKLIST blocks only explicitly blocked apps.
{
  const p = policy({
    mode: 'BLOCKLIST',
    apps: [{
      packageName: 'com.game.x', label: 'Game', blocked: true, windows: [],
      bonusMinutesToday: 0, category: 'GAME', addedAt: 0,
    }],
  });
  assert.equal(eng(p, MON).evaluate('com.game.x').kind, 'BLOCK');
  assert.equal(eng(p, MON).evaluate('com.other.app').kind, 'ALLOW');
}

// 5) Daily limit + bonus.
{
  const rule = {
    packageName: 'com.game.x', label: 'Game', blocked: false, windows: [],
    dailyLimitMinutes: 30, bonusMinutesToday: 15, category: 'GAME' as const, addedAt: 0,
  };
  const p = policy({ apps: [rule] });
  assert.equal(eng(p, MON, 44 * 60_000).evaluate('com.game.x').kind, 'ALLOW');
  assert.equal(eng(p, MON, 46 * 60_000).evaluate('com.game.x').kind, 'BLOCK');
}

// 6) Time windows.
{
  const w: TimeWindow = {
    startMinuteOfDay: 16 * 60, endMinuteOfDay: 19 * 60, daysOfWeek: [1, 2, 3, 4, 5],
  };
  const p = policy({
    apps: [{
      packageName: 'com.game.x', label: 'Game', blocked: false, windows: [w],
      bonusMinutesToday: 0, category: 'GAME', addedAt: 0,
    }],
  });
  const blocked = eng(p, new Date(2026, 10, 23, 20, 0)).evaluate('com.game.x');
  assert.equal(blocked.kind, 'BLOCK');
  if (blocked.kind === 'BLOCK') assert.equal(blocked.reason, 'OUTSIDE_WINDOW');
}

// 7) Windows wrapping midnight (22:00 -> 06:00).
{
  const w: TimeWindow = { startMinuteOfDay: 22 * 60, endMinuteOfDay: 6 * 60, daysOfWeek: [1, 2, 3, 4, 5, 6, 7] };
  assert.equal(windowContains(w, NIGHT), true);       // 22:30 Monday
  assert.equal(windowContains(w, MORNING), true);     // 03:00 Tuesday (previous day active)
  assert.equal(windowContains(w, MON), false);        // 10:00 Monday
}

// 8) Bedtime schedule overrides per-app rules.
{
  const s: Schedule = {
    id: 's1', name: 'Bedtime', enabled: true, behavior: 'BLOCK_ALL',
    windows: [{ startMinuteOfDay: 21 * 60 + 30, endMinuteOfDay: 6 * 60 + 30, daysOfWeek: [1, 2, 3, 4, 5, 6, 7] }],
    exceptPackages: [],
  };
  const p = policy({ schedules: [s] });
  assert.equal(scheduleMatches(s, NIGHT), true);
  const d = eng(p, NIGHT).evaluate('com.game.x');
  assert.equal(d.kind, 'BLOCK');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'SCHEDULE_ACTIVE');
}

// 9) BLOCK_INTERNET_ONLY does not gate app launches.
{
  const s: Schedule = {
    id: 's2', name: 'School', enabled: true, behavior: 'BLOCK_INTERNET_ONLY',
    windows: [{ startMinuteOfDay: 8 * 60, endMinuteOfDay: 15 * 60, daysOfWeek: [1, 2, 3, 4, 5] }],
    exceptPackages: [],
  };
  const p = policy({ schedules: [s] });
  assert.equal(eng(p, MON).evaluate('com.game.x').kind, 'ALLOW');
}

// 10) POLICY_EXPIRED.
{
  const p = policy({ expiresAt: MON.getTime() - 1000 });
  const d = eng(p, MON).evaluate('com.game.x');
  assert.equal(d.kind, 'BLOCK');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'POLICY_EXPIRED');
}

// 11) Usage aggregation helper.
{
  const day = new Date(2026, 10, 23).getTime();
  const records: UsageRecord[] = [
    { packageName: 'a', dayEpoch: day, foregroundMs: 1000, updatedAt: 0 },
    { packageName: 'a', dayEpoch: day, foregroundMs: 2000, updatedAt: 0 },
    { packageName: 'a', dayEpoch: day + 1, foregroundMs: 9999, updatedAt: 0 },
  ];
  assert.equal(usageFromRecords(records)('a', day), 3000);
}

// 12) No usage provider -> timed rules throw, untimed rules work.
{
  const p = policy({
    apps: [{
      packageName: 'com.game.x', label: 'Game', blocked: false, windows: [],
      dailyLimitMinutes: 30, bonusMinutesToday: 0, category: 'GAME', addedAt: 0,
    }],
  });
  const bare = new DecisionEngine(p, { now: () => MON });
  assert.throws(() => bare.evaluate('com.game.x'));
  assert.equal(bare.evaluate('com.other.app').kind, 'ALLOW');
}

// 13) BLOCK_INTERNET_ONLY exposes the VPN requirement (native side mirrors this).
{
  const s: Schedule = {
    id: 's3', name: 'Internet off', enabled: true, behavior: 'BLOCK_INTERNET_ONLY',
    windows: [{ startMinuteOfDay: 8 * 60, endMinuteOfDay: 15 * 60, daysOfWeek: [1, 2, 3, 4, 5] }],
    exceptPackages: [],
  };
  const p = policy({ schedules: [s] });
  assert.equal(isInternetBlockingSchedule(p, MON), true);
  assert.equal(isInternetBlockingSchedule(p, NIGHT), false);
  assert.equal(isInternetBlockingSchedule({ ...p, schedules: [{ ...s, enabled: false }] }, MON), false);
}

// 14) Daily limit with bonus, via UsageStats-like records.
{
  const day = new Date(2026, 10, 23).getTime();
  const p = policy({
    apps: [{
      packageName: 'com.game.x', label: 'Game', blocked: false, windows: [],
      dailyLimitMinutes: 30, bonusMinutesToday: 15, category: 'GAME', addedAt: 0,
    }],
  });
  const records = (minutes: number): UsageRecord[] =>
    [{ packageName: 'com.game.x', dayEpoch: day, foregroundMs: minutes * 60_000, updatedAt: 0 }];
  const e44 = new DecisionEngine(p, { now: () => MON, usageForPackage: usageFromRecords(records(44)) });
  assert.equal(e44.evaluate('com.game.x').kind, 'ALLOW');
  const e45 = new DecisionEngine(p, { now: () => MON, usageForPackage: usageFromRecords(records(45)) });
  const d = e45.evaluate('com.game.x');
  assert.equal(d.kind, 'BLOCK');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'LIMIT_REACHED');
}

// 15) Bonus minutes expire at midnight — a yesterday grant must not carry over.
{
  const day = new Date(2026, 10, 23).getTime();
  const base = {
    packageName: 'com.game.x', label: 'Game', blocked: false, windows: [] as TimeWindow[],
    dailyLimitMinutes: 30, category: 'GAME' as const, addedAt: 0,
  };
  const records: UsageRecord[] = [
    { packageName: 'com.game.x', dayEpoch: day, foregroundMs: 40 * 60_000, updatedAt: 0 },
  ];
  const withTodayBonus = policy({ apps: [{ ...base, bonusMinutesToday: 15, bonusDay: '2026-11-23' }] });
  assert.equal(
    new DecisionEngine(withTodayBonus, { now: () => MON, usageForPackage: usageFromRecords(records) })
      .evaluate('com.game.x').kind,
    'ALLOW'
  );
  const withYesterdayBonus = policy({ apps: [{ ...base, bonusMinutesToday: 15, bonusDay: '2026-11-22' }] });
  const d = new DecisionEngine(withYesterdayBonus, { now: () => MON, usageForPackage: usageFromRecords(records) })
    .evaluate('com.game.x');
  assert.equal(d.kind, 'BLOCK');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'LIMIT_REACHED');
}

// 16) Padded day keys (YYYY-MM-DD) must work for single-digit months/days too.
{
  const jan = new Date(2027, 0, 3);
  const base = {
    packageName: 'com.game.x', label: 'Game', blocked: false, windows: [] as TimeWindow[],
    dailyLimitMinutes: 30, category: 'GAME' as const, addedAt: 0,
  };
  const records: UsageRecord[] = [
    { packageName: 'com.game.x', dayEpoch: jan.getTime(), foregroundMs: 40 * 60_000, updatedAt: 0 },
  ];
  const engine = (bonusDay: string) =>
    new DecisionEngine(policy({ apps: [{ ...base, bonusMinutesToday: 15, bonusDay }], expiresAt: jan.getTime() + 86_400_000, issuedAt: jan.getTime() }), {
      now: () => jan, usageForPackage: usageFromRecords(records),
    });
  assert.equal(engine('2027-01-03').evaluate('com.game.x').kind, 'ALLOW');
  assert.equal(engine('2027-1-3').evaluate('com.game.x').kind, 'BLOCK');
}

// Wrapping windows must stay active on the end day before the end minute.
{
  const fridayOnly: TimeWindow = {
    startMinuteOfDay: 22 * 60, endMinuteOfDay: 6 * 60, daysOfWeek: [5],
  };
  assert.equal(windowContains(fridayOnly, new Date(2026, 10, 27, 23, 0)), true, 'Friday 23:00 inside');
  assert.equal(windowContains(fridayOnly, new Date(2026, 10, 28, 3, 0)), true, 'Saturday 03:00 still inside wrapped Friday window');
  assert.equal(windowContains(fridayOnly, new Date(2026, 10, 28, 7, 0)), false, 'Saturday 07:00 outside');
}

// Emergency-call exception must match exact package IDs, not substrings.
{
  const p = policy({
    apps: [{ packageName: 'com.foo.phonegame', label: 'Game', blocked: true, windows: [], bonusMinutesToday: 0, category: 'GAME', addedAt: 0 }],
  });
  assert.equal(eng(p, MON).evaluate('com.foo.phonegame').kind, 'BLOCK', 'substring phone must not bypass blocking');
}

// Presets must block the package even when the manager never wrote a rule.
{
  const p = policy({ blockPresets: ['com.notyet.installed'] });
  const d = eng(p, MON).evaluate('com.notyet.installed');
  assert.equal(d.kind, 'BLOCK', 'a before-install preset must block at launch');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'BLOCKED_BY_PARENT');
  assert.equal(eng(p, MON).evaluate('com.other.app').kind, 'ALLOW', 'a preset must not block unrelated apps');
}

// "Block new installs" blocks anything outside the activation snapshot...
{
  const p = policy({ blockNewApps: true, exemptPackages: ['com.existing.app'] });
  assert.equal(eng(p, MON).evaluate('com.existing.app').kind, 'ALLOW', 'an app present at activation stays allowed');
  const d = eng(p, MON).evaluate('com.installed.later');
  assert.equal(d.kind, 'BLOCK', 'an app installed after activation must be blocked');
  if (d.kind === 'BLOCK') assert.equal(d.reason, 'BLOCKED_BY_PARENT');
}

// ...but an empty snapshot must never lock out the whole phone.
{
  const p = policy({ blockNewApps: true, exemptPackages: [] });
  assert.equal(eng(p, MON).evaluate('com.any.app').kind, 'ALLOW', 'an empty snapshot must fail open');
}

// Core apps stay reachable even with block-new-installs on.
{
  const p = policy({ blockNewApps: true, exemptPackages: ['com.existing.app'] });
  assert.equal(eng(p, MON).evaluate('com.android.dialer').kind, 'ALLOW', 'a core app is never blocked');
}

// A schedule with no windows must never activate - native AppGateService treats
// an empty window array as "always", which used to block the whole phone.
{
  const windowless: Schedule = {
    id: 's1',
    name: 'Bedtime',
    windows: [],
    behavior: 'BLOCK_ALL',
    enabled: true,
    exceptPackages: [],
  };
  assert.equal(scheduleMatches(windowless, MON), false, 'a windowless schedule must not match');
  assert.equal(scheduleMatches({ ...windowless, enabled: false }, MON), false, 'a disabled schedule must not match');

  const p = policy({ schedules: [windowless] });
  assert.equal(eng(p, MON).evaluate('com.game.x').kind, 'ALLOW', 'a windowless schedule must not block apps');
  assert.equal(eng(p, MON).evaluate('com.android.settings').kind, 'ALLOW', 'core apps stay allowed regardless');
}

// A rule's windows narrow every mode, not just ALLOWLIST. A blocked app is
// blocked wherever it is (its own window never re-opens it), and an allowed app
// outside its window reports OUTSIDE_WINDOW - the same reason the native gate
// emits, which is what the block screen explains to the child.
{
  const noonWindow: TimeWindow = {
    startMinuteOfDay: 8 * 60, endMinuteOfDay: 12 * 60, daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
  };
  const blockedRule = policy({
    apps: [{
      packageName: 'com.game.timed', label: 'Timed', blocked: true, windows: [noonWindow],
      bonusMinutesToday: 0, category: 'GAME', addedAt: 0,
    }],
  });
  const after = eng(blockedRule, new Date(2026, 10, 23, 13, 0)).evaluate('com.game.timed');
  assert.equal(after.kind, 'BLOCK', 'a blocked app with an ended window stays blocked');
  if (after.kind === 'BLOCK') {
    assert.equal(after.reason, 'BLOCKED_BY_PARENT', 'the block stays the parent rule, not a window excuse');
  }
  const inside = eng(blockedRule, new Date(2026, 10, 23, 9, 0)).evaluate('com.game.timed');
  assert.equal(inside.kind, 'BLOCK', 'being inside its window never unblocks a blocked app');
  assert.equal(
    eng(blockedRule, new Date(2026, 10, 23, 13, 0)).evaluate('com.other.app').kind,
    'ALLOW',
    'a window on one rule must not touch other apps'
  );

  const allowRule = policy({
    apps: [{
      packageName: 'com.game.allowed', label: 'Allowed', blocked: false, windows: [noonWindow],
      bonusMinutesToday: 0, category: 'GAME', addedAt: 0,
    }],
  });
  const late = eng(allowRule, new Date(2026, 10, 23, 13, 0)).evaluate('com.game.allowed');
  assert.equal(late.kind, 'BLOCK', 'an allow rule must not extend past its window');
  if (late.kind === 'BLOCK') {
    assert.equal(late.reason, 'OUTSIDE_WINDOW', 'an allowed app outside its hours reports the window');
  }
  assert.equal(
    eng(allowRule, new Date(2026, 10, 23, 9, 0)).evaluate('com.game.allowed').kind,
    'ALLOW',
    'an allow rule is exactly ALLOW inside its window'
  );
}

console.log('All 24 DecisionEngine tests passed.');
