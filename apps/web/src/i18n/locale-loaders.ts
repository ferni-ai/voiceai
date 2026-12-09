/**
 * Code-split dynamic loaders for per-locale translation chunks.
 *
 * Each locale is split by `apps/web/scripts/i18n-split-plugin.ts` into:
 * - `core`: namespaces needed for initial shell + voice call (~75 KB raw)
 * - `panels-1`, `panels-2`: lazy panel namespaces (~140 KB raw each)
 *
 * @module i18n/locale-loaders
 */

export type LocaleCode =
  | 'en-US'
  | 'en-GB'
  | 'es'
  | 'fr'
  | 'de'
  | 'ja'
  | 'ko'
  | 'zh-Hans'
  | 'zh-Hant'
  | 'ar'
  | 'he';

export interface TranslationsMap {
  [key: string]: string | string[] | TranslationsMap;
}

type ChunkMod = { default: unknown };

const CORE_LOADERS: Record<LocaleCode, () => Promise<ChunkMod>> = {
  'en-US': () => import('./locales/en-US.core.json'),
  'en-GB': () => import('./locales/en-GB.core.json'),
  es: () => import('./locales/es.core.json'),
  fr: () => import('./locales/fr.core.json'),
  de: () => import('./locales/de.core.json'),
  ja: () => import('./locales/ja.core.json'),
  ko: () => import('./locales/ko.core.json'),
  'zh-Hans': () => import('./locales/zh-Hans.core.json'),
  'zh-Hant': () => import('./locales/zh-Hant.core.json'),
  ar: () => import('./locales/ar.core.json'),
  he: () => import('./locales/he.core.json'),
};

const PANEL_LOADERS: Record<LocaleCode, () => Promise<[ChunkMod, ChunkMod]>> = {
  'en-US': () =>
    Promise.all([import('./locales/en-US.panels-1.json'), import('./locales/en-US.panels-2.json')]),
  'en-GB': () =>
    Promise.all([import('./locales/en-GB.panels-1.json'), import('./locales/en-GB.panels-2.json')]),
  es: () =>
    Promise.all([import('./locales/es.panels-1.json'), import('./locales/es.panels-2.json')]),
  fr: () =>
    Promise.all([import('./locales/fr.panels-1.json'), import('./locales/fr.panels-2.json')]),
  de: () =>
    Promise.all([import('./locales/de.panels-1.json'), import('./locales/de.panels-2.json')]),
  ja: () =>
    Promise.all([import('./locales/ja.panels-1.json'), import('./locales/ja.panels-2.json')]),
  ko: () =>
    Promise.all([import('./locales/ko.panels-1.json'), import('./locales/ko.panels-2.json')]),
  'zh-Hans': () =>
    Promise.all([
      import('./locales/zh-Hans.panels-1.json'),
      import('./locales/zh-Hans.panels-2.json'),
    ]),
  'zh-Hant': () =>
    Promise.all([
      import('./locales/zh-Hant.panels-1.json'),
      import('./locales/zh-Hant.panels-2.json'),
    ]),
  ar: () =>
    Promise.all([import('./locales/ar.panels-1.json'), import('./locales/ar.panels-2.json')]),
  he: () =>
    Promise.all([import('./locales/he.panels-1.json'), import('./locales/he.panels-2.json')]),
};

export async function loadCoreTranslationsChunk(locale: LocaleCode): Promise<TranslationsMap> {
  const mod = await CORE_LOADERS[locale]();
  return mod.default as TranslationsMap;
}

export async function loadPanelTranslationsChunks(locale: LocaleCode): Promise<TranslationsMap> {
  const [p1, p2] = await PANEL_LOADERS[locale]();
  return { ...(p1.default as TranslationsMap), ...(p2.default as TranslationsMap) };
}

export const LANGUAGE_MAP: Record<string, LocaleCode> = {
  en: 'en-US',
  'en-us': 'en-US',
  'en-gb': 'en-GB',
  'en-au': 'en-GB',
  es: 'es',
  'es-es': 'es',
  'es-mx': 'es',
  fr: 'fr',
  'fr-fr': 'fr',
  'fr-ca': 'fr',
  de: 'de',
  'de-de': 'de',
  'de-at': 'de',
  ja: 'ja',
  'ja-jp': 'ja',
  ko: 'ko',
  'ko-kr': 'ko',
  zh: 'zh-Hans',
  'zh-cn': 'zh-Hans',
  'zh-hans': 'zh-Hans',
  'zh-tw': 'zh-Hant',
  'zh-hk': 'zh-Hant',
  'zh-hant': 'zh-Hant',
  ar: 'ar',
  'ar-sa': 'ar',
  he: 'he',
  'he-il': 'he',
  iw: 'he',
};

export const LOCALE_CURRENCY: Record<LocaleCode, string> = {
  'en-US': 'USD',
  'en-GB': 'GBP',
  es: 'EUR',
  fr: 'EUR',
  de: 'EUR',
  ja: 'JPY',
  ko: 'KRW',
  'zh-Hans': 'CNY',
  'zh-Hant': 'TWD',
  ar: 'SAR',
  he: 'ILS',
};
