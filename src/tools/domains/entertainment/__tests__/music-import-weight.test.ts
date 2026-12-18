/**
 * The music tools build their failure results from tool-result.ts, not tool-wrapper.ts.
 * tool-wrapper.ts reaches the speech graph through self-healing (down to
 * speech/adaptive-ssml/contextual-laughter.ts), so importing it from music.ts made every
 * music import load that graph, and broke the music tests whose logger mock has no child().
 *
 * contextual-laughter.ts stands in for the whole speech graph: its mock flips a flag when
 * anything loads it. The second row is the control that proves the mock path is right.
 */
import { describe, expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ laughter: false }));

vi.mock('../../../../speech/adaptive-ssml/contextual-laughter.js', () => {
  loaded.laughter = true;
  return {};
});

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const quiet = (): Record<string, unknown> => {
    const logger: Record<string, unknown> = { child: () => logger };
    for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
      logger[level] = () => undefined;
    }
    return logger;
  };
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    getLogger: quiet,
    createLogger: quiet,
  };
});

describe('music tool import weight', () => {
  it('importing music.js does not load the speech graph', async () => {
    await import('../music.js');
    expect(loaded.laughter).toBe(false);
  });

  // Runs after the row above (same file, in order). Without it, a mistyped mock path would
  // leave the flag false whatever music.js loads.
  it('control: the sentinel flips when the module loads', async () => {
    await import('../../../../speech/adaptive-ssml/contextual-laughter.js');
    expect(loaded.laughter).toBe(true);
  });
});
