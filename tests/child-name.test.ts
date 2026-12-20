import assert from 'node:assert/strict';
import {
  LEGACY_DEFAULT_CHILD_NAME,
  defaultChildName,
  displayChildName,
  storedChildName,
} from '../src/services/childName';

/**
 * The policy ships a placeholder child name so a fresh install never shows an
 * empty card. It used to be the literal Arabic/English pair, which rendered
 * Arabic inside a French or English UI — and an alert body inherited it.
 * These assertions pin language-dependent rendering and keep the stored value
 * empty so the placeholder never becomes a real "name".
 */

assert.equal(LEGACY_DEFAULT_CHILD_NAME, 'طفل / Child');

assert.equal(defaultChildName('ar'), 'طفل');
assert.equal(defaultChildName('fr'), 'Enfant');
assert.equal(defaultChildName('en'), 'Child');

// Legacy literal and empty values both fall back to the language placeholder.
assert.equal(displayChildName(LEGACY_DEFAULT_CHILD_NAME, 'fr'), 'Enfant');
assert.equal(displayChildName(LEGACY_DEFAULT_CHILD_NAME, 'en'), 'Child');
assert.equal(displayChildName('', 'en'), 'Child');
assert.equal(displayChildName('   ', 'ar'), 'طفل');
assert.equal(displayChildName(undefined, 'fr'), 'Enfant');
assert.equal(displayChildName(null, 'en'), 'Child');

// A real name survives untouched in every language.
assert.equal(displayChildName('Yacine', 'fr'), 'Yacine');
assert.equal(displayChildName('Yacine', 'ar'), 'Yacine');

// Storage collapses the placeholder so it never persists as a real value.
assert.equal(storedChildName(LEGACY_DEFAULT_CHILD_NAME), '');
assert.equal(storedChildName(''), '');
assert.equal(storedChildName('  Yacine  '), 'Yacine');

console.log('child name tests passed');
