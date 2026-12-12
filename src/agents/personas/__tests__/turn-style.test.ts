import { describe, expect, it } from 'vitest';
import { llm } from '@livekit/agents';
import { createPlayfulFrictionSession } from '../playful-friction.js';
import {
  TURN_STYLE_REMINDER,
  turnStyleReminderEnabled,
  withTurnStyleReminder,
} from '../turn-style.js';

function conversation(): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: "It's been a long day." });
  ctx.addMessage({ role: 'assistant', content: 'What made it long?' });
  ctx.addMessage({ role: 'user', content: 'My manager moved a deadline up.' });
  return ctx;
}

describe('withTurnStyleReminder', () => {
  it('adds the reminder to the latest user message only', () => {
    const out = withTurnStyleReminder(conversation());
    const users = out.items.filter(
      (i): i is llm.ChatMessage => i.type === 'message' && i.role === 'user'
    );
    expect(users[0].textContent).toBe("It's been a long day.");
    expect(users[1].textContent).toContain('My manager moved a deadline up.');
    expect(users[1].textContent).toContain(TURN_STYLE_REMINDER);
  });

  it('never changes the original context (saved history stays clean)', () => {
    const original = conversation();
    const before = original.items.map((i) => (i as llm.ChatMessage).textContent);
    withTurnStyleReminder(original);
    expect(original.items.map((i) => (i as llm.ChatMessage).textContent)).toEqual(before);
    expect(JSON.stringify(before)).not.toContain('like a friend on a call');
  });

  it('keeps the message id so the request lines up with the saved turn', () => {
    const original = conversation();
    const lastUserId = original.items[3].id;
    expect(withTurnStyleReminder(original).items[3].id).toBe(lastUserId);
  });

  it('leaves a context with no user message as it is', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
    expect(withTurnStyleReminder(ctx).items.map((i) => (i as llm.ChatMessage).textContent)).toEqual(
      ['You are Ferni.']
    );
  });

  it('is on by default and off with TURN_STYLE_REMINDER=off', () => {
    expect(turnStyleReminderEnabled({})).toBe(true);
    expect(turnStyleReminderEnabled({ TURN_STYLE_REMINDER: 'off' })).toBe(false);
  });

  it('appends playful friction notes on copied context only when DEVILS_ADVOCATE_MODE=on', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: 'Roast my plan for the launch' });
    const snapshot = {
      state: 'none' as const,
      suppressPlayfulSounds: false,
      suppressCelebrations: false,
      heavyCallSticky: false,
      sessionPlayfulness: 'subtle' as const,
    };

    const sessionOff = createPlayfulFrictionSession();
    const outOff = withTurnStyleReminder(ctx, TURN_STYLE_REMINDER, {
      session: sessionOff,
      input: { personaId: 'seth', now: 1_000, snapshot },
      env: { DEVILS_ADVOCATE_MODE: 'off' },
    });
    const baseline = withTurnStyleReminder(ctx, TURN_STYLE_REMINDER);
    expect((outOff.items[0] as llm.ChatMessage).textContent).toBe(
      (baseline.items[0] as llm.ChatMessage).textContent
    );

    const sessionOn = createPlayfulFrictionSession();
    const outOn = withTurnStyleReminder(ctx, TURN_STYLE_REMINDER, {
      session: sessionOn,
      input: { personaId: 'seth', now: 1_000, snapshot },
      env: { DEVILS_ADVOCATE_MODE: 'on' },
    });
    expect((outOn.items[0] as llm.ChatMessage).textContent).toContain("Devil's Advocate (Seth):");
    expect((ctx.items[0] as llm.ChatMessage).textContent).toBe('Roast my plan for the launch');
  });
});
