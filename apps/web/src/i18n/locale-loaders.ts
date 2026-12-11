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
  'en-US': () => import('./locales/en-US.json?part=core'),
  'en-GB': () => import('./locales/en-GB.json?part=core'),
  es: () => import('./locales/es.json?part=core'),
  fr: () => import('./locales/fr.json?part=core'),
  de: () => import('./locales/de.json?part=core'),
  ja: () => import('./locales/ja.json?part=core'),
  ko: () => import('./locales/ko.json?part=core'),
  'zh-Hans': () => import('./locales/zh-Hans.json?part=core'),
  'zh-Hant': () => import('./locales/zh-Hant.json?part=core'),
  ar: () => import('./locales/ar.json?part=core'),
  he: () => import('./locales/he.json?part=core'),
};

const PANEL_LOADERS: Record<LocaleCode, () => Promise<[ChunkMod, ChunkMod]>> = {
  'en-US': () =>
    Promise.all([
      import('./locales/en-US.json?part=panels-1'),
      import('./locales/en-US.json?part=panels-2'),
    ]),
  'en-GB': () =>
    Promise.all([
      import('./locales/en-GB.json?part=panels-1'),
      import('./locales/en-GB.json?part=panels-2'),
    ]),
  es: () =>
    Promise.all([
      import('./locales/es.json?part=panels-1'),
      import('./locales/es.json?part=panels-2'),
    ]),
  fr: () =>
    Promise.all([
      import('./locales/fr.json?part=panels-1'),
      import('./locales/fr.json?part=panels-2'),
    ]),
  de: () =>
    Promise.all([
      import('./locales/de.json?part=panels-1'),
      import('./locales/de.json?part=panels-2'),
    ]),
  ja: () =>
    Promise.all([
      import('./locales/ja.json?part=panels-1'),
      import('./locales/ja.json?part=panels-2'),
    ]),
  ko: () =>
    Promise.all([
      import('./locales/ko.json?part=panels-1'),
      import('./locales/ko.json?part=panels-2'),
    ]),
  'zh-Hans': () =>
    Promise.all([
      import('./locales/zh-Hans.json?part=panels-1'),
      import('./locales/zh-Hans.json?part=panels-2'),
    ]),
  'zh-Hant': () =>
    Promise.all([
      import('./locales/zh-Hant.json?part=panels-1'),
      import('./locales/zh-Hant.json?part=panels-2'),
    ]),
  ar: () =>
    Promise.all([
      import('./locales/ar.json?part=panels-1'),
      import('./locales/ar.json?part=panels-2'),
    ]),
  he: () =>
    Promise.all([
      import('./locales/he.json?part=panels-1'),
      import('./locales/he.json?part=panels-2'),
    ]),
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
