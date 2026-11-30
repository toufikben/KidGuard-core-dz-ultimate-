import { secureGet, secureRemove } from './SecureStore';

/** Keys that may live in encrypted storage on native, plaintext on web preview. */
const SECURE_KEYS = [
  'kidguard_safe_zones',
  'kidguard_alert_policy',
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
}

export class PrivacyDataService {
  /** Async because encrypted native storage is promise-based. */
  public async exportData(): Promise<PrivacyExport> {
    const data: Record<string, unknown> = {};
    for (const key of STORAGE_KEYS) {
      const raw = (SECURE_KEYS as readonly string[]).includes(key)
        ? await secureGet(key)
        : localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        data[key] = SECRET_KEYS.has(key) ? this.redactSecrets(key, parsed) : parsed;
      } catch {
        data[key] = '[unreadable local value]';
      }
    }
    return { exportedAt: Date.now(), schemaVersion: 1, data };
  }

  /** Deletes both encrypted and legacy plaintext copies. */
  public async deleteLocalData(): Promise<void> {
    for (const key of SECURE_KEYS) {
      await secureRemove(key);
    }
    for (const key of STORAGE_KEYS) {
      localStorage.removeItem(key);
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
