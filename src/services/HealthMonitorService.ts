import { HealthStatus, LocationPoint } from '../types';
import { BatteryEngine } from './BatteryEngine';
import { SecurityChecker } from './SecurityChecker';

export class HealthMonitorService {
  private static instance: HealthMonitorService;
  private lastLocationTimestamp: number | null = null;
  private lastSyncTimestamp: number | null = null;
  private protectionActive = false;
  private permissions = {
    location: false,
    notification: false,
  };

  private constructor() {}

  public static getInstance(): HealthMonitorService {
    if (!HealthMonitorService.instance) {
      HealthMonitorService.instance = new HealthMonitorService();
    }
    return HealthMonitorService.instance;
  }

  public updateLastLocationTime(timestamp: number): void {
    this.lastLocationTimestamp = timestamp;
  }

  public updateLastSyncTime(timestamp: number): void {
    this.lastSyncTimestamp = timestamp;
  }

  public setPermissionStatus(
    permission: 'location' | 'notification',
    granted: boolean
  ): void {
    this.permissions[permission] = granted;
  }

  public setProtectionActive(active: boolean): void {
    this.protectionActive = active;
  }

  public async refreshNativeState(): Promise<void> {
    if (typeof window === 'undefined') return;
    const w = window as unknown as {
      KidGuardGate?: { isEnabled: () => Promise<{ enabled: boolean }> };
      KidGuardVpn?: { status: () => Promise<{ running: boolean }> };
    };
    try {
      if (w.KidGuardGate) {
        const gate = await w.KidGuardGate.isEnabled();
        this.protectionActive = gate.enabled === true;
      }
    } catch {
      this.protectionActive = false;
    }
    try {
      if (navigator.permissions?.query) {
        const result = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        this.permissions.location = result.state === 'granted';
      }
    } catch {
      // permission API unavailable — keep last known value
    }
    this.lastSyncTimestamp = Date.now();
  }

  public getHealthDiagnostics(
    location: LocationPoint | null,
    batteryOverrideLevel?: number
  ): HealthStatus {
    const batteryStatus = BatteryEngine.getInstance().getBatteryStatus(batteryOverrideLevel);
    const security = SecurityChecker.getInstance().checkSecurity(
      location,
      this.permissions.location
    );

    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

    return {
      protectionActive: this.protectionActive,
      gpsActive: !security.gpsDisabled && this.permissions.location,
      networkConnected: isOnline,
      batteryLevel: batteryStatus.level,
      batteryKnown: BatteryEngine.getInstance().isKnown(),
      batteryState: batteryStatus.state,
      lastLocationTime: this.lastLocationTimestamp || (location ? location.timestamp : null),
      lastSyncTime: this.lastSyncTimestamp,
      permissionsGranted: { ...this.permissions },
      mockLocationDetected: security.mockLocationDetected,
      tamperDetected: security.tamperDetected,
    };
  }
}
