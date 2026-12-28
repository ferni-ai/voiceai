/**
 * A generated outbound call message is logged with its template, persona and size, never the
 * recipient's name (#4978). The real generator, with a fictional name; the logger records.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoggedLine } from '../../../tests/helpers/log-recorder.js';
import { fieldsOf, linesNaming } from '../../../tests/helpers/log-recorder.js';

const h = vi.hoisted(() => ({ lines: [] as LoggedLine[] }));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const { recordingLogger } = await import('../../../tests/helpers/log-recorder.js');
  const logger = recordingLogger(h.lines);
  return {
    ...(await importOriginal<object>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});

const { generateThinkingOfYouCall } = await import('../outbound-call-templates.js');

const NAME = 'Marisol Quenby';

beforeEach(() => {
  h.lines.length = 0;
});

describe('outbound call templates: no recipient name in the log (#4978)', () => {
  it('logs the template, persona and word count, never the name', () => {
    // Some of the template's openings use the name and some don't; the log never carries it.
    generateThinkingOfYouCall(NAME);

    expect(fieldsOf(h.lines, 'Generated call message')).toEqual(
      expect.objectContaining({ personaId: 'ferni', wordCount: expect.any(Number) })
    );
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });
});
