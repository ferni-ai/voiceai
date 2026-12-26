/**
 * Language Service
 *
 * Manages session language state, Firestore user preferences, Cartesia/Gemini
 * STT/TTS configuration, and the high-level `languageService()` facade.
 *
 * @module services/language/language-service
 */

import { createLogger } from '../../utils/safe-logger.js';
import { isSharedPlaceholderId } from '../../utils/synthetic-user.js';
import { forgetCallStartReads, readUserDocOnce } from '../../utils/call-start-reads.js';
import { canSpeakLanguageLive, languageNotLiveMessage } from './live-capability.js';
import {
  LANGUAGE_CONFIGS,
  getLanguageConfig,
  getSupportedLanguagesList,
} from './language-configs.js';
import {
  accumulateForDetection,
  clearUtteranceBuffer,
  detectLanguageFromText,
  parseLanguageName,
} from './language-detection.js';
import type {
  LanguageConfig,
  LanguageDetectionResult,
  SessionLanguageState,
  SupportedLanguage,
} from './language-types.js';

export type { LanguageConfig, LanguageDetectionResult, SessionLanguageState, SupportedLanguage };
export {
  LANGUAGE_CONFIGS,
  accumulateForDetection,
  clearUtteranceBuffer,
  detectLanguageFromText,
  getLanguageConfig,
  getSupportedLanguagesList,
  parseLanguageName,
};

const log = createLogger({ module: 'LanguageService' });

const sessionLanguageStates = new Map<string, SessionLanguageState>();
const userLanguagePreferences = new Map<string, SupportedLanguage>();

export function getSessionLanguage(sessionId: string): SupportedLanguage {
  const state = sessionLanguageStates.get(sessionId);
  return state?.currentLanguage ?? 'en';
}

export function getSessionLanguageState(sessionId: string): SessionLanguageState | null {
  return sessionLanguageStates.get(sessionId) ?? null;
}

export function initializeSessionLanguage(
  sessionId: string,
  userId?: string,
  preferredLanguage?: SupportedLanguage
): SessionLanguageState {
  let language = preferredLanguage;
  if (!language && userId !== undefined && userId.length > 0 && !isSharedPlaceholderId(userId)) {
    language = userLanguagePreferences.get(userId);
  }
  language = language ?? 'en';

  const state: SessionLanguageState = {
    currentLanguage: language,
    preferredLanguage: language,
    autoDetected: false,
    utterancesAnalyzed: 0,
    lastUpdated: new Date(),
  };

  sessionLanguageStates.set(sessionId, state);
  log.info({ sessionId, userId, language }, '🌍 Session language initialized');
  return state;
}

export function setSessionLanguage(
  sessionId: string,
  language: SupportedLanguage,
  userId?: string
): LanguageConfig {
  const config = getLanguageConfig(language);

  const state: SessionLanguageState = {
    currentLanguage: language,
    preferredLanguage: language,
    autoDetected: false,
    utterancesAnalyzed: sessionLanguageStates.get(sessionId)?.utterancesAnalyzed ?? 0,
    lastUpdated: new Date(),
  };

  sessionLanguageStates.set(sessionId, state);

  if (userId !== undefined && userId.length > 0 && !isSharedPlaceholderId(userId)) {
    userLanguagePreferences.set(userId, language);
  }

  log.info(
    { sessionId, userId, language, displayName: config.displayName },
    '🌍 Session language set'
  );
  return config;
}

export function updateDetectedLanguage(
  sessionId: string,
  detection: LanguageDetectionResult
): boolean {
  const state = sessionLanguageStates.get(sessionId);
  if (!state) {
    log.warn({ sessionId }, 'No session state for language detection update');
    return false;
  }

  if (detection.confidence < 0.7) {
    log.debug(
      { sessionId, confidence: detection.confidence, detected: detection.detectedLanguage },
      'Language detection confidence too low'
    );
    state.utterancesAnalyzed++;
    return false;
  }

  if (!state.autoDetected && state.utterancesAnalyzed < 3) {
    state.currentLanguage = detection.detectedLanguage;
    state.autoDetected = true;
    state.detectionConfidence = detection.confidence;
    state.utterancesAnalyzed++;
    state.lastUpdated = new Date();

    log.info(
      {
        sessionId,
        detected: detection.detectedLanguage,
        confidence: detection.confidence.toFixed(2),
      },
      '🌍 Language auto-detected'
    );
    return true;
  }

  state.utterancesAnalyzed++;
  return false;
}

export function clearSessionLanguage(sessionId: string): void {
  sessionLanguageStates.delete(sessionId);
}

export async function persistUserLanguagePreference(
  userId: string,
  language: SupportedLanguage
): Promise<void> {
  try {
    const { getFirestoreDb } = await import('../superhuman/firestore-utils.js');
    const db = isSharedPlaceholderId(userId) ? null : getFirestoreDb();
    if (!db) {
      log.warn({ userId }, 'Language not persisted: no Firestore, or a shared placeholder id');
      return;
    }

    await db
      .collection('bogle_users')
      .doc(userId)
      .set(
        {
          preferences: {
            spokenLanguage: language,
            languageUpdatedAt: new Date().toISOString(),
          },
        },
        { merge: true }
      );

    userLanguagePreferences.set(userId, language);
    forgetCallStartReads(userId);
    log.info({ userId, language }, '💾 User language preference saved');
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to persist language preference');
  }
}

export async function loadUserLanguagePreference(
  userId: string
): Promise<SupportedLanguage | null> {
  if (!isSharedPlaceholderId(userId)) {
    const cached = userLanguagePreferences.get(userId);
    if (cached !== undefined) return cached;
  }

  try {
    const { getFirestoreDb } = await import('../superhuman/firestore-utils.js');
    const db = isSharedPlaceholderId(userId) ? null : getFirestoreDb();
    if (!db) return null;

    const ref = db.collection('bogle_users').doc(userId);
    const data = await readUserDocOnce(userId, ref);
    const prefs = data?.preferences as { spokenLanguage?: unknown } | undefined;
    const rawLang = prefs?.spokenLanguage;
    const language = typeof rawLang === 'string' ? (rawLang as SupportedLanguage) : undefined;
    if (language !== undefined && language in LANGUAGE_CONFIGS) {
      userLanguagePreferences.set(userId, language);
      return language;
    }
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to load language preference');
  }

  return null;
}

export function getTtsLanguageForSession(sessionId: string): string {
  return getLanguageConfig(getSessionLanguage(sessionId)).ttsLanguage;
}

export function getSttLanguageForSession(sessionId: string): string {
  return getLanguageConfig(getSessionLanguage(sessionId)).sttLanguage;
}

async function setUserLanguageAction(
  userId: string,
  languageCode: string,
  sessionId?: string
): Promise<{ success: boolean; confirmationMessage?: string; error?: string }> {
  try {
    const parsed = parseLanguageName(languageCode);
    if (!parsed) {
      return {
        success: false,
        error: `I'm not sure which language ${languageCode} is. Could you say it another way?`,
      };
    }

    const effectiveSessionId = sessionId !== undefined && sessionId.length > 0 ? sessionId : userId;
    setSessionLanguage(effectiveSessionId, parsed, userId);
    log.info(
      { userId, sessionId: effectiveSessionId, language: parsed },
      '🌍 Language set via service API'
    );

    await persistUserLanguagePreference(userId, parsed);
    const config = getLanguageConfig(parsed);
    return {
      success: true,
      confirmationMessage: canSpeakLanguageLive(parsed)
        ? `Perfect! I'll speak ${config.displayName} now.`
        : languageNotLiveMessage(config.displayName),
    };
  } catch (error) {
    log.error({ error: String(error), userId, languageCode }, 'Failed to set language');
    return { success: false, error: 'Something went wrong. Try again?' };
  }
}

async function getCurrentUserLanguage(
  userId: string
): Promise<{ code: string; displayName: string }> {
  const sessionLang = isSharedPlaceholderId(userId) ? 'en-US' : getSessionLanguage(userId);
  if (sessionLang !== 'en-US') {
    const config = getLanguageConfig(sessionLang);
    return { code: sessionLang, displayName: config.displayName };
  }

  const persistedLang = await loadUserLanguagePreference(userId);
  if (persistedLang) {
    const config = getLanguageConfig(persistedLang);
    return { code: persistedLang, displayName: config.displayName };
  }

  return { code: 'en-US', displayName: 'English' };
}

async function listSupportedLanguageDetails(): Promise<
  Array<{ code: string; displayName: string; nativeName: string }>
> {
  const details = await Promise.resolve(
    getSupportedLanguagesList().map((lang) => {
      const config = getLanguageConfig(lang.code);
      return {
        code: lang.code,
        displayName: config.displayName,
        nativeName: config.nativeName,
      };
    })
  );
  return details;
}

const languageServiceSingleton = {
  setLanguage: setUserLanguageAction,
  getSupportedLanguages: listSupportedLanguageDetails,
  getCurrentLanguage: getCurrentUserLanguage,
  clearSession(sessionId: string): void {
    clearSessionLanguage(sessionId);
    clearUtteranceBuffer(sessionId);
  },
  getSessionLanguage,
  getSessionLanguageState,
  initializeSessionLanguage,
  setSessionLanguage,
  updateDetectedLanguage,
  clearSessionLanguage,
  getLanguageConfig,
  getSupportedLanguagesList,
  detectLanguageFromText,
  accumulateForDetection,
  clearUtteranceBuffer,
  parseLanguageName,
  persistUserLanguagePreference,
  loadUserLanguagePreference,
  getTtsLanguageForSession,
  getSttLanguageForSession,
};

export function languageService(): typeof languageServiceSingleton {
  return languageServiceSingleton;
}

export default languageService;
