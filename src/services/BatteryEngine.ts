export interface BatteryStatus {
  level: number; // 0-100
  state: 'NORMAL' | 'OPTIMIZED' | 'SAVING' | 'CRITICAL';
  recommendedTrackingIntervalMs: number;
}

import { Capacitor } from '@capacitor/core';
import { hasNative, KidGuardBattery } from './nativeBridge';

export class BatteryEngine {
  private static instance: BatteryEngine;
  /** Unknown until a real reading arrives — never show a fabricated 85%. */
  private currentLevel: number | null = null;

  private constructor() {
    this.listenToBatteryApi();
    this.listenToNativeBattery();
  }

  private async listenToNativeBattery(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    const read = async () => {
      if (!hasNative('KidGuardBattery')) return;
      try {
        const res = await KidGuardBattery.level();
        if (res && Number.isFinite(res.level)) this.currentLevel = res.level;
      } catch {
        // Keep the last real reading; do not invent a value.
      }
    };
    await read();
    window.setInterval(() => void read(), 60_000);
  }

  public static getInstance(): BatteryEngine {
    if (!BatteryEngine.instance) {
      BatteryEngine.instance = new BatteryEngine();
    }
    return BatteryEngine.instance;
  }

  private async listenToBatteryApi(): Promise<void> {
    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      try {
        // @ts-expect-error navigator.getBattery standard browser API
        const battery = await navigator.getBattery();
        this.currentLevel = Math.round(battery.level * 100);

        battery.addEventListener('levelchange', () => {
          this.currentLevel = Math.round(battery.level * 100);
        });
      } catch (e) {
        console.warn('Battery API not supported on this browser, using managed battery state', e);
      }
    }
  }

  public getBatteryStatus(overrideLevel?: number): BatteryStatus {
    const level = overrideLevel ?? this.currentLevel;
    if (level == null || !Number.isFinite(level)) {
      // Unknown is not 100%: no fabricated reading drives alert/tracking
      // decisions. Conservative interval until a real reading lands; UI
      // guards display via batteryKnown.
      return { level: -1, state: 'OPTIMIZED', recommendedTrackingIntervalMs: 45000 };
    }

    if (level > 30) {
      return {
        level,
        state: 'NORMAL',
        recommendedTrackingIntervalMs: 15000, // 15s normal tracking
      };
    } else if (level > 10) {
      return {
        level,
        state: 'OPTIMIZED',
        recommendedTrackingIntervalMs: 45000, // 45s battery optimized
      };
    } else if (level > 5) {
      return {
        level,
        state: 'SAVING',
        recommendedTrackingIntervalMs: 120000, // 2m power saving
      };
    } else {
      return {
        level,
        state: 'CRITICAL',
        recommendedTrackingIntervalMs: 300000, // 5m critical low battery
      };
    }
  }

  public isKnown(): boolean {
    return this.currentLevel !== null;
  }

  /**
   * Test hook only — never called from the release decision path.
   */
  public setMockBatteryLevel(level: number): void {
    this.currentLevel = Math.max(0, Math.min(100, level));
  }
}
