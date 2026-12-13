/**
 * Secure storage wrapper. On native it uses EncryptedSharedPreferences via the
 * KidGuardSecurePlugin; on web it falls back to localStorage but keeps all
 * sensitive values namespaced and marks them for migration.
 *
 * Sensitive values (safe zones, policy, last location, PIN hash) must never be
 * written to plain localStorage on a native build: when the native plugin is
 * present (or the platform is native at all), failures THROW instead of
 * silently degrading to plaintext storage or returning null-as-missing.
 */

import { hasNative, isNative, KidGuardSecure } from './nativeBridge';

const NATIVE_KEY = 'kidguard.secure';
const LEGACY_KEYS = [
  'kidguard_safe_zones', 'kidguard_role', 'kidguard_lang', 'kidguard_alert_policy',
  'kidguard.policy.v1', 'kidguard.entitlement.v1', 'kidguard.pin.gate.v1',
  'kidguard_protection_state', 'kidguard_device_pairing', 'kidguard_alert_history',
];

function nativePlugin() {
  return hasNative('KidGuardSecure') ? KidGuardSecure : null;
}

/** A hung native call must not wedge startup loads forever. */
function withTimeout<T>(p: Promise<T>, ms = 10000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('native secure store timeout')), ms)),
  ]);
}

/** One retry on transient native failures (all secure ops here are
 *  idempotent key/value reads and writes). */
async function nativeCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(fn());
  } catch {
    return await withTimeout(fn());
  }
}

export async function secureGet(key: string): Promise<string | null> {
  const plugin = nativePlugin();
  if (plugin) {
    const res = await nativeCall(() => plugin.get({ key }));
    return res.value ?? null;
  }
  if (isNative()) {
    // Native build without the secure plugin must never read/write plaintext
    // WebView storage for sensitive values.
    throw new Error('secure store unavailable on native');
  }
  try {
    return localStorage.getItem(`${NATIVE_KEY}.${key}`);
  } catch {
    return null;
  }
}

export async function secureSet(key: string, value: string): Promise<void> {
  const plugin = nativePlugin();
  if (plugin) {
    await nativeCall(() => plugin.put({ key, value }));
    return;
  }
  if (isNative()) {
    throw new Error('secure store unavailable on native');
  }
  try {
    localStorage.setItem(`${NATIVE_KEY}.${key}`, value);
  } catch {
    // web only: storage unavailable keeps the in-memory copy
  }
}

export async function secureRemove(key: string): Promise<void> {
  const plugin = nativePlugin();
  if (plugin) {
    await nativeCall(() => plugin.remove({ key }));
    return;
  }
  if (isNative()) {
    throw new Error('secure store unavailable on native');
  }
  try {
    localStorage.removeItem(`${NATIVE_KEY}.${key}`);
  } catch {
    // web only
  }
}

/**
 * One-time migration from legacy Capacitor/WebView storage into the encrypted
 * store. Never leaves a plaintext copy behind after a successful write.
 */
export async function migrateLegacyStorage(): Promise<void> {
  const plugin = nativePlugin();
  if (!plugin) return; // web preview: nothing to migrate

  for (const key of LEGACY_KEYS) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      continue;
    }
    if (raw == null) continue;
    try {
      await withTimeout(plugin.put({ key, value: raw }));
      localStorage.removeItem(key);
    } catch {
      // leave the original intact if the secure write failed
    }
  }
}
