/**
 * Frontend I18n Module
 *
 * Browser-optimized internationalization for the Ferni frontend app.
 * Uses the shared translation files and provides reactive locale management.
 *
 * Features:
 * - Lazy-loaded translations (only loads current locale)
 * - Automatic locale detection from browser
 * - Persistence via localStorage
 * - RTL support for Arabic/Hebrew
 * - Format utilities for dates, numbers, currencies
 */

import { createLogger } from '../utils/logger.js';
import { hasEveryParam, interpolate, type TranslationParams } from './interpolate.js';
import {
  LANGUAGE_MAP,
  LOCALE_CURRENCY,
  loadCoreTranslationsChunk,
  loadPanelTranslationsChunks,
  type LocaleCode,
  type TranslationsMap,
} from './locale-loaders.js';

const log = createLogger('I18n');

// ============================================================================
// TYPES
// ============================================================================

export type SupportedLocale = LocaleCode;

export type TextDirection = 'ltr' | 'rtl';

export type { TranslationParams };

type Translations = TranslationsMap;

export interface LocaleInfo {
  code: SupportedLocale;
  name: string;
  nativeName: string;
  tag: string; // plain-text language tag; no flag emoji (a flag is a country, not a language)
  direction: TextDirection;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const RTL_LOCALES: readonly SupportedLocale[] = ['ar', 'he'] as const;
const DEFAULT_LOCALE: SupportedLocale = 'en-US';
const STORAGE_KEY = 'ferni_locale';

/** Locale entry whose English-reference name is localized lazily, at render time. */
function localeInfo(
  code: SupportedLocale,
  nameKey: string,
  nativeName: string,
  tag: string,
  direction: TextDirection = 'ltr'
): LocaleInfo {
  return {
    code,
    nativeName,
    tag,
    direction,
    get name() {
      return t(nameKey);
    },
  };
}

export const SUPPORTED_LOCALES: readonly LocaleInfo[] = [
  localeInfo('en-US', 'languageNames.enUS', 'English', 'EN'),
  localeInfo('en-GB', 'languageNames.enGB', 'English', 'EN'),
  localeInfo('es', 'languageNames.es', 'Español', 'ES'),
  localeInfo('fr', 'languageNames.fr', 'Français', 'FR'),
  localeInfo('de', 'languageNames.de', 'Deutsch', 'DE'),
  localeInfo('ja', 'languageNames.ja', '日本語', 'JA'),
  localeInfo('ko', 'languageNames.ko', '한국어', 'KO'),
  localeInfo('zh-Hans', 'languageNames.zhHans', '简体中文', 'ZH'),
  localeInfo('zh-Hant', 'languageNames.zhHant', '繁體中文', 'ZH'),
  localeInfo('ar', 'languageNames.ar', 'العربية', 'AR', 'rtl'),
  localeInfo('he', 'languageNames.he', 'עברית', 'HE', 'rtl'),
];

// Fallback chain for missing translations
const FALLBACK_CHAIN: Record<SupportedLocale, SupportedLocale[]> = {
  'en-US': [],
  'en-GB': ['en-US'],
  es: ['en-US'],
  fr: ['en-US'],
  de: ['en-US'],
  ja: ['en-US'],
  ko: ['en-US'],
  'zh-Hans': ['en-US'],
  'zh-Hant': ['zh-Hans', 'en-US'],
  ar: ['en-US'],
  he: ['en-US'],
};

// ============================================================================
// STATE
// ============================================================================

let currentLocale: SupportedLocale = DEFAULT_LOCALE;
const loadedTranslations: Map<SupportedLocale, Translations> = new Map();
const loadedPanelLocales: Set<SupportedLocale> = new Set();
const panelLoadInFlight: Map<SupportedLocale, Promise<void>> = new Map();
const localeChangeListeners: Set<(locale: SupportedLocale) => void> = new Set();

// ============================================================================
// LOCALE DETECTION
// ============================================================================

/**
 * Normalize a language code to a supported locale
 */
function normalizeLocale(langCode: string): SupportedLocale | null {
  const normalized = langCode.toLowerCase().trim();

  // Direct match
  if (SUPPORTED_LOCALES.some((l) => l.code === normalized)) {
    return normalized as SupportedLocale;
  }

  // Check language map
  if (LANGUAGE_MAP[normalized]) {
    return LANGUAGE_MAP[normalized];
  }

  // Try base language
  const baseLang = normalized.split('-')[0];
  if (baseLang && LANGUAGE_MAP[baseLang]) {
    return LANGUAGE_MAP[baseLang];
  }

  return null;
}

/**
 * Get locale from URL parameter (?lang=es)
 */
function getLocaleFromURL(): SupportedLocale | null {
  const langParam = new URLSearchParams(window.location.search).get('lang');
  return langParam ? normalizeLocale(langParam) : null;
}

/**
 * Get locale from localStorage
 */
function getPersistedLocale(): SupportedLocale | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && SUPPORTED_LOCALES.some((l) => l.code === stored)) {
      return stored as SupportedLocale;
    }
  } catch {
    // localStorage might be disabled
  }
  return null;
}

/**
 * Get locale from browser's navigator.languages
 */
function getLocaleFromBrowser(): SupportedLocale | null {
  if (navigator.languages) {
    for (const lang of navigator.languages) {
      const locale = normalizeLocale(lang);
      if (locale) return locale;
    }
  }
  return navigator.language ? normalizeLocale(navigator.language) : null;
}

/**
 * Detect the best locale for the user
 */
export function detectLocale(): SupportedLocale {
  return getLocaleFromURL() || getPersistedLocale() || getLocaleFromBrowser() || DEFAULT_LOCALE;
}

// ============================================================================
// TRANSLATION LOADING
// ============================================================================

/**
 * Load core shell translations for a locale (and its fallback chain).
 * Lazy panel namespaces are loaded separately via `ensurePanelTranslations()`.
 */
async function loadTranslations(locale: SupportedLocale): Promise<void> {
  if (!loadedTranslations.has(locale)) {
    try {
      const core = await loadCoreTranslationsChunk(locale);
      loadedTranslations.set(locale, { ...core });
    } catch {
      log.warn(`Failed to load translations for ${locale}, using fallback`);
      for (const fallback of FALLBACK_CHAIN[locale] || []) {
        if (loadedTranslations.has(fallback)) {
          loadedTranslations.set(locale, { ...loadedTranslations.get(fallback)! });
          return;
        }
      }
      if (locale !== 'en-US' && !loadedTranslations.has('en-US')) {
        try {
          const enCore = await loadCoreTranslationsChunk('en-US');
          loadedTranslations.set('en-US', { ...enCore });
          loadedTranslations.set(locale, { ...enCore });
        } catch {
          loadedTranslations.set(locale, {});
        }
      }
    }
  }
  for (const fallback of FALLBACK_CHAIN[locale] || []) {
    if (!loadedTranslations.has(fallback)) {
      await loadTranslations(fallback);
    }
  }
}

/**
 * Load lazy panel translation namespaces for the active locale (and its
 * fallback chain) and merge them into the in-memory translation tables.
 */
export async function ensurePanelTranslations(locale: SupportedLocale = currentLocale): Promise<void> {
  const chain: SupportedLocale[] = [locale, ...(FALLBACK_CHAIN[locale] || [])];
  await Promise.all(chain.map((loc) => loadPanelsForLocale(loc)));
}

function loadPanelsForLocale(locale: SupportedLocale): Promise<void> {
  if (loadedPanelLocales.has(locale)) return Promise.resolve();
  const pending = panelLoadInFlight.get(locale);
  if (pending) return pending;
  const p = loadPanelTranslationsChunks(locale)
    .then((panels) => {
      const existing = loadedTranslations.get(locale) ?? {};
      loadedTranslations.set(locale, { ...existing, ...panels });
      loadedPanelLocales.add(locale);
    })
    .catch(() => {
      log.warn(`Failed to load panel translations for ${locale}`);
    })
    .finally(() => {
      panelLoadInFlight.delete(locale);
    });
  panelLoadInFlight.set(locale, p);
  return p;
}

// ============================================================================
// LOCALE MANAGEMENT
// ============================================================================

/**
 * Get the current locale
 */
export function getLocale(): SupportedLocale {
  return currentLocale;
}

/**
 * Get locale info for the current or specified locale
 */
export function getLocaleInfo(locale: SupportedLocale = currentLocale): LocaleInfo {
  const found = SUPPORTED_LOCALES.find((l) => l.code === locale);
  // Fallback to en-US which is always first (guaranteed to exist)
  return found ?? SUPPORTED_LOCALES[0]!;
}

/**
 * Check if current locale is RTL
 */
export function isRTL(): boolean {
  return RTL_LOCALES.includes(currentLocale);
}

/**
 * Get text direction for current locale
 */
export function getDirection(): TextDirection {
  return isRTL() ? 'rtl' : 'ltr';
}

/**
 * Set the current locale
 *
 * @param locale - The locale to set
 * @param options - Options for locale change behavior
 * @param options.reload - Whether to reload the page (default: true for user-initiated changes)
 */
export async function setLocale(
  locale: SupportedLocale,
  options: { reload?: boolean; includePanels?: boolean } = {}
): Promise<void> {
  const { reload = true, includePanels = import.meta.env.MODE === 'test' } = options;

  await loadTranslations(locale);
  if (includePanels) {
    await ensurePanelTranslations(locale);
  }

  const previousLocale = currentLocale;
  currentLocale = locale;

  // Persist preference
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // localStorage might be disabled
  }

  // Update document direction
  document.documentElement.lang = locale;
  document.documentElement.dir = getDirection();

  // Add/remove RTL class
  if (isRTL()) {
    document.documentElement.classList.add('rtl');
    document.documentElement.classList.remove('ltr');
  } else {
    document.documentElement.classList.add('ltr');
    document.documentElement.classList.remove('rtl');
  }

  // Handle locale change
  if (previousLocale !== locale) {
    // Notify listeners first (for any cleanup/prep)
    localeChangeListeners.forEach((listener) => listener(locale));

    if (reload) {
      // Reload page to re-render all UI with new translations
      // This is the most reliable approach since 70+ components use t()
      // and don't individually subscribe to locale changes
      log.info(`Locale changed from ${previousLocale} to ${locale}, reloading page`);
      window.location.reload();
    } else {
      // No reload - dispatch DOM event for reactive UI components
      // This enables voice-triggered language changes without disconnecting
      log.info(`Locale changed from ${previousLocale} to ${locale} (no reload)`);
      window.dispatchEvent(
        new CustomEvent('ferni:locale-changed', {
          detail: {
            locale,
            previousLocale,
            direction: getDirection(),
          },
        })
      );
    }
  }
}

/**
 * Subscribe to locale changes
 */
export function onLocaleChange(listener: (locale: SupportedLocale) => void): () => void {
  localeChangeListeners.add(listener);
  return () => localeChangeListeners.delete(listener);
}

// ============================================================================
// TRANSLATION FUNCTION
// ============================================================================

/**
 * Placeholder strings are treated as missing so we fall back to en-US.
 */
function isUsableTranslation(value: string | undefined): value is string {
  if (!value) return false;
  return !value.startsWith('[NEEDS_TRANSLATION]');
}

/**
 * Get a nested value from an object using dot notation
 */
function getNestedValue(obj: Translations, path: string): string | undefined {
  const keys = path.split('.');
  let current: unknown = obj;

  for (const key of keys) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current === 'object' && key in current) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }

  return typeof current === 'string' ? current : undefined;
}

/**
 * Translate only when every placeholder gets a non-blank param; otherwise
 * null. For text worthless without its data, such as a toast built from a
 * server payload: callers skip it instead of showing half a sentence.
 */
export function tIfComplete(key: string, params: TranslationParams): string | null {
  const template = lookupTemplate(key);
  return template !== undefined && hasEveryParam(template, params) ? interpolate(template, params) : null;
}

/**
 * Translate a key to the current locale
 *
 * @param key - Dot-notation path to translation (e.g., 'common.today')
 * @param params - Optional interpolation parameters
 * @returns Translated string, or key if not found
 *
 * @example
 * t('common.today') // "Today"
 * t('time.minutesAgo', { n: 5 }) // "5 minutes ago"
 */
export function t(
  key: string,
  paramsOrFallback?: TranslationParams | string,
  fallbackOrParams?: string | TranslationParams
): string {
  // Handle overloaded signatures:
  // t(key)
  // t(key, params)
  // t(key, fallback)
  // t(key, params, fallback)
  // t(key, fallback, params) - legacy pattern used in codebase
  let params: TranslationParams | undefined;
  let fallback: string | undefined;

  if (typeof paramsOrFallback === 'string') {
    // t(key, 'fallback text') or t(key, 'fallback', { params })
    fallback = paramsOrFallback;
    if (typeof fallbackOrParams === 'object') {
      params = fallbackOrParams;
    }
  } else if (typeof paramsOrFallback === 'object') {
    // t(key, { params }) or t(key, { params }, 'fallback')
    params = paramsOrFallback;
    if (typeof fallbackOrParams === 'string') {
      fallback = fallbackOrParams;
    }
  }

  const template = lookupTemplate(key);
  if (template !== undefined) return interpolate(template, params);

  // Return fallback text or key if nothing found
  if (fallback) {
    return interpolate(fallback, params);
  }
  log.warn(`Missing translation: ${key}`);
  return key;
}

/** The raw string for a key: current locale, its fallback chain, then en-US. */
function lookupTemplate(key: string): string | undefined {
  for (const locale of [currentLocale, ...(FALLBACK_CHAIN[currentLocale] || []), 'en-US' as const]) {
    const translations = loadedTranslations.get(locale);
    // Skip [NEEDS_TRANSLATION] placeholders.
    const value = translations ? getNestedValue(translations, key) : undefined;
    if (isUsableTranslation(value)) return value;
  }
  return undefined;
}

// ============================================================================
// FORMAT UTILITIES
// ============================================================================

/**
 * Format a number according to the current locale
 */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(currentLocale, options).format(value);
}

/**
 * Format a currency value according to the current locale
 */
export function formatCurrency(
  value: number,
  currency?: string,
  options?: Partial<Intl.NumberFormatOptions>
): string {
  const currencyCode = currency || LOCALE_CURRENCY[currentLocale] || 'USD';
  return new Intl.NumberFormat(currentLocale, {
    style: 'currency',
    currency: currencyCode,
    ...options,
  }).format(value);
}

/**
 * Format a date according to the current locale
 */
export function formatDate(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(currentLocale, options).format(date);
}

/**
 * Format a relative time (e.g., "5 minutes ago")
 */
export function formatRelativeTime(date: Date, baseDate: Date = new Date()): string {
  const diff = baseDate.getTime() - date.getTime();
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  const rtf = new Intl.RelativeTimeFormat(currentLocale, { numeric: 'auto' });

  if (seconds < 60) {
    return t('time.justNow');
  } else if (minutes < 60) {
    return rtf.format(-minutes, 'minute');
  } else if (hours < 24) {
    return rtf.format(-hours, 'hour');
  } else if (days === 1) {
    return t('time.yesterday');
  } else {
    return rtf.format(-days, 'day');
  }
}

// ============================================================================
// INITIALIZATION
// ============================================================================

/**
 * Initialize i18n with detected locale
 * Note: Uses reload: false since this is initial setup, not a user-initiated change
 */
export async function initI18n(): Promise<void> {
  const detected = detectLocale();
  await setLocale(detected, { reload: false });
}

/**
 * Check if i18n is initialized
 */
export function isInitialized(): boolean {
  return loadedTranslations.has(currentLocale);
}
