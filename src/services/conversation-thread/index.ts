/**
 * The conversation thread a member has with Ferni across texts, email and calls:
 * what other contexts may import.
 *
 * @module services/conversation-thread
 */
export { emailThreadOf, type EmailThread } from './inbound-email.js';
export { typedMessagesSince } from './typed-messages.js';
export type { ThreadMessage } from './types.js';
