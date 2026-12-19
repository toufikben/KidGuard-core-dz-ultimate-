/**
 * Typed access to KidGuard's native Android plugins.
 *
 * Capacitor 7 does NOT publish custom plugins as `window.KidGuardXxx` — only
 * `registerPlugin(name)` resolves them through the bridge. Reading the window
 * property directly silently returns `undefined`, which made every native call
 * (app list, secure store, usage, battery, gate, billing, share) a no-op.
 *
 * Always go through these proxies.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeInstalledApp {
  packageName: string;
  label: string;
  icon?: string;
}

export interface KidGuardSecurePlugin {
  put(o: { key: string; value: string }): Promise<{ ok: boolean }>;
  get(o: { key: string }): Promise<{ value: string | null }>;
  remove(o: { key: string }): Promise<{ ok: boolean }>;
}

export interface KidGuardAppsPlugin {
  list(o?: { icons?: boolean }): Promise<{ apps: NativeInstalledApp[] }>;
  openInfo(o: { packageName: string }): Promise<void>;
}

export interface KidGuardGatePlugin {
  isEnabled(): Promise<{ enabled: boolean }>;
  openSettings(): Promise<void>;
}

export interface KidGuardVpnPlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
  isEnabled(): Promise<{ enabled: boolean }>;
}

export interface KidGuardUsagePlugin {
  status(): Promise<{ granted: boolean }>;
  today(): Promise<Record<string, number | boolean>>;
  openSettings(): Promise<void>;
}

export interface KidGuardWatchPlugin {
  events(): Promise<{ events: Array<Record<string, unknown>> }>;
  health(): Promise<Record<string, boolean | number>>;
  clear(): Promise<void>;
  bonusRequests(): Promise<{ requests: Array<Record<string, unknown>> }>;
  resolveBonusRequest(o: { id: string; approve: boolean; minutes?: number }): Promise<void>;
}

export interface KidGuardAdminPlugin {
  status(): Promise<{ active: boolean }>;
  request(): Promise<void>;
  lockNow(): Promise<{ locked: boolean; reason?: string }>;
}

export interface KidGuardBatteryPlugin {
  level(): Promise<{ level: number }>;
}

export interface KidGuardBillingPlugin {
  getProducts(): Promise<{ products: Array<Record<string, unknown>> }>;
  purchase(o: { planId: string }): Promise<{ ok: boolean }>;
  restore(): Promise<Record<string, unknown>>;
  getEntitlement(): Promise<Record<string, unknown>>;
  addListener(
    eventName: 'purchaseUpdated',
    listener: (snap: Record<string, unknown>) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export interface KidGuardSharePlugin {
  shareText(o: { title: string; text: string; filename: string }): Promise<{ ok: boolean }>;
  openUri(o: { uri: string }): Promise<{ opened: boolean }>;
}

export const KidGuardSecure = registerPlugin<KidGuardSecurePlugin>('KidGuardSecure');
export const KidGuardApps = registerPlugin<KidGuardAppsPlugin>('KidGuardApps');
export const KidGuardGate = registerPlugin<KidGuardGatePlugin>('KidGuardGate');
export const KidGuardVpn = registerPlugin<KidGuardVpnPlugin>('KidGuardVpn');
export const KidGuardUsage = registerPlugin<KidGuardUsagePlugin>('KidGuardUsage');
export const KidGuardWatch = registerPlugin<KidGuardWatchPlugin>('KidGuardWatch');
export const KidGuardAdmin = registerPlugin<KidGuardAdminPlugin>('KidGuardAdmin');
export const KidGuardBattery = registerPlugin<KidGuardBatteryPlugin>('KidGuardBattery');
export const KidGuardBilling = registerPlugin<KidGuardBillingPlugin>('KidGuardBilling');
export const KidGuardShare = registerPlugin<KidGuardSharePlugin>('KidGuardShare');

/**
 * True only when the native side actually implements the plugin. Guards against
 * calling a proxy in a browser preview, where the call would reject.
 */
export function hasNative(name: string): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable(name);
  } catch {
    return false;
  }
}

export const isNative = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};
