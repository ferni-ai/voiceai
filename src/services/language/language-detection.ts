/**
 * Lightweight local language detection, utterance accumulation, and name parsing.
 *
 * @module services/language/language-detection
 */

import { LANGUAGE_CONFIGS } from './language-configs.js';
import type { LanguageDetectionResult, SupportedLanguage } from './language-types.js';

const LANGUAGE_INDICATORS: Record<string, RegExp[]> = {
  es: [
    /\b(hola|gracias|por favor|buenos días|qué tal|cómo estás)\b/i,
    /\b(necesito|quiero|puedo|tengo|estoy|vamos)\b/i,
    /[áéíóúüñ¿¡]/,
  ],
  fr: [
    /\b(bonjour|merci|s'il vous plaît|comment allez-vous|je suis|c'est)\b/i,
    /\b(oui|non|peut-être|d'accord|alors|donc)\b/i,
    /[àâäéèêëïîôùûüÿœæç]/,
  ],
  de: [
    /\b(hallo|danke|bitte|guten tag|wie geht es|ich bin)\b/i,
    /\b(ja|nein|vielleicht|aber|und|oder|nicht)\b/i,
    /[äöüß]/,
  ],
  it: [
    /\b(ciao|grazie|prego|buongiorno|come stai|sono)\b/i,
    /\b(sì|no|forse|però|perché|quando)\b/i,
    /[àèéìòù]/,
  ],
  pt: [
    /\b(olá|obrigado|por favor|bom dia|como vai|eu sou)\b/i,
    /\b(sim|não|talvez|mas|porque|quando)\b/i,
    /[àáâãéêíóôõú]/,
  ],
  ja: [/[\u3040-\u309f\u30a0-\u30ff]/, /[\u4e00-\u9faf]/],
  ko: [/[\uac00-\ud7af\u1100-\u11ff]/],
  zh: [/[\u4e00-\u9fff]/, /[\u3400-\u4dbf]/],
  hi: [/[\u0900-\u097f]/],
  ar: [/[\u0600-\u06ff]/],
  ru: [/[\u0400-\u04ff]/, /\b(привет|спасибо|пожалуйста|да|нет)\b/i],
};

const LANGUAGE_NAME_MAP: Record<string, SupportedLanguage> = {
  english: 'en',
  'american english': 'en-US',
  'british english': 'en-GB',
  'australian english': 'en-AU',
  'indian english': 'en-IN',
  american: 'en-US',
  british: 'en-GB',
  australian: 'en-AU',
  spanish: 'es',
  español: 'es',
  espanol: 'es',
  'mexican spanish': 'es-MX',
  castellano: 'es-ES',
  castilian: 'es-ES',
  french: 'fr',
  français: 'fr',
  francais: 'fr',
  german: 'de',
  deutsch: 'de',
  italian: 'it',
  italiano: 'it',
  portuguese: 'pt',
  português: 'pt',
  portugues: 'pt',
  'brazilian portuguese': 'pt-BR',
  brazilian: 'pt-BR',
  japanese: 'ja',
  日本語: 'ja',
  korean: 'ko',
  한국어: 'ko',
  chinese: 'zh',
  mandarin: 'zh',
  中文: 'zh',
  'simplified chinese': 'zh-CN',
  hindi: 'hi',
  हिन्दी: 'hi',
  arabic: 'ar',
  العربية: 'ar',
  russian: 'ru',
  русский: 'ru',
  dutch: 'nl',
  nederlands: 'nl',
  polish: 'pl',
  polski: 'pl',
  turkish: 'tr',
  türkçe: 'tr',
  swedish: 'sv',
  svenska: 'sv',
};

const utteranceBuffers = new Map<string, string[]>();

/**
 * Detect language from text using pattern matching.
 */
export function detectLanguageFromText(text: string): LanguageDetectionResult {
  const normalized = text.toLowerCase().trim();
  const scores: Record<string, number> = {};

  for (const [lang, patterns] of Object.entries(LANGUAGE_INDICATORS)) {
    let score = 0;
    for (const pattern of patterns) {
      if (pattern.test(normalized)) {
        score += 0.3;
      }
    }
    if (score > 0) {
      scores[lang] = Math.min(score, 1);
    }
  }

  if (Object.keys(scores).length === 0) {
    return {
      detectedLanguage: 'en',
      confidence: 0.5,
      sampleText: text.slice(0, 50),
    };
  }

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [topLang, topScore] = sorted[0];

  return {
    detectedLanguage: topLang as SupportedLanguage,
    confidence: topScore,
    alternativeLanguages: sorted.slice(1, 3).map(([lang, score]) => ({
      language: lang as SupportedLanguage,
      confidence: score,
    })),
    sampleText: text.slice(0, 50),
  };
}

/**
 * Accumulate utterances and detect language over multiple turns.
 */
export function accumulateForDetection(
  sessionId: string,
  transcript: string
): LanguageDetectionResult | null {
  let buffer = utteranceBuffers.get(sessionId);
  if (!buffer) {
    buffer = [];
    utteranceBuffers.set(sessionId, buffer);
  }

  buffer.push(transcript);
  if (buffer.length < 2) {
    return null;
  }

  const detection = detectLanguageFromText(buffer.join(' '));
  if (detection.confidence >= 0.7 || buffer.length >= 5) {
    utteranceBuffers.delete(sessionId);
    return detection;
  }

  return null;
}

/**
 * Clear utterance buffer for a session.
 */
export function clearUtteranceBuffer(sessionId: string): void {
  utteranceBuffers.delete(sessionId);
}

/**
 * Parse a language name (from voice command) to language code.
 */
export function parseLanguageName(name: string): SupportedLanguage | null {
  const normalized = name.toLowerCase().trim();

  if (normalized in LANGUAGE_NAME_MAP) {
    return LANGUAGE_NAME_MAP[normalized];
  }
  if (normalized in LANGUAGE_CONFIGS) {
    return normalized as SupportedLanguage;
  }

  for (const [key, code] of Object.entries(LANGUAGE_NAME_MAP)) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return code;
    }
  }

  return null;
}
