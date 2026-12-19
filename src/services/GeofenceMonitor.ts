import { ExitCandidateStatus, LocationPoint, SafeZone } from '../types';

export interface GeofenceEvaluation {
  status: ExitCandidateStatus;
  violatedZones: SafeZone[];
  distanceToNearestZone: number; // in meters
  nearestZoneName: string | null;
  consecutiveOutsideCount: number;
  confidence: number; // 0-100%
  insideZoneNames: string[];
}

export class GeofenceMonitor {
  private static instance: GeofenceMonitor;
  private consecutiveOutsideCount: number = 0;
  private consecutiveInsideCount: number = 0;
  private currentStatus: ExitCandidateStatus = 'SAFE_INSIDE';
  private outsideSinceTimestamp: number | null = null;

  // Safe defaults; callers can override the two exit-confirmation values per policy.
  private readonly DEFAULT_CONSECUTIVE_REQUIRED_FOR_EXIT = 3;
  private readonly CONSECUTIVE_REQUIRED_FOR_ENTRY = 2;
  private readonly HYSTERESIS_BUFFER_METERS = 15; // 15m buffer zone to avoid boundary oscillation

  private clampExitReadings(value: number | undefined): number {
    return Math.min(10, Math.max(1, Math.round(value ?? this.DEFAULT_CONSECUTIVE_REQUIRED_FOR_EXIT)));
  }

  private clampExitDelayMinutes(value: number | undefined): number {
    return Math.min(30, Math.max(0, Number(value ?? 0)));
  }

  private constructor() {}

  public static getInstance(): GeofenceMonitor {
    if (!GeofenceMonitor.instance) {
      GeofenceMonitor.instance = new GeofenceMonitor();
    }
    return GeofenceMonitor.instance;
  }

  /**
   * Calculate Haversine distance between two lat/lng points in meters.
   */
  public calculateDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    if (
      typeof lat1 !== 'number' || isNaN(lat1) ||
      typeof lon1 !== 'number' || isNaN(lon1) ||
      typeof lat2 !== 'number' || isNaN(lat2) ||
      typeof lon2 !== 'number' || isNaN(lon2)
    ) {
      // Invalid coordinates are never "inside" a zone (distance 0 previously
      // suppressed every zone exit).
      return Infinity;
    }
    const R = 6371000; // Radius of Earth in meters
    const dLat = this.toRadians(lat2 - lat1);
    const dLon = this.toRadians(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRadians(lat1)) *
        Math.cos(this.toRadians(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private toRadians(degrees: number): number {
    return (degrees * Math.PI) / 180;
  }

  /**
   * Evaluates if a GPS point is inside active Safe Zones with accuracy confidence and hysteresis filter.
   */
  public evaluate(
    location: LocationPoint,
    activeZones: SafeZone[],
    instant1mExitEmergency: boolean = false,
    exitConfirmationsRequired?: number,
    exitConfirmationDelayMinutes?: number,
    lang: 'ar' | 'fr' | 'en' = 'ar'
  ): GeofenceEvaluation {
    // Placeholder label shown when no zone is configured. It ends up inside
    // risk-factor text on the dashboard, so it must follow the UI language
    // instead of always rendering the Arabic word "افتراضي".
    const defaultZoneLabel =
      lang === 'fr' ? 'Par défaut' : lang === 'en' ? 'Default' : 'افتراضي';
    const noZoneNames = [`${defaultZoneLabel} / Default`];
    if (!activeZones || activeZones.length === 0) {
      return {
        status: 'SAFE_INSIDE',
        violatedZones: [],
        distanceToNearestZone: 0,
        nearestZoneName: null,
        consecutiveOutsideCount: 0,
        confidence: 100,
        insideZoneNames: noZoneNames,
      };
    }

    // Evaluate confidence based on accuracy (lower accuracy radius = higher confidence)
    let confidence = 100;
    if (location.accuracy > 150) {
      confidence = 30; // Very poor GPS signal
    } else if (location.accuracy > 80) {
      confidence = 60;
    } else if (location.accuracy > 30) {
      confidence = 85;
    }

    const insideZoneNames: string[] = [];
    const violatedZones: SafeZone[] = [];
    let minDistance = Infinity;
    let nearestZoneName: string | null = null;

    let isInsideAnyZone = false;
    let anyActive = false;

    for (const zone of activeZones) {
      if (!zone.active) continue;
      anyActive = true;

      const dist = this.calculateDistanceMeters(
        location.latitude,
        location.longitude,
        zone.latitude,
        zone.longitude
      );

      if (dist < minDistance) {
        minDistance = dist;
        nearestZoneName = zone.name;
      }

      // Apply Hysteresis:
      // When inside, boundary is zone.radius + buffer
      // When outside, boundary is zone.radius
      const effectiveRadius =
        this.currentStatus === 'SAFE_INSIDE'
          ? zone.radius + this.HYSTERESIS_BUFFER_METERS
          : zone.radius;

      if (dist <= effectiveRadius) {
        isInsideAnyZone = true;
        insideZoneNames.push(zone.name);
      } else {
        violatedZones.push(zone);
      }
    }

    if (!anyActive) {
      // All zones inactive behaves like an empty zone list, never outside.
      return {
        status: 'SAFE_INSIDE',
        violatedZones: [],
        distanceToNearestZone: 0,
        nearestZoneName: null,
        consecutiveOutsideCount: 0,
        confidence: 100,
        insideZoneNames: noZoneNames,
      };
    }

    const requiredOutsideReadings = this.clampExitReadings(exitConfirmationsRequired);
    const requiredOutsideMinutes = this.clampExitDelayMinutes(exitConfirmationDelayMinutes);

    // State machine filter for candidate exit verification
    if (isInsideAnyZone) {
      this.consecutiveOutsideCount = 0;
      this.outsideSinceTimestamp = null;
      this.consecutiveInsideCount++;

      if (
        this.currentStatus !== 'SAFE_INSIDE' &&
        this.consecutiveInsideCount >= this.CONSECUTIVE_REQUIRED_FOR_ENTRY
      ) {
        this.currentStatus = 'SAFE_INSIDE';
      }
    } else {
      this.consecutiveInsideCount = 0;

      if (this.outsideSinceTimestamp === null) {
        this.outsideSinceTimestamp = location.timestamp || Date.now();
      }

      // Only count as candidate reading if GPS accuracy is reasonable (< 120m)
      if (location.accuracy <= 120) {
        this.consecutiveOutsideCount++;
      }

      const outsideDurationMinutes = Math.max(
        0,
        ((location.timestamp || Date.now()) - this.outsideSinceTimestamp) / 60000
      );
      const readingsConfirmed = this.consecutiveOutsideCount >= requiredOutsideReadings;
      const durationConfirmed = outsideDurationMinutes >= requiredOutsideMinutes;

      const accurateFix = location.accuracy <= 120;
      if (accurateFix && (instant1mExitEmergency || (readingsConfirmed && durationConfirmed))) {
        this.currentStatus = 'EXIT_CONFIRMED';
      } else if (this.currentStatus === 'SAFE_INSIDE') {
        this.currentStatus = 'EXIT_PENDING';
      }
    }

    return {
      status: this.currentStatus,
      violatedZones,
      distanceToNearestZone: Math.round(minDistance),
      nearestZoneName,
      consecutiveOutsideCount: this.consecutiveOutsideCount,
      confidence,
      insideZoneNames,
    };
  }

  public resetState(): void {
    this.consecutiveOutsideCount = 0;
    this.consecutiveInsideCount = 0;
    this.outsideSinceTimestamp = null;
    this.currentStatus = 'SAFE_INSIDE';
  }
}
