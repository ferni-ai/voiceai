/**
 * No optional asks on the after-call card after a crisis call.
 *
 * A crisis or safety message mid-call (observeCrisisSignal, app/crisis-face.ts)
 * sets a per-call latch (state/call-crisis-latch.ts). It outlives the call's end,
 * so the card that follows skips the push ask and the phone ask. Only the next
 * call's start clears it; an agent rejoining the same call does not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const asks = vi.hoisted(() => ({
  push: vi.fn(async () => 'none' as const),
  phone: vi.fn(async () => false),
}));
vi.mock('../../src/ui/after-call/push-ask.js', () => ({ addPushAsk: asks.push }));
vi.mock('../../src/ui/after-call/phone-ask.js', () => ({ addPhoneAsk: asks.phone }));
vi.mock('../../src/ui/after-call/after-call-data.js', () => ({
  loadAfterCallData: async () => ({ shouldPollFacts: false }),
}));
vi.mock('../../src/ui/after-call/after-call-card.ui.js', () => ({
  showAfterCallCard: () => document.body.appendChild(document.createElement('div')),
  hideAfterCallCard: vi.fn(),
}));
vi.mock('../../src/services/conversation-tracker.service.js', () => ({
  conversationTracker: { getCurrentSession: () => null },
}));
vi.mock('../../src/ui/support/open-support.js', () => ({
  canOpenSupport: () => false,
  openSupport: () => Promise.resolve(),
}));
vi.mock('../../src/ui/report-reply/report-reply-entry.js', () => ({ buildReportLink: () => null }));
vi.mock('../../src/ui/after-call/call-feedback.js', () => ({ buildCallFeedbackRow: () => null }));

// The face layers the crisis face draws on; the hold and the latch are real.
vi.mock('../../src/services/soul-stats.service.js', () => ({
  soulStatsService: new Proxy({}, { get: () => vi.fn() }),
}));
vi.mock('../../src/ui/presence.ui.js', () => ({ presenceUI: { setVoiceEmotion: vi.fn() } }));
vi.mock('../../src/ui/luxo-expressions.ui.js', () => ({ setExpression: vi.fn() }));
vi.mock('../../src/ui/ferni-expressions.ui.js', () => ({
  ferniExpressions: { setExpression: vi.fn() },
}));
vi.mock('../../src/ui/coach.ui.js', () => ({ coachUI: { resetRingToCalm: vi.fn() } }));

import { observeCrisisSignal } from '../../src/app/crisis-face.js';
import {
  callRaisedCrisis,
  noteCallEndedForCrisis,
  noteCallStartedForCrisis,
} from '../../src/state/call-crisis-latch.js';
import { showPostCallCard } from '../../src/ui/after-call/post-call.js';
import type { DataMessage } from '../../src/types/events.js';

/** One call: start, the messages it carries, end, then its after-call card. */
async function call(messages: DataMessage[]): Promise<void> {
  noteCallStartedForCrisis();
  for (const m of messages) observeCrisisSignal(m);
  noteCallEndedForCrisis();
  await showPostCallCard();
  await Promise.resolve();
}

const crisis = { type: 'crisis_detected' } as DataMessage;
const calm = { type: 'transcript', text: 'hi' } as unknown as DataMessage;

describe('after-call asks after a crisis call', () => {
  beforeEach(() => {
    asks.push.mockClear();
    asks.phone.mockClear();
    document.body.replaceChildren();
  });

  it('a clean call offers the asks', async () => {
    await call([calm]);
    expect(asks.push).toHaveBeenCalledTimes(1);
    expect(asks.phone).toHaveBeenCalledTimes(1);
  });

  it('a crisis_detected mid-call hides both asks, and the next clean call shows them again', async () => {
    await call([calm, crisis, calm]);
    expect(callRaisedCrisis()).toBe(true);
    expect(asks.push).not.toHaveBeenCalled();
    expect(asks.phone).not.toHaveBeenCalled();

    await call([calm]);
    expect(callRaisedCrisis()).toBe(false);
    expect(asks.push).toHaveBeenCalledTimes(1);
    expect(asks.phone).toHaveBeenCalledTimes(1);
  });

  it('a concernLevel crisis message counts too', async () => {
    await call([{ type: 'concern_detected', concernLevel: 'crisis' } as unknown as DataMessage]);
    expect(asks.push).not.toHaveBeenCalled();
    await call([]);
  });

  it('the agent rejoining the same call does not clear it', async () => {
    noteCallStartedForCrisis();
    observeCrisisSignal(crisis);
    noteCallStartedForCrisis(); // agent rejoined, the call never ended
    noteCallEndedForCrisis();
    await showPostCallCard();
    expect(asks.push).not.toHaveBeenCalled();
    await call([]);
  });
});
