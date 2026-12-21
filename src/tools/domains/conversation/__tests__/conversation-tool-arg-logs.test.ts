/**
 * #4618 (privacy): the conversation tools log how long the text they were called with is,
 * never the text. The model fills a tool's arguments from what the caller said ("remind me to
 * call my aunt about her test results"), so a log line that holds one carries the caller's words.
 *
 * Before the fix, noteEmotionalState, shareStory, thinkOutLoud, circleBack, checkIn,
 * expressOpinion, setReminder and noteInterest interpolated their arguments into the log
 * message, and gracefulExit logged its brief note.
 *
 * Each row runs the REAL tool with the logger faked to record every call (arguments and
 * message, as JSON), then asserts that the line ran, that it carries each argument's length,
 * and that none of the invented words is anywhere in what was logged. All data is fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../../../utils/safe-logger.js', async (orig) => {
  const line = (...args: unknown[]): void => void logged.push(JSON.stringify(args));
  // Any method the code reaches records; `child` is the same recorder.
  const logger: object = new Proxy(
    {},
    { get: (_t, key) => (key === 'child' ? () => logger : line) }
  );
  return {
    ...(await orig<Record<string, unknown>>()),
    getLogger: () => logger,
    createLogger: () => logger,
  };
});
vi.mock('../../../../services/security-events.js', () => ({
  recordAgentGracefulExit: async () => undefined,
}));
vi.mock('../../../../services/frontend-signal.js', () => ({
  sendFrontendSignal: async () => false,
}));

import { createConversationTools } from '../conversation-tools.js';

type Exec = (args: object, opts: { ctx: object }) => Promise<string>;
const tools = createConversationTools() as unknown as Record<string, { execute: Exec }>;
const ctx = {
  userData: { services: { userId: 'u-4618', sessionId: 's-4618', personaId: 'ferni' } },
};

/** Everything logged since the last reset, lower-cased. */
const everything = (): string => logged.join('\n').toLowerCase();

beforeEach(() => {
  logged.length = 0;
});

interface Row {
  tool: string;
  args: Record<string, string>;
  /** The logged message, lower-cased. */
  message: string;
  /** The arguments whose length the line carries. */
  lengths: string[];
  /** Words from the arguments that must not appear in any log call. */
  words: string[];
}

const ROWS: Row[] = [
  {
    tool: 'noteEmotionalState',
    args: { state: 'quillonish dread', context: 'her vexley biopsy results came back' },
    message: 'noting emotional state',
    lengths: ['state', 'context'],
    words: ['quillonish', 'dread', 'vexley', 'biopsy'],
  },
  {
    tool: 'shareStory',
    args: { theme: 'starting over after the branwick layoff' },
    message: 'sharing story about a theme',
    lengths: ['theme'],
    words: ['branwick', 'layoff'],
  },
  {
    tool: 'thinkOutLoud',
    args: { thought: 'whether odalys should move to tampa' },
    message: 'thinking out loud',
    lengths: ['thought'],
    words: ['odalys', 'tampa'],
  },
  {
    tool: 'circleBack',
    args: { topic: 'the vexley custody hearing', connection: 'it matters now' },
    message: 'circling back',
    lengths: ['topic'],
    words: ['vexley', 'custody', 'hearing'],
  },
  {
    tool: 'checkIn',
    args: { reason: 'she mentioned the quillon funeral twice' },
    message: 'checking in',
    lengths: ['reason'],
    words: ['quillon', 'funeral'],
  },
  {
    tool: 'gracefulExit',
    args: { reason: 'harassment', briefNote: 'he threatened odalys branwick by name' },
    message: 'agent-initiated graceful exit',
    lengths: ['briefNote'],
    words: ['threatened', 'odalys', 'branwick'],
  },
  {
    tool: 'expressOpinion',
    args: { topic: 'whether branwick deserves the promotion', intensity: 'passionate' },
    message: 'expressing an opinion',
    lengths: ['topic'],
    words: ['branwick', 'promotion'],
  },
  {
    tool: 'setReminder',
    args: {
      reminder: 'call my aunt odalys about her test results',
      timeframe: 'before the vexley wedding',
    },
    message: 'setting reminder',
    lengths: ['reminder', 'timeframe'],
    words: ['aunt', 'odalys', 'results', 'vexley', 'wedding'],
  },
  {
    tool: 'noteInterest',
    args: { topic: 'quillon chess openings', reason: 'because his late father taught him' },
    message: 'noting interest',
    lengths: ['topic', 'reason'],
    words: ['quillon', 'chess', 'openings', 'father', 'taught'],
  },
];

describe('conversation tools log the length of their text arguments, not the text', () => {
  it.each(ROWS)('$tool', async ({ tool, args, message, lengths, words }) => {
    await tools[tool]?.execute(args, { ctx });
    const text = everything();
    expect(text).toContain(message);
    for (const key of lengths) {
      expect(text).toContain(`"${key.toLowerCase()}length":${(args[key] ?? '').length}`);
    }
    for (const word of words) expect(text).not.toContain(word);
  });

  it('noteInterest without a reason logs a zero length for it', async () => {
    await tools.noteInterest?.execute({ topic: 'quillon chess' }, { ctx });
    expect(everything()).toContain('"reasonlength":0');
    expect(everything()).not.toContain('chess');
  });

  it('gracefulExit without a note logs a zero length for it', async () => {
    await tools.gracefulExit?.execute({ reason: 'unproductive' }, { ctx });
    expect(everything()).toContain('"briefnotelength":0');
  });
});
