/**
 * OTHERS_MAY_HEAR through the real turn builder: the note rides an ordinary turn of a call where
 * someone else may hear, and no turn once crisis risk is noted on the call (exits-held.ts's
 * `held`), not only the crisis turn itself. Synthetic phrases only.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';

import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { forgetCall } from '../others-may-hear.js';
import { withTurnReminder } from '../turn-request.js';

const NOTE_START = '[Someone else may be able to hear this call.';
const session = (sessionId: string) => ({
  userData: { userId: 'u_synthetic_2', isReturningUser: true, services: { sessionId } },
});

function chat(said: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'assistant', content: 'Hey, how is your evening going?' });
  ctx.addMessage({ role: 'user', content: said });
  return ctx;
}

const lastText = (ctx: llm.ChatContext): string =>
  (ctx.items.at(-1) as { textContent?: string }).textContent ?? '';

afterEach(() => {
  delete process.env.OTHERS_MAY_HEAR;
  resetCrisisCallRisk();
  ['omh-plain', 'omh-held'].forEach(forgetCall);
});

describe('OTHERS_MAY_HEAR in the turn reminder', () => {
  it('rides an ordinary turn once the caller says others can hear', () => {
    process.env.OTHERS_MAY_HEAR = 'on';
    const text = lastText(withTurnReminder(chat("Hey, you're on speaker."), session('omh-plain')));
    expect(text).toContain(NOTE_START);
    expect(text).toContain('This never limits safety');
  });

  it('is off with the flag off', () => {
    expect(
      lastText(withTurnReminder(chat("Hey, you're on speaker."), session('omh-plain')))
    ).not.toContain(NOTE_START);
  });

  it('never rides a turn once crisis risk is noted on the call', () => {
    process.env.OTHERS_MAY_HEAR = 'on';
    noteCrisisRisk('omh-held');
    expect(
      lastText(withTurnReminder(chat("Hey, you're on speaker."), session('omh-held')))
    ).not.toContain(NOTE_START);
  });
});
