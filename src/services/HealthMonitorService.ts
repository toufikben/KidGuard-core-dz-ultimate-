import { HealthStatus, LocationPoint } from '../types';
import { BatteryEngine } from './BatteryEngine';
import { SecurityChecker } from './SecurityChecker';
import { hasNative, KidGuardGate } from './nativeBridge';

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
    let synced = false;
    try {
      if (hasNative('KidGuardGate')) {
        const gate = await KidGuardGate.isEnabled();
        this.protectionActive = gate.enabled === true;
        synced = true;
      }
    } catch {
      // Keep last known state: a transient bridge failure must not flip the
      // dashboard to "protection off".
    }
    try {
      if (navigator.permissions?.query) {
        const result = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        this.permissions.location = result.state === 'granted';
      }
    } catch {
      // permission API unavailable — keep last known value
    }
    if (synced) this.lastSyncTimestamp = Date.now();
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
      lastLocationTime: Math.max(this.lastLocationTimestamp ?? 0, location?.timestamp ?? 0) || null,
      lastSyncTime: this.lastSyncTimestamp,
      permissionsGranted: { ...this.permissions },
      mockLocationDetected: security.mockLocationDetected,
      tamperDetected: security.tamperDetected,
    };
  }
}
