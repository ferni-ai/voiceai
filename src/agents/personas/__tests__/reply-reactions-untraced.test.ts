/**
 * The REACTION_SCORE line inside a call trace: the real safe-logger JSON line
 * carries the counts and no trace or span key at all (an empty trace field
 * would still group lines in Cloud Logging). Made-up callers.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runWithCallTrace } from '../../../observability/tracing/voice-trace-context.js';
import { noteReply, noteTurn, startMoveLog, takeMoveLog } from '../move-log.js';
import { logReactions } from '../reply-reactions.js';

vi.unmock('../../../utils/safe-logger.js');

const TRACEPARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function jsonLines(): () => Array<Record<string, unknown>> {
  const chunks: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  });
  return () =>
    chunks
      .join('')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('REACTION_SCORE line with tracing on', () => {
  it('has the counts and no traceId, spanId or GCP trace key', () => {
    vi.stubEnv('VOICE_DISTRIBUTED_TRACING', 'on');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'johnb-2025');
    const session = {};
    startMoveLog(session, 'call-untraced');
    noteTurn(session, 'I keep putting off the gym.', undefined);
    noteReply(session, 'What gets in the way in the mornings?', false);
    noteTurn(session, 'Exactly, the mornings.', undefined);
    const moveLog = takeMoveLog('call-untraced');
    if (!moveLog) throw new Error('no move log');

    const lines = jsonLines();
    runWithCallTrace({ incomingTraceparent: TRACEPARENT }, () => {
      logReactions('u1', moveLog, { REACTION_SCORE: 'on' });
    });

    const line = lines().find((l) => l.msg === 'REACTION_SCORE');
    expect(line).toMatchObject({ scored: 1, landed: 1, missed: 0, agreedOnly: 0 });
    expect(line).not.toHaveProperty('traceId');
    expect(line).not.toHaveProperty('spanId');
    expect(Object.keys(line ?? {}).some((k) => k.includes('trace'))).toBe(false);
  });
});
