import { llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';

import {
  attempt,
  guardedTurn,
  IDENTITY,
  SAFE,
  UNVERIFIED_SPEAKER_NOTE,
  unverifiedReminder,
} from '../turn-note-guard.js';

function makeLogger() {
  return {
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  } as unknown as Parameters<typeof guardedTurn>[0];
}

describe('turn-note-guard AsyncLocalStorage isolation', () => {
  it('isolates identityDropped and safeNotes across nested guardedTurn calls', () => {
    const log = makeLogger();
    const outerCtx = new llm.ChatContext();
    const innerCtx = new llm.ChatContext();

    let outerReminderBefore: string | undefined;
    let innerReminder: string | undefined;
    let outerReminderAfter: string | undefined;

    guardedTurn(log, 'sess-outer', outerCtx, () => {
      attempt('outerSafe', () => 'outer-safe-note', '', SAFE);
      outerReminderBefore = unverifiedReminder(['outer-safe-note']);

      guardedTurn(log, 'sess-inner', innerCtx, () => {
        attempt('innerSafe', () => 'inner-safe-note', '', SAFE);
        attempt(
          'innerIdentity',
          () => {
            throw new Error('boom');
          },
          '',
          IDENTITY
        );
        innerReminder = unverifiedReminder(['inner-safe-note', 'outer-safe-note']);
        return innerCtx;
      });

      outerReminderAfter = unverifiedReminder(['outer-safe-note']);
      return outerCtx;
    });

    expect(outerReminderBefore).toBeUndefined();
    expect(innerReminder).toBe(`${UNVERIFIED_SPEAKER_NOTE} inner-safe-note`);
    expect(outerReminderAfter).toBeUndefined();
  });
});
