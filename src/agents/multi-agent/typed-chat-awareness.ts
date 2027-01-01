/**
 * CALL_KNOWS_TEXT_CHAT=on: a call knows what the member and Ferni said by text or email in the
 * last day, so they can pick up where the texts left off. The caller (recent-texts-awareness.ts)
 * has already checked that the account's owner is proven to be on the line.
 *
 * One read per agent setup, bounded: slow or failed, the call goes on without it.
 *
 * @module agents/multi-agent/typed-chat-awareness
 */
import { withTimeout } from '../../utils/async.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'typed-chat-awareness' });

const READ_TIMEOUT_MS = 300;

/** The model-instructions block, or '' when nothing was said by text or it can't be read in time. */
export async function typedChatBlock(
  sessionId: string,
  userId: string,
  /** How long ago a message was, in words (recent-texts-awareness.ts sentWhen). */
  sentWhen: (at: Date, now: Date) => string,
  now: Date = new Date()
): Promise<string> {
  try {
    const { recentChatWith } = await import('../../services/outreach/recent-chat.js');
    const chat = await withTimeout(recentChatWith(userId, now), READ_TIMEOUT_MS, 'recent chat');
    const last = chat.at(-1);
    if (!last) return '';
    log.info({ sessionId, messages: chat.length }, 'Call knows what was said by text');
    const lines = chat.map((c) => `${c.from === 'them' ? 'They wrote' : 'You wrote'}: "${c.said}"`);
    return (
      `\n---\n\n## What you two said by text before this call\n\n${lines.join('\n')}\n\n` +
      `The last one was ${sentWhen(last.at, now)}. You remember this chat. Let them lead, bring it ` +
      `up only if it fits, and never read it back. Don't ask what they already told you there.\n`
    );
  } catch (error) {
    log.warn({ sessionId, error: String(error) }, 'Texts not read; the call goes on without them');
    return '';
  }
}
