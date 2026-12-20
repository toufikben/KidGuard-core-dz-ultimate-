/**
 * Child-name display helper.
 *
 * The stored policy ships a placeholder default so a fresh install never shows
 * an empty card. That default used to be the literal `'طفل / Child'`, which
 * rendered Arabic text inside an English or French UI. Keep the placeholder
 * concept but resolve it in the reader's language, and treat the legacy literal
 * as "not set" so existing installs switch over on the next render.
 */
export const LEGACY_DEFAULT_CHILD_NAME = 'طفل / Child';

export function defaultChildName(lang: string): string {
  if (lang === 'fr') return 'Enfant';
  if (lang === 'en') return 'Child';
  return 'طفل';
}

export function displayChildName(raw: string | undefined | null, lang: string): string {
  const name = (raw ?? '').trim();
  if (!name || name === LEGACY_DEFAULT_CHILD_NAME) return defaultChildName(lang);
  return name;
}

/** Value written to the policy when the user has not chosen a name. */
export function storedChildName(raw: string | undefined | null): string {
  const name = (raw ?? '').trim();
  if (!name || name === LEGACY_DEFAULT_CHILD_NAME) return '';
  return name;
}
