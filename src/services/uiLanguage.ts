import { Language } from '../translations';

/**
 * UI language shared with the native bridge. The services below build text
 * (mail bodies, alert titles) outside React, so they read the same encrypted
 * `kidguard_lang` value the app persists instead of hard-coding Arabic.
 */
export const LANG_STORAGE_KEY = 'kidguard_lang';

let memoryLang: Language = 'ar';

export function setCurrentLanguage(lang: Language): void {
  memoryLang = lang === 'fr' || lang === 'en' ? lang : 'ar';
}

export function getCurrentLanguage(): Language {
  return memoryLang;
}

/** Browser/web fallback: the native store is async, localStorage is sync. */
export function readStoredLanguage(): Language {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'fr' || raw === 'en' || raw === 'ar') return raw;
  } catch {
    // storage unavailable — keep the in-memory value
  }
  return memoryLang;
}

export function localeFor(lang: Language): string {
  if (lang === 'fr') return 'fr-FR';
  if (lang === 'en') return 'en-GB';
  return 'ar-DZ';
}

/** ar / fr / en selector with the Arabic string as the default. */
export function pickLang(ar: string, fr: string, en: string, lang = readStoredLanguage()): string {
  if (lang === 'fr') return fr;
  if (lang === 'en') return en;
  return ar;
}
