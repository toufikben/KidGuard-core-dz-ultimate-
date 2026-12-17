/**
 * Local policy bundle storage. There is no remote policy channel and no
 * signature verification: edits are protected by the on-device PIN gate.
 */
import { PolicyBundle } from '../types/protection';
import { defaultPolicy, normalizePolicy } from './DecisionEngine';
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
  /** Set when a read failed or the stored value was corrupt: save() then
   *  refuses to overwrite the real policy with defaults/partial state. */
  private readFailed = false;
  private saveChain: Promise<void> = Promise.resolve();
  static getInstance(): PolicyStore {
    if (!PolicyStore.instance) PolicyStore.instance = new PolicyStore();
    return PolicyStore.instance;
  }

  async load(): Promise<PolicyBundle> {
    this.readFailed = false;
    let raw: string | null;
    try {
      raw = await secureGet(POLICY_KEY);
    } catch {
      // Transient store failure != missing policy. Return defaults in memory
      // only; save() will refuse to overwrite the stored policy.
      this.readFailed = true;
      return defaultPolicy();
    }
    if (!raw) return defaultPolicy();
    try {
      const parsed = JSON.parse(raw) as PolicyBundle;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.apps)) {
        throw new Error('bad policy shape');
      }
      return await this.expireDailyBonus(normalizePolicy(parsed));
    } catch {
      // Quarantine the corrupt raw value once for forensics; never overwrite
      // the stored policy from a read path.
      void secureSet(`${POLICY_KEY}.corrupt`, raw).catch(() => undefined);
      console.warn('[PolicyStore] corrupt policy quarantined; defaults returned in memory');
      this.readFailed = true;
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
    if (!anyBonus) return policy;
    const next: PolicyBundle = {
      ...policy,
      apps: policy.apps.map((a) => ({ ...a, bonusMinutesToday: 0, bonusDay: undefined })),
    };
    // Policy first, day-key second: marking the day consumed before the
    // policy write lands could replay a stale bonus for an extra day.
    await secureSet(POLICY_KEY, JSON.stringify(next));
    await secureSet(BONUS_DAY_KEY, today);
    return next;
  }

  async save(policy: PolicyBundle): Promise<void> {
    // Serialized read-modify-write: concurrent saves must not lose updates
    // or regress the version counter.
    const run = async () => {
      if (this.readFailed) {
        // One self-heal attempt: a transient read failure (timeout under load)
        // must not wedge every future save for the whole session.
        await this.load();
        if (this.readFailed) {
          throw new Error('refusing to overwrite policy after a failed/corrupt read');
        }
      }
      // The serialized queue is the lost-update protection; the caller always
      // passes the current policy object, so version+1 stays monotonic without
      // an extra stored-read round trip on every save.
      const { signature: _obsolete, ...rest } = policy;
      const next: PolicyBundle = {
        ...rest,
        version: policy.version + 1,
        issuedAt: Date.now(),
      };
      await secureSet(POLICY_KEY, JSON.stringify(next));
      const today = dayKey();
      if (next.apps.some((a) => a.bonusDay === today && (a.bonusMinutesToday ?? 0) > 0)) {
        await secureSet(BONUS_DAY_KEY, today).catch(() => undefined);
      }
    };
    this.saveChain = this.saveChain.then(run, run);
    return this.saveChain;
  }

  async isExpired(): Promise<boolean> {
    const p = await this.load();
    // 0/null is the native "never expires" sentinel, not an epoch timestamp.
    if (!p.expiresAt) return false;
    return p.expiresAt < Date.now();
  }

  async renew(days = 30): Promise<PolicyBundle> {
    const p = await this.load();
    const next = { ...p, expiresAt: Date.now() + days * 24 * 60 * 60 * 1000 };
    await this.save(next);
    return next;
  }
}
