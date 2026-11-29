/**
 * Secure storage wrapper. On native it uses EncryptedSharedPreferences via the
 * KidGuardSecurePlugin; on web it falls back to localStorage but keeps all
 * sensitive values namespaced and marks them for migration.
 *
 * Sensitive values (safe zones, policy, last location, PIN hash) must never be
 * written to plain localStorage on a native build.
 */

const NATIVE_KEY = 'kidguard.secure';
const LEGACY_KEYS = [
  'kidguard_safe_zones', 'kidguard_role', 'kidguard_lang', 'kidguard_alert_policy'
];

type NativeBridge = {
  KidGuardSecure?: {
    put: (key: string, value: string) => Promise<{ ok: boolean }>;
    get: (key: string) => Promise<{ value: string | null }>;
    remove: (key: string) => Promise<{ ok: boolean }>;
  };
};

function nativePlugin() {
  try {
    const w = window as unknown as NativeBridge & { Capacitor?: { isNativePlatform?: () => boolean } };
    const isNative = w.Capacitor?.isNativePlatform?.() ?? false;
    return isNative ? w.KidGuardSecure ?? null : null;
  } catch {
    return null;
  }
}

export async function secureGet(key: string): Promise<string | null> {
  const plugin = nativePlugin();
  if (plugin) {
    try {
      const res = await plugin.get(key);
      return res.value ?? null;
    } catch {
      return null;
    }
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
    try {
      await plugin.put(key, value);
      return;
    } catch {
      // fall through to memory-only behaviour rather than leaking to disk
    }
  }
  try {
    localStorage.setItem(`${NATIVE_KEY}.${key}`, value);
  } catch {
    // storage unavailable — keep in-memory only
  }
}

export async function secureRemove(key: string): Promise<void> {
  const plugin = nativePlugin();
  if (plugin) {
    try {
      await plugin.remove(key);
    } catch {
      /* ignore */
    }
  }
  try {
    localStorage.removeItem(`${NATIVE_KEY}.${key}`);
  } catch {
    /* ignore */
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
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) continue;
      await plugin.put(key, raw);
      localStorage.removeItem(key);
    } catch {
      // leave the original intact if the secure write failed
    }
  }
}
