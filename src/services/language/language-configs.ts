/**
 * BCP-47 language configuration catalog and lookup helpers.
 *
 * @module services/language/language-configs
 */

import type { LanguageConfig, SupportedLanguage } from './language-types.js';

/**
 * Full language configuration map
 */
export const LANGUAGE_CONFIGS: Record<string, LanguageConfig> = {
  en: {
    spokenLanguage: 'en',
    sttLanguage: 'en-US',
    ttsLanguage: 'en',
    displayName: 'English',
    nativeName: 'English',
    fullySupported: true,
  },
  'en-US': {
    spokenLanguage: 'en-US',
    sttLanguage: 'en-US',
    ttsLanguage: 'en',
    displayName: 'American English',
    nativeName: 'American English',
    fullySupported: true,
  },
  'en-GB': {
    spokenLanguage: 'en-GB',
    sttLanguage: 'en-GB',
    ttsLanguage: 'en',
    displayName: 'British English',
    nativeName: 'British English',
    fullySupported: true,
  },
  'en-AU': {
    spokenLanguage: 'en-AU',
    sttLanguage: 'en-AU',
    ttsLanguage: 'en',
    displayName: 'Australian English',
    nativeName: 'Australian English',
    fullySupported: true,
  },
  'en-IN': {
    spokenLanguage: 'en-IN',
    sttLanguage: 'en-IN',
    ttsLanguage: 'en',
    displayName: 'Indian English',
    nativeName: 'Indian English',
    fullySupported: true,
  },
  es: {
    spokenLanguage: 'es',
    sttLanguage: 'es-ES',
    ttsLanguage: 'es',
    displayName: 'Spanish',
    nativeName: 'Español',
    fullySupported: true,
  },
  'es-ES': {
    spokenLanguage: 'es-ES',
    sttLanguage: 'es-ES',
    ttsLanguage: 'es',
    displayName: 'Spanish (Spain)',
    nativeName: 'Español (España)',
    fullySupported: true,
  },
  'es-MX': {
    spokenLanguage: 'es-MX',
    sttLanguage: 'es-MX',
    ttsLanguage: 'es',
    displayName: 'Spanish (Mexico)',
    nativeName: 'Español (México)',
    fullySupported: true,
  },
  fr: {
    spokenLanguage: 'fr',
    sttLanguage: 'fr-FR',
    ttsLanguage: 'fr',
    displayName: 'French',
    nativeName: 'Français',
    fullySupported: true,
  },
  'fr-FR': {
    spokenLanguage: 'fr-FR',
    sttLanguage: 'fr-FR',
    ttsLanguage: 'fr',
    displayName: 'French (France)',
    nativeName: 'Français (France)',
    fullySupported: true,
  },
  de: {
    spokenLanguage: 'de',
    sttLanguage: 'de-DE',
    ttsLanguage: 'de',
    displayName: 'German',
    nativeName: 'Deutsch',
    fullySupported: true,
  },
  'de-DE': {
    spokenLanguage: 'de-DE',
    sttLanguage: 'de-DE',
    ttsLanguage: 'de',
    displayName: 'German (Germany)',
    nativeName: 'Deutsch (Deutschland)',
    fullySupported: true,
  },
  it: {
    spokenLanguage: 'it',
    sttLanguage: 'it-IT',
    ttsLanguage: 'it',
    displayName: 'Italian',
    nativeName: 'Italiano',
    fullySupported: true,
  },
  pt: {
    spokenLanguage: 'pt',
    sttLanguage: 'pt-PT',
    ttsLanguage: 'pt',
    displayName: 'Portuguese',
    nativeName: 'Português',
    fullySupported: true,
  },
  'pt-BR': {
    spokenLanguage: 'pt-BR',
    sttLanguage: 'pt-BR',
    ttsLanguage: 'pt',
    displayName: 'Portuguese (Brazil)',
    nativeName: 'Português (Brasil)',
    fullySupported: true,
  },
  ja: {
    spokenLanguage: 'ja',
    sttLanguage: 'ja-JP',
    ttsLanguage: 'ja',
    displayName: 'Japanese',
    nativeName: '日本語',
    fullySupported: true,
  },
  ko: {
    spokenLanguage: 'ko',
    sttLanguage: 'ko-KR',
    ttsLanguage: 'ko',
    displayName: 'Korean',
    nativeName: '한국어',
    fullySupported: true,
  },
  zh: {
    spokenLanguage: 'zh',
    sttLanguage: 'zh-CN',
    ttsLanguage: 'zh',
    displayName: 'Chinese (Mandarin)',
    nativeName: '中文',
    fullySupported: true,
  },
  'zh-CN': {
    spokenLanguage: 'zh-CN',
    sttLanguage: 'zh-CN',
    ttsLanguage: 'zh',
    displayName: 'Chinese (Simplified)',
    nativeName: '简体中文',
    fullySupported: true,
  },
  hi: {
    spokenLanguage: 'hi',
    sttLanguage: 'hi-IN',
    ttsLanguage: 'hi',
    displayName: 'Hindi',
    nativeName: 'हिन्दी',
    fullySupported: true,
  },
  ar: {
    spokenLanguage: 'ar',
    sttLanguage: 'ar-SA',
    ttsLanguage: 'ar',
    displayName: 'Arabic',
    nativeName: 'العربية',
    fullySupported: false,
  },
  ru: {
    spokenLanguage: 'ru',
    sttLanguage: 'ru-RU',
    ttsLanguage: 'ru',
    displayName: 'Russian',
    nativeName: 'Русский',
    fullySupported: true,
  },
  nl: {
    spokenLanguage: 'nl',
    sttLanguage: 'nl-NL',
    ttsLanguage: 'nl',
    displayName: 'Dutch',
    nativeName: 'Nederlands',
    fullySupported: true,
  },
  pl: {
    spokenLanguage: 'pl',
    sttLanguage: 'pl-PL',
    ttsLanguage: 'pl',
    displayName: 'Polish',
    nativeName: 'Polski',
    fullySupported: true,
  },
  tr: {
    spokenLanguage: 'tr',
    sttLanguage: 'tr-TR',
    ttsLanguage: 'tr',
    displayName: 'Turkish',
    nativeName: 'Türkçe',
    fullySupported: true,
  },
  sv: {
    spokenLanguage: 'sv',
    sttLanguage: 'sv-SE',
    ttsLanguage: 'sv',
    displayName: 'Swedish',
    nativeName: 'Svenska',
    fullySupported: true,
  },
};

/**
 * Get language configuration
 */
export function getLanguageConfig(language: SupportedLanguage): LanguageConfig {
  return LANGUAGE_CONFIGS[language] ?? LANGUAGE_CONFIGS.en;
}

/**
 * Get list of supported languages for voice prompts
 */
export function getSupportedLanguagesList(): Array<{ code: SupportedLanguage; name: string }> {
  return Object.entries(LANGUAGE_CONFIGS)
    .filter(([code]) => !code.includes('-') || code === 'en-US')
    .map(([code, config]) => ({
      code: code as SupportedLanguage,
      name: config.displayName,
    }));
}
