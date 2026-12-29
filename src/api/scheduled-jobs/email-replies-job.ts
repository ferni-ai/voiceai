/**
 * Reads replies to Ferni's emails (Cloud Scheduler, every minute; EMAIL_INBOUND).
 *
 * POST /api/jobs/email-replies
 *
 * @module api/scheduled-jobs/email-replies-job
 */
import type { ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'EmailRepliesJob' });

export async function handleEmailRepliesJob(res: ServerResponse): Promise<void> {
  const job = 'email-replies';
  if (!flagOn('EMAIL_INBOUND')) {
    sendJson(res, 200, { success: true, job, skipped: 'flag-off' });
    return;
  }
  try {
    const { collectReplies } =
      await import('../../services/outreach/email-reply/collect-replies.js');
    sendJson(res, 200, { success: true, job, outcomes: await collectReplies() });
  } catch (error) {
    log.error({ error: String(error) }, 'Email replies job failed');
    sendJson(res, 500, { success: false, job });
  }
}
