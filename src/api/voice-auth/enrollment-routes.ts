/**
 * Voice Enrollment Routes
 *
 * Handles voice enrollment operations:
 * - POST /api/voice/enroll/start     - Start enrollment session
 * - POST /api/voice/enroll/sample    - Add enrollment sample
 * - POST /api/voice/enroll/complete  - Complete enrollment
 * - POST /api/voice/enroll/cancel    - Cancel enrollment
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  addEnrollmentSample,
  completeEnrollment,
  startEnrollmentSession,
} from '../../services/voice/voice-enrollment.js';
import {
  getVoiceProfileStats,
  hasVoiceProfile,
  saveVoiceProfile,
  updateVoiceProfileIndex,
} from '../../services/voice/voice-profile-store.js';
import { getSpeakerEmbeddingMethod } from '../../services/voice/speaker-embedding-worker.js';
import { needsNeuralReenrollment } from '../../services/voice/voice-match-trust.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { voiceprintConsentRequired } from '../../services/voice/voiceprint-consent.js';
import {
  logEnrollmentComplete,
  logEnrollmentFail,
  logEnrollmentSample,
  logEnrollmentStart,
} from '../../services/voice/voice-audit-log.js';
import { getLogger } from '../../utils/safe-logger.js';
import { SECURITY_CONFIG } from './types.js';
import {
  enrollmentSessions,
  parseBody,
  sendJson,
  getSignedInUserId,
  getDeviceInfo,
  checkAndEnforceRateLimit,
  runSecurityChecks,
  parseAudio,
} from './helpers.js';

const log = getLogger().child({ module: 'VoiceEnrollmentRoutes' });

/** The stored profile can't verify anyone, and a neural model is running here. */
async function canReenroll(userId: string): Promise<boolean> {
  const stats = await getVoiceProfileStats(userId);
  if (!stats?.exists) return false;
  return needsNeuralReenrollment(stats.embeddingMethod, await getSpeakerEmbeddingMethod());
}

/**
 * Refuses before any audio is collected. Nothing here can give consent yet (#6313), so with
 * VOICEPRINT_CONSENT on enrollment is closed.
 */
function refusedForConsent(res: ServerResponse): boolean {
  if (!voiceprintConsentRequired()) return false;
  sendJson(res, 403, {
    error: 'consent_needed',
    message: "I need your okay before I learn your voice, and I can't take it here yet.",
  });
  return true;
}

/**
 * Handle voice enrollment routes.
 * @returns true if route was handled
 */
export async function handleEnrollmentRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  route: string
): Promise<boolean> {
  // POST /api/voice/enroll/start
  if (route === '/enroll/start' && req.method === 'POST') {
    const userId = getSignedInUserId(req);
    if (!userId) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    if (!checkAndEnforceRateLimit(req, res, userId, 'enroll')) {
      return true;
    }

    if (refusedForConsent(res)) return true;

    const body = await parseBody(req);
    const deviceInfo = getDeviceInfo(req);

    // A profile that can no longer verify anyone may be enrolled again; it is
    // replaced only when /enroll/complete produces a neural one.
    if ((await hasVoiceProfile(userId)) && !(await canReenroll(userId))) {
      sendJson(res, 400, {
        error: 'Already enrolled',
        message: 'Delete existing profile first to re-enroll.',
      });
      return true;
    }

    const session = startEnrollmentSession(userId, {
      requiredSamples: body.requiredSamples as number | undefined,
    });
    enrollmentSessions.set(userId, session);

    if (SECURITY_CONFIG.enableAuditLogging) {
      await logEnrollmentStart(userId, deviceInfo, userId);
    }

    log.info({ userId }, 'Enrollment session started');

    sendJson(res, 200, {
      success: true,
      sessionId: userId,
      requiredSamples: session.requiredSamples,
      message: `Please provide ${session.requiredSamples} voice samples.`,
    });
    return true;
  }

  // POST /api/voice/enroll/sample
  if (route === '/enroll/sample' && req.method === 'POST') {
    const userId = getSignedInUserId(req);
    if (!userId) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    if (!checkAndEnforceRateLimit(req, res, userId, 'enroll')) {
      return true;
    }

    const session = enrollmentSessions.get(userId);
    if (!session) {
      sendJson(res, 400, { error: 'No enrollment session' });
      return true;
    }

    const body = await parseBody(req);
    const audio = parseAudio(body);
    const deviceInfo = getDeviceInfo(req);

    if (!audio) {
      sendJson(res, 400, { error: 'Invalid audio data' });
      return true;
    }

    const securityResult = await runSecurityChecks(audio, userId, deviceInfo, {
      livenessBlocks: SECURITY_CONFIG.enrollmentLivenessBlocks,
    });
    if (!securityResult.passed) {
      if (SECURITY_CONFIG.enableAuditLogging) {
        await logEnrollmentFail(userId, 'Security check failed', deviceInfo);
      }
      sendJson(res, 403, {
        error: 'Security check failed',
        message: 'Audio sample did not pass security verification',
        warnings: securityResult.warnings,
      });
      return true;
    }

    const result = await addEnrollmentSample(session, audio, {
      deviceType: body.deviceType as string | undefined,
      environment: body.environment as string | undefined,
    });

    enrollmentSessions.set(userId, result.session);

    if (SECURITY_CONFIG.enableAuditLogging) {
      await logEnrollmentSample(
        userId,
        result.session.samples.length,
        result.session.currentQuality,
        deviceInfo
      );
    }

    sendJson(res, result.success ? 200 : 400, {
      success: result.success,
      message: result.feedback,
      progress: {
        collected: result.session.samples.length,
        required: result.session.requiredSamples,
        quality: result.session.currentQuality,
        status: result.session.status,
      },
      security: {
        livenessScore: securityResult.livenessScore,
        spoofScore: securityResult.spoofScore,
      },
    });
    return true;
  }

  // POST /api/voice/enroll/complete
  if (route === '/enroll/complete' && req.method === 'POST') {
    const userId = getSignedInUserId(req);
    if (!userId) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    const session = enrollmentSessions.get(userId);
    if (!session) {
      sendJson(res, 400, { error: 'No enrollment session' });
      return true;
    }

    const body = await parseBody(req);
    const deviceInfo = getDeviceInfo(req);
    const result = await completeEnrollment(session);

    if (!result.success || !result.profile) {
      if (SECURITY_CONFIG.enableAuditLogging) {
        await logEnrollmentFail(userId, result.error || 'Unknown error', deviceInfo);
      }
      sendJson(res, 400, { error: result.error });
      return true;
    }

    if (result.profile.embeddingMethod !== 'neural' && (await hasVoiceProfile(userId))) {
      enrollmentSessions.delete(userId);
      sendJson(res, 409, {
        error: 'Voice model unavailable',
        message: "Couldn't use the new voice model just now. Your voice print is unchanged.",
      });
      return true;
    }

    if (body.displayName) {
      result.profile.displayName = body.displayName as string;
    }

    await saveVoiceProfile(result.profile);
    await updateVoiceProfileIndex(result.profile);
    enrollmentSessions.delete(userId);

    if (SECURITY_CONFIG.enableAuditLogging) {
      await logEnrollmentComplete(
        userId,
        result.profile.qualityScore,
        result.profile.embeddings.length,
        deviceInfo
      );
    }

    log.info({ userId, quality: result.profile.qualityScore }, 'Enrollment completed');

    sendJson(res, 200, {
      success: true,
      message: 'Voice enrollment complete!',
      profile: {
        userId: result.profile.userId,
        displayName: result.profile.displayName,
        qualityScore: result.profile.qualityScore,
        threshold: result.profile.threshold,
        sampleCount: result.profile.embeddings.length,
      },
    });
    return true;
  }

  // POST /api/voice/enroll/cancel
  if (route === '/enroll/cancel' && req.method === 'POST') {
    const userId = getSignedInUserId(req);
    if (userId) {
      enrollmentSessions.delete(userId);
    }
    sendJson(res, 200, { success: true, message: 'Enrollment cancelled' });
    return true;
  }

  return false;
}
