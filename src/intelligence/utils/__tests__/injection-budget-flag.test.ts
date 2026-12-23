/**
 * CONTEXT_COMPILER_BUDGET widens the one injection budget (filterInjections) for turns that
 * are not casual, instead of adding a second budget after it. A second budget that ignored the
 * essential categories and the mode's priorities could drop boundaries, or a crisis turn's
 * emotional guidance; here both still ride through the filter that already keeps them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { debug } = vi.hoisted(() => ({ debug: vi.fn() }));
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ debug, info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { filterBudget, filterInjections, type ConversationMode } from '../injection-filter.js';

const note = (category: string, priority: number, length: number, words = 'x') => ({
  category,
  priority,
  content: `[${category}] ${words.repeat(Math.ceil(length / words.length)).slice(0, length - category.length - 3)}`,
});

const NOT_CASUAL: ConversationMode[] = ['crisis', 'emotional', 'practical', 'deep', 'unknown'];

beforeEach(() => debug.mockClear());
afterEach(() => vi.unstubAllEnvs());

describe('CONTEXT_COMPILER_BUDGET off', () => {
  beforeEach(() => vi.stubEnv('CONTEXT_COMPILER_BUDGET', 'off'));

  it.each(NOT_CASUAL)('gives %s turns the 1500-char budget', (mode) => {
    expect(filterBudget(mode)).toEqual({ maxInjections: 6, maxChars: 1500 });
  });

  it('gives casual turns the 600-char budget', () => {
    expect(filterBudget('casual')).toEqual({ maxInjections: 3, maxChars: 600 });
  });

  it('drops a note that fits 2400 but not 1500, and logs nothing', () => {
    const kept = filterInjections([note('note_a', 95, 1000), note('note_b', 90, 1000)], {
      mode: 'practical',
    });
    expect(kept.map((i) => i.category)).toEqual(['note_a']);
    expect(debug).not.toHaveBeenCalled();
  });
});

describe('CONTEXT_COMPILER_BUDGET on', () => {
  beforeEach(() => vi.stubEnv('CONTEXT_COMPILER_BUDGET', 'on'));

  it.each(NOT_CASUAL)('gives %s turns the 2400-char budget', (mode) => {
    expect(filterBudget(mode)).toEqual({ maxInjections: 6, maxChars: 2400 });
  });

  it('leaves casual turns at 600 chars', () => {
    expect(filterBudget('casual')).toEqual({ maxInjections: 3, maxChars: 600 });
  });

  it('keeps a note that fits 2400 but not 1500', () => {
    const kept = filterInjections([note('note_a', 95, 1000), note('note_b', 90, 1000)], {
      mode: 'practical',
    });
    expect(kept.map((i) => i.category)).toEqual(['note_a', 'note_b']);
  });

  it('keeps a low-priority boundaries note on a turn over budget', () => {
    const over = [note('note_a', 95, 1000), note('note_b', 90, 1000), note('note_c', 85, 1000)];
    // 2000 kept + 500 is over 2400: only the essential path keeps it
    const kept = filterInjections([...over, note('boundaries', 1, 500)], { mode: 'practical' });
    expect(kept.map((i) => i.category)).toEqual(['note_a', 'note_b', 'boundaries']);
  });

  it("keeps a crisis turn's low-priority emotional guidance on a turn over budget", () => {
    const over = [note('note_a', 95, 1000), note('note_b', 90, 1000), note('note_c', 85, 1000)];
    // 2000 kept + 500 is over 2400: only crisis mode's priority keeps it
    const kept = filterInjections([...over, note('emotional_guidance', 1, 500)], {
      mode: 'crisis',
    });
    expect(kept.map((i) => i.category)).toContain('emotional_guidance');
    expect(kept.map((i) => i.category)).not.toContain('note_c');
  });

  it('logs kept and dropped category counts once, with no injection text', () => {
    const secret = 'my sister said she would hurt me ';
    const injections = [
      note('note_a', 95, 1000, secret),
      note('note_b', 90, 1000, secret),
      note('note_c', 85, 1000, secret),
      note('note_c', 80, 500, secret),
    ];
    filterInjections(injections, { mode: 'practical' });

    expect(debug).toHaveBeenCalledTimes(1);
    const [fields, message] = debug.mock.calls[0] as [Record<string, unknown>, string];
    expect(message).toBe('INJECTION_FILTER_BUDGETED');
    expect(fields).toEqual({
      mode: 'practical',
      maxChars: 2400,
      keptChars: 2000,
      kept: { note_a: 1, note_b: 1 },
      dropped: { note_c: 2 },
    });
    expect(JSON.stringify(debug.mock.calls)).not.toContain('sister');
  });

  it('logs nothing when every note fits', () => {
    filterInjections([note('note_a', 95, 500)], { mode: 'practical' });
    expect(debug).not.toHaveBeenCalled();
  });
});
