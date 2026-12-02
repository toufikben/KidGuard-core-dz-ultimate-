/**
 * "Block every app installed from now on" must never reach backwards and block
 * the apps that were already on the phone when the switch was flipped.
 */
import { autoApplyBlocks, guessCategory, enableBlockNewApps, disableBlockNewApps } from '../src/services/AppPolicyAutoBlock';
import { defaultPolicy, CORE_ALWAYS_ALLOWED } from '../src/services/DecisionEngine';
import { PolicyBundle } from '../src/types/protection';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const installed = [
  { packageName: 'com.example.game', label: 'Game' },
  { packageName: 'com.example.chat', label: 'Chat' },
];

const base: PolicyBundle = defaultPolicy();

// --- disabled: nothing changes, and the same object is returned ---
{
  const out = autoApplyBlocks(base, installed);
  assert(out === base, 'with the switch off the policy must be returned untouched');
  assert(out.apps.length === 0, 'with the switch off no rules may be created');
}

// --- enabled with a snapshot of existing apps: existing apps stay allowed ---
{
  const snapshot: PolicyBundle = {
    ...base,
    blockNewApps: true,
    exemptPackages: installed.map((a) => a.packageName),
  };
  assert(
    autoApplyBlocks(snapshot, installed) === snapshot,
    'apps present when the switch was enabled must not be blocked'
  );
}

// --- enabled: a package installed after activation is blocked ---
{
  const snapshot: PolicyBundle = {
    ...base,
    blockNewApps: true,
    exemptPackages: installed.map((a) => a.packageName),
  };
  const later = [...installed, { packageName: 'com.new.install', label: 'New' }];
  const out = autoApplyBlocks(snapshot, later);
  const rule = out.apps.find((a) => a.packageName === 'com.new.install');
  assert(rule, 'a newly installed app must gain a rule');
  assert(rule.blocked, 'a newly installed app must be blocked');
  assert(rule.auto === true, 'the rule must be marked as auto-added');
  assert(
    !out.apps.some((a) => a.packageName === 'com.example.game'),
    'an app present at activation must still have no blocking rule'
  );
}

// --- enabling the switch snapshots the current apps, so none of them is blocked ---
{
  const enabled = enableBlockNewApps(base, installed);
  assert(enabled.blockNewApps === true, 'enabling must turn the switch on');
  for (const app of installed) {
    assert(
      enabled.exemptPackages?.includes(app.packageName),
      `enabling must exempt the already-installed ${app.packageName}`
    );
  }
  assert(
    autoApplyBlocks(enabled, installed) === enabled,
    'turning the switch on must not immediately block any existing app'
  );

  // A later install is still blocked.
  const later = [...installed, { packageName: 'com.new.install', label: 'New' }];
  const out = autoApplyBlocks(enabled, later);
  assert(
    out.apps.some((a) => a.packageName === 'com.new.install' && a.blocked),
    'an app installed after activation must still be blocked'
  );
}

// --- disabling the switch stops auto-blocking without touching existing rules ---
{
  const enabled = enableBlockNewApps(base, installed);
  const off = disableBlockNewApps(enabled);
  assert(off.blockNewApps === false, 'disabling must turn the switch off');
  assert(
    JSON.stringify(off.exemptPackages) === JSON.stringify(enabled.exemptPackages),
    'disabling must not silently discard the exemption snapshot'
  );
}

// --- core apps are never blocked by the automatic pass ---
{
  const core = CORE_ALWAYS_ALLOWED[0];
  assert(core, 'CORE_ALWAYS_ALLOWED must not be empty');
  const out = autoApplyBlocks({ ...base, blockNewApps: true }, [{ packageName: core, label: 'Dialer' }]);
  assert(
    !out.apps.some((a) => a.packageName === core),
    'a core app must never be auto-blocked'
  );
}

// --- a preset blocks its package even before it is installed ---
{
  const out = autoApplyBlocks(
    { ...base, blockPresets: ['com.future.app'] },
    [{ packageName: 'com.future.app', label: 'Future' }]
  );
  assert(
    out.apps.some((a) => a.packageName === 'com.future.app' && a.blocked),
    'a preset must block the package once it appears'
  );
}

// --- an exempt app is skipped ---
{
  const out = autoApplyBlocks(
    { ...base, blockPresets: ['com.example.game'], exemptPackages: ['com.example.game'] },
    installed
  );
  assert(
    !out.apps.some((a) => a.packageName === 'com.example.game'),
    'a manually exempted app must not be auto-blocked'
  );
}

// --- category guessing is local and never throws on odd input ---
{
  assert(guessCategory('com.mojang.minecraftpe', 'Minecraft') === 'GAME', 'game packages must map to GAME');
  assert(guessCategory('com.whatsapp', 'WhatsApp') === 'COMMUNICATION', 'chat apps must map to COMMUNICATION');
  assert(guessCategory('', '') === 'OTHER', 'empty input must fall back to OTHER');
}

console.log('AppPolicyAutoBlock tests passed');
