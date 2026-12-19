/**
 * Registers after-call "What shifted today" keepsake card generation.
 * Off unless KEEPSAKE_ARTIFACTS=on. Imported for side effects by after-call-register.ts.
 *
 * @module agents/keepsakes-register
 */
import { flagOn } from '../config/env-flag.js';
import { buildWhatShiftedCard } from '../services/coaching/index.js';
import { registerAfterCallTask } from '../services/session/after-call-tasks.js';
import { firestoreKeepsakesStore } from '../services/stores/keepsakes-store.js';

registerAfterCallTask(
  'keepsake-what-shifted',
  async (ctx) => {
    if (!flagOn('KEEPSAKE_ARTIFACTS')) return;
    const summary = (ctx.summary ?? {}) as Record<string, unknown>;
    const mainTopic =
      typeof summary.mainTopic === 'string'
        ? summary.mainTopic
        : typeof summary.oneLineSummary === 'string'
          ? summary.oneLineSummary
          : '';
    const shiftObserved =
      typeof summary.shiftObserved === 'string'
        ? summary.shiftObserved
        : typeof summary.breakthrough === 'string'
          ? summary.breakthrough
          : '';
    const tinyNextStep =
      typeof summary.tinyNextStep === 'string' ? summary.tinyNextStep : undefined;
    const card = buildWhatShiftedCard({
      sessionId: ctx.sessionId,
      dateIso: ctx.startedAt.toISOString().slice(0, 10),
      mainTopic,
      shiftObserved,
      tinyNextStep,
    });
    if (!card) return;
    const store = firestoreKeepsakesStore();
    if (store) await store.saveCard(ctx.userId, card);
  },
  { timeoutMs: 10_000 }
);
