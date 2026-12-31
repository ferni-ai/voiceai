/**
 * What a member and Ferni said by text or email lately, for a call to know about
 * (CALL_KNOWS_TEXT_CHAT). None in the 14 days after a crisis or when one of these messages reads
 * as one, none about a topic they asked Ferni to forget, and none at all when any of that can't
 * be read. What a call knows of a crisis is its own safety layer's, never this.
 *
 * @module services/outreach/recent-chat
 */
import { forgetFreshReadEnabled, forgottenWithin } from '../../memory/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { typedMessagesSince, type ThreadMessage } from '../conversation-thread/index.js';
import { crisisQuietNow, namesCrisisHelp, scoreCrisisLanguage } from '../safety/index.js';
import { textSnippet } from './recent-texts.js';

const CHAT_WINDOW_MS = 24 * 3_600_000;
const MAX_CHAT_MESSAGES = 6;

export interface ChatLine {
  from: 'them' | 'you';
  /** Cut short, with no numbers in it (textSnippet). */
  said: string;
  at: Date;
}

/**
 * Read from the messages themselves, for when the crisis record was not stored: their words, the
 * mark the text's crisis screen left on one, or a reply of Ferni's that points to crisis help.
 */
const partOfACrisis = (m: ThreadMessage): boolean =>
  m.role === 'user'
    ? m.metadata?.crisisAnswered === true || scoreCrisisLanguage(m.content).isCrisis
    : namesCrisisHelp(m.content);

/** The newest few lines of the last day's chat, oldest first. Rejects when a read fails. */
export async function recentChatWith(userId: string, now: Date): Promise<ChatLine[]> {
  const db = getFirestoreDb();
  if (!db) return [];
  const [messages, quiet, forgotten] = await Promise.all([
    typedMessagesSince(userId, new Date(now.getTime() - CHAT_WINDOW_MS)),
    crisisQuietNow(db, userId, now),
    forgottenWithin(userId, 'recent-chat', forgetFreshReadEnabled()),
  ]);
  if (quiet || !forgotten) return [];
  if (messages.some(partOfACrisis)) return [];
  return messages
    .filter((m) => !forgotten(m.content))
    .slice(-MAX_CHAT_MESSAGES)
    .map((m) => ({
      from: m.role === 'user' ? 'them' : 'you',
      said: textSnippet(m.content),
      at: m.timestamp,
    }));
}
