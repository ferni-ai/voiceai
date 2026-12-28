/**
 * Durable Outreach Preferences, Pause & Resume Handlers
 *
 * Reads persisted `bogle_users/{uid}.outreachPreferences` from Firestore so
 * Cloud Run cold starts never revert settings to RAM defaults, and persists /
 * clears `pauseUntil` on pause and resume.
 *
 * @module api/outreach-prefs-handlers
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { getOutreachDecisionEngine } from '../services/outreach/index.js';
import {
  readOutreachConsent,
  readStoredOutreachPreferences,
  settingsFromChannels,
  writeOutreachConsent,
} from '../services/outreach/outreach-consent.js';
import { webPushDeliveryOn } from '../services/outreach/web-push-flag.js';
import { getLogger } from '../utils/safe-logger.js';
import { parseRequestBody, sendJsonResponse } from './helpers.js';

const log = getLogger().child({ module: 'outreach-handler' });

export async function handleGetOutreachPreferences(
  res: ServerResponse,
  userId: string
): Promise<boolean> {
  const state = getOutreachDecisionEngine().getUserState(userId);
  const [consent, stored] = await Promise.all([
    readOutreachConsent(userId),
    readStoredOutreachPreferences(userId),
  ]);

  const persistedPreferences = {
    ...state.preferences,
    ...(stored.preferredChannel !== undefined && { preferredChannel: stored.preferredChannel }),
    ...(stored.proactiveFrequency !== undefined && {
      proactiveFrequency: stored.proactiveFrequency,
    }),
    ...(stored.quietHours !== undefined && {
      quietHours: stored.quietHours,
      quietHoursStart: stored.quietHours.start,
      quietHoursEnd: stored.quietHours.end,
    }),
    ...(stored.maxPerDay !== undefined && { maxPerDay: stored.maxPerDay }),
    ...(stored.maxPerWeek !== undefined && { maxPerWeek: stored.maxPerWeek }),
    ...(stored.quietDays !== undefined && { quietDays: stored.quietDays }),
    ...(stored.pauseUntil !== undefined && { pauseUntil: stored.pauseUntil }),
  };

  sendJsonResponse(res, 200, {
    success: true,
    preferences: persistedPreferences,
    allowedChannels: settingsFromChannels(consent.channels),
    outreachEnabled: consent.enabled,
    pauseUntil: stored.pauseUntil ?? null,
    webPushDelivery: await webPushDeliveryOn(userId),
    relationshipStage: state.relationshipStage,
    counters: state.counters,
  });
  return true;
}

const MAX_PAUSE_DAYS = 365;

export async function handlePauseOutreach(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<boolean> {
  const body = ((await parseRequestBody(req)) ?? {}) as { durationDays?: unknown };
  const rawDuration = body.durationDays;

  let validDays: number | undefined;
  if (rawDuration !== undefined && rawDuration !== null) {
    if (
      typeof rawDuration !== 'number' ||
      !Number.isFinite(rawDuration) ||
      rawDuration <= 0 ||
      rawDuration > MAX_PAUSE_DAYS
    ) {
      sendJsonResponse(res, 400, {
        success: false,
        error: `durationDays must be a finite number between 1 and ${MAX_PAUSE_DAYS}`,
      });
      return true;
    }
    validDays = rawDuration;
  }

  const pauseUntil = validDays
    ? new Date(Date.now() + validDays * 24 * 60 * 60 * 1000).toISOString()
    : undefined;

  await writeOutreachConsent(
    userId,
    pauseUntil ? { enabled: false, pauseUntil } : { enabled: false }
  );
  getOutreachDecisionEngine().updateUserState(userId, { outreachEnabled: false });

  log.info({ userId, durationDays: validDays, pauseUntil }, 'Outreach paused');
  sendJsonResponse(res, 200, {
    success: true,
    ...(pauseUntil && { pauseUntil }),
    message: validDays ? `Outreach paused for ${validDays} days` : 'Outreach paused indefinitely',
  });
  return true;
}

export async function handleResumeOutreach(res: ServerResponse, userId: string): Promise<boolean> {
  await writeOutreachConsent(userId, { enabled: true });
  getOutreachDecisionEngine().updateUserState(userId, { outreachEnabled: true });

  log.info({ userId }, 'Outreach resumed');
  sendJsonResponse(res, 200, { success: true, pauseUntil: null, message: 'Outreach resumed' });
  return true;
}
