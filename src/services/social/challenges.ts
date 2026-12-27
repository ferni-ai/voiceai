/**
 * Head-to-head social challenges (score-beat, speed-beat), stored where every
 * API instance sees them (see shared-records).
 *
 * Bounded: a user may have 50 unanswered challenges out and 50 waiting
 * (open-challenge-slots, checked and taken atomically).
 *
 * The /api/social routes that answered and listed challenges were unmounted in
 * #393 and deleted later; what is left creates a record and erases a user's
 * records on account deletion.
 *
 * @module services/social/challenges
 */
import { randomUUID, randomInt } from 'node:crypto';
import { getLogger } from '../../utils/safe-logger.js';
import { boundedChallenges } from './open-challenge-slots.js';
import { daysAfter, sharedRecords } from './shared-records.js';

type ChallengeType = 'score-beat' | 'speed-beat' | 'taste-match';
type ChallengeStatus = 'pending' | 'accepted' | 'completed' | 'declined' | 'expired';

interface Challenge {
  id: string;
  type: ChallengeType;
  gameType: string; // e.g., 'name-that-tune', 'decade-challenge'

  // Challenger (initiator)
  challengerId: string;
  challengerName: string;
  challengerScore?: number;
  challengerTimeMs?: number;

  // Challengee (recipient)
  challengeeId: string;
  challengeeName?: string;
  challengeeScore?: number;
  challengeeTimeMs?: number;

  // Status
  status: ChallengeStatus;
  winnerId?: string;
  tieBreaker?: 'time' | 'accuracy';

  // Metadata
  createdAt: Date;
  expiresAt: Date;
  acceptedAt?: Date;
  completedAt?: Date;

  // For share/invite
  shareCode?: string;

  // Who accepted, completed or declined it (the challengee, or an admin for them)
  acceptedBy?: string;
  completedBy?: string;
  declinedBy?: string;
}

const log = getLogger();

/**
 * Deletable (ttlAt) at expiry while pending, 30 days after expiry once accepted
 * (still being played), or 30 days after it finished.
 */
const challenges = sharedRecords<Challenge>('social_challenges', {
  dateFields: ['createdAt', 'expiresAt', 'acceptedAt', 'completedAt'],
  ttlAt: (c, now) => {
    if (c.status === 'pending') return c.expiresAt;
    if (c.status === 'accepted') return daysAfter(c.expiresAt, 30);
    return daysAfter(c.completedAt ?? now, 30);
  },
});

/** Open-challenge caps per sender and recipient, enforced in the create transaction. */
const bounded = boundedChallenges(challenges, 'social_open_challenge_slots');
/** Each user's slots document, for account deletion. */
export const socialChallengeSlots = bounded.slots;

function generateShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars.charAt(randomInt(chars.length));
  return code;
}

/**
 * Create a new challenge. Throws LimitReachedError (from open-challenge-slots)
 * when the challenger has too many open challenges out, or the challengee too
 * many waiting; the check and the write are one transaction.
 */
export async function createChallenge(
  type: ChallengeType,
  gameType: string,
  challengerId: string,
  challengerName: string,
  challengeeId: string,
  options?: { challengerScore?: number; challengerTimeMs?: number }
): Promise<Challenge> {
  const now = new Date();
  const challenge: Challenge = {
    id: `challenge_${randomUUID()}`,
    type,
    gameType,
    challengerId,
    challengerName,
    challengerScore: options?.challengerScore,
    challengerTimeMs: options?.challengerTimeMs,
    challengeeId,
    status: 'pending',
    createdAt: now,
    expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000), // 7 days
    shareCode: generateShareCode(),
  };
  await bounded.create(challenge);
  log.info({ challengeId: challenge.id, type, gameType }, '🎮 Challenge created');
  return challenge;
}

/**
 * Account deletion: the user's challenges (open ones resolved first, freeing
 * the other party's slot) and their slots document. Resolves to how many
 * challenges were deleted.
 */
export async function eraseSocialChallengesFor(userId: string): Promise<number> {
  return bounded.eraseUser(userId);
}
