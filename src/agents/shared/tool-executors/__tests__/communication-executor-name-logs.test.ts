/**
 * The communication executor logs a stand-in for the name of the person a message is for
 * (whether one was given and its length), never the name itself (#4978). Each send tool runs
 * through the real execute with a fictional name and no user, so it stops right after the
 * "requested" log, before any contact lookup or send.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as Array<{ level: string; fields: unknown }> }));

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown): void => {
      h.calls.push({ level, fields });
    };
  const logger = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
    child: () => logger,
  };
  return { ...real, createLogger: () => logger };
});

const { communicationExecutor } = await import('../communication-executor.js');

const NAME = 'Quillon Marsh';

beforeEach(() => {
  h.calls.length = 0;
});

describe('communication executor: no person name in its logs (#4978)', () => {
  it.each(['sendVoiceMessage', 'sendMessage', 'sendEmail'])(
    '%s logs hadName and nameLength, never the name',
    async (fn) => {
      const reply = await communicationExecutor.execute(
        fn,
        { contactName: NAME, message: 'running late' },
        {}
      );
      expect(reply).toMatch(/who you are/);
      expect(h.calls.length).toBeGreaterThan(0);
      for (const c of h.calls) expect(JSON.stringify(c.fields)).not.toContain(NAME);
      expect(h.calls.map((c) => c.fields)).toContainEqual(
        expect.objectContaining({ hadName: true, nameLength: NAME.length })
      );
    }
  );
});
