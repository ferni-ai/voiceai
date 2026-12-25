/**
 * FAST_LANE_KEEP_STYLE: a compacted casual turn keeps the style note's essentials (#6201).
 * Runs the real withTurnReminder, so rewording a sentence the brief looks for fails here.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyCallerFlags, forgetAgentValues } from '../../../services/platform/cohort-flags.js';
import { styleBrief } from '../fast-lane-style-brief.js';
import { withTurnReminder } from '../turn-request.js';

const CASUAL = [
  'yeah it was pretty good',
  'haha no way',
  'oh nice',
  'we went to the lake on saturday and my brother fell in the water',
];
let call = 0;

/** What the model gets after the caller's words. */
function reminderFor(words: string): string {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'user', content: 'hey' });
  ctx.addMessage({ role: 'assistant', content: 'Hey, how was the weekend?' });
  ctx.addMessage({ role: 'user', content: words });
  const services = { sessionId: `style-brief-${call++}` };
  const session = Object.assign(new EventEmitter(), { userData: { services } });
  const last = withTurnReminder(ctx, session).items.at(-1) as { textContent?: string };
  return (last.textContent ?? '').slice(words.length);
}

beforeEach(() => {
  vi.stubEnv('FAST_LANE_COMPACT_REMINDER', 'on');
  vi.stubEnv('TURN_LENGTH', 'adaptive');
});
afterEach(() => {
  forgetAgentValues();
  vi.unstubAllEnvs();
});

describe('FAST_LANE_KEEP_STYLE', () => {
  it.each(CASUAL)('off, the compact reminder has none of the style note: %s', (words) => {
    const reminder = reminderFor(words);
    expect(reminder).not.toContain('Talk like a close friend');
    expect(reminder).not.toContain('THIS REPLY:');
  });

  it.each(CASUAL)('on, it keeps the essentials and stays compact: %s', (words) => {
    vi.stubEnv('FAST_LANE_KEEP_STYLE', 'on');
    const reminder = reminderFor(words);
    expect(reminder).toContain('Talk like a close friend, not a therapist');
    expect(reminder).toContain('no stock validation');
    expect(reminder).toContain('Build only on what they actually told you');
    expect(reminder).toContain('gets a real response to that specific thing');
    expect(reminder.match(/THIS REPLY:/g)).toHaveLength(1);
    expect(reminder).toMatch(/No question this time|You may ask one question/);
    expect(reminder.length).toBeLessThan(1200);
  });

  it('without a drawn length, it keeps the usual length sentence', () => {
    vi.stubEnv('FAST_LANE_KEEP_STYLE', 'on');
    vi.stubEnv('TURN_LENGTH', 'off');
    const reminder = reminderFor(CASUAL[0]);
    expect(reminder).toContain('Most replies are a sentence or two');
    expect(reminder).not.toContain('THIS REPLY:');
  });

  it('sends the whole style note when the reminder is not compacted', () => {
    vi.stubEnv('FAST_LANE_COMPACT_REMINDER', 'off');
    vi.stubEnv('FAST_LANE_KEEP_STYLE', 'on');
    const reminder = reminderFor(CASUAL[3]);
    expect(reminder).toContain('A passing remark or a quick yes gets a quick, natural reaction.');
    expect(reminder.length).toBeGreaterThan(1500);
  });

  it('leaves other notes alone', () => {
    expect(styleBrief('Their sister lives by the lake.')).toBeNull();
  });

  it('can be on for one caller and off for the next', async () => {
    const env = process.env;
    const store = {
      cohortsFor: async (uid: string) =>
        uid === 'in-it'
          ? [{ id: 'arm', enabled: true, flags: { FAST_LANE_KEEP_STYLE: 'on' } }]
          : [],
      overridesFor: async () => ({}),
      sampledCohorts: async () => [],
    };
    vi.stubEnv('COHORT_FLAGS', 'on');
    vi.stubEnv('FAST_LANE_KEEP_STYLE', 'off');
    await applyCallerFlags('in-it', { store, env });
    expect(reminderFor(CASUAL[0])).toContain('THIS REPLY:');
    await applyCallerFlags('not-in-it', { store, env });
    expect(reminderFor(CASUAL[0])).not.toContain('THIS REPLY:');
  });
});
