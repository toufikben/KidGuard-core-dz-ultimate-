import { GeofenceMonitor } from '../src/services/GeofenceMonitor';
import { RiskEngine } from '../src/services/RiskEngine';
import { LocationPoint, SafeZone } from '../src/types';
import { HealthMonitorService } from '../src/services/HealthMonitorService';
import { SecurityChecker } from '../src/services/SecurityChecker';
import { ProtectionStateService } from '../src/services/ProtectionStateService';
import { privacyDataService } from '../src/services/PrivacyDataService';
import { GpsFreshnessService } from '../src/services/GpsFreshnessService';
import { hashPin, checkPinGate } from '../src/services/SecurityUtils';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const zone: SafeZone = {
  id: 'zone-test',
  name: 'Test Zone',
  latitude: 0,
  longitude: 0,
  radius: 100,
  active: true,
  createdAt: Date.now(),
};

const outsideLocation: LocationPoint = {
  latitude: 0.002,
  longitude: 0,
  accuracy: 10,
  speed: 0,
  heading: null,
  altitude: null,
  timestamp: Date.now(),
};

const insideLocation: LocationPoint = {
  ...outsideLocation,
  latitude: 0,
};

// GPS freshness must reject stale, replayed, and implausibly future fixes.
const freshness = GpsFreshnessService.getInstance();
freshness.reset();
const referenceNow = 1_700_000_000_000;
const freshFix = { ...insideLocation, timestamp: referenceNow - 30_000 };
assert(freshness.accept(freshFix, referenceNow).accepted, 'A recent GPS fix must be accepted');
assert(freshness.accept({ ...freshFix, timestamp: referenceNow - 30_000 }, referenceNow).accepted === false, 'An equal-timestamp replay must be rejected as a duplicate');
assert(freshness.accept({ ...freshFix, timestamp: referenceNow - 31_000 }, referenceNow).accepted === false, 'An older out-of-order fix must be rejected');
assert(freshness.accept({ ...freshFix, timestamp: referenceNow - 90_001 }, referenceNow).accepted === false, 'A fix older than the freshness window must be rejected');
assert(freshness.accept({ ...freshFix, timestamp: referenceNow + 5_001 }, referenceNow).accepted === false, 'An implausibly future fix must be rejected');
freshness.reset();

const geofence = GeofenceMonitor.getInstance();
geofence.resetState();
assert(geofence.evaluate(insideLocation, [zone], false).status === 'SAFE_INSIDE', 'A location at the zone center must be safe');
assert(geofence.evaluate(outsideLocation, [zone], false).status === 'EXIT_PENDING', 'The first reliable exit must be pending');
assert(geofence.evaluate(outsideLocation, [zone], false).status === 'EXIT_PENDING', 'The second reliable exit must remain pending');
assert(geofence.evaluate(outsideLocation, [zone], false).status === 'EXIT_CONFIRMED', 'The third reliable exit must be confirmed');

// Parent-configurable confirmation: four reliable readings are required when selected.
geofence.resetState();
for (let i = 1; i <= 3; i++) {
  assert(geofence.evaluate({ ...outsideLocation, timestamp: 1_700_000_000_000 + i * 60_000 }, [zone], false, 4, 0).status === 'EXIT_PENDING', 'Custom reading threshold must remain pending before the fourth fix');
}
assert(geofence.evaluate({ ...outsideLocation, timestamp: 1_700_000_240_000 }, [zone], false, 4, 0).status === 'EXIT_CONFIRMED', 'Custom reading threshold must confirm on the fourth fix');

// Parent-configurable delay: the count alone must not confirm before the selected duration.
geofence.resetState();
assert(geofence.evaluate({ ...outsideLocation, timestamp: 1_700_001_000_000 }, [zone], false, 1, 5).status === 'EXIT_PENDING', 'A time delay must keep the first outside fix pending');
assert(geofence.evaluate({ ...outsideLocation, timestamp: 1_700_001_240_000 }, [zone], false, 1, 5).status === 'EXIT_PENDING', 'An exit before five minutes must remain pending');
assert(geofence.evaluate({ ...outsideLocation, timestamp: 1_700_001_300_000 }, [zone], false, 1, 5).status === 'EXIT_CONFIRMED', 'The configured five-minute delay must then confirm exit');

const risk = RiskEngine.getInstance();
risk.resetEngine();
const pendingAssessment = risk.assessRisk(
  outsideLocation,
  {
    status: 'EXIT_PENDING',
    violatedZones: [zone],
    distanceToNearestZone: 500,
    nearestZoneName: zone.name,
    consecutiveOutsideCount: 1,
    confidence: 100,
    insideZoneNames: [],
  },
  80,
  false,
  false,
  'en',
  true
);
assert(pendingAssessment.state === 'MONITORING', 'Pending exit must remain MONITORING');
assert(pendingAssessment.riskScore === 0, 'Pending exit must not escalate risk');

const assessment = risk.assessRisk(
  { ...outsideLocation, speed: 20, isMockLocation: true },
  {
    status: 'EXIT_CONFIRMED',
    violatedZones: [zone],
    distanceToNearestZone: 900,
    nearestZoneName: zone.name,
    consecutiveOutsideCount: 3,
    confidence: 100,
    insideZoneNames: [],
  },
  5,
  true,
  true,
  'en',
  true
);
assert(assessment.riskScore === 100, 'Critical risk inputs must be capped at 100');
assert(assessment.riskLevel === 'CRITICAL', 'Critical risk inputs must produce CRITICAL');
assert(assessment.state === 'EMERGENCY', 'Instant emergency mode must produce EMERGENCY');

// GPS loss must be represented as a health/security condition, not an emergency.
const security = SecurityChecker.getInstance();
const missingGps = security.checkSecurity(null, true);
assert(missingGps.gpsDisabled, 'Missing GPS fix must be reported as disabled/unavailable');
assert(!missingGps.tamperDetected, 'Missing GPS must not be treated as tampering');

const health = HealthMonitorService.getInstance();
health.setPermissionStatus('location', true);
const unavailableHealth = health.getHealthDiagnostics(null);
assert(!unavailableHealth.gpsActive, 'Health diagnostics must mark GPS inactive when no fix exists');

health.setPermissionStatus('location', false);
const deniedHealth = health.getHealthDiagnostics(insideLocation);
assert(!deniedHealth.gpsActive, 'Revoked location permission must keep GPS inactive');

// A valid fix after an interruption must restore GPS health without creating an alert.
health.setPermissionStatus('location', true);
health.updateLastLocationTime(insideLocation.timestamp);
const restoredHealth = health.getHealthDiagnostics(insideLocation);
assert(restoredHealth.gpsActive, 'A valid location fix must restore GPS health');
assert(restoredHealth.lastLocationTime === insideLocation.timestamp, 'GPS recovery must update last location time');

// Poor accuracy must not count as a confirmed exit or trigger emergency behavior.
geofence.resetState();
const weakSignalLocation: LocationPoint = { ...outsideLocation, accuracy: 250 };
const weakSignalEval = geofence.evaluate(weakSignalLocation, [zone], false);
assert(weakSignalEval.status === 'EXIT_PENDING', 'Weak GPS signal must remain pending');
assert(weakSignalEval.consecutiveOutsideCount === 0, 'Weak GPS signal must not count toward exit confirmation');
risk.resetEngine();
const weakSignalAssessment = risk.assessRisk(
  weakSignalLocation,
  weakSignalEval,
  85,
  false,
  false,
  'en',
  false
);
assert(weakSignalAssessment.state === 'MONITORING', 'Weak GPS signal must remain MONITORING');
assert(weakSignalAssessment.riskScore === 0, 'Weak GPS signal must not raise risk');

// Offline synchronization must retain events during network/server failures and recover safely.
const storage = new Map<string, string>();
(globalThis as typeof globalThis & { localStorage: Storage }).localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => { storage.clear(); },
  key: (index: number) => Array.from(storage.keys())[index] ?? null,
  get length() { return storage.size; },
};
(globalThis as unknown as { window: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout } }).window = {
  setTimeout,
  clearTimeout,
};

  // Protection state must survive reloads and distinguish trusted fresh data from stale data.
  const protection = ProtectionStateService.getInstance();
  protection.reset();
  const protectionPoint: LocationPoint = { ...insideLocation, timestamp: Date.now() };
  const snapshot = protection.recordLocation(protectionPoint, 'LIVE_GPS');
  assert(snapshot.source === 'LIVE_GPS', 'Live fixes must be marked as trusted live GPS snapshots');
  assert(protection.getLastKnownLocation(snapshot.capturedAt)?.isStale === false, 'A fresh last-known location must not be stale');
  const incident = protection.startIncident('kid-state-1', 'confirmed exit', snapshot);
  const sameIncident = protection.startIncident('kid-state-1', 'repeated exit', snapshot);
  assert(incident.id === sameIncident.id, 'Repeated signals must update one incident instead of creating duplicates');
  assert(sameIncident.status === 'MONITORING', 'A newly opened incident must start in MONITORING state');
  const request = protection.requestCheckIn('kid-state-1');
  assert(request.status === 'PENDING', 'A new check-in must wait for the child response');
  const response = protection.respondToCheckIn('CONFIRMED');
  assert(response?.status === 'CONFIRMED', 'The child response must close a pending check-in');
  assert(protection.getIncident()?.checkIn?.status === 'CONFIRMED', 'Incident state must include the confirmed check-in');
  const stale = protection.getLastKnownLocation(snapshot.capturedAt + ProtectionStateService.getStaleAfterMs() + 1);
  assert(stale?.isStale === true, 'A location older than the freshness window must be marked stale');
  protection.resolveIncident();
  assert(protection.getIncident()?.status === 'RESOLVED', 'A resolved incident must remain auditable locally');
  protection.reset();

  // Privacy export/delete: export is useful but must not contain secrets.
  await import('../src/services/SecureStore').then((m) => m.secureSet('kidguard_alert_policy', JSON.stringify({ childName: 'Test', parentPinHash: 'secret-hash', smsEnabled: true })));
  localStorage.setItem('kidguard_alert_history', JSON.stringify([{ id: 'alert-1' }]));
  const privacyExport = await privacyDataService.exportData();
  const exportedPolicy = privacyExport.data.kidguard_alert_policy as Record<string, unknown>;
  assert(exportedPolicy.parentPinHash === undefined, 'Privacy export must redact the parent PIN hash');
  assert(privacyExport.data.kidguard_alert_history !== undefined, 'Privacy export must include non-secret local history');
  await privacyDataService.deleteLocalData();
  assert(privacyDataService.getManagedStorageKeys().every((key) => localStorage.getItem(key) === null), 'Delete local data must remove every managed key');

  // PIN gate: the lockout must survive a reload, otherwise restarting the app
  // resets the attempt counter and the rate limit is meaningless.
  localStorage.clear();
  const pin = '4321';
  const stored = await hashPin(pin);
  for (let i = 0; i < 5; i += 1) {
    const bad = await checkPinGate('test-scope', '0000', stored);
    assert(bad.ok === false, 'A wrong PIN must be rejected');
  }
  const locked = await checkPinGate('test-scope', pin, stored);
  assert(locked.ok === false && locked.retryAfterMs > 0, 'The gate must stay locked after repeated failures');
  const persisted = JSON.parse(localStorage.getItem('kidguard.pin.gate.v1') ?? '{}') as Record<string, { count: number; lockedUntil: number }>;
  assert(persisted['test-scope']?.count >= 4, 'Lockout state must be persisted so a restart cannot clear it');
  assert(persisted['test-scope'].lockedUntil > Date.now(), 'A persisted lockout must carry a future unlock time');
  assert((await checkPinGate('other-scope', pin, stored)).ok === true, 'Scopes must not share a lockout');

  // App block manager: presets and the auto-block switch apply on device scan.
  const { autoApplyBlocks, guessCategory } = await import('../src/services/AppPolicyAutoBlock');
  const { defaultPolicy } = await import('../src/services/DecisionEngine');
  const presetPolicy = { ...defaultPolicy(), blockPresets: ['com.example.blockedlater'] };
  const scanned = [
    { packageName: 'com.example.blockedlater', label: 'Blocked Later' },
    { packageName: 'com.example.free', label: 'Free App' },
  ];
  const applied = autoApplyBlocks(presetPolicy, scanned);
  assert(applied.apps.some((a) => a.packageName === 'com.example.blockedlater' && a.blocked && a.auto), 'Preset must auto-block when the app is installed');
  assert(!applied.apps.some((a) => a.packageName === 'com.example.free'), 'Unmatched apps must stay unmanaged');
  assert(autoApplyBlocks(applied, scanned) === applied, 'A second scan must not rewrite the policy');
  assert(guessCategory('com.game.pubg', 'PUBG') === 'GAME', 'Package category heuristic must label games');
  const autoAll = autoApplyBlocks({ ...defaultPolicy(), blockNewApps: true }, scanned);
  assert(autoAll.apps.filter((a) => a.blocked).length === 2, 'Block-new-apps must block every scanned launcher app');
  const exempt = autoApplyBlocks({ ...defaultPolicy(), blockNewApps: true, exemptPackages: ['com.example.free'] }, scanned);
  assert(exempt.apps.filter((a) => a.blocked).length === 1, 'A manually unblocked app must stay unblocked on rescan');

console.log('core unit tests passed');
