/**
 * DELETE /api/contacts/:id: the panel's Remove button.
 *
 * Removes the person from both contact stores (services/contacts/person-removal.ts).
 * Someone this user doesn't have answers 404, whoever else has them. A removal that did not
 * finish answers 503 with `deleted: false`, never a success. A success may count, as
 * `unconfirmedFacts`, facts it kept because they can't be tied to this person alone.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../utils/safe-logger.js';
import { removePerson } from '../services/contacts/person-removal.js';
import { getUserId, sendError, sendJSON } from './helpers.js';

const log = createLogger({ module: 'ContactsAPI' });

export async function deletePersonHandler(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL,
  contactId: string
): Promise<void> {
  const userId = getUserId(req, parsedUrl);
  if (!userId) return sendError(res, 'Unauthorized', 401);

  try {
    const removed = await removePerson(userId, contactId);
    if (!removed) return sendError(res, 'Contact not found', 404);
    // Not a success the panel would show as "removed": some of what Ferni knows remains
    if (!removed.complete) {
      return sendJSON(
        res,
        { deleted: false, ...removed, error: 'Removal did not finish. Please try again.' },
        503
      );
    }
    sendJSON(res, { deleted: true, ...removed });
  } catch (error) {
    log.error({ error: String(error), userId, contactId }, 'Failed to remove contact');
    sendError(res, 'Failed to remove contact', 500);
  }
}
