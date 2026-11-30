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

  public static getInstance(): EntitlementService {
    if (!EntitlementService.instance) EntitlementService.instance = new EntitlementService();
    return EntitlementService.instance;
  }

  public resetForTests(): void {
    this.memory = null;
  }

  public async load(): Promise<EntitlementState> {
    if (this.memory) return this.memory;
    try {
      const raw = await secureGet(KEY);
      if (raw) {
        this.memory = JSON.parse(raw) as EntitlementState;
        return this.memory;
      }
    } catch {
      /* fall through to initialize */
    }
    return this.initializeTrial();
  }

  public async initializeTrial(now = Date.now()): Promise<EntitlementState> {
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
    let plan: Plan = null;
    if (snap.ownedSkus.includes('pro_lifetime')) plan = 'lifetime';
    else if (snap.ownedSkus.includes('pro_yearly')) plan = 'yearly';
    else if (snap.ownedSkus.includes('pro_monthly')) plan = 'monthly';

    const status: EntitlementStatus = snap.status === 'NONE' && plan
      ? state.status === 'TRIAL' ? 'TRIAL' : 'EXPIRED'
      : snap.status;

    const next: EntitlementState = {
      ...state,
      status,
      plan,
      expiresAt: snap.expiresAt,
      graceUntil: snap.graceUntil,
      lastSeenWallClock: Math.max(now, state.lastSeenWallClock),
    };
    this.memory = next;
    void secureSet(KEY, JSON.stringify(next)).catch(() => undefined);
    return next;
  }
}
