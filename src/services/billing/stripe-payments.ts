/**
 * Stripe Payments Service
 *
 * Handles one-time payments for Ferni's value-aligned monetization:
 * - Tips (gratitude-based)
 * - Value Capture (outcome-based contributions)
 * - Ferni Fund (pay-it-forward community pool)
 *
 * Philosophy: These aren't transactions - they're expressions of gratitude
 * and community support. Handle them with care.
 */

import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getConfig } from '../../config/environment.js';
import { getStore } from '../../memory/store-factory.js';
import {
  createDefaultMonetizationData,
  type UserMonetizationData,
} from '../../types/monetization.js';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import { cleanForFirestore, sanitizeFirestoreDocId } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getCircuitBreaker } from '../../utils/circuit-breaker.js';

const log = createLogger({ module: 'StripePayments' });

const WEBHOOK_PAYMENTS_COLLECTION = 'processed_stripe_webhooks';
const WEBHOOK_CLAIM_LEASE_MS = 60_000;
const inFlightWebhooks = new Map<string, Promise<void>>();

// Circuit breaker for Stripe API - prevents hammering a failing payment service
const stripeCircuitBreaker = getCircuitBreaker('stripe-payments', {
  failureThreshold: 3, // Open circuit after 3 failures (payments are critical)
  resetTimeout: 60_000, // Try again after 60s
  successThreshold: 2, // Need 2 successes to close
});

// ============================================================================
// STRIPE TYPES (for one-time payments)
// ============================================================================

interface StripePaymentIntent {
  id: string;
  client_secret: string;
  status: string;
  amount: number;
  currency: string;
  metadata: Record<string, string>;
}

interface StripeClient {
  paymentIntents: {
    create: (params: {
      amount: number;
      currency: string;
      metadata?: Record<string, string>;
      description?: string;
      automatic_payment_methods?: { enabled: boolean };
    }) => Promise<StripePaymentIntent>;
    retrieve: (id: string) => Promise<StripePaymentIntent>;
  };
  webhooks: {
    constructEvent: (payload: string, header: string, secret: string) => PaymentWebhookEvent;
  };
}

/** The slice of a verified Stripe event the monetization webhook reads */
export interface PaymentWebhookEvent {
  id: string;
  type: string;
  data: { object: { id: string; amount: number; metadata: Record<string, string> } };
}

// Factory function type for dynamic loading
type StripeFactory = (secretKey: string, options: Record<string, unknown>) => StripeClient;

// ============================================================================
// STRIPE CLIENT (Optional Dependency)
// ============================================================================

let stripeClient: StripeClient | null = null;
let createStripeClient: StripeFactory | null = null;

async function loadStripe(): Promise<void> {
  if (createStripeClient) return;
  try {
    const stripeModule = await import('stripe');
    const StripeClass = stripeModule.default;
    createStripeClient = (secretKey: string, options: Record<string, unknown>): StripeClient => {
      return new StripeClass(secretKey, options) as unknown as StripeClient;
    };
  } catch {
    throw new Error('Stripe is not installed. Run: npm install stripe');
  }
}

async function getStripe(): Promise<StripeClient> {
  if (!stripeClient) {
    await loadStripe();
    const secretKey = getConfig().payments.stripeSecretKey;
    if (!secretKey) {
      throw new Error('STRIPE_SECRET_KEY not configured');
    }
    if (!createStripeClient) {
      throw new Error('Stripe module failed to load');
    }
    stripeClient = createStripeClient(secretKey, {
      apiVersion: '2023-10-16',
      typescript: true,
    });
  }
  return stripeClient;
}

export function isStripeConfigured(): boolean {
  return !!getConfig().payments.stripeSecretKey;
}

/**
 * Verify a POST to /api/monetization/webhook. Throws on a bad or missing signature.
 *
 * Each Stripe webhook endpoint has its own signing secret, so this endpoint reads
 * STRIPE_MONETIZATION_WEBHOOK_SECRET first and falls back to the shared
 * STRIPE_WEBHOOK_SECRET (for setups that only have one endpoint).
 */
export async function verifyPaymentWebhook(
  rawBody: string,
  signature: string
): Promise<PaymentWebhookEvent> {
  const { stripeMonetizationWebhookSecret, stripeWebhookSecret } = getConfig().payments;
  const secret = stripeMonetizationWebhookSecret || stripeWebhookSecret;
  if (!secret) {
    throw new Error('Neither STRIPE_MONETIZATION_WEBHOOK_SECRET nor STRIPE_WEBHOOK_SECRET is set');
  }
  const stripe = await getStripe();
  return stripe.webhooks.constructEvent(rawBody, signature, secret);
}

// ============================================================================
// PAYMENT TYPES
// ============================================================================

export type PaymentType =
  'tip' | 'value_capture' | 'ferni_fund' | 'b2b_subscription' | 'journey_companion';

export interface PaymentRecord {
  id: string;
  userId: string;
  type: PaymentType;
  amountCents: number;
  status: 'pending' | 'succeeded' | 'failed';
  stripePaymentIntentId?: string;
  metadata?: Record<string, string>;
  createdAt: Date;
  completedAt?: Date;
}

// ============================================================================
// ONE-TIME PAYMENT FUNCTIONS
// ============================================================================

/**
 * Create a payment intent for one-time contribution
 */
export async function createPaymentIntent(params: {
  userId: string;
  amountCents: number;
  type: PaymentType;
  description?: string;
  metadata?: Record<string, string>;
}): Promise<{
  clientSecret: string;
  paymentIntentId: string;
}> {
  const { userId, amountCents, type, description, metadata = {} } = params;

  if (amountCents < 100) throw new Error('Minimum payment is $1.00');
  if (amountCents > 100000) throw new Error('Maximum payment is $1,000.00');

  const stripe = await getStripe();
  const descriptions: Record<PaymentType, string> = {
    tip: 'Tip for Ferni - Thank you for your support!',
    value_capture: 'Value Sharing - Celebrating your success!',
    ferni_fund: 'Ferni Fund - Pay it forward contribution',
    b2b_subscription: 'Ferni for Teams',
    journey_companion: 'Season Companion - Support your journey',
  };

  const paymentIntent = await stripeCircuitBreaker.execute(async () =>
    stripe.paymentIntents.create({
      amount: amountCents,
      currency: 'usd',
      description: description || descriptions[type],
      metadata: { ferni_user_id: userId, payment_type: type, ...metadata },
      automatic_payment_methods: { enabled: true },
    })
  );

  log.info(
    { userId, type, amountCents, paymentIntentId: paymentIntent.id },
    'Payment intent created'
  );
  return { clientSecret: paymentIntent.client_secret, paymentIntentId: paymentIntent.id };
}

/** Verify a payment intent succeeded */
export async function verifyPayment(paymentIntentId: string): Promise<{
  succeeded: boolean;
  amountCents: number;
  type: PaymentType;
  userId: string;
}> {
  const stripe = await getStripe();
  const paymentIntent = await stripeCircuitBreaker.execute(async () =>
    stripe.paymentIntents.retrieve(paymentIntentId)
  );
  const succeeded = paymentIntent.status === 'succeeded';
  const type = (paymentIntent.metadata.payment_type as PaymentType) || 'tip';
  const userId = paymentIntent.metadata.ferni_user_id || '';
  if (succeeded) {
    log.info(
      { paymentIntentId, type, amountCents: paymentIntent.amount },
      'Payment verified successful'
    );
  }
  return { succeeded, amountCents: paymentIntent.amount, type, userId };
}

const RECORDED_PAYMENTS_KEPT = 200;

/** Record a completed payment in user's monetization data. Idempotent per payment intent. */
export async function recordPayment(params: {
  userId: string;
  type: PaymentType;
  amountCents: number;
  paymentIntentId: string;
}): Promise<UserMonetizationData> {
  const { userId, type, amountCents, paymentIntentId } = params;
  const store = await getStore();
  const profile = await store.getOrCreateProfile(userId);
  const monetization: UserMonetizationData =
    (profile as { monetization?: UserMonetizationData }).monetization ||
    createDefaultMonetizationData();

  // Stripe resends an event after a 500: a payment intent already counted is not counted again.
  const recorded = monetization.recordedPaymentIds ?? [];
  if (recorded.includes(paymentIntentId)) {
    log.info({ userId, paymentIntentId }, 'Payment already recorded; not counted again');
    return monetization;
  }
  monetization.recordedPaymentIds = [...recorded, paymentIntentId].slice(-RECORDED_PAYMENTS_KEPT);

  switch (type) {
    case 'tip':
      monetization.totalTipsCents += amountCents;
      monetization.tipCount++;
      break;
    case 'value_capture':
      monetization.totalValueContributionsCents += amountCents;
      monetization.valueEventCount++;
      break;
    case 'ferni_fund':
      monetization.totalFundContributionsCents += amountCents;
      monetization.fundContributionCount++;
      break;
  }

  await store.saveProfile({
    ...profile,
    monetization,
    updatedAt: new Date(),
  } as typeof profile & { monetization: UserMonetizationData });

  log.info({ userId, type, amountCents, paymentIntentId }, 'Payment recorded to user profile');
  return monetization;
}

export async function getUserMonetizationData(userId: string): Promise<UserMonetizationData> {
  const store = await getStore();
  const profile = await store.getProfile(userId);
  return (
    (profile as { monetization?: UserMonetizationData })?.monetization ||
    createDefaultMonetizationData()
  );
}

export async function getMonetizationStats(): Promise<{
  totalTipsCents: number;
  totalValueCaptureCents: number;
  totalFundCents: number;
  totalRevenueCents: number;
}> {
  return { totalTipsCents: 0, totalValueCaptureCents: 0, totalFundCents: 0, totalRevenueCents: 0 };
}

// ============================================================================
// WEBHOOK HANDLER FOR PAYMENTS
// ============================================================================

type WebhookClaimState = 'claimed' | 'completed' | 'in_progress';

function getWebhookFirestore(): Firestore | null {
  try {
    return getAdminFirestore();
  } catch {
    return null;
  }
}

async function acquireWebhookClaim(
  db: Firestore,
  paymentIntent: { id: string; amount: number },
  userId: string,
  type: PaymentType
): Promise<WebhookClaimState> {
  const docRef = db
    .collection(WEBHOOK_PAYMENTS_COLLECTION)
    .doc(sanitizeFirestoreDocId(paymentIntent.id));
  const nowMs = Date.now();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (snap.exists) {
      const data = snap.data() as { status?: string; startedAtMs?: number } | undefined;
      if (data?.status === 'completed') return 'completed';
      if (
        data?.status === 'processing' &&
        typeof data.startedAtMs === 'number' &&
        nowMs - data.startedAtMs < WEBHOOK_CLAIM_LEASE_MS
      ) {
        return 'in_progress';
      }
    }

    tx.set(
      docRef,
      cleanForFirestore({
        stripePaymentId: paymentIntent.id,
        userId,
        type,
        amountCents: paymentIntent.amount,
        status: 'processing',
        startedAtMs: nowMs,
        updatedAt: FieldValue.serverTimestamp(),
      }),
      { merge: true }
    );
    return 'claimed';
  });
}

async function settleWebhookClaim(
  db: Firestore,
  paymentIntentId: string,
  status: 'completed' | 'failed'
): Promise<void> {
  const docRef = db
    .collection(WEBHOOK_PAYMENTS_COLLECTION)
    .doc(sanitizeFirestoreDocId(paymentIntentId));
  await docRef.set(
    cleanForFirestore({
      status,
      ...(status === 'completed'
        ? { completedAt: FieldValue.serverTimestamp() }
        : { failedAtMs: Date.now() }),
      updatedAt: FieldValue.serverTimestamp(),
    }),
    { merge: true }
  );
}

/**
 * Handle successful payment webhook.
 * Guarded by transactional idempotency keyed by paymentIntent.id so Stripe retries
 * never double-credit tips, value-capture events, or Ferni Fund contributions.
 */
export async function handlePaymentSucceeded(paymentIntent: {
  id: string;
  amount: number;
  metadata: Record<string, string>;
}): Promise<void> {
  const type = (paymentIntent.metadata.payment_type as PaymentType) || 'tip';
  const userId = paymentIntent.metadata.ferni_user_id;

  if (!userId) {
    log.warn({ paymentIntentId: paymentIntent.id }, 'Payment succeeded but no user ID in metadata');
    return;
  }

  const inFlight = inFlightWebhooks.get(paymentIntent.id);
  if (inFlight) {
    return inFlight;
  }

  const work = (async (): Promise<void> => {
    const db = getWebhookFirestore();
    if (db) {
      const claim = await acquireWebhookClaim(db, paymentIntent, userId, type);
      if (claim !== 'claimed') {
        log.info(
          { paymentIntentId: paymentIntent.id, userId, type, claim },
          'Stripe payment webhook already handled; skipping duplicate delivery'
        );
        return;
      }
    }

    try {
      // Update service-specific tracking before profile totals so failed writes retry cleanly
      switch (type) {
        case 'tip': {
          const { tipJar } = await import('../monetization/tip-jar.js');
          await tipJar.complete(paymentIntent.metadata.tip_id || '', paymentIntent.id, userId);
          break;
        }

        case 'value_capture': {
          const { valueCapture } = await import('../monetization/value-capture.js');
          await valueCapture.recordContribution({
            eventId: paymentIntent.metadata.event_id || '',
            amountCents: paymentIntent.amount,
            stripePaymentId: paymentIntent.id,
            userId,
          });
          break;
        }

        case 'ferni_fund': {
          const { ferniFund } = await import('../monetization/ferni-fund.js');
          const freq = paymentIntent.metadata.frequency;
          await ferniFund.contribute({
            userId,
            amountCents: paymentIntent.amount,
            message: paymentIntent.metadata.message || undefined,
            stripePaymentId: paymentIntent.id,
            isRecurring: paymentIntent.metadata.is_recurring === 'true',
            recurringFrequency: freq === 'weekly' || freq === 'monthly' ? freq : undefined,
          });
          break;
        }
      }

      await recordPayment({
        userId,
        type,
        amountCents: paymentIntent.amount,
        paymentIntentId: paymentIntent.id,
      });

      if (db) {
        await settleWebhookClaim(db, paymentIntent.id, 'completed');
      }

      log.info(
        { type, userId, amountCents: paymentIntent.amount },
        'Payment succeeded and processed'
      );
    } catch (error) {
      if (db) {
        await settleWebhookClaim(db, paymentIntent.id, 'failed').catch((releaseError) => {
          log.warn(
            { error: String(releaseError), paymentIntentId: paymentIntent.id },
            'Failed to release Stripe webhook claim after error'
          );
        });
      }
      throw error;
    }
  })();

  inFlightWebhooks.set(paymentIntent.id, work);
  try {
    await work;
  } finally {
    inFlightWebhooks.delete(paymentIntent.id);
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

export const stripePayments = {
  isConfigured: isStripeConfigured,
  createPaymentIntent,
  verifyPayment,
  recordPayment,
  getUserData: getUserMonetizationData,
  getStats: getMonetizationStats,
  handlePaymentSucceeded,
};

export default stripePayments;
