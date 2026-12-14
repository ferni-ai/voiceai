/**
 * Canonical L2 Shared Kernel representation of a conversation turn.
 *
 * Placed in `src/types/` (L2) so all bounded contexts share one turn contract
 * without cross-context imports or duplicate kernel declarations.
 *
 * @module types/conversation-turn
 */

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: Date;
}
