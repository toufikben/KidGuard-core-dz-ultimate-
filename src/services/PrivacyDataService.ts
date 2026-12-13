import { secureGet, secureRemove } from './SecureStore';
import { ProtectionStateService } from './ProtectionStateService';
import { AlertPolicyManager } from './AlertPolicyManager';
import { EntitlementService } from './EntitlementService';

/** Keys that may live in encrypted storage on native, plaintext on web preview. */
const SECURE_KEYS = [
  'kidguard_safe_zones',
  'kidguard_alert_policy',
  'kidguard_alert_history',
  'kidguard_protection_state',
  'kidguard_role',
  'kidguard_lang',
  'kidguard.policy.v1',
  'kidguard.bonus.day.v1',
  'kidguard.entitlement.v1',
  'kidguard.onboarding.v1',
  'kidguard.battery.alert.v1',
  'kidguard.theme',
] as const;

const STORAGE_KEYS = [
  ...SECURE_KEYS,
  'kidguard_alert_history',
  'kidguard_protection_state',
  'kidguard_device_pairing',
  'kidguard.pin.gate.v1',
] as const;

const SECRET_KEYS = new Set([
  'kidguard_device_pairing',
  'kidguard_alert_policy',
  'kidguard.pin.gate.v1',
]);

export interface PrivacyExport {
  exportedAt: number;
  schemaVersion: 1;
  data: Record<string, unknown>;
  /** Keys that could not be read and are therefore missing from `data`. */
  omittedKeys?: string[];
}

export class PrivacyDataService {
  /** Async because encrypted native storage is promise-based. */
  public async exportData(): Promise<PrivacyExport> {
    const data: Record<string, unknown> = {};
    const omittedKeys: string[] = [];
    for (const key of STORAGE_KEYS) {
      let raw: string | null = null;
      try {
        raw = (SECURE_KEYS as readonly string[]).includes(key)
          ? await secureGet(key)
          : localStorage.getItem(key);
        // Pre-migration legacy plaintext copy remains exportable until the
        // startup migration moves it into the encrypted store.
        if (raw == null && (SECURE_KEYS as readonly string[]).includes(key)) {
          try {
            raw = localStorage.getItem(key);
          } catch {
            // ignore
          }
        }
      } catch {
        omittedKeys.push(key);
        continue;
      }
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        data[key] = SECRET_KEYS.has(key) ? this.redactSecrets(key, parsed) : parsed;
      } catch {
        data[key] = '[unreadable local value]';
      }
    }
    return { exportedAt: Date.now(), schemaVersion: 1, data, omittedKeys };
  }

  /** Deletes both encrypted and legacy plaintext copies. */
  public async deleteLocalData(): Promise<void> {
    // Reset in-memory singletons first so queued saves cannot re-persist
    // pre-delete state after removal (their queues drain before removal).
    ProtectionStateService.getInstance().reset();
    AlertPolicyManager.getInstance().clearAlertHistory();
    EntitlementService.getInstance().resetForTests();
    for (const key of SECURE_KEYS) {
      try {
        await secureRemove(key);
      } catch {
        // best effort per key: continue with the rest, legacy cleanup below
      }
    }
    for (const key of STORAGE_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
  }

  public getManagedStorageKeys(): readonly string[] {
    return STORAGE_KEYS;
  }

  private redactSecrets(key: string, value: Record<string, unknown>): Record<string, unknown> {
    const copy = { ...value };
    if (key === 'kidguard_device_pairing') {
      delete copy.deviceToken;
      delete copy.parentAccountId;
      delete copy.pairingCode;
    }
    if (key === 'kidguard_alert_policy') delete copy.parentPinHash;
    if (key === 'kidguard.pin.gate.v1') return {};
    return copy;
  }
}

export const privacyDataService = new PrivacyDataService();
