export type ThemeMode = 'system' | 'light' | 'dark';
export type FontSizeLevel = 'sm' | 'md' | 'lg' | 'xl';
export type AppLocale = 'zh-TW' | 'en' | 'es';

export interface AppPreferences {
  theme: ThemeMode;
  fontSize: FontSizeLevel;
  locale: AppLocale;
  groupBySubject: boolean;
}

const PREFS_STORAGE_KEY = 'legacymailbox.app_prefs.v1';

function detectDefaultLocale(): AppLocale {
  try {
    const lang = (navigator.language || '').toLowerCase();
    if (lang.startsWith('es')) return 'es';
    if (lang.startsWith('en')) return 'en';
  } catch {
    // Default to zh-TW
  }
  return 'zh-TW';
}

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  theme: 'system',
  fontSize: 'md',
  locale: detectDefaultLocale(),
  groupBySubject: true,
};

export function loadAppPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    const theme: ThemeMode =
      parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
        ? parsed.theme
        : DEFAULT_APP_PREFERENCES.theme;
    const fontSize: FontSizeLevel =
      parsed.fontSize === 'sm' ||
      parsed.fontSize === 'md' ||
      parsed.fontSize === 'lg' ||
      parsed.fontSize === 'xl'
        ? parsed.fontSize
        : DEFAULT_APP_PREFERENCES.fontSize;
    const locale: AppLocale =
      parsed.locale === 'zh-TW' || parsed.locale === 'en' || parsed.locale === 'es'
        ? parsed.locale
        : DEFAULT_APP_PREFERENCES.locale;
    const groupBySubject =
      typeof parsed.groupBySubject === 'boolean'
        ? parsed.groupBySubject
        : DEFAULT_APP_PREFERENCES.groupBySubject;
    return { theme, fontSize, locale, groupBySubject };
  } catch {
    return { ...DEFAULT_APP_PREFERENCES };
  }
}

export function saveAppPreferences(prefs: AppPreferences): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function getReaderBodyFontPx(fontSize: FontSizeLevel): number {
  switch (fontSize) {
    case 'sm':
      return 14.5;
    case 'md':
      return 16;
    case 'lg':
      return 18;
    case 'xl':
      return 20;
  }
}

export function applyPreferencesToDom(prefs: AppPreferences): boolean {
  const isDark = resolveIsDark(prefs.theme);
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.setAttribute('data-font-size', prefs.fontSize);
  root.lang = prefs.locale === 'zh-TW' ? 'zh-Hant' : prefs.locale;

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDark ? '#0B1120' : '#FFFFFF');
  }
  return isDark;
}
