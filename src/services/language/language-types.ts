/**
 * Shared types for the Language Service.
 *
 * @module services/language/language-types
 */

// ============================================================================
// TYPES
// ============================================================================

/**
 * Supported language codes (BCP-47 format)
 */
export type SupportedLanguage =
  | 'en' // English (default)
  | 'en-US' // American English
  | 'en-GB' // British English
  | 'en-AU' // Australian English
  | 'en-IN' // Indian English
  | 'es' // Spanish
  | 'es-ES' // Castilian Spanish
  | 'es-MX' // Mexican Spanish
  | 'fr' // French
  | 'fr-FR' // French (France)
  | 'de' // German
  | 'de-DE' // German (Germany)
  | 'it' // Italian
  | 'pt' // Portuguese
  | 'pt-BR' // Brazilian Portuguese
  | 'ja' // Japanese
  | 'ko' // Korean
  | 'zh' // Chinese (Mandarin)
  | 'zh-CN' // Simplified Chinese
  | 'hi' // Hindi
  | 'ar' // Arabic
  | 'ru' // Russian
  | 'nl' // Dutch
  | 'pl' // Polish
  | 'tr' // Turkish
  | 'sv'; // Swedish;

/**
 * Language configuration for a session
 */
export interface LanguageConfig {
  /** Primary spoken language */
  spokenLanguage: SupportedLanguage;
  /** Language for STT (inputAudioTranscription) */
  sttLanguage: string;
  /** Language for TTS (Cartesia) */
  ttsLanguage: string;
  /** Cartesia voice ID override for this language (optional) */
  ttsVoiceId?: string;
  /** Display name for UI */
  displayName: string;
  /** Native name (in that language) */
  nativeName: string;
  /** Whether this language is fully supported */
  fullySupported: boolean;
}

/**
 * Language detection result
 */
export interface LanguageDetectionResult {
  detectedLanguage: SupportedLanguage;
  confidence: number;
  alternativeLanguages?: Array<{ language: SupportedLanguage; confidence: number }>;
  sampleText?: string;
}

/**
 * Session language state
 */
export interface SessionLanguageState {
  /** Current active language */
  currentLanguage: SupportedLanguage;
  /** User's preferred language (from profile) */
  preferredLanguage?: SupportedLanguage;
  /** Whether language was auto-detected this session */
  autoDetected: boolean;
  /** Detection confidence (0-1) */
  detectionConfidence?: number;
  /** Number of utterances analyzed */
  utterancesAnalyzed: number;
  /** Timestamp when language was set/detected */
  lastUpdated: Date;
}
