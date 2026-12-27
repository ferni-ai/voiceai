/**
 * failure() logs every tool failure. Its error text and its spoken reply can both
 * quote the caller (a contact name, an event title), so the log line carries the
 * error class and code, never either text (#4949). The row also names the log
 * message, so it cannot pass by never logging at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ logged: [] as unknown[][] }));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger = { debug: capture, info: capture, warn: capture, error: capture };
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});

const { failure } = await import('../tool-response.js');

const CALLER_WORDS = ['Dolores Ruiz', 'stage-three lupus'];
const ERROR_TEXT = 'No contact matching "Dolores Ruiz" (re: stage-three lupus) in the address book';
const SPOKEN = "I couldn't find Dolores Ruiz in your contacts, about the stage-three lupus call.";

beforeEach(() => {
  h.logged.length = 0;
});

describe('failure() log line', () => {
  it('logs the error class and code, and no caller words from the error or the reply', () => {
    const response = failure(ERROR_TEXT, SPOKEN, { errorCode: 'NOT_FOUND' });

    const lines = h.logged.filter((args) => args[1] === 'Tool execution failed');
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toEqual({ error: 'string', status: undefined, errorCode: 'NOT_FOUND' });

    const text = JSON.stringify(h.logged);
    for (const words of CALLER_WORDS) expect(text).not.toContain(words);

    // The response itself is unchanged: the model still gets the reply and the error.
    expect(response.summary).toBe(SPOKEN);
    expect(response.error).toBe(ERROR_TEXT);
    expect(response.errorCode).toBe('NOT_FOUND');
  });

  it('logs the default code when none is given', () => {
    failure(ERROR_TEXT, SPOKEN);
    const lines = h.logged.filter((args) => args[1] === 'Tool execution failed');
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toMatchObject({ errorCode: 'INTERNAL_ERROR' });
  });
});
