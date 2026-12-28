import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { selfRepairNoteFor } from '../caller-self-repair.js';
import { withTurnReminder } from '../turn-request.js';

type Turn = ['user' | 'assistant', string] | ['tool', string];

function call(...turns: Turn[]): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  let n = 0;
  for (const [role, content] of turns) {
    if (role === 'tool') {
      ctx.items.push(llm.FunctionCall.create({ callId: `c${++n}`, name: content, args: '{}' }));
      continue;
    }
    ctx.addMessage({ role, content });
  }
  return ctx;
}

const ON = { CALLER_SELF_REPAIR: 'on' };

/** What the model is sent after the caller's words: the per-turn reminder. */
const sent = (ctx: llm.ChatContext, session: object): string =>
  (withTurnReminder(ctx, session).items.at(-1) as llm.ChatMessage).textContent ?? '';

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The note for one caller line, flag on. */
const noteFor = (said: string): string => selfRepairNoteFor(call(['user', said]).items, ON);

/** The note for "Set a timer for ten minutes." (the timer ran), then `said`, flag on. */
const afterTool = (said: string): string =>
  selfRepairNoteFor(
    call(
      ['user', 'Set a timer for ten minutes.'],
      ['tool', 'quickTimer'],
      ['assistant', 'Ten minutes, on.'],
      ['user', said]
    ).items,
    ON
  );

describe('a self-repair inside one turn', () => {
  it.each([
    ['Set a timer for ten, no wait, fifteen minutes.', 'Set a timer for ten', 'fifteen minutes'],
    ['Remind me Tuesday, wait no, Wednesday at noon.', 'Remind me Tuesday', 'Wednesday at noon'],
    [
      'Text my sister, oh wait, my brother, that I land at six.',
      'Text my sister',
      'my brother, that I land at six',
    ],
    ['Call the dentist at nine, scratch that, at ten.', 'Call the dentist at nine', 'at ten'],
    ['It was in March, or rather early April.', 'It was in March', 'early April'],
    ['My flight is at seven, sorry, I mean eight.', 'My flight is at seven', 'eight'],
    ['Put on some jazz, actually, make it classical.', 'Put on some jazz', 'classical'],
    ['Set it for Friday, sorry, I meant Saturday.', 'Set it for Friday', 'Saturday'],
  ])('reads "%s" as one', (said, before, after) => {
    expect(noteFor(said)).toContain(`("${before}", then "${after}")`);
  });

  it('takes the last repair when there are two', () => {
    expect(noteFor('Ten, no wait, fifteen, no wait, twenty minutes.')).toContain(
      'then "twenty minutes"'
    );
  });

  it.each([
    // Everyday "I mean" and "no, no" are not repairs.
    'I mean, it was fine, honestly.',
    "It's hard, I mean, really hard.",
    "No, no, it's fine.",
    'I meant to call her yesterday but I forgot.',
    'Wait, what did you say?',
    'Hold on, wait.',
    // "rather" inside other words is not the marker (whole words only).
    "I'd rather stay in tonight.",
    'The know-it-all at work, I mean, ugh.',
    // What someone is told, and a phrase that goes on, are not repairs (an errand's message).
    'Tell him to wait, no rush at all.',
    'I was going to say no, wait for me at the station.',
    // "I meant" without a word that makes it a repair.
    'I told her I meant every word of it.',
    'She knows I meant well, honestly.',
    // A marker with nothing before it is not a repair inside the turn.
    'No wait, fifteen.',
  ])('leaves "%s" alone', (said) => {
    expect(noteFor(said)).toBe('');
  });
});

describe('a self-repair that opens the turn after a tool ran', () => {
  it.each([
    'No wait, fifteen.',
    'Um, no wait, make it fifteen.',
    'Sorry, I mean fifteen.',
    'Actually, make it fifteen.',
  ])('asks for the redo on "%s"', (said) => {
    expect(afterTool(said)).toContain('do it again now with the corrected one');
  });

  it.each(['No wait.', 'No, no, it is fine.', 'I mean, sure.', 'Thanks, no wait'])(
    'does not on "%s"',
    (said) => {
      expect(afterTool(said)).not.toContain('do it again');
    }
  );
});

describe('selfRepairNoteFor', () => {
  it('is empty with the flag off, whatever the caller said', () => {
    const ctx = call(['user', 'Set a timer for ten, no wait, fifteen minutes.']);
    expect(selfRepairNoteFor(ctx.items, {})).toBe('');
  });

  it('tells the model which version counts inside one turn', () => {
    const ctx = call(['user', 'Set a timer for ten, no wait, fifteen minutes.']);
    const note = selfRepairNoteFor(ctx.items, ON);
    expect(note).toContain('"Set a timer for ten", then "fifteen minutes"');
    expect(note).toContain('Go by the second version');
  });

  it('asks for a redo when the turn corrects a tool that already ran', () => {
    const ctx = call(
      ['user', 'Set a timer for ten minutes.'],
      ['tool', 'quickTimer'],
      ['assistant', 'Ten minutes, on.'],
      ['user', 'No wait, fifteen.']
    );
    const note = selfRepairNoteFor(ctx.items, ON);
    expect(note).toContain('(quickTimer)');
    expect(note).toContain('do it again now with the corrected one');
    expect(note).toContain('Never say it');
  });

  it('asks for no second redo once the tool ran again on this turn', () => {
    const ctx = call(
      ['user', 'Set a timer for ten minutes.'],
      ['tool', 'quickTimer'],
      ['assistant', 'Ten minutes, on.'],
      ['user', 'No wait, fifteen.'],
      ['tool', 'quickTimer']
    );
    expect(selfRepairNoteFor(ctx.items, ON)).toBe('');
  });

  it('gives no redo note when no tool ran on the turn before', () => {
    const ctx = call(
      ['user', 'I was thinking of the beach.'],
      ['assistant', 'The beach sounds good.'],
      ['user', 'No wait, the mountains.']
    );
    expect(selfRepairNoteFor(ctx.items, ON)).toBe('');
  });
});

describe('the turn reminder', () => {
  it('carries the self-repair note with REPAIR_MODE off', () => {
    vi.stubEnv('CALLER_SELF_REPAIR', 'on');
    vi.stubEnv('REPAIR_MODE', 'off');
    const ctx = call(['user', 'Remind me Tuesday, wait no, Wednesday at noon.']);
    expect(sent(ctx, {})).toContain('"Remind me Tuesday", then "Wednesday at noon"');
  });

  it('carries nothing of it with the flag off', () => {
    vi.stubEnv('CALLER_SELF_REPAIR', 'off');
    const ctx = call(['user', 'Remind me Tuesday, wait no, Wednesday at noon.']);
    expect(sent(ctx, {})).not.toContain('changed what they said');
  });
});
