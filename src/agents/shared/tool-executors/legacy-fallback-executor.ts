/**
 * Legacy Fallback Executor
 *
 * Thin dispatcher delegating tools not yet migrated to modular domain executors
 * into focused single-purpose modules under ./legacy/.
 *
 * @module agents/shared/tool-executors/legacy-fallback-executor
 */

import type { CollectionReference, Firestore } from 'firebase-admin/firestore';
import { createLogger } from '../../../utils/safe-logger.js';
import { directSendHeld } from '../../../services/communication-service.js';
import type { ToolExecutionContext } from './types.js';
import { handleLegacyCalendarTool } from './legacy/calendar-tools.js';
import { handleLegacyCommunicationTool } from './legacy/communication-tools.js';
import { handleLegacyHabitsWellnessTool } from './legacy/habits-and-wellness.js';
import { handleLegacyInfoFinanceTool } from './legacy/info-and-finance.js';
import { handleLegacyLifestyleUtilityTool } from './legacy/lifestyle-and-utilities.js';
import { handleLegacyMemoryTool } from './legacy/memory-tools.js';
import { handleLegacyWisdomGamesTool } from './legacy/wisdom-and-games.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

function getExtractedFactsCollection(db: Firestore, userId: string): CollectionReference {
  return db.collection('bogle_users').doc(userId).collection('extracted_facts');
}

async function checkDirectSendHold(phone: string, userId: string): Promise<string | null> {
  if (await directSendHeld(phone, 'text', { userId })) {
    return 'Not sent: held.';
  }
  return null;
}

/**
 * Execute legacy tool routing for tools not yet in modular executors.
 * Returns the result if handled, or null if no match.
 */
export async function executeLegacyFallback(
  fn: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<unknown | null> {
  const fnLower = fn.toLowerCase();

  if (fnLower === 'getcurrenttime') {
    const timezone = (args.timezone as string) || 'local';
    const now = new Date();
    const options: Intl.DateTimeFormatOptions = {
      timeZone: timezone === 'local' ? undefined : timezone,
      hour: 'numeric',
      minute: '2-digit',
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    };
    return `It's ${now.toLocaleString('en-US', options)}.`;
  }

  // Crisis resources are real - always provide 988 hotline info.
  if (fnLower === 'getcrisisresources') {
    log.info({ type: args.type }, '🆘 Crisis resources requested');
    return "If you're in crisis, please reach out: Call or text 988 for the Suicide and Crisis Lifeline, or text HOME to 741741 for the Crisis Text Line. You matter, and help is available 24/7.";
  }

  if (fnLower === 'searchapplemusic') {
    const { query } = args as { query?: string };
    log.info({ query }, '🎵 Search Apple Music');
    const { routeToToolModular } = await import('./index.js');
    const modularResult = await routeToToolModular('playmusic', { query: query || '' }, ctx);
    return modularResult !== null ? modularResult : null;
  }

  if (fnLower === 'setspokenlanguage') {
    const { language, languageCode } = args as { language?: string; languageCode?: string };
    const targetLanguage = language || languageCode;
    log.info(
      { language: targetLanguage, userId: ctx.userId, sessionId: ctx.sessionId },
      '🗣️ Set spoken language'
    );
    if (!targetLanguage) {
      return `Which language would you like? I only speak English on calls for now, but I'll remember it.`;
    }
    const { languageService } = await import('../../../services/language/index.js');
    const result = await languageService().setLanguage(
      ctx.userId || 'anonymous',
      targetLanguage,
      ctx.sessionId
    );
    if (result.success) {
      return result.confirmationMessage || `I'll remember you'd like ${targetLanguage}.`;
    }
    return result.error || `I couldn't save that language.`;
  }

  if (fnLower === 'listsupportedlanguages' || fnLower === 'getsupportedlanguages') {
    log.info({ userId: ctx.userId }, '🗣️ List supported languages');
    const { getSupportedLanguagesList, languageHelpListMessage } =
      await import('../../../services/language/index.js');
    return languageHelpListMessage(getSupportedLanguagesList());
  }

  if (fnLower === 'getcurrentlanguage' || fnLower === 'getspokenlanguage') {
    log.info({ userId: ctx.userId }, '🗣️ Get current language');
    const { languageService, currentCallLanguageMessage } =
      await import('../../../services/language/index.js');
    const current = await languageService().getCurrentLanguage(ctx.userId || 'anonymous');
    return currentCallLanguageMessage(current.code, current.displayName);
  }

  const matched =
    (await handleLegacyMemoryTool(fnLower, args, ctx, getExtractedFactsCollection)) ??
    (await handleLegacyInfoFinanceTool(fnLower, args, ctx)) ??
    (await handleLegacyHabitsWellnessTool(fnLower, args, ctx)) ??
    handleLegacyWisdomGamesTool(fnLower, args) ??
    (await handleLegacyCommunicationTool(fnLower, args, ctx, checkDirectSendHold)) ??
    (await handleLegacyCalendarTool(fnLower, args, ctx)) ??
    (await handleLegacyLifestyleUtilityTool(fnLower, args, ctx));

  return matched ? matched.result : null;
}
