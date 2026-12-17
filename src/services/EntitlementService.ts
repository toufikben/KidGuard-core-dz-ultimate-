import { secureGet, secureSet } from './SecureStore';

export type Plan = 'monthly' | 'yearly' | 'lifetime' | null;
export type EntitlementStatus = 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'NONE';

export interface EntitlementState {
  status: EntitlementStatus;
  plan: Plan;
  trialStartedAt: number;
  trialEndsAt: number;
  expiresAt: number | null;
  graceUntil: number | null;
  lastSeenWallClock: number;
}

export interface BillingSnapshot {
  ownedSkus: string[];
  expiresAt: number | null;
  graceUntil: number | null;
  status: 'ACTIVE' | 'GRACE' | 'NONE';
}

const KEY = 'kidguard.entitlement.v1';
const TRIAL_MS = 21 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export class EntitlementService {
  private static instance: EntitlementService;
  private memory: EntitlementState | null = null;
  private loadPromise: Promise<EntitlementState> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  public static getInstance(): EntitlementService {
    if (!EntitlementService.instance) EntitlementService.instance = new EntitlementService();
    return EntitlementService.instance;
  }

  public resetForTests(): void {
    this.memory = null;
    this.loadPromise = null;
  }

  public async load(): Promise<EntitlementState> {
    if (this.memory) return this.memory;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.doLoad();
    try {
      return await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
  }

  private denyState(): EntitlementState {
    // Transient store failure: deny Pro for this call WITHOUT persisting, so
    // the stored ACTIVE/lifetime state survives and the next load can retry.
    return {
      status: 'EXPIRED',
      plan: null,
      trialStartedAt: 0,
      trialEndsAt: 0,
      expiresAt: null,
      graceUntil: null,
      lastSeenWallClock: Date.now(),
    };
  }

  private async doLoad(): Promise<EntitlementState> {
    let raw: string | null;
    try {
      raw = await secureGet(KEY);
    } catch {
      return this.denyState();
    }
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as EntitlementState;
        if (!parsed || typeof parsed !== 'object' || !('status' in parsed)) {
          throw new Error('bad entitlement shape');
        }
        this.memory = parsed;
        // Anchor the anti-rollback high-water mark on every successful load:
        // isPro() alone never persisted it, so resetting the clock to the
        // stored value repeatedly re-lived the same day forever.
        const now = Date.now();
        if (now > (parsed.lastSeenWallClock ?? 0)) {
          parsed.lastSeenWallClock = now;
          this.queuePersist(parsed);
        }
        return parsed;
      } catch {
        return this.denyState();
      }
    }
    return this.initializeTrial();
  }

  private queuePersist(state: EntitlementState): void {
    const snapshot = JSON.stringify(state);
    this.writeChain = this.writeChain
      .then(() => secureSet(KEY, snapshot))
      .catch(() => undefined);
  }

  public async initializeTrial(now = Date.now()): Promise<EntitlementState> {
    if (this.memory) return this.memory;
    const state: EntitlementState = {
      status: 'TRIAL',
      plan: null,
      trialStartedAt: now,
      trialEndsAt: now + TRIAL_MS,
      expiresAt: null,
      graceUntil: null,
      lastSeenWallClock: now,
    };
    this.memory = state;
    await secureSet(KEY, JSON.stringify(state)).catch(() => undefined);
    return state;
  }

  public isPro(state: EntitlementState, now = Date.now()): boolean {
    const clock = Math.max(now, state.lastSeenWallClock);
    if (now < state.lastSeenWallClock - DAY) {
      // Wall clock rolled back more than a day: keep the last known status,
      // never extend or newly grant Pro based on the rolled-back clock.
      if (state.status === 'TRIAL') return clock < state.trialEndsAt;
    }
    if (state.plan === 'lifetime' && state.status === 'ACTIVE') return true;
    if (state.status === 'ACTIVE' || state.status === 'GRACE') {
      if (state.status === 'GRACE' && (state.graceUntil === null || clock > state.graceUntil)) return false;
      if (state.status === 'ACTIVE' && state.expiresAt !== null && clock > state.expiresAt) return false;
      return true;
    }
    if (state.status === 'TRIAL' && clock < state.trialEndsAt) return true;
    return false;
  }

  public remainingTrialDays(state: EntitlementState, now = Date.now()): number {
    // A rolled-back clock must not display trial days that isPro() denies.
    const ms = state.trialEndsAt - Math.max(now, state.lastSeenWallClock);
    return ms <= 0 ? 0 : Math.ceil(ms / DAY);
  }

  public applyBilling(state: EntitlementState, snap: BillingSnapshot, now = Date.now()): EntitlementState {
    // Only a well-formed snapshot speaks for the family's purchases. The
    // native bridge emits `{cancelled:true, code}` on purchaseUpdated when the
    // Play sheet is dismissed or errors; casting that to a snapshot used to
    // yield ownedSkus=[] and demote a paying subscriber to NONE. Anything
    // without an ownedSkus array is "no information", never "owns nothing".
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.ownedSkus)) {
      return state;
    }
    if (typeof snap.status !== 'string') return state;
    let plan: Plan = null;
    const owned = snap.ownedSkus;
    if (owned.includes('pro_lifetime')) plan = 'lifetime';
    else if (owned.includes('pro_yearly')) plan = 'yearly';
    else if (owned.includes('pro_monthly')) plan = 'monthly';

    // Consistency rules (fail closed on contradictions):
    // - lifetime ownership always means ACTIVE (native snapshot agrees).
    // - owned subscription + NONE snapshot keeps TRIAL only while trialing.
    // - no owned SKU never grants Pro on snapshot status alone.
    let status: EntitlementStatus;
    if (plan === 'lifetime') {
      status = 'ACTIVE';
    } else if (plan) {
      status = snap.status === 'NONE'
        ? (state.status === 'TRIAL' ? 'TRIAL' : 'EXPIRED')
        : snap.status;
    } else {
      status = state.status === 'TRIAL' ? 'TRIAL' : 'NONE';
    }
    // A paid entitlement is only demoted when Play returned an authoritative
    // "owns nothing" answer. An unrecognised/empty snapshot must not revoke a
    // subscription the family still holds.
    if ((state.status === 'ACTIVE' || state.status === 'GRACE') && plan === null
        && owned.length > 0) {
      return state;
    }

    const samePlan = plan !== null && plan === state.plan;
    const next: EntitlementState = {
      ...state,
      status,
      plan,
      // Retain prior dates when the snapshot carries nulls for the same plan:
      // a partial snapshot must not turn an ACTIVE subscription into a
      // null-expiry perpetual (or instantly-denied grace) state.
      expiresAt: plan === 'lifetime' ? null : (snap.expiresAt ?? (samePlan ? state.expiresAt : null)),
      graceUntil: snap.graceUntil ?? (samePlan ? state.graceUntil : null),
      lastSeenWallClock: Math.max(now, state.lastSeenWallClock),
    };
    this.memory = next;
    this.queuePersist(next);
    return next;
  }
}
