/**
 * Errand tick (Cloud Scheduler, every minute; ERRANDS). Wakes due errands and
 * drains their outbox (execution/errand-effects.ts) with the errand dispatcher
 * (execution/errand-dispatch.ts): line lookups and owner notices. Every
 * outward effect is still refused as never sent: no safety resolver is wired
 * yet. With ERRANDS off it reads nothing.
 *
 * POST /api/jobs/run-errands
 *
 * @module api/scheduled-jobs/errand-jobs
 */

import type { ServerResponse } from 'http';
import { errandsEnabled } from '../../config/errands-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'ErrandJobs' });

export async function handleRunErrands(res: ServerResponse): Promise<void> {
  if (!errandsEnabled()) {
    sendJson(res, 200, { success: true, job: 'run-errands', skipped: 'ERRANDS off' });
    return;
  }
  try {
    const [{ firestoreErrandStore }, { firestoreEffectOutbox }] = await Promise.all([
      import('../../services/stores/errand-store.js'),
      import('../../services/stores/errand-outbox.js'),
    ]);
    const store = firestoreErrandStore();
    const outbox = firestoreEffectOutbox();
    if (!store || !outbox) throw new Error('errand store unavailable');
    const [{ runDurableErrandTick }, { errandDispatcher }, { lookupLineType }, { reportToOwner }] =
      await Promise.all([
        import('../../execution/errand-effects.js'),
        import('../../execution/errand-dispatch.js'),
        import('../../services/external-apis/twilio-lookup.js'),
        import('../../services/owner-reports/index.js'),
      ]);
    const summary = await runDurableErrandTick({
      store,
      outbox,
      dispatch: errandDispatcher({ store, lookupLine: lookupLineType, report: reportToOwner }),
      // No safety resolver yet, so every outward effect is refused (errand-effects.ts).
      resolveSafety: null,
    });
    sendJson(res, 200, { success: true, job: 'run-errands', summary });
  } catch (error) {
    log.error({ error: String(error) }, 'Errand tick failed');
    sendJson(res, 500, { success: false, job: 'run-errands', error: String(error) });
  }
}
