import assert from 'node:assert/strict';
import { GeofenceMonitor } from '../src/services/GeofenceMonitor';
import { SafeZone, LocationPoint } from '../src/types';

/**
 * Distance math is the base of every exit decision. A NaN/Infinity distance
 * used to be reported as "inside", which silently disabled exit detection.
 * These assertions pin the unsafe-coordinate behaviour.
 */

const geo = GeofenceMonitor.getInstance();

function zone(over: Partial<SafeZone> = {}): SafeZone {
  return {
    id: 'z1',
    name: 'Home',
    latitude: 36.7538,
    longitude: 3.0588,
    radius: 200,
    active: true,
    createdAt: 0,
    ...over,
  };
}

function fix(over: Partial<LocationPoint> = {}): LocationPoint {
  return {
    latitude: 36.7538,
    longitude: 3.0588,
    accuracy: 10,
    speed: null,
    heading: null,
    altitude: null,
    timestamp: Date.now(),
    ...over,
  };
}

// 1. Identical point is 0 m away.
assert.equal(Math.round(geo.calculateDistanceMeters(36.7538, 3.0588, 36.7538, 3.0588)), 0);

// 2. ~111 km per degree of latitude at the equator.
const oneDegree = geo.calculateDistanceMeters(0, 0, 1, 0);
assert.ok(oneDegree > 110_000 && oneDegree < 112_500, `1 deg lat = ${oneDegree}`);

// 3. Unusable coordinates never count as "inside" (was returning 0).
assert.equal(geo.calculateDistanceMeters(NaN, 3, 36, 3), Infinity);
assert.equal(geo.calculateDistanceMeters(36, 3, NaN, 3), Infinity);
assert.equal(geo.calculateDistanceMeters(NaN, NaN, NaN, NaN), Infinity);

// 4. No zones at all is SAFE_INSIDE, and never an exit.
const noZones = geo.evaluate(fix(), []);
assert.equal(noZones.status, 'SAFE_INSIDE');

// 5. All zones inactive behaves the same way.
const inactive = geo.evaluate(fix(), [zone({ active: false })]);
assert.equal(inactive.status, 'SAFE_INSIDE');

// 6. A confirmed exit requires N accurate readings, not one spike.
geo.evaluate(fix(), [zone()]); // establish SAFE_INSIDE
const farFixes = [
  fix({ latitude: 36.79, accuracy: 5 }),
  fix({ latitude: 36.79, accuracy: 5 }),
  fix({ latitude: 36.79, accuracy: 5 }),
];
let last = geo.evaluate(farFixes[0], [zone()], false, 3, 0);
assert.notEqual(last.status, 'EXIT_CONFIRMED', 'one reading must not confirm an exit');
last = geo.evaluate(farFixes[1], [zone()], false, 3, 0);
assert.notEqual(last.status, 'EXIT_CONFIRMED', 'two readings must not confirm an exit');
last = geo.evaluate(farFixes[2], [zone()], false, 3, 0);
assert.equal(last.status, 'EXIT_CONFIRMED', 'three accurate readings confirm the exit');

// 7. Poor-accuracy fixes never accumulate toward a confirmed exit.
// Entry back into the zone needs two consecutive inside readings (hysteresis),
// so reset the state machine fully before the next scenario.
geo.evaluate(fix(), [zone()]);
geo.evaluate(fix(), [zone()]);
const insideAgain = geo.evaluate(fix(), [zone()]);
assert.equal(insideAgain.status, 'SAFE_INSIDE');
const blurry = fix({ latitude: 36.79, accuracy: 200 });
const blurryEval = geo.evaluate(blurry, [zone()], false, 1, 0);
assert.notEqual(blurryEval.status, 'EXIT_CONFIRMED', 'a 200 m accuracy fix cannot confirm an exit');

console.log('geofence distance/exit tests passed');
