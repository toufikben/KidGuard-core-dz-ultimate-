export type DeviceRole = 'PARENT' | 'CHILD';

export type KidState =
  | 'SAFE'
  | 'OUTSIDE_ZONE'
  | 'MONITORING'
  | 'SUSPICIOUS'
  | 'DANGER'
  | 'EMERGENCY'
  | 'RETURNED_TO_SAFE_ZONE';

export type ExitCandidateStatus = 'SAFE_INSIDE' | 'EXIT_PENDING' | 'EXIT_CONFIRMED';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface LocationPoint {
  latitude: number;
  longitude: number;
  accuracy: number; // in meters
  speed: number | null; // in m/s or km/h
  heading: number | null;
  altitude: number | null;
  timestamp: number;
  isMockLocation?: boolean;
}

export interface SafeZone {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number; // in meters (e.g. 100m to 1000m)
  active: boolean;
  createdAt: number;
}

export interface RiskAssessment {
  riskScore: number; // 0 to 100
  riskLevel: RiskLevel;
  confidence: number; // 0 to 100%
  riskFactors: string[];
  state: KidState;
  timestamp: number;
}

export interface AlertPolicyConfig {
  firstExitAlertEnabled: boolean;
  triggerEmergencyOnExit: boolean; // Automatic full emergency siren trigger on exit
  instant1mExitEmergency?: boolean; // Immediate full danger mode on exiting safe zone even by 1 meter
  autoSmsLocationOnExit?: boolean; // Legacy compatibility; automatic SMS is no longer used
  smsMode?: 'CONFIRM'; // SMS only opens the composer for explicit user confirmation
  emailEnabled?: boolean;
  emailMode?: 'SMTP' | 'MAILTO';
  emailSender?: string;
  emailRecipient?: string;
  emailSmtpHost?: string;
  emailSmtpPort?: number;
  emailSmtpUsername?: string;
  exitConfirmationsRequired?: number; // User-adjustable reliable outside readings
  exitConfirmationDelayMinutes?: number; // User-adjustable minimum pending duration
  followUpIntervalMinutes: number; // e.g. 5
  maxFollowUpAlerts: number; // e.g. 3
  resetOnReturn: boolean;
  soundAlertEnabled: boolean;
  vibrationEnabled: boolean;
  smsEnabled: boolean;
  batterySmsEnabled?: boolean;
  batteryAlertThreshold?: number;
  testModeEnabled?: boolean;
  parentPhone: string;
  childName: string;
  parentPinHash?: string; // SHA-256 hash; the raw PIN is never persisted
}

export interface OfflineEvent {
  id: string;
  incidentId: string;
  kidId: string;
  zoneId?: string;
  eventType: 'EXIT_CONFIRMED' | 'RISK_HIGH' | 'EMERGENCY' | 'RETURNED_SAFE' | 'BATTERY_CRITICAL' | 'TAMPER_ALERT';
  payload: Record<string, unknown>;
  timestamp: number;
  status: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED';
  retryCount: number;
  idempotencyKey?: string;
}

export interface HealthStatus {
  protectionActive: boolean;
  gpsActive: boolean;
  networkConnected: boolean;
  batteryLevel: number; // 0-100 (100 only when a real reading is not yet available)
  batteryKnown: boolean;
  batteryState: 'NORMAL' | 'OPTIMIZED' | 'SAVING' | 'CRITICAL';
  lastLocationTime: number | null;
  lastSyncTime: number | null;
  permissionsGranted: {
    location: boolean;
    notification: boolean;
  };
  mockLocationDetected: boolean;
  tamperDetected: boolean;
}

export interface LoggedAlert {
  id: string;
  incidentId: string;
  title: string;
  message: string;
  level: RiskLevel;
  location: LocationPoint;
  timestamp: number;
  /**
   * True when the SMS composer was opened with the alert pre-filled. The
   * parent still taps Send, so this is a handoff state, never "delivered".
   */
  smsHandedOff: boolean;
  /** True when the mail composer was opened with the alert pre-filled. */
  emailHandedOff?: boolean;
  mapsLink: string;
}

export type IncidentStatus = 'NONE' | 'MONITORING' | 'ESCALATED' | 'RESOLVED';
export type CheckInStatus = 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';

export interface LastKnownLocation {
  point: LocationPoint;
  source: 'LIVE_GPS' | 'BACKGROUND_GPS' | 'MANUAL_PING' | 'SIMULATION';
  capturedAt: number;
  isStale: boolean;
}

export interface CheckInRequest {
  id: string;
  childId: string;
  requestedAt: number;
  expiresAt: number;
  respondedAt: number | null;
  status: CheckInStatus;
}

export interface ProtectionIncident {
  id: string;
  childId: string;
  status: IncidentStatus;
  startedAt: number;
  updatedAt: number;
  reason: string;
  lastKnownLocation: LastKnownLocation | null;
  checkIn: CheckInRequest | null;
}
