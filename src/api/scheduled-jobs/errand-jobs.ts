/**
 * Errand tick (Cloud Scheduler, every minute; ERRANDS). First gives errands
 * the results of calls that have reported (execution/errand-calls.ts), then
 * wakes due errands and drains their outbox (execution/errand-effects.ts)
 * with the errand dispatcher (execution/errand-dispatch.ts): line lookups,
 * owner notices, business calls and the booking on the owner's calendar.
 * Every outward effect is sent only past errand-effects.ts's gates: the owner's spoken yes, their live
 * holds (crisis, minor care, erasing: services/actions/live-safety.ts) and the
 * action gate (UNIFIED_ACTION_GATE). With ERRANDS off it reads nothing.
 *
 * POST /api/jobs/run-errands
 *
 * @module api/scheduled-jobs/errand-jobs
 */

import type { ServerResponse } from 'http';
import { errandsEnabled } from '../../config/errands-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';
import type { CallWatchDeps } from '../../execution/errand-calls.js';
import type { ErrandDispatchDeps } from '../../execution/errand-dispatch.js';
import type { ActionSafetyState } from '../../services/actions/index.js';

const log = createLogger({ module: 'ErrandJobs' });

/** The owner's live holds for an errand effect, read with no call in progress. */
async function errandSafety(userId: string): Promise<ActionSafetyState> {
  const { liveSafetyState } = await import('../../services/actions/index.js');
  return liveSafetyState(userId, undefined);
}

/** The business call path and the stored call results, on the server that can dial. */
async function errandCallPorts(): Promise<{
  readonly watch: typeof import('../../execution/errand-calls.js').watchErrandCalls;
  readonly placeCall: NonNullable<ErrandDispatchDeps['placeCall']>;
  readonly readResult: CallWatchDeps['readResult'];
  readonly addEvent: NonNullable<ErrandDispatchDeps['addEvent']>;
}> {
  const [{ watchErrandCalls }, concierge, results, orchestrator, calendar] = await Promise.all([
    import('../../execution/errand-calls.js'),
    import('../../services/concierge/index.js'),
    import('../../services/outreach/call-result-capture.js'),
    import('../../services/outreach/on-behalf-call-orchestrator.js'),
    import('../../services/calendar/index.js'),
  ]);
  // Binds the concierge call initiator to the on-behalf orchestrator on this process.
  orchestrator.getOnBehalfCallOrchestrator();
  return {
    watch: watchErrandCalls,
    // ERRANDS is the switch for errand calls: each one already has the owner's verified yes.
    placeCall: async (req) =>
      concierge.placeConciergeBusinessCall(req, { ...process.env, CONCIERGE_LIVE_CALLS: 'on' }),
    readResult: async (callId: string, userId: string) =>
      (await results.getCallResult(callId, userId))?.outcome ?? null,
    addEvent: async (userId, event) =>
      calendar.createEvent(userId, { ...event, reminders: [...event.reminders] }),
  };
}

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
    const calls = await errandCallPorts();
    const watched = await calls.watch({ store, readResult: calls.readResult });
    const summary = await runDurableErrandTick({
      store,
      outbox,
      dispatch: errandDispatcher({
        store,
        lookupLine: lookupLineType,
        report: reportToOwner,
        placeCall: calls.placeCall,
        addEvent: calls.addEvent,
      }),
      // The owner's live holds (crisis, minor care, erasing); the action gate reads them again.
      resolveSafety: errandSafety,
      // Errand effects always go through the action gate, whatever the rest of the server does.
      env: { ...process.env, UNIFIED_ACTION_GATE: 'on' },
    });
    sendJson(res, 200, { success: true, job: 'run-errands', watched, summary });
  } catch (error) {
    log.error({ error: String(error) }, 'Errand tick failed');
    sendJson(res, 500, { success: false, job: 'run-errands', error: String(error) });
  }
}
