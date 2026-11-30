import assert from 'node:assert/strict';
import {
  EntitlementService,
  BillingSnapshot,
} from '../src/services/EntitlementService';

const svc = EntitlementService.getInstance();
const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

function base() {
  return {
    status: 'TRIAL' as const,
    plan: null as null,
    trialStartedAt: T0,
    trialEndsAt: T0 + 21 * DAY,
    expiresAt: null,
    graceUntil: null,
    lastSeenWallClock: T0,
  };
}

async function run() {
  svc.resetForTests();
  const t = base();
  assert.equal(svc.isPro(t, T0), true, 'trial day 0 is Pro');
  assert.equal(svc.isPro(t, T0 + 20 * DAY + 23 * 60 * 60 * 1000), true, 'trial day 20h23 is Pro');
  assert.equal(svc.isPro(t, T0 + 21 * DAY), false, 'exact 21d boundary expires');
  assert.equal(svc.remainingTrialDays(t, T0 + 7 * DAY), 14);

  const active: BillingSnapshot = {
    ownedSkus: ['pro_yearly'],
    expiresAt: T0 + 365 * DAY,
    graceUntil: null,
    status: 'ACTIVE',
  };
  assert.equal(svc.applyBilling(t, active, T0).status, 'ACTIVE');
  assert.equal(svc.isPro(svc.applyBilling(t, active, T0), T0 + 100 * DAY), true);

  const grace: BillingSnapshot = {
    ownedSkus: ['pro_monthly'],
    expiresAt: T0 + 2 * DAY,
    graceUntil: T0 + 9 * DAY,
    status: 'GRACE',
  };
  assert.equal(svc.applyBilling(t, grace, T0).status, 'GRACE');
  assert.equal(svc.isPro(svc.applyBilling(t, grace, T0), T0 + 8 * DAY), true, 'grace is Pro');
  assert.equal(svc.isPro(svc.applyBilling(t, grace, T0), T0 + 10 * DAY), false, 'past grace not Pro');

  const rolled = { ...t, lastSeenWallClock: T0 + 30 * DAY };
  assert.equal(svc.isPro(rolled, T0), false, 'clock rollback never grants Pro');

  const lifetime: BillingSnapshot = {
    ownedSkus: ['pro_lifetime'],
    expiresAt: null,
    graceUntil: null,
    status: 'ACTIVE',
  };
  assert.equal(svc.isPro(svc.applyBilling(t, lifetime, T0), T0 + 10 * 365 * DAY), true, 'lifetime never expires');
  assert.equal(svc.isPro({ ...base(), status: 'GRACE', graceUntil: null }, T0 + DAY), false, 'GRACE without deadline must not grant Pro forever');
  assert.equal(svc.remainingTrialDays({ ...base(), lastSeenWallClock: T0 + 10 * DAY }, T0), 11, 'clock rollback must not restore displayed trial days');

  console.log('entitlement tests passed');
}
run().catch((e) => { console.error(e); process.exit(1); });
