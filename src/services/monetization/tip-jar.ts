/**
 * Tip Jar Service
 *
 * Gratitude-based monetization. Users tip when they want to,
 * not because they have to. No gates, no guilt, just appreciation.
 *
 * "Ferni is free forever. If I've helped you, you can buy me a coffee."
 */

import {
  DEFAULT_TIP_CONFIG,
  THANK_YOU_MESSAGES,
  type TipJarConfig,
  type TipTransaction,
} from '../../types/monetization.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getUserTips as getPersistentTips, saveTip, type TipRecord } from './persistence.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { userHeld } from '../../utils/minor-care.js';

const log = createLogger({ module: 'TipJar' });

// ============================================================================
// IN-MEMORY CACHE (backed by Firestore)
// ============================================================================

// Cache for quick access - populated from Firestore on first access
const tipCache = new Map<string, TipTransaction>();
const inFlightCompletions = new Map<string, Promise<TipTransaction>>();
let totalTipsCents = 0;
let tipCount = 0;
let statsLoaded = false;

function tipFromRecord(record: TipRecord, userId: string): TipTransaction {
  return {
    id: record.id,
    userId,
    amountCents: record.amountCents,
    ...(record.message !== undefined ? { message: record.message } : {}),
    status: record.status,
    ...(record.stripePaymentId !== undefined ? { stripePaymentId: record.stripePaymentId } : {}),
    createdAt: new Date(record.createdAt),
    ...(record.completedAt ? { completedAt: new Date(record.completedAt) } : {}),
    ...(record.held ? { held: true } : {}),
  };
}

/**
 * Hydrate a pending or completed tip from Firestore on cache miss (cold start or cross-instance).
 */
async function hydrateTipFromFirestore(
  tipId: string,
  userId: string
): Promise<TipTransaction | null> {
  const data = await getPersistentTips(userId);
  let record = data.tips.find((t) => t.id === tipId);

  if (!record) {
    // Multi-instance fallback: persistence store cache may predate a tip written by another instance.
    const db = getFirestoreDb();
    if (db) {
      try {
        const snap = await db
          .collection('bogle_users')
          .doc(userId)
          .collection('monetization_tips')
          .doc('data')
          .get();
        if (snap.exists) {
          const docData = snap.data() as { tips?: TipRecord[] } | undefined;
          record = docData?.tips?.find((t) => t.id === tipId);
        }
      } catch (error) {
        log.warn({ error: String(error), tipId, userId }, 'Direct Firestore tip lookup failed');
      }
    }
  }

  if (!record) {
    return null;
  }

  const hydrated = tipFromRecord(record, userId);
  tipCache.set(hydrated.id, hydrated);
  return hydrated;
}

// ============================================================================
// TIP JAR SERVICE
// ============================================================================

/**
 * Get tip jar configuration
 */
export function getConfig(): TipJarConfig {
  return { ...DEFAULT_TIP_CONFIG };
}

/**
 * Create a tip (before payment)
 */
export async function create(params: {
  userId: string;
  amountCents: number;
  message?: string;
}): Promise<TipTransaction> {
  const { userId, amountCents, message } = params;
  const config = getConfig();

  // Validate amount
  if (amountCents < config.minimumAmount) {
    throw new Error(`Minimum tip amount is $${config.minimumAmount / 100}`);
  }
  if (amountCents > config.maximumAmount) {
    throw new Error(`Maximum tip amount is $${config.maximumAmount / 100}`);
  }

  const tip: TipTransaction = {
    id: `tip_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    userId,
    amountCents,
    // MINOR_CARE, decided at creation: a held caller's note is never kept, even after the hold
    ...(userHeld(userId) ? { held: true } : { message }),
    createdAt: new Date(),
    status: 'pending',
  };

  // Save to cache and persist
  tipCache.set(tip.id, tip);

  const tipRecord: TipRecord = {
    id: tip.id,
    amountCents: tip.amountCents,
    message: tip.message,
    status: tip.status,
    createdAt: tip.createdAt.toISOString(),
    ...(tip.held ? { held: true } : {}),
  };
  await saveTip(userId, tipRecord);

  log.info({ tipId: tip.id, amountCents, userId }, 'Tip created');

  return tip;
}

/**
 * Complete a tip (after successful payment).
 * Hydrates from Firestore when the local cache misses (cold start or cross-instance webhook)
 * and returns idempotently if already completed.
 */
export async function complete(
  tipId: string,
  stripePaymentId: string,
  userId?: string
): Promise<TipTransaction> {
  if (!tipId) {
    throw new Error('Tip not found');
  }

  const inFlight = inFlightCompletions.get(tipId);
  if (inFlight) {
    return inFlight;
  }

  const work = (async (): Promise<TipTransaction> => {
    let tip = tipCache.get(tipId);

    if (!tip && userId) {
      tip = (await hydrateTipFromFirestore(tipId, userId)) ?? undefined;
    }

    if (!tip) {
      throw new Error('Tip not found');
    }

    // Idempotent replay: already completed in cache or Firestore
    if (tip.status === 'completed') {
      log.info(
        {
          tipId,
          stripePaymentId,
          existingStripePaymentId: tip.stripePaymentId,
        },
        'Tip already completed; returning idempotently'
      );
      return tip;
    }

    const completedAt = tip.completedAt ?? new Date();

    // Persist before mutating in-memory state so a failed write retries cleanly
    const tipRecord: TipRecord = {
      id: tip.id,
      amountCents: tip.amountCents,
      ...(tip.message !== undefined ? { message: tip.message } : {}),
      status: 'completed',
      stripePaymentId,
      createdAt: tip.createdAt.toISOString(),
      completedAt: completedAt.toISOString(),
      ...(tip.held ? { held: true } : {}),
    };
    await saveTip(tip.userId, tipRecord);

    totalTipsCents += tip.amountCents;
    tipCount++;
    tip.status = 'completed';
    tip.stripePaymentId = stripePaymentId;
    tip.completedAt = completedAt;

    log.info(
      {
        tipId,
        amountCents: tip.amountCents,
        totalTipsCents,
        tipCount,
      },
      'Tip completed'
    );

    return tip;
  })();

  inFlightCompletions.set(tipId, work);
  try {
    return await work;
  } finally {
    inFlightCompletions.delete(tipId);
  }
}

/**
 * Get a random thank you message
 */
export function getThankYou(): string {
  const messages = THANK_YOU_MESSAGES.tip;
  return messages[Math.floor(Math.random() * messages.length)];
}

/**
 * Get tip statistics (for admin/display)
 */
export function getStats(): {
  totalTipsCents: number;
  tipCount: number;
  averageTipCents: number;
} {
  return {
    totalTipsCents,
    tipCount,
    averageTipCents: tipCount > 0 ? Math.round(totalTipsCents / tipCount) : 0,
  };
}

/**
 * Get user's tip history
 */
export async function getUserTips(userId: string): Promise<TipTransaction[]> {
  // Load from persistence
  const data = await getPersistentTips(userId);

  // Convert to TipTransaction format
  return data.tips
    .filter((t) => t.status === 'completed')
    .map((t) => ({
      id: t.id,
      userId,
      amountCents: t.amountCents,
      message: t.message,
      status: t.status,
      stripePaymentId: t.stripePaymentId,
      createdAt: new Date(t.createdAt),
      completedAt: t.completedAt ? new Date(t.completedAt) : undefined,
    }))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * Load stats from persistence (call on startup if needed)
 */
export async function loadStats(userId: string): Promise<void> {
  if (statsLoaded) return;

  try {
    const data = await getPersistentTips(userId);
    totalTipsCents = data.totalTipsCents;
    tipCount = data.tipCount;
    statsLoaded = true;
    log.debug({ totalTipsCents, tipCount }, 'Tip stats loaded from persistence');
  } catch (error) {
    log.warn({ error }, 'Failed to load tip stats from persistence');
  }
}

// ============================================================================
// TIP PROMPTS (Natural conversation moments)
// ============================================================================

/**
 * Soft prompts for tip opportunities - used sparingly, never pushy
 */
export const TIP_PROMPTS = {
  /** After a particularly meaningful conversation */
  meaningfulConversation: [
    'That was a real conversation. If it meant something to you, you can support Ferni - but no pressure at all.',
  ],

  /** When user explicitly asks how to help */
  userAskedToHelp: [
    "That's so kind of you to ask! Ferni is free for everyone, but tips help keep the lights on. Only if you want to.",
    "Thank you for even asking. If you'd like to tip, you can - but honestly, just talking to you is reward enough.",
  ],

  /** On milestone (100 conversations, 1 year, etc.) */
  milestone: [
    "We've had {count} conversations together. If any of them mattered, you can tip what they're worth. Or just keep talking - that's the real gift.",
  ],

  /** Never show these more than once per X conversations */
  cooldownConversations: 20,
};

/**
 * Check if we should offer tip opportunity
 * Returns prompt if appropriate, null if not
 */
export function shouldOffer(params: {
  userId: string;
  conversationCount: number;
  lastTipOfferedConversation: number;
  userAskedToHelp: boolean;
  conversationWasMeaningful: boolean;
}): string | null {
  const {
    conversationCount,
    lastTipOfferedConversation,
    userAskedToHelp,
    conversationWasMeaningful,
  } = params;

  // If user explicitly asked, always show
  if (userAskedToHelp) {
    const prompts = TIP_PROMPTS.userAskedToHelp;
    return prompts[Math.floor(Math.random() * prompts.length)];
  }

  // Check cooldown
  if (conversationCount - lastTipOfferedConversation < TIP_PROMPTS.cooldownConversations) {
    return null;
  }

  // Milestone check (every 50 conversations)
  if (conversationCount > 0 && conversationCount % 50 === 0) {
    return TIP_PROMPTS.milestone[0].replace('{count}', String(conversationCount));
  }

  // Meaningful conversation (very rare)
  if (conversationWasMeaningful && Math.random() < 0.1) {
    // 10% chance after meaningful conversation
    return TIP_PROMPTS.meaningfulConversation[0];
  }

  return null;
}

// ============================================================================
// EXPORTS
// ============================================================================

export const tipJar = {
  getConfig,
  create,
  complete,
  getThankYou,
  getStats,
  getUserTips,
  loadStats,
  shouldOffer,
};

export default tipJar;
