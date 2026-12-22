/**
 * Waitlist Routes API Handler
 *
 * Handles email signups for:
 * - Landing page invite-only waitlist
 * - Marketplace portal notifications
 * - Developer portal early access
 * - Feature interest/voting
 *
 * Stores emails in Firestore for future outreach.
 *
 * Admin endpoints for viewing/exporting waitlist:
 * - GET /api/waitlist/admin - List signups (paginated)
 * - GET /api/waitlist/admin/stats - Signup statistics
 * - GET /api/waitlist/admin/export - CSV download
 *
 * @module WaitlistRoutes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { createLogger } from '../utils/safe-logger.js';
import { cleanForFirestore } from '../utils/firestore-utils.js';
import { rateLimit, requireAdmin } from './auth-middleware.js';
import { waitlistRateLimit } from './waitlist-rate-limits.js';
import { handleCorsPreflightIfNeeded, parseBody, sendJsonResponse } from './helpers.js';
import { grantAccess, grantFoundingMember, waitlistGateOn } from './open-access.js';
import { activeGrantAdmits, isAdminEmail, isAdmitted } from './admission.js';
import { admittedEntryStands, approvalLapses } from './access-grant-standing.js';
import { reopenLapsedApproval } from './lapsed-approval.js';
import { saveFeatureInterest } from './waitlist-feature-interest.js';
import { getApprovalSecret, verifyApprovalToken } from './waitlist-approval-token.js';
import { addSigninToWaitlist, keepWaitlistReferral, offeredReferral } from './waitlist-record.js';
import { handleWaitlistQueueRoutes, QUEUE_ROUTE_PATHS } from './waitlist-queue-routes.js';
import { canonicalEmail, isDisposableEmail, isValidEmail } from '../services/waitlist/queue.js';
import { tokenCheckStatus, verifyIdTokenChecked } from '../services/identity/token-revocation.js';
import {
  generateApprovalResultPage,
  notifyAdminOfSignup,
  notifyAdminOfWelcomeCall,
  notifyAdminOfWelcomeCallFailure,
} from './waitlist-mailer.js';
import { sendNewsletterWelcomeEmail, sendWelcomeEmail } from './waitlist-welcome-emails.js';
import {
  handleAdminExport,
  handleAdminList,
  handleAdminStats,
  VALID_WAITLIST_SOURCES,
  type WaitlistSource,
} from './waitlist-admin-handlers.js';

const log = createLogger({ module: 'waitlist-routes' });

// ============================================================================
// FIREBASE INITIALIZATION
// ============================================================================

/** Ensure Firebase Admin is initialized. */
function ensureFirebaseInitialized(): void {
  if (getApps().length === 0) {
    try {
      // Use the same project ID pattern as other routes
      const projectId =
        process.env.GCP_PROJECT_ID ||
        process.env.FIREBASE_PROJECT_ID ||
        process.env.GOOGLE_CLOUD_PROJECT;

      if (projectId) {
        initializeApp({ projectId });
        log.info({ projectId }, 'Firebase initialized for waitlist routes');
      } else {
        // Fall back to ADC (works on Cloud Run)
        initializeApp();
        log.info('Firebase initialized with default credentials for waitlist routes');
      }
    } catch {
      // Already initialized
    }
  }
}

// ============================================================================
// TYPES
// ============================================================================

interface WaitlistSignup {
  email: string;
  phone?: string;
  source: 'landing' | 'marketplace' | 'developer' | 'feature' | 'newsletter';
  featureId?: string;
  timestamp: Date;
  userAgent?: string;
  referrer?: string;
  status?: 'pending' | 'approved' | 'rejected';
  approvedAt?: Date;
  approvedBy?: string;
}

function isValidSource(source: unknown): source is WaitlistSource {
  return typeof source === 'string' && VALID_WAITLIST_SOURCES.includes(source as WaitlistSource);
}

/**
 * Hash email for privacy-friendly logging
 */
function hashEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***@***';
  return `${local.slice(0, 2)}***@${domain}`;
}

// ============================================================================
// ROUTE HANDLER
// ============================================================================

/**
 * Handle waitlist-related API routes
 *
 * Supported routes:
 * - POST /api/waitlist - Add email to waitlist
 * - POST /api/waitlist/vote - Vote for a feature
 * - GET /api/waitlist/stats - Get signup stats (admin only)
 *
 * @param req - HTTP request
 * @param res - HTTP response
 * @returns true if route was handled, false otherwise
 */
export async function handleWaitlistRoutes(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  const { pathname } = url;

  // Only handle /api/waitlist routes
  if (!pathname.startsWith('/api/waitlist')) {
    return false;
  }

  // Handle CORS preflight
  if (handleCorsPreflightIfNeeded(req, res)) {
    return true;
  }

  // Separate budgets for sign-ups, the per-load access check and votes (true = blocked)
  if (rateLimit(req, res, { windowMs: 60000, ...waitlistRateLimit(pathname) })) {
    return true;
  }

  try {
    if (QUEUE_ROUTE_PATHS.has(pathname) && (await handleWaitlistQueueRoutes(req, res, pathname)))
      return true; // /me, /join
    // POST /api/waitlist - Add email to waitlist
    if (pathname === '/api/waitlist' && req.method === 'POST') {
      return await handleSignup(req, res);
    }

    // POST /api/waitlist/vote - Vote for a feature
    if (pathname === '/api/waitlist/vote' && req.method === 'POST') {
      return await handleFeatureVote(req, res);
    }

    // GET /api/waitlist/votes/:featureId - Get vote count
    if (pathname.startsWith('/api/waitlist/votes/') && req.method === 'GET') {
      const featureId = pathname.split('/').pop();
      return await handleGetVotes(res, featureId || '');
    }

    // ========================================================================
    // ADMIN ROUTES (require authentication)
    // ========================================================================

    // GET /api/waitlist/admin/export - CSV download
    if (pathname === '/api/waitlist/admin/export' && req.method === 'GET') {
      const auth = await requireAdmin(req, res);
      if (!auth) return true;
      return await handleAdminExport(res, ensureFirebaseInitialized);
    }

    // GET /api/waitlist/admin/stats - Signup statistics
    if (pathname === '/api/waitlist/admin/stats' && req.method === 'GET') {
      const auth = await requireAdmin(req, res);
      if (!auth) return true;
      return await handleAdminStats(res, ensureFirebaseInitialized);
    }

    // GET /api/waitlist/admin - List signups (paginated)
    if (pathname === '/api/waitlist/admin' && req.method === 'GET') {
      const auth = await requireAdmin(req, res);
      if (!auth) return true;
      return await handleAdminList(req, res, ensureFirebaseInitialized);
    }

    // GET /api/waitlist/approve/:token - One-click approval from email
    if (pathname.startsWith('/api/waitlist/approve/') && req.method === 'GET') {
      const token = pathname.split('/').pop();
      return await handleApproval(req, res, token || '');
    }

    // POST /api/waitlist/approve - Manual approval (admin only)
    if (pathname === '/api/waitlist/approve' && req.method === 'POST') {
      const auth = await requireAdmin(req, res);
      if (!auth) return true;
      return await handleManualApproval(req, res);
    }

    // GET /api/waitlist/check - Check if authenticated user has access
    if (pathname === '/api/waitlist/check' && req.method === 'GET') {
      return await handleCheckAccess(req, res);
    }

    // Route not found
    sendJsonResponse(res, 404, { error: 'Not found' });
    return true;
  } catch (error) {
    log.error('Error handling waitlist route', { error, pathname });
    sendJsonResponse(res, 500, { error: 'Internal server error' });
    return true;
  }
}

// ============================================================================
// HANDLERS
// ============================================================================

/**
 * Handle email signup
 */
async function handleSignup(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const body = await parseBody<{ email?: string; phone?: string; source?: string }>(req);

  if (!body || !isValidEmail(body.email)) {
    sendJsonResponse(res, 400, { error: 'Valid email is required' });
    return true;
  }
  if (isDisposableEmail(body.email)) {
    sendJsonResponse(res, 400, { error: 'disposable_email', message: 'Use an inbox you’ll keep, so we can reach you.' }); // prettier-ignore
    return true;
  }

  const source = isValidSource(body.source) ? body.source : 'marketplace';

  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

    // Filter out undefined values - Firestore rejects undefined
    const signup: WaitlistSignup = {
      email: body.email.toLowerCase().trim(),
      source,
      timestamp: new Date(),
      status: 'pending',
      ...(body.phone && { phone: body.phone.trim() }),
      ...(req.headers['user-agent'] && { userAgent: req.headers['user-agent'] }),
      ...(req.headers.referer && { referrer: req.headers.referer }),
    };

    // Doc id = email. Create only: an existing entry (maybe someone else's) is never changed,
    // and the reply below is the same either way, so this can't probe or overwrite the list.
    const docId = Buffer.from(signup.email).toString('base64').replace(/[/+=]/g, '_');
    const doc = cleanForFirestore({ ...signup, emailCanonical: canonicalEmail(signup.email), updatedAt: new Date() }); // prettier-ignore
    const created = await db
      .collection('waitlist')
      .doc(docId)
      .create(doc)
      .then(
        () => true,
        (err: { code?: number | string }) => {
          if (err.code === 6 || err.code === 'already-exists') return false;
          throw err;
        }
      );
    log.info('Waitlist signup', { email: hashEmail(body.email), source, created });
    if (created) {
      void notifyAdminOfSignup(ensureFirebaseInitialized, signup.email, source, signup.phone).catch(
        (err) => {
          log.warn({ error: String(err) }, 'Failed to send admin notification');
        }
      );
    }

    // For newsletter signups, send welcome email immediately (no approval needed)
    if (source === 'newsletter') {
      if (created)
        void sendNewsletterWelcomeEmail(ensureFirebaseInitialized, signup.email).catch((err) => {
          log.warn({ error: String(err) }, 'Failed to send newsletter welcome email');
        });

      sendJsonResponse(res, 200, {
        success: true,
        message: "You're subscribed! Check your inbox for a welcome email.",
      });
      return true;
    }

    sendJsonResponse(res, 200, {
      success: true,
      message: "You're on the list! We'll be in touch soon.",
    });
    return true;
  } catch (error) {
    log.error('Failed to record waitlist signup', { error });
    sendJsonResponse(res, 500, { error: 'Failed to save signup' });
    return true;
  }
}

/**
 * Handle feature vote
 */
async function handleFeatureVote(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const body = await parseBody<{ featureId?: string; email?: string }>(req);

  if (!body || typeof body.featureId !== 'string' || !body.featureId.trim()) {
    sendJsonResponse(res, 400, { error: 'Feature ID is required' });
    return true;
  }

  const featureId = body.featureId.trim();

  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

    // Increment vote count atomically (using feature stats collection)
    const featureRef = db.collection('roadmap_feature_stats').doc(featureId);

    await db.runTransaction(async (transaction) => {
      const doc = await transaction.get(featureRef);
      const currentVotes = doc.exists ? doc.data()?.votes || 0 : 0;

      transaction.set(
        featureRef,
        cleanForFirestore({
          featureId,
          votes: currentVotes + 1,
          updatedAt: new Date(),
        }),
        { merge: true }
      );
    });

    // If email provided, also save to waitlist
    if (isValidEmail(body.email)) {
      // Filter out undefined values - Firestore rejects undefined
      const signup: WaitlistSignup = {
        email: body.email.toLowerCase().trim(),
        source: 'feature',
        featureId,
        timestamp: new Date(),
        ...(req.headers['user-agent'] && { userAgent: req.headers['user-agent'] }),
        ...(req.headers.referer && { referrer: req.headers.referer }),
      };

      await saveFeatureInterest(db, signup, featureId); // DURABLE_ACCESS_GRANTS: never relabels
    }

    // Get updated count
    const updatedDoc = await featureRef.get();
    const votes = updatedDoc.data()?.votes || 1;

    log.info('Feature vote recorded', { featureId, votes });

    sendJsonResponse(res, 200, {
      success: true,
      votes,
      message: 'Thanks for your interest!',
    });
    return true;
  } catch (error) {
    log.error('Failed to record feature vote', { error, featureId });
    sendJsonResponse(res, 500, { error: 'Failed to save vote' });
    return true;
  }
}

/**
 * Get vote count for a feature
 */
async function handleGetVotes(res: ServerResponse, featureId: string): Promise<boolean> {
  if (!featureId) {
    sendJsonResponse(res, 400, { error: 'Feature ID is required' });
    return true;
  }

  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

    const doc = await db.collection('roadmap_feature_stats').doc(featureId).get();
    const votes = doc.exists ? doc.data()?.votes || 0 : 0;

    sendJsonResponse(res, 200, { featureId, votes });
    return true;
  } catch (error) {
    log.error('Failed to get vote count', { error, featureId });
    sendJsonResponse(res, 500, { error: 'Failed to get votes' });
    return true;
  }
}

// ============================================================================
// ACCESS CHECK
// ============================================================================

/**
 * Check if authenticated user has app access.
 * Verifies Firebase ID token and checks waitlist/approval status.
 */
async function handleCheckAccess(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    sendJsonResponse(res, 401, { error: 'Missing authorization token' });
    return true;
  }

  const idToken = authHeader.slice(7);

  // Debug: Log token info (NOT the full token for security)
  log.info(
    {
      tokenLength: idToken.length,
      tokenStart: `${idToken.slice(0, 20)}...`,
      hasThreeParts: idToken.split('.').length === 3,
    },
    'Checking waitlist access'
  );

  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

    const decodedToken = await verifyIdTokenChecked(getAuth(), idToken);
    const email = decodedToken.email?.toLowerCase().trim();

    if (!email) {
      log.warn({ uid: decodedToken.uid }, 'User signed in without email');
      sendJsonResponse(res, 200, {
        approved: false,
        status: 'no_email',
        message: 'Please sign in with an account that has an email address.',
      });
      return true;
    }

    // Everything below trusts the email; an email/password account can claim anyone's.
    if (decodedToken.email_verified !== true) {
      log.warn({ uid: decodedToken.uid }, 'Access check with an unverified email');
      sendJsonResponse(res, 200, {
        approved: false,
        status: 'unverified_email',
        message: 'Verify your email address, then sign in again.',
      });
      return true;
    }

    // =========================================================================
    // ADMIN BYPASS - Founders/admins should NEVER be blocked
    // =========================================================================
    if (isAdminEmail(email)) {
      log.info({ email: hashEmail(email) }, '👑 Admin bypass - auto-approved');
      sendJsonResponse(res, 200, {
        approved: true,
        status: 'approved',
        tier: 'partner',
        email,
        message: 'Welcome back, boss! 👑',
      });
      return true;
    }

    // The waitlist record first: it keeps a friend's referral code until they're in
    const waitlistDocId = Buffer.from(email).toString('base64').replace(/[/+=]/g, '_');
    const waitlistRef = db.collection('waitlist').doc(waitlistDocId);
    const waitlistDoc = await waitlistRef.get();
    const referralCode = await keepWaitlistReferral(req, waitlistRef, waitlistDoc);
    const who = { uid: decodedToken.uid, email }; // DURABLE_ACCESS_GRANTS: re-checked live
    // Check user_profiles for existing access (from approval)
    const profileDocId = waitlistDocId;
    const profileDoc = await db.collection('user_profiles').doc(profileDocId).get();

    if (profileDoc.exists) {
      const profile = profileDoc.data();
      if (await activeGrantAdmits(profile?.subscription, who)) {
        log.info({ email: hashEmail(email) }, 'User has active subscription');
        sendJsonResponse(res, 200, {
          approved: true,
          status: 'approved',
          tier: profile?.subscription.tier || 'friend',
          email,
          referralCode,
        });
        return true;
      }
    }

    // Also check bogle_users collection (alternative profile storage)
    const bogleQuery = await db
      .collection('bogle_users')
      .where('email', '==', email)
      .limit(1)
      .get();

    if (!bogleQuery.empty) {
      const bogleProfile = bogleQuery.docs[0].data();
      if (await activeGrantAdmits(bogleProfile?.subscription, who)) {
        log.info({ email: hashEmail(email) }, 'User has active subscription in bogle_users');
        sendJsonResponse(res, 200, {
          approved: true,
          status: 'approved',
          tier: bogleProfile.subscription.tier || 'friend',
          email,
          referralCode,
        });
        return true;
      }
    }

    const waitlisted = waitlistDoc.data();
    if (
      waitlistDoc.exists &&
      admittedEntryStands(waitlisted, [profileDoc.data()?.subscription], decodedToken.uid)
    ) {
      // Admitted (a wave, or approved before waves) and no profile yet: the free tier plus the
      // founding-member perk, which replaces the 10-year partner grant (decided 2026-10-18).
      const foundingWave = typeof waitlisted?.foundingWave === 'number' ? waitlisted.foundingWave : 0; // prettier-ignore
      const grant = { email, uid: decodedToken.uid, tier: 'free' as const, foundingWave };
      await grantAccess(db, profileDocId, { ...grant, grantedVia: 'waitlist-approval-auto' });
      // A claimed wave seat: 'joined' stops it lapsing back to the pool
      if (waitlisted?.status === 'admitted') {
        await waitlistRef.set({ status: 'joined', signedInAt: new Date() }, { merge: true });
      }
      log.info({ email: hashEmail(email), foundingWave }, 'Admitted waitlist user let in as a founding member'); // prettier-ignore
      sendJsonResponse(res, 200, { approved: true, status: 'approved', tier: 'free', email, referralCode, foundingMember: true, foundingWave }); // prettier-ignore
      return true;
    }

    // Open access (the default): everyone who signs in gets the free tier. Gate on: the
    // same for anyone the token route would admit (wave 0, friends-and-family), so the two agree.
    const open = !waitlistGateOn();
    if (open || (await isAdmitted(who)).admitted) {
      await grantAccess(db, profileDocId, { email, uid: decodedToken.uid, tier: 'free', grantedVia: open ? 'open-access' : 'admission' }); // prettier-ignore
      await db
        .collection('waitlist')
        .doc(waitlistDocId)
        .set(
          cleanForFirestore({ email, status: 'approved', source: open ? 'open_access' : 'admission', approvedVia: open ? 'open_access' : 'admission', approvedAt: new Date() }), // prettier-ignore
          { merge: true }
        );
      log.info({ email: hashEmail(email) }, 'Signed-in user let in on the free tier');
      sendJsonResponse(res, 200, { approved: true, status: 'approved', tier: 'free', email, referralCode }); // prettier-ignore
      return true;
    }

    // Gate on: in line as a verified person (this verifies an existing website signup too)
    await reopenLapsedApproval(db, waitlistRef, waitlisted, who); // DURABLE_ACCESS_GRANTS: reason ended
    await addSigninToWaitlist(email, offeredReferral(req), decodedToken.uid);
    log.info({ email: hashEmail(email), existed: waitlistDoc.exists }, 'Signed-in user waiting in line'); // prettier-ignore
    sendJsonResponse(res, 200, {
      approved: false,
      status: 'pending',
      email,
      message: waitlistDoc.exists
        ? "You're on the waitlist! We'll notify you when it's your turn."
        : "You've been added to the waitlist! We'll notify you when it's your turn.",
    });
    return true;
  } catch (error) {
    log.error('Failed to check access', { error });
    sendJsonResponse(res, tokenCheckStatus(error, 500), { error: 'Failed to verify access' });
    return true;
  }
}

// ============================================================================
// APPROVAL HANDLERS
// ============================================================================

/**
 * Handle one-click approval from email link
 */
async function handleApproval(
  req: IncomingMessage,
  res: ServerResponse,
  token: string
): Promise<boolean> {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  const email = url.searchParams.get('email');

  if (!email || !token) {
    res.writeHead(400, { 'Content-Type': 'text/html' });
    res.end(generateApprovalResultPage(false, 'Invalid approval link'));
    return true;
  }

  // Fail closed: with no signing key, no link can be trusted
  const secret = getApprovalSecret();
  if (!secret) {
    log.error({ env: 'WAITLIST_APPROVAL_SECRET' }, 'Approval link refused: signing secret unset');
    res.writeHead(503, { 'Content-Type': 'text/html' });
    res.end(generateApprovalResultPage(false, 'One-click approval is not configured'));
    return true;
  }

  if (!verifyApprovalToken(email, token, secret)) {
    res.writeHead(403, { 'Content-Type': 'text/html' });
    res.end(generateApprovalResultPage(false, 'Approval link has expired or is invalid'));
    return true;
  }

  try {
    const result = await approveUserAndGrantAccess(email, 'email-link');

    if (result.success) {
      log.info(
        { email: hashEmail(email), phone: result.phone ? '***' : null },
        'User approved via email link'
      );

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        generateApprovalResultPage(
          true,
          `${email} has been approved!`,
          result.phone
            ? 'Ferni will personally call to welcome them shortly. 🌿'
            : "They'll receive a welcome email. 🌿"
        )
      );
    } else {
      res.writeHead(400, { 'Content-Type': 'text/html' });
      res.end(generateApprovalResultPage(false, result.error || 'Failed to approve user'));
    }

    return true;
  } catch (error) {
    log.error('Failed to approve user', { error, email: hashEmail(email) });
    res.writeHead(500, { 'Content-Type': 'text/html' });
    res.end(generateApprovalResultPage(false, 'Something went wrong. Please try again.'));
    return true;
  }
}

/**
 * Handle manual approval via admin API
 */
async function handleManualApproval(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const body = await parseBody<{ email?: string }>(req);

  if (!body || !isValidEmail(body.email)) {
    sendJsonResponse(res, 400, { error: 'Valid email is required' });
    return true;
  }

  try {
    const result = await approveUserAndGrantAccess(body.email, 'admin-api');

    if (result.success) {
      log.info({ email: hashEmail(body.email) }, 'User approved via admin API');
      sendJsonResponse(res, 200, {
        success: true,
        message: `${body.email} has been approved and granted access`,
        welcomeCallScheduled: !!result.phone,
      });
    } else {
      sendJsonResponse(res, 400, { error: result.error || 'Failed to approve user' });
    }

    return true;
  } catch (error) {
    log.error('Failed to approve user via API', { error });
    sendJsonResponse(res, 500, { error: 'Failed to approve user' });
    return true;
  }
}

/**
 * Core approval logic - grants access and triggers welcome call if phone provided
 */
async function approveUserAndGrantAccess(
  email: string,
  approvedBy: string
): Promise<{ success: boolean; phone?: string; error?: string }> {
  ensureFirebaseInitialized();
  const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

  // Find the waitlist entry
  const docId = Buffer.from(email.toLowerCase().trim()).toString('base64').replace(/[/+=]/g, '_');
  const waitlistRef = db.collection('waitlist').doc(docId);
  const waitlistDoc = await waitlistRef.get();

  if (!waitlistDoc.exists) {
    return { success: false, error: 'User not found on waitlist' };
  }

  const waitlistData = waitlistDoc.data() as WaitlistSignup;

  if (waitlistData.status === 'approved' && !approvalLapses(waitlistData)) {
    return { success: false, error: 'User already approved' };
  }

  // Update waitlist status
  await waitlistRef.update(
    cleanForFirestore({
      status: 'approved',
      approvedAt: new Date(),
      approvedBy,
      approvedVia: 'admin',
    })
  );

  // Grant app access as a founding member (replaced the 10-year partner grant, 2026-10-18)
  // Use email as a consistent user ID (base64 encoded)
  const userId = docId;
  const profile = { email: email.toLowerCase().trim(), phone: waitlistData.phone || null };
  await grantFoundingMember(db, userId, profile);

  log.info({ email: hashEmail(email), userId }, 'User granted access as a founding member');

  // Trigger welcome call or email
  if (waitlistData.phone) {
    // Fire-and-forget: trigger Ferni welcome call
    void triggerWelcomeCall(email, waitlistData.phone).catch((err) => {
      log.warn({ error: String(err) }, 'Failed to trigger welcome call');
    });
  } else {
    // Fire-and-forget: send welcome email
    void sendWelcomeEmail(
      ensureFirebaseInitialized,
      email,
      approvedBy === 'admin-api' ? 'approved' : 'adminNotice'
    ).catch((err) => {
      log.warn({ error: String(err) }, 'Failed to send welcome email');
    });
  }

  return { success: true, phone: waitlistData.phone };
}

/**
 * Trigger a welcome call from Ferni using Cartesia voice + Twilio
 */
async function triggerWelcomeCall(email: string, phone: string): Promise<void> {
  log.info({ email: hashEmail(email), phone: `${phone.slice(0, 4)}***` }, 'Welcome call initiated');

  // Import the voice call service dynamically to avoid circular deps
  const { callWithPersonaVoice } = await import('../services/voice/voice-call.js');

  // Craft a warm, personal welcome message from Ferni
  const welcomeMessage = `
Hey there! It's Ferni. I'm so glad you're here.

I wanted to personally welcome you to our little corner of the world.
Your account is all set up and ready to go.

Whenever you're ready, just head over to app dot ferni dot a i, and we can start talking.

No rush. I'm here whenever you need me.

Take care of yourself, okay? I'll see you soon.
  `.trim();

  try {
    const result = await callWithPersonaVoice(phone, welcomeMessage, 'ferni', {
      customGreeting: "Hey! It's Ferni calling.",
      fallbackToTwilioVoice: true,
    });

    if (result.success) {
      log.info(
        {
          email: hashEmail(email),
          callSid: result.callSid,
          usedCartesiaVoice: result.usedCartesiaVoice,
        },
        '✅ Ferni welcome call initiated'
      );

      // Notify admin that call was made
      await notifyAdminOfWelcomeCall(
        ensureFirebaseInitialized,
        email,
        phone,
        result.callSid || 'unknown',
        result.usedCartesiaVoice || false
      );
    } else {
      log.warn({ email: hashEmail(email), error: result.message }, 'Welcome call failed');

      // Fall back to email notification
      await notifyAdminOfWelcomeCallFailure(
        ensureFirebaseInitialized,
        email,
        phone,
        result.message
      );
    }
  } catch (error) {
    log.error({ error: String(error), email: hashEmail(email) }, 'Welcome call error');
    await notifyAdminOfWelcomeCallFailure(ensureFirebaseInitialized, email, phone, String(error));
  }
}
