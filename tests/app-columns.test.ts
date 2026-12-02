/**
 * The app manager must never promise access the decision engine will not grant.
 * These tests pin the split between the "allowed" and "blocked" columns to the
 * same rules DecisionEngine applies at launch time.
 */
import { splitAppColumns } from '../src/components/AppBlockManager';
import { defaultPolicy, DecisionEngine, CORE_ALWAYS_ALLOWED } from '../src/services/DecisionEngine';
import { AppRule, PolicyBundle } from '../src/types/protection';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const installed = [
  { packageName: 'com.example.game', label: 'Game' },
  { packageName: 'com.example.chat', label: 'Chat' },
  { packageName: 'com.example.bank', label: 'Bank' },
];

const core = CORE_ALWAYS_ALLOWED[0];
assert(core, 'CORE_ALWAYS_ALLOWED must not be empty');

function rule(packageName: string, blocked: boolean): AppRule {
  return {
    packageName,
    label: packageName,
    blocked,
    dailyLimitMinutes: null,
    windows: [],
    bonusMinutesToday: 0,
    category: 'OTHER',
    addedAt: 0,
  };
}

function policy(overrides: Partial<PolicyBundle>): PolicyBundle {
  return { ...defaultPolicy(), ...overrides };
}

// --- BLOCKLIST: everything installed is allowed unless explicitly blocked ---
{
  const p = policy({ apps: [rule('com.example.game', true)] });
  const cols = splitAppColumns(p, installed, 'en');
  assert(
    cols.allowed.some((a) => a.packageName === 'com.example.chat'),
    'BLOCKLIST: a rule-less installed app must sit in the allowed column'
  );
  assert(
    cols.blocked.some((a) => a.packageName === 'com.example.game'),
    'BLOCKLIST: an explicitly blocked app must sit in the blocked column'
  );
  assert(
    !cols.allowed.some((a) => a.packageName === 'com.example.game'),
    'BLOCKLIST: a blocked app must not also appear as allowed'
  );
}

// --- ALLOWLIST: a rule-less app is blocked by the engine, so it must show blocked ---
{
  const p = policy({ mode: 'ALLOWLIST', apps: [rule('com.example.chat', false)] });
  const cols = splitAppColumns(p, installed, 'en');
  assert(
    cols.allowed.some((a) => a.packageName === 'com.example.chat'),
    'ALLOWLIST: an explicit allow rule must appear as allowed'
  );
  assert(
    cols.blocked.some((a) => a.packageName === 'com.example.game'),
    'ALLOWLIST: a rule-less app must appear as blocked (engine blocks it)'
  );
  assert(
    cols.blocked.some((a) => a.packageName === 'com.example.bank'),
    'ALLOWLIST: every rule-less app must appear as blocked'
  );
  assert(
    !cols.allowed.some((a) => a.packageName === 'com.example.game'),
    'ALLOWLIST: a rule-less app must never appear as allowed'
  );
}

// --- Core apps are never offered for blocking in either mode ---
{
  for (const mode of ['BLOCKLIST', 'ALLOWLIST'] as const) {
    const cols = splitAppColumns(policy({ mode }), [{ packageName: core, label: 'Dialer' }], 'en');
    assert(
      !cols.blocked.some((a) => a.packageName === core),
      `${mode}: a CORE_ALWAYS_ALLOWED app must never appear in the blocked column`
    );
  }
}

// --- A preset for a not-yet-installed package still lists as blocked ---
{
  const cols = splitAppColumns(
    policy({ blockPresets: ['com.future.app'] }),
    installed,
    'en'
  );
  assert(
    cols.blocked.some((a) => a.packageName === 'com.future.app'),
    'a before-install preset must be listed even though it is not installed'
  );
}

// --- The two columns describe the engine's real verdict for every app ---
{
  const p = policy({
    mode: 'ALLOWLIST',
    apps: [rule('com.example.chat', false), rule('com.example.bank', false)],
  });
  const engine = new DecisionEngine(p);
  const cols = splitAppColumns(p, installed, 'en');
  for (const app of installed) {
    const verdict = engine.evaluate(app.packageName);
    const shownAllowed = cols.allowed.some((a) => a.packageName === app.packageName);
    assert(
      (verdict.kind === 'ALLOW') === shownAllowed,
      `column/engine mismatch for ${app.packageName}: engine=${verdict.kind} column=${
        shownAllowed ? 'allowed' : 'blocked'
      }`
    );
  }
}

// --- A preset for an INSTALLED app must still show blocked, and the engine agrees ---
{
  const p = policy({ blockPresets: ['com.example.game'] });
  const cols = splitAppColumns(p, installed, 'en');
  assert(
    cols.blocked.some((a) => a.packageName === 'com.example.game'),
    'an installed app that carries a preset must sit in the blocked column'
  );
  assert(
    !cols.allowed.some((a) => a.packageName === 'com.example.game'),
    'an installed app that carries a preset must not also appear as allowed'
  );
  assert(
    new DecisionEngine(p).evaluate('com.example.game').kind === 'BLOCK',
    'the engine must block a preset app that is already installed'
  );
}

// --- block-new-installs parity: snapshot apps allowed, later installs blocked ---
{
  const p = policy({
    blockNewApps: true,
    exemptPackages: ['com.example.game', 'com.example.chat'],
  });
  const later = [...installed, { packageName: 'com.later.app', label: 'Later' }];
  const engine = new DecisionEngine(p);
  const cols = splitAppColumns(p, later, 'en');
  for (const app of later) {
    const verdict = engine.evaluate(app.packageName);
    const shownAllowed = cols.allowed.some((a) => a.packageName === app.packageName);
    assert(
      (verdict.kind === 'ALLOW') === shownAllowed,
      `block-new-installs mismatch for ${app.packageName}`
    );
  }
  assert(
    !cols.allowed.some((a) => a.packageName === 'com.later.app'),
    'an app outside the snapshot must be listed as blocked'
  );
  assert(
    cols.allowed.some((a) => a.packageName === 'com.example.game'),
    'an app inside the snapshot must stay allowed'
  );
}

// --- an explicit allow rule beats the block-new-installs switch ---
{
  const p = policy({
    blockNewApps: true,
    exemptPackages: ['com.example.chat'],
    apps: [rule('com.example.game', false)],
  });
  assert(
    new DecisionEngine(p).evaluate('com.example.game').kind === 'ALLOW',
    'a parent allow rule must win over block-new-installs'
  );
  const cols = splitAppColumns(p, installed, 'en');
  assert(
    cols.allowed.some((a) => a.packageName === 'com.example.game'),
    'the column must agree with the engine for an explicit allow'
  );
}

// --- Columns are sorted by localised label, not by package name ---
{
  const cols = splitAppColumns(policy({}), installed, 'en');
  const labels = cols.allowed.map((a) => a.label);
  const sorted = [...labels].sort((a, b) => a.localeCompare(b, 'en'));
  assert(
    JSON.stringify(labels) === JSON.stringify(sorted),
    'allowed column must be sorted by label'
  );
}

console.log('AppBlockManager column tests passed');
