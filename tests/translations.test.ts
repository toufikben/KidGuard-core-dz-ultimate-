import assert from 'node:assert/strict';
import { translations } from '../src/translations';

/**
 * Every UI string is looked up as translations[lang][key]. When a key exists in
 * one language but not another, the screen renders the literal "undefined"
 * instead of falling back — the most common form of half-translated screens.
 * This test keeps the three dictionaries in lockstep.
 */

type Dict = Record<string, string>;
const langs = Object.keys(translations) as Array<keyof typeof translations>;
assert.deepEqual(langs.sort(), ['ar', 'en', 'fr'], 'expected exactly ar/en/fr dictionaries');

const ar = translations.ar as unknown as Dict;
const arKeys = Object.keys(ar).sort();
assert.ok(arKeys.length > 150, `Arabic dictionary looks truncated (${arKeys.length} keys)`);

for (const lang of langs) {
  const dict = translations[lang] as unknown as Dict;
  const keys = Object.keys(dict);

  const missing = arKeys.filter((k) => !(k in dict));
  const extra = keys.filter((k) => !(k in ar));
  assert.deepEqual(missing, [], `${lang}: missing keys that Arabic defines`);
  assert.deepEqual(extra, [], `${lang}: keys that do not exist in Arabic`);

  for (const key of keys) {
    const value = dict[key];
    // proTrialLeft is the one interpolating entry; every other value is a
    // literal string and must never be blank.
    if (key === 'proTrialLeft') {
      assert.equal(typeof value, 'function', `${lang}.proTrialLeft must stay a formatter`);
      assert.ok(
        String((value as unknown as (d: number) => string)(3)).includes('3'),
        `${lang}.proTrialLeft must interpolate the day count`
      );
      continue;
    }
    assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
    assert.ok(
      value.trim().length > 0 || key === 'emptyWrapper',
      `${lang}.${key} is blank; the UI would render an empty control`
    );
  }

  // A key literally named "undefined" or a value of "undefined" is what a
  // broken lookup produces — never ship it.
  assert.equal(dict[undefined as unknown as string], undefined);
  for (const key of keys) {
    const value = dict[key];
    if (typeof value !== 'string') continue;
    assert.notEqual(value.trim(), 'undefined', `${lang}.${key} renders "undefined"`);
    assert.notEqual(value.trim(), 'null', `${lang}.${key} renders "null"`);
  }
}

console.log('translation parity tests passed', arKeys.length, 'keys x', langs.length, 'languages');
