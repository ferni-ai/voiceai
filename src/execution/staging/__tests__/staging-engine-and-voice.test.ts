import { describe, expect, it, vi } from 'vitest';
import { UnifiedActionGate } from '../../../services/actions/action-gate.js';
import type { ActionSafetyState } from '../../../services/actions/action-policy.js';
import { GmailWriteAdapter } from '../../../services/integrations/gmail-adapter.js';
import { GoogleCalendarWriteAdapter } from '../../../services/integrations/google-calendar-write.js';
import type { OntologyPrediction } from '../staged-action-card.js';
import { AnticipatoryStagingEngine } from '../staging-engine.js';
import { handleVoiceApproval } from '../voice-approval-handler.js';

const OWNER_SAFETY: ActionSafetyState = {
  activeCrisis: false,
  minorHeld: false,
  speakerVerified: true,
};

const ALL_FLAGS_ON = {
  ANTICIPATORY_ACTION_STAGING: 'on',
  CALENDAR_WRITE_TO_PROVIDER: 'on',
  GMAIL_SEND_AS_USER: 'on',
} as const;

function makeCalendarPrediction(probability = 0.84): OntologyPrediction {
  return {
    predictionId: 'pred_lantern_cal_1',
    userId: 'user-nova-01',
    domain: 'calendar',
    probability,
    summaryLabel: 'Hold time for Lantern review',
    voiceSummary:
      'I found two afternoon slots for your Lantern review. Would you like option one or two?',
    options: [
      {
        optionIndex: 1,
        label: '2:00 PM slot',
        adapter: 'google_calendar',
        payload: {
          title: 'Lantern Review',
          startIso: '2026-12-11T14:00:00.000Z',
          endIso: '2026-12-11T14:30:00.000Z',
        },
      },
      {
        optionIndex: 2,
        label: '4:00 PM slot',
        adapter: 'google_calendar',
        payload: {
          title: 'Lantern Review',
          startIso: '2026-12-11T16:00:00.000Z',
          endIso: '2026-12-11T16:30:00.000Z',
        },
      },
    ],
  };
}

function makeHarness(opts: { env?: Record<string, string>; existsOnVerify?: boolean } = {}) {
  let clockMs = Date.parse('2026-12-10T07:00:00.000Z');
  const now = () => clockMs;
  const advanceMs = (ms: number) => {
    clockMs += ms;
  };
  const createdIds = new Set<string>();
  const createEventSpy = vi.fn(async (_u: string, ev: { title: string }) => {
    const id = `gcal_ext_${createdIds.size + 1}_${ev.title.length}`;
    createdIds.add(id);
    return { ok: true, externalId: id };
  });
  const deleteEventSpy = vi.fn(async (_u: string, id: string) => createdIds.delete(id));
  const findEventSpy = vi.fn(async (_u: string, id: string) => ({
    exists: opts.existsOnVerify === undefined ? createdIds.has(id) : opts.existsOnVerify,
  }));
  const sendMailSpy = vi.fn(async () => ({ status: 'sent' as const, messageId: 'gmail_msg_42' }));
  const verifyMailSpy = vi.fn(async () => true);

  const gate = new UnifiedActionGate({ now, tokenTtlMs: 12 * 60 * 60 * 1000 });
  const env = opts.env ?? ALL_FLAGS_ON;
  const googleCalendar = new GoogleCalendarWriteAdapter({
    gate,
    env,
    transport: {
      createEvent: createEventSpy,
      updateEvent: vi.fn(async () => true),
      deleteEvent: deleteEventSpy,
      findEventById: findEventSpy,
    },
  });
  const gmail = new GmailWriteAdapter({
    gate,
    env,
    transport: { sendAsUser: sendMailSpy, verifySentReceipt: verifyMailSpy },
  });
  const engine = new AnticipatoryStagingEngine({
    gate,
    env,
    now,
    adapters: { googleCalendar, gmail },
  });
  return { engine, gate, advanceMs, createdIds, createEventSpy, deleteEventSpy, sendMailSpy };
}

describe('AnticipatoryStagingEngine & VoiceApprovalHandler', () => {
  it('maintains byte-identical flag-off parity with 0 writes when ANTICIPATORY_ACTION_STAGING is off', () => {
    const h = makeHarness({ env: { ANTICIPATORY_ACTION_STAGING: 'off' } });
    const prep = h.engine.runOvernightPrep([makeCalendarPrediction(0.92)]);
    expect(prep.staged).toHaveLength(0);
    expect(prep.skippedReasons).toEqual(['FEATURE_DISABLED']);
    expect(h.createEventSpy).not.toHaveBeenCalled();
  });

  it('performs strictly read-only overnight prep (0 external writes) and surfaces Activity/push/1-sentence voice', () => {
    const h = makeHarness();
    const emailPrediction: OntologyPrediction = {
      predictionId: 'pred_email_1',
      userId: 'user-nova-01',
      domain: 'email',
      probability: 0.88,
      summaryLabel: 'Send Lantern recap note',
      voiceSummary: 'I drafted the Lantern recap email for Avery. Ready whenever you say yes.',
      options: [
        {
          optionIndex: 1,
          label: 'Send concise note',
          adapter: 'gmail_send',
          payload: {
            to: 'avery.solis@example.invalid',
            subject: 'Lantern recap',
            body: 'Quick recap from our sync.',
          },
        },
      ],
    };
    const prep = h.engine.runOvernightPrep([makeCalendarPrediction(0.84), emailPrediction]);
    expect(prep.staged).toHaveLength(2);
    expect(prep.skippedCount).toBe(0);
    // Strictly ZERO external writes before explicit user approval
    expect(h.createEventSpy).not.toHaveBeenCalled();
    expect(h.sendMailSpy).not.toHaveBeenCalled();

    const calCard = prep.staged[0];
    expect(calCard.voiceSummary).toBe('I found two afternoon slots for your Lantern review.');
    expect(calCard.activityCard.optionLabels).toEqual(['1. 2:00 PM slot', '2. 4:00 PM slot']);
    expect(calCard.pushPreview.headline).toBe('Hold time for Lantern review');
    expect(calCard.options[1].actionHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('enforces probability >= 0.75 and FOCUS_HOLD suppression (explicit + FocusRecord doc)', () => {
    const h = makeHarness();
    const low = h.engine.stagePrediction(makeCalendarPrediction(0.74));
    expect(low.ok).toBe(false);
    expect(low.reasonCode).toBe('PROBABILITY_BELOW_THRESHOLD');

    const heldExplicit = h.engine.stagePrediction(makeCalendarPrediction(0.91), {
      focus: { held: true },
    });
    expect(heldExplicit.ok).toBe(false);
    expect(heldExplicit.reasonCode).toBe('SUPPRESSED_BY_FOCUS_HOLD');

    const heldDoc = h.engine.stagePrediction(makeCalendarPrediction(0.91), {
      focus: {
        nowMs: Date.parse('2026-12-10T07:00:00.000Z'),
        focusDoc: {
          held: true,
          kind: 'sleep',
          remindersThrough: false,
          since: '2026-12-10T03:00:00.000Z',
          capUntil: '2026-12-10T11:00:00.000Z',
          byDevice: { dev1: true },
          updatedAt: '2026-12-10T03:00:00.000Z',
        },
      },
    });
    expect(heldDoc.ok).toBe(false);
    expect(heldDoc.reasonCode).toBe('SUPPRESSED_BY_FOCUS_HOLD');
    expect(h.createEventSpy).not.toHaveBeenCalled();
  });

  it('executes spoken "Yes, book option two" via ActionGate SHA-256 hash, verifies post-condition, and rolls back within 10m', async () => {
    const h = makeHarness();
    const staged = h.engine.stagePrediction(makeCalendarPrediction(0.86));
    expect(staged.ok).toBe(true);
    const card = staged.card!;

    // Reject negated/ambiguous utterance with 0 writes
    const negated = await handleVoiceApproval(h.engine, {
      userId: card.userId,
      cardId: card.cardId,
      utterance: "No, don't book option two",
      safety: OWNER_SAFETY,
    });
    expect(negated.ok).toBe(false);
    expect(h.createEventSpy).not.toHaveBeenCalled();

    // Reject tampered SHA-256 hash
    const tampered = await handleVoiceApproval(h.engine, {
      userId: card.userId,
      cardId: card.cardId,
      utterance: 'Yes, book option two',
      expectedActionHash: '0'.repeat(64),
      safety: OWNER_SAFETY,
    });
    expect(tampered.ok).toBe(false);
    expect(tampered.reasonCode).toBe('BLOCKED_HASH_MISMATCH');
    expect(h.createEventSpy).not.toHaveBeenCalled();

    // Re-stage cleanly (confirm didn't consume draft on hash mismatch, so direct approval succeeds!)
    const approved = await handleVoiceApproval(h.engine, {
      userId: card.userId,
      cardId: card.cardId,
      utterance: 'Yes, book option two',
      safety: OWNER_SAFETY,
    });
    expect(approved.ok).toBe(true);
    expect(approved.intent).toBe('approve');
    expect(approved.approveResult?.verified).toBe(true);
    expect(approved.approveResult?.card?.selectedOptionIndex).toBe(2);
    expect(h.createEventSpy).toHaveBeenCalledTimes(1);
    expect(h.createdIds.size).toBe(1);

    // Undo within 10 minutes via spoken "Undo last action"
    h.advanceMs(9 * 60 * 1000 + 50_000);
    const undone = await handleVoiceApproval(h.engine, {
      userId: card.userId,
      cardId: card.cardId,
      utterance: 'Undo last action',
      safety: OWNER_SAFETY,
    });
    expect(undone.ok).toBe(true);
    expect(undone.intent).toBe('undo');
    expect(h.deleteEventSpy).toHaveBeenCalledTimes(1);
    expect(h.createdIds.size).toBe(0);
  });

  it('refuses undo after the 10-minute window expires and rolls back silent no-ops', async () => {
    const h = makeHarness();
    const staged = h.engine.stagePrediction(makeCalendarPrediction(0.8));
    const card = staged.card!;
    const approved = await h.engine.approveAndExecuteCard({
      userId: card.userId,
      cardId: card.cardId,
      optionIndex: 1,
      method: 'app_tap',
      safety: OWNER_SAFETY,
    });
    expect(approved.ok).toBe(true);

    h.advanceMs(10 * 60 * 1000 + 1);
    const lateUndo = await h.engine.undoExecutedCard(card.userId, card.cardId);
    expect(lateUndo.ok).toBe(false);
    expect(lateUndo.reasonCode).toBe('UNDO_WINDOW_EXPIRED');
    expect(h.deleteEventSpy).not.toHaveBeenCalled();

    // Silent no-op post-condition failure triggers automatic compensating delete
    const silent = makeHarness({ existsOnVerify: false });
    const silentCard = silent.engine.stagePrediction(makeCalendarPrediction(0.9)).card!;
    const silentRes = await silent.engine.approveAndExecuteCard({
      userId: silentCard.userId,
      cardId: silentCard.cardId,
      optionIndex: 1,
      method: 'app_tap',
      safety: OWNER_SAFETY,
    });
    expect(silentRes.ok).toBe(false);
    expect(silentRes.reasonCode).toBe('POST_CONDITION_FAILED');
    expect(silent.deleteEventSpy).toHaveBeenCalledTimes(1);
  });
});
