/**
 * Signed policy bundle storage (R6 §4). The web layer reads/writes a local
 * copy; the native layer verifies Ed25519 before applying it to the gate.
 */
import { PolicyBundle } from '../types/protection';
import { defaultPolicy } from './DecisionEngine';
import { secureGet, secureSet } from './SecureStore';

const POLICY_KEY = 'kidguard.policy.v1';
const BONUS_DAY_KEY = 'kidguard.bonus.day.v1';

/** Local day key (YYYY-MM-DD) used to expire daily bonus minutes. */
function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export class PolicyStore {
  private static instance: PolicyStore;
  static getInstance(): PolicyStore {
    if (!PolicyStore.instance) PolicyStore.instance = new PolicyStore();
    return PolicyStore.instance;
  }

  async load(): Promise<PolicyBundle> {
    const raw = await secureGet(POLICY_KEY);
    if (!raw) return defaultPolicy();
    try {
      const parsed = JSON.parse(raw) as PolicyBundle;
      if (!parsed.version || !Array.isArray(parsed.apps)) return defaultPolicy();
      return await this.expireDailyBonus(parsed);
    } catch {
      return defaultPolicy();
    }
  }

  /**
   * Bonus minutes are a per-day grant. Without this reset they would accumulate
   * forever and a single approval would permanently raise a child's limit.
   */
  private async expireDailyBonus(policy: PolicyBundle): Promise<PolicyBundle> {
    const today = dayKey();
    const stored = await secureGet(BONUS_DAY_KEY);
    if (stored === today) return policy;
    const anyBonus = policy.apps.some((a) => (a.bonusMinutesToday ?? 0) > 0);
    await secureSet(BONUS_DAY_KEY, today);
    if (!anyBonus) return policy;
    const next: PolicyBundle = {
      ...policy,
      apps: policy.apps.map((a) => ({ ...a, bonusMinutesToday: 0, bonusDay: undefined })),
    };
    await secureSet(POLICY_KEY, JSON.stringify(next));
    return next;
  }

  async save(policy: PolicyBundle): Promise<void> {
    const next: PolicyBundle = {
      ...policy,
      version: policy.version + 1,
      issuedAt: Date.now(),
    };
    await secureSet(POLICY_KEY, JSON.stringify(next));
  }

  /** Replace without bumping version — used when receiving a signed remote policy. */
  async applyRemote(policy: PolicyBundle): Promise<void> {
    await secureSet(POLICY_KEY, JSON.stringify(policy));
  }

  async isExpired(): Promise<boolean> {
    const p = await this.load();
    return p.expiresAt < Date.now();
  }

  async renew(days = 30): Promise<PolicyBundle> {
    const p = await this.load();
    const next = { ...p, expiresAt: Date.now() + days * 24 * 60 * 60 * 1000 };
    await secureSet(POLICY_KEY, JSON.stringify(next));
    return next;
  }
}
