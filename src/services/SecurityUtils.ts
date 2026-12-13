/**
 * PIN hashing with PBKDF2-HMAC-SHA256 (OWASP recommendation).
 *
 * Legacy format: a bare 64-char SHA-256 hex digest.
 * New format:    "pbkdf2$<iterations>$<saltHex>$<hashHex>"
 *
 * verifyPin() accepts both so existing users are not locked out; but any
 * successful legacy verification should be upgraded by calling hashPin() and
 * persisting the new value (see AlertPolicyManager migration).
 */

const textEncoder = new TextEncoder();

const PBKDF2_ITERATIONS = 210_000;
const SALT_BYTES = 16;
const KEY_BITS = 256;

function getCrypto(): Crypto | null {
  if (typeof globalThis !== 'undefined' && globalThis.crypto) return globalThis.crypto;
  return null;
}

function requireCrypto(): Crypto {
  const api = getCrypto();
  if (!api?.subtle || !api.getRandomValues) {
    throw new Error('Secure crypto is unavailable in this context');
  }
  return api;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function randomHex(bytes = 16): string {
  const values = new Uint8Array(bytes);
  requireCrypto().getRandomValues(values);
  return toHex(values);
}

export function randomDigits(length: number): string {
  if (!Number.isInteger(length) || length < 1) throw new Error('Invalid digit length');
  const values = new Uint32Array(length);
  requireCrypto().getRandomValues(values);
  // Rejection-free modulo bias is negligible for 4-12 digit PINs with 2^32 draws.
  return Array.from(values, (v) => String(v % 10)).join('');
}

export function isLegacyHash(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value);
}

export function isPbkdf2Hash(value: string): boolean {
  return value.startsWith('pbkdf2$');
}

/** Derive a PBKDF2 hash string. Callers must persist the returned value. */
export async function hashPin(pin: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  if (!/^\d{4,12}$/.test(pin)) {
    throw new Error('PIN must be 4-12 digits');
  }
  const api = requireCrypto();
  const salt = new Uint8Array(SALT_BYTES);
  api.getRandomValues(salt);

  const key = await api.subtle.importKey(
    'raw',
    textEncoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await api.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    KEY_BITS
  );
  return `pbkdf2$${iterations}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

/** Constant-time string comparison over equal-length inputs. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function verifyPbkdf2(pin: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 2_000_000) return false;
  let salt: Uint8Array;
  try {
    salt = fromHex(parts[2]);
  } catch {
    return false;
  }
  const api = requireCrypto();
  const key = await api.subtle.importKey(
    'raw',
    textEncoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await api.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    KEY_BITS
  );
  return constantTimeEqual(toHex(new Uint8Array(bits)), parts[3].toLowerCase());
}

async function verifyLegacy(pin: string, expectedHash: string): Promise<boolean> {
  const api = requireCrypto();
  const digest = await api.subtle.digest('SHA-256', textEncoder.encode(pin));
  return constantTimeEqual(toHex(new Uint8Array(digest)), expectedHash.toLowerCase());
}

/**
 * Verify a PIN against either the new PBKDF2 format or a legacy SHA-256 digest.
 * On legacy success, callers should re-hash and persist the upgraded value.
 */
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  try {
    if (!stored) return false;
    if (isPbkdf2Hash(stored)) return await verifyPbkdf2(pin, stored);
    if (isLegacyHash(stored)) return await verifyLegacy(pin, stored);
    return false;
  } catch {
    // Crypto unavailable/failed: structured failure, never a throw that
    // leaves the PIN modal spinning with no error.
    return false;
  }
}

/** Small rate limiter that survives component remounts via module state. */
const failuresByScope = new Map<string, { count: number; lockedUntil: number }>();

const GATE_STORAGE_KEY = 'kidguard.pin.gate.v1';

/**
 * The in-memory map alone is not enough: restarting the app cleared it, which
 * made the lockout trivially bypassable by a child. Persist it instead.
 */
function loadGateState(): Record<string, { count: number; lockedUntil: number }> {
  try {
    const raw = globalThis.localStorage?.getItem(GATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { count?: number; lockedUntil?: number }>;
    const out: Record<string, { count: number; lockedUntil: number }> = {};
    for (const [scope, v] of Object.entries(parsed)) {
      out[scope] = { count: Number(v.count ?? 0), lockedUntil: Number(v.lockedUntil ?? 0) };
    }
    return out;
  } catch {
    return {};
  }
}

function saveGateState(): void {
  try {
    const obj: Record<string, { count: number; lockedUntil: number }> = {};
    for (const [scope, v] of failuresByScope.entries()) obj[scope] = v;
    globalThis.localStorage?.setItem(GATE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Storage unavailable: the in-memory limiter still applies this session.
  }
}

function getScopeState(scope: string): { count: number; lockedUntil: number } {
  const existing = failuresByScope.get(scope);
  if (existing) return existing;
  const restored = loadGateState()[scope] ?? { count: 0, lockedUntil: 0 };
  failuresByScope.set(scope, restored);
  return restored;
}

export type GateResult =
  | { ok: true; needsUpgrade?: string }
  | { ok: false; retryAfterMs: number; attemptsLeft: number };

export async function checkPinGate(
  scope: string,
  pin: string,
  stored: string
): Promise<GateResult> {
  const now = Date.now();
  const state = getScopeState(scope);
  if (now < state.lockedUntil) {
    return { ok: false, retryAfterMs: state.lockedUntil - now, attemptsLeft: 0 };
  }

  const valid = await verifyPin(pin, stored);
  if (!valid) {
    state.count += 1;
    const delays = [0, 0, 0, 0, 30_000, 120_000, 600_000];
    const delay = delays[Math.min(state.count, delays.length - 1)] * (state.count > 6 ? 6 : 1);
    // Never shorten an existing lockout by setting the clock back.
    state.lockedUntil = Math.max(now, state.lockedUntil) + delay;
    failuresByScope.set(scope, state);
    saveGateState();
    return { ok: false, retryAfterMs: delay, attemptsLeft: Math.max(0, 7 - state.count) };
  }

  failuresByScope.delete(scope);
  saveGateState();
  let needsUpgrade: string | undefined;
  if (isLegacyHash(stored)) {
    try {
      needsUpgrade = await hashPin(pin);
    } catch {
      // A failed legacy upgrade must not fail a valid PIN.
      needsUpgrade = undefined;
    }
  }
  return { ok: true, needsUpgrade };
}
