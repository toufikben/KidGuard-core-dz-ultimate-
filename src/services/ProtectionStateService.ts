import {
  CheckInRequest,
  CheckInStatus,
  LastKnownLocation,
  LocationPoint,
  ProtectionIncident,
} from '../types';
import { secureGet, secureRemove, secureSet } from './SecureStore';

const STATE_KEY = 'kidguard_protection_state';
const STALE_AFTER_MS = 5 * 60 * 1000;
const CHECK_IN_TTL_MS = 2 * 60 * 1000;

type PersistedState = {
  incident: ProtectionIncident | null;
  lastKnownLocation: LastKnownLocation | null;
  checkIn: CheckInRequest | null;
};

function now(): number {
  return Date.now();
}

function safeId(prefix: string): string {
  const bytes = new Uint32Array(2);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    return `${prefix}_${now()}_${bytes[0].toString(36)}${bytes[1].toString(36)}`;
  }
  return `${prefix}_${now()}`;
}

export class ProtectionStateService {
  private static instance: ProtectionStateService;
  private state: PersistedState = {
    incident: null,
    lastKnownLocation: null,
    checkIn: null,
  };
  private saveQueue: Promise<void> = Promise.resolve();

  private constructor() {
    void this.hydrate();
  }

  public static getInstance(): ProtectionStateService {
    if (!ProtectionStateService.instance) {
      ProtectionStateService.instance = new ProtectionStateService();
    }
    return ProtectionStateService.instance;
  }

  /** Async hydration from the encrypted store (child GPS/incidents are
   *  sensitive and must never sit in plaintext WebView storage on native). */
  private async hydrate(): Promise<void> {
    try {
      const raw = await secureGet(STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        const untouched =
          !this.state.incident && !this.state.lastKnownLocation && !this.state.checkIn;
        if (untouched) {
          this.state = {
            incident: parsed.incident ?? null,
            lastKnownLocation: parsed.lastKnownLocation ?? null,
            checkIn: parsed.checkIn ?? null,
          };
        }
      }
    } catch (e) {
      console.warn('[ProtectionState] secure load failed', e);
    }
    this.expireCheckIn();
  }

  private save(): void {
    const snapshot = JSON.stringify(this.state);
    this.saveQueue = this.saveQueue
      .then(() => secureSet(STATE_KEY, snapshot))
      .catch((e) => console.warn('[ProtectionState] secure save failed', e));
  }

  private expireCheckIn(): void {
    const checkIn = this.state.checkIn;
    if (!checkIn || checkIn.status !== 'PENDING' || checkIn.expiresAt > now()) return;
    checkIn.status = 'EXPIRED';
    if (this.state.incident?.checkIn?.id === checkIn.id) {
      this.state.incident.checkIn = checkIn;
      this.state.incident.updatedAt = now();
    }
    this.save();
  }

  public getLastKnownLocation(referenceTime = now()): LastKnownLocation | null {
    const snapshot = this.state.lastKnownLocation;
    if (!snapshot) return null;
    return { ...snapshot, isStale: referenceTime - snapshot.capturedAt > STALE_AFTER_MS };
  }

  public recordLocation(
    point: LocationPoint,
    source: LastKnownLocation['source'] = 'LIVE_GPS',
    capturedAt = now()
  ): LastKnownLocation {
    const snapshot: LastKnownLocation = {
      point: { ...point },
      source,
      capturedAt,
      isStale: false,
    };
    this.state.lastKnownLocation = snapshot;
    if (this.state.incident) {
      this.state.incident.lastKnownLocation = snapshot;
      this.state.incident.updatedAt = capturedAt;
    }
    this.save();
    return snapshot;
  }

  public getIncident(): ProtectionIncident | null {
    this.expireCheckIn();
    return this.state.incident ? structuredClone(this.state.incident) : null;
  }

  public startIncident(childId: string, reason: string, location?: LastKnownLocation): ProtectionIncident {
    const timestamp = now();
    const existing = this.state.incident;
    if (existing && existing.status !== 'RESOLVED' && existing.status !== 'NONE') {
      existing.updatedAt = timestamp;
      if (location) existing.lastKnownLocation = location;
      this.save();
      return structuredClone(existing);
    }
    const incident: ProtectionIncident = {
      id: safeId('incident'),
      childId,
      status: 'MONITORING',
      startedAt: timestamp,
      updatedAt: timestamp,
      reason,
      lastKnownLocation: location ?? this.getLastKnownLocation(timestamp),
      checkIn: null,
    };
    this.state.incident = incident;
    this.save();
    return structuredClone(incident);
  }

  public escalateIncident(reason?: string): ProtectionIncident | null {
    const incident = this.state.incident;
    if (!incident) return null;
    incident.status = 'ESCALATED';
    incident.updatedAt = now();
    if (reason) incident.reason = reason;
    this.save();
    return structuredClone(incident);
  }

  public resolveIncident(): ProtectionIncident | null {
    const incident = this.state.incident;
    if (!incident) return null;
    incident.status = 'RESOLVED';
    incident.updatedAt = now();
    this.save();
    return structuredClone(incident);
  }

  public requestCheckIn(childId: string, ttlMs = CHECK_IN_TTL_MS): CheckInRequest {
    const timestamp = now();
    const checkIn: CheckInRequest = {
      id: safeId('checkin'),
      childId,
      requestedAt: timestamp,
      expiresAt: timestamp + Math.max(1000, ttlMs),
      respondedAt: null,
      status: 'PENDING',
    };
    this.state.checkIn = checkIn;
    if (!this.state.incident || this.state.incident.status === 'RESOLVED') {
      this.startIncident(childId, 'Check-in requested');
    }
    if (this.state.incident) {
      this.state.incident.checkIn = checkIn;
      this.state.incident.updatedAt = timestamp;
    }
    this.save();
    return structuredClone(checkIn);
  }

  public respondToCheckIn(status: Extract<CheckInStatus, 'CONFIRMED' | 'CANCELLED'> = 'CONFIRMED'): CheckInRequest | null {
    this.expireCheckIn();
    const checkIn = this.state.checkIn;
    if (!checkIn || checkIn.status !== 'PENDING') return null;
    checkIn.status = status;
    checkIn.respondedAt = now();
    if (this.state.incident?.checkIn?.id === checkIn.id) {
      this.state.incident.checkIn = checkIn;
      this.state.incident.updatedAt = checkIn.respondedAt;
    }
    this.save();
    return structuredClone(checkIn);
  }

  public reset(): void {
    this.state = { incident: null, lastKnownLocation: null, checkIn: null };
    // Queue the removal after pending writes so nothing re-persists old state.
    this.saveQueue = this.saveQueue
      .then(() => secureRemove(STATE_KEY))
      .catch(() => undefined);
    try {
      localStorage.removeItem(STATE_KEY);
    } catch {
      // ignore legacy cleanup failure
    }
  }

  public static getStaleAfterMs(): number {
    return STALE_AFTER_MS;
  }
}
