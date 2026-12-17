/**
 * Ferni Fund Service
 *
 * Pay-it-forward community pool. People who can afford it fund
 * conversations for people who might otherwise feel they can't.
 *
 * Philosophy: "Someone in the Ferni community sponsored this for you.
 * They wanted you to know: you matter."
 *
 * Even though Ferni is free, this creates a sense of community and
 * allows generous users to feel they're helping others.
 */

import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  SPONSORED_MESSAGES,
  THANK_YOU_MESSAGES,
  type FerniFund,
  type FundContribution,
  type SponsoredConversation,
} from '../../types/monetization.js';
import { createLogger } from '../../utils/safe-logger.js';
import { cleanForFirestore, sanitizeFirestoreDocId } from '../../utils/firestore-utils.js';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';

const log = createLogger({ module: 'FerniFund' });

const PROCESSED_STRIPE_PAYMENTS_COLLECTION = 'processed_stripe_payments';

const fund: FerniFund = {
  balanceCents: 0,
  totalContributedCents: 0,
  conversationsSponsored: 0,
  totalContributors: 0,
};

const contributions = new Map<string, FundContribution>();
const sponsoredConversations = new Map<string, SponsoredConversation>();
const contributorUserIds = new Set<string>();
const processedStripePayments = new Map<string, FundContribution>();
const inFlightStripePayments = new Map<string, Promise<FundContribution>>();
const COST_PER_CONVERSATION_CENTS = 50; // $0.50 symbolically

function getFirestore(): Firestore | null {
  try {
    return getAdminFirestore();
  } catch {
    return null;
  }
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function hydrateContributionFromPaymentDoc(
  data: Record<string, unknown> | undefined,
  fallback: FundContribution
): FundContribution {
  if (!data) return fallback;
  const freq = data.recurringFrequency;
  return {
    id: typeof data.contributionId === 'string' ? data.contributionId : fallback.id,
    userId: typeof data.userId === 'string' ? data.userId : fallback.userId,
    amountCents: typeof data.amountCents === 'number' ? data.amountCents : fallback.amountCents,
    ...(typeof data.message === 'string' ? { message: data.message } : {}),
    conversationsSponsored:
      typeof data.conversationsSponsored === 'number'
        ? data.conversationsSponsored
        : fallback.conversationsSponsored,
    createdAt: typeof data.createdAt === 'string' ? new Date(data.createdAt) : fallback.createdAt,
    stripePaymentId:
      typeof data.stripePaymentId === 'string' ? data.stripePaymentId : fallback.stripePaymentId,
    isRecurring: typeof data.isRecurring === 'boolean' ? data.isRecurring : fallback.isRecurring,
    ...(freq === 'weekly' || freq === 'monthly' ? { recurringFrequency: freq } : {}),
  };
}

type GardenPersistResult =
  { alreadyProcessed: true; existing: FundContribution } | { alreadyProcessed: false };

function buildUserGardenUpdate(
  amountDollars: number,
  isMonthly: boolean,
  needsFirstSeedDate: boolean
): Record<string, unknown> {
  return cleanForFirestore({
    totalSeeds: FieldValue.increment(amountDollars),
    seedsThisMonth: FieldValue.increment(amountDollars),
    ...(isMonthly ? { isMonthlyGardener: true } : {}),
    ...(needsFirstSeedDate ? { firstSeedDate: FieldValue.serverTimestamp() } : {}),
    lastSeedDate: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Update Firestore garden_stats & user_gardens with contribution.
 * When stripePaymentId is present, guards the write in a Firestore transaction
 * keyed by processed_stripe_payments/{stripePaymentId} so retries never double-credit.
 */
async function updateGardenStats(params: {
  userId: string;
  amountCents: number;
  isMonthly: boolean;
  contribution: FundContribution;
}): Promise<GardenPersistResult> {
  const db = getFirestore();
  if (!db) {
    log.debug('Firestore not available, skipping garden_stats update');
    return { alreadyProcessed: false };
  }

  const monthKey = getCurrentMonthKey();
  const { userId, amountCents, isMonthly, contribution } = params;
  const amountDollars = amountCents / 100;
  const statsRef = db.collection('garden_stats').doc(monthKey);
  const userRef = db.collection('user_gardens').doc(userId);
  const statsUpdate = cleanForFirestore({
    totalAmount: FieldValue.increment(amountDollars),
    totalSeeds: FieldValue.increment(amountDollars),
    uniqueContributors: FieldValue.increment(1),
    monthlySubscribers: isMonthly ? FieldValue.increment(1) : FieldValue.increment(0),
    lastUpdated: FieldValue.serverTimestamp(),
  });

  if (contribution.stripePaymentId) {
    const paymentRef = db
      .collection(PROCESSED_STRIPE_PAYMENTS_COLLECTION)
      .doc(sanitizeFirestoreDocId(contribution.stripePaymentId));

    const result = await db.runTransaction<GardenPersistResult>(async (tx) => {
      const paymentSnap = await tx.get(paymentRef);
      if (paymentSnap.exists) {
        return {
          alreadyProcessed: true,
          existing: hydrateContributionFromPaymentDoc(paymentSnap.data(), contribution),
        };
      }
      const userDoc = await tx.get(userRef);
      tx.set(
        paymentRef,
        cleanForFirestore({
          stripePaymentId: contribution.stripePaymentId,
          type: 'ferni_fund',
          contributionId: contribution.id,
          userId,
          amountCents,
          conversationsSponsored: contribution.conversationsSponsored,
          isRecurring: contribution.isRecurring,
          ...(contribution.recurringFrequency
            ? { recurringFrequency: contribution.recurringFrequency }
            : {}),
          ...(contribution.message !== undefined ? { message: contribution.message } : {}),
          createdAt: contribution.createdAt.toISOString(),
          processedAt: FieldValue.serverTimestamp(),
        })
      );
      tx.set(statsRef, statsUpdate, { merge: true });
      const needsFirst = !userDoc.exists || !userDoc.data()?.firstSeedDate;
      tx.set(userRef, buildUserGardenUpdate(amountDollars, isMonthly, needsFirst), { merge: true });
      return { alreadyProcessed: false };
    });

    if (!result.alreadyProcessed) {
      log.info({ userId, amountDollars, monthKey }, 'Garden stats updated in Firestore');
    }
    return result;
  }

  try {
    const batch = db.batch();
    batch.set(statsRef, statsUpdate, { merge: true });
    const userDoc = await userRef.get();
    const needsFirst = !userDoc.exists || !userDoc.data()?.firstSeedDate;
    batch.set(userRef, buildUserGardenUpdate(amountDollars, isMonthly, needsFirst), {
      merge: true,
    });
    await batch.commit();
    log.info({ userId, amountDollars, monthKey }, 'Garden stats updated in Firestore');
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to update garden stats');
  }

  return { alreadyProcessed: false };
}

function applyInMemoryContribution(contribution: FundContribution): void {
  contributions.set(contribution.id, contribution);
  fund.balanceCents += contribution.amountCents;
  fund.totalContributedCents += contribution.amountCents;
  fund.conversationsSponsored += contribution.conversationsSponsored;
  if (!contributorUserIds.has(contribution.userId)) {
    contributorUserIds.add(contribution.userId);
    fund.totalContributors++;
  }
}

/**
 * Contribute to the Ferni Fund.
 * Idempotent per stripePaymentId across concurrent calls and Cloud Run instances.
 */
export async function contributeToFund(params: {
  userId: string;
  amountCents: number;
  message?: string;
  stripePaymentId?: string;
  isRecurring?: boolean;
  recurringFrequency?: 'weekly' | 'monthly';
}): Promise<FundContribution> {
  const {
    userId,
    amountCents,
    message,
    stripePaymentId,
    isRecurring = false,
    recurringFrequency,
  } = params;

  if (stripePaymentId) {
    const existing = processedStripePayments.get(stripePaymentId);
    if (existing) {
      log.info({ stripePaymentId, userId }, 'Ferni Fund payment already processed (cached)');
      return existing;
    }
    const inFlight = inFlightStripePayments.get(stripePaymentId);
    if (inFlight) return inFlight;
  }

  const conversationsSponsored = Math.floor(amountCents / COST_PER_CONVERSATION_CENTS);
  const contribution: FundContribution = {
    id: `fund_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    userId,
    amountCents,
    message,
    conversationsSponsored,
    createdAt: new Date(),
    stripePaymentId,
    isRecurring,
    recurringFrequency,
  };

  const execute = async (): Promise<FundContribution> => {
    const result = await updateGardenStats({
      userId,
      amountCents,
      isMonthly: isRecurring,
      contribution,
    });
    if (result.alreadyProcessed) {
      if (stripePaymentId) processedStripePayments.set(stripePaymentId, result.existing);
      log.info({ stripePaymentId, userId }, 'Ferni Fund payment already processed in Firestore');
      return result.existing;
    }
    applyInMemoryContribution(contribution);
    if (stripePaymentId) processedStripePayments.set(stripePaymentId, contribution);
    log.info(
      {
        contributionId: contribution.id,
        amountCents,
        conversationsSponsored,
        newBalance: fund.balanceCents,
      },
      'Ferni Fund contribution received'
    );
    return contribution;
  };

  if (!stripePaymentId) return execute();

  const promise = execute();
  inFlightStripePayments.set(stripePaymentId, promise);
  try {
    return await promise;
  } finally {
    inFlightStripePayments.delete(stripePaymentId);
  }
}

export function getFundStatus(): FerniFund & { conversationsRemaining: number } {
  return {
    ...fund,
    conversationsRemaining: Math.floor(fund.balanceCents / COST_PER_CONVERSATION_CENTS),
  };
}

export function getFundThankYou(conversationsSponsored: number): string {
  const baseMessage =
    THANK_YOU_MESSAGES.fundContribution[
      Math.floor(Math.random() * THANK_YOU_MESSAGES.fundContribution.length)
    ];
  const impact =
    conversationsSponsored === 1
      ? "You just sponsored someone's conversation."
      : `You just sponsored ${conversationsSponsored} conversations for people who need them.`;
  return `${impact}\n\n${baseMessage}`;
}

export function shouldShowSponsoredMessage(params: {
  userId: string;
  conversationCount: number;
  hasEverContributed: boolean;
  isReturningUser: boolean;
}): boolean {
  const { conversationCount, hasEverContributed, isReturningUser } = params;
  if (hasEverContributed || !isReturningUser || conversationCount < 5) return false;
  return Math.random() < 0.05;
}

export function recordSponsoredConversation(params: {
  userId: string;
  conversationId: string;
  contributionId?: string;
}): SponsoredConversation | null {
  const { userId, conversationId } = params;
  const contributionsWithMessages = Array.from(contributions.values()).filter(
    (c) => c.message && c.message.length > 0
  );
  const sponsorContribution =
    contributionsWithMessages.length > 0
      ? contributionsWithMessages[Math.floor(Math.random() * contributionsWithMessages.length)]
      : null;

  const sponsored: SponsoredConversation = {
    id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    recipientUserId: userId,
    contributionId: sponsorContribution?.id ?? 'community',
    sponsorMessage: sponsorContribution?.message,
    conversationId,
    createdAt: new Date(),
  };

  sponsoredConversations.set(sponsored.id, sponsored);
  if (fund.balanceCents >= COST_PER_CONVERSATION_CENTS) {
    fund.balanceCents -= COST_PER_CONVERSATION_CENTS;
  }
  log.info(
    { recipientUserId: userId, hasCustomMessage: !!sponsorContribution?.message },
    'Sponsored conversation recorded'
  );
  return sponsored;
}

export function getSponsoredMessage(customMessage?: string): string {
  if (customMessage) {
    return `This conversation was sponsored by someone in the Ferni community. They wanted you to know:\n\n"${customMessage}"\n\n💚`;
  }
  return SPONSORED_MESSAGES[Math.floor(Math.random() * SPONSORED_MESSAGES.length)];
}

export function getUserContributions(userId: string): FundContribution[] {
  return Array.from(contributions.values())
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export function getContributorImpact(userId: string): {
  totalContributedCents: number;
  conversationsSponsored: number;
  contributionCount: number;
} {
  const userContributions = getUserContributions(userId);
  return {
    totalContributedCents: userContributions.reduce((sum, c) => sum + c.amountCents, 0),
    conversationsSponsored: userContributions.reduce((sum, c) => sum + c.conversationsSponsored, 0),
    contributionCount: userContributions.length,
  };
}

export function hasContributed(userId: string): boolean {
  return contributorUserIds.has(userId);
}

// ============================================================================
// FUND PROMPTS
// ============================================================================

/**
 * Natural prompts for fund contribution opportunities
 */
export const FUND_PROMPTS = {
  /** When user expresses gratitude */
  userGrateful: [
    "I'm so glad I could help. If you ever want to pay it forward, the Ferni Fund helps others have conversations like ours. No pressure - your growth is thanks enough.",
    "That means a lot. You know, there's something called the Ferni Fund - people contribute so others can get support too. Just putting it out there.",
  ],

  /** General soft mention (very rare) */
  softMention: [
    "Did you know? The Ferni community has a fund that sponsors conversations for people going through hard times. It's pretty beautiful.",
  ],

  /** When user asks how to help others */
  userWantsToHelp: [
    "There's the Ferni Fund - contributions go directly to ensuring others can have conversations like ours. Every dollar sponsors someone's session.",
    "That's a beautiful instinct. The Ferni Fund lets you sponsor conversations for people who might be struggling. Want to learn more?",
  ],
};

/**
 * Check if we should mention the Ferni Fund
 */
export function shouldMentionFund(params: {
  userExpressedGratitude: boolean;
  userWantsToHelp: boolean;
  conversationCount: number;
  lastFundMentionConversation: number;
}): string | null {
  const {
    userExpressedGratitude,
    userWantsToHelp,
    conversationCount,
    lastFundMentionConversation,
  } = params;

  // Minimum 30 conversations between mentions
  const cooldown = 30;
  if (conversationCount - lastFundMentionConversation < cooldown) {
    return null;
  }

  // User explicitly wants to help - always mention
  if (userWantsToHelp) {
    const prompts = FUND_PROMPTS.userWantsToHelp;
    return prompts[Math.floor(Math.random() * prompts.length)];
  }

  // User expressed gratitude - sometimes mention
  if (userExpressedGratitude && Math.random() < 0.2) {
    const prompts = FUND_PROMPTS.userGrateful;
    return prompts[Math.floor(Math.random() * prompts.length)];
  }

  // Very rare soft mention
  if (conversationCount > 50 && Math.random() < 0.02) {
    return FUND_PROMPTS.softMention[0];
  }

  return null;
}

// ============================================================================
// EXPORTS
// ============================================================================

export const ferniFund = {
  contribute: contributeToFund,
  getStatus: getFundStatus,
  getThankYou: getFundThankYou,
  shouldShowSponsored: shouldShowSponsoredMessage,
  recordSponsored: recordSponsoredConversation,
  getSponsoredMessage,
  getUserContributions,
  getContributorImpact,
  hasContributed,
  shouldMention: shouldMentionFund,
  COST_PER_CONVERSATION: COST_PER_CONVERSATION_CENTS,
};

export default ferniFund;
