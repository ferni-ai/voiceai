/**
 * CALL_TYPE_STATED_URGENCY (#4472) on the backgroundCall path: gatedCallReply
 * has only the objective, so it can't state urgency, and inferCallType reads
 * the objective instead, whole words, never a negated one. A real emergency is
 * never lost; "not urgent" is never one. The telephony index is replaced by its
 * real parts (call-type.ts, gated-call-port.ts) so the tool definitions aren't
 * built. Fictional: Linda is the person called.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../unified-result-capture.js', () => ({
  captureBackgroundResult: vi.fn(async () => ({ id: 'r1' })),
}));
vi.mock('../../../voice/conversational-call-service.js', () => ({
  isConversationalCallingConfigured: () => ({ configured: true, missing: [] }),
}));
vi.mock('../../../../tools/domains/telephony/index.js', async () => {
  const port = await import('../../../../tools/domains/telephony/gated-call-port.js');
  const { inferCallType } = await import('../../../../tools/domains/telephony/call-type.js');
  return { ...port, inferCallType, inferObjective: () => 'general' };
});

import { gatedCallReply } from '../call-executor.js';
import {
  setGatedCallPort,
  type GatedCall,
} from '../../../../tools/domains/telephony/gated-call-port.js';

const placed: GatedCall[] = [];

beforeEach(() => {
  placed.length = 0;
  vi.stubEnv('CALL_PATHS_PLACE_OR_HOLD', 'on');
  setGatedCallPort(async (call) => {
    placed.push(call);
    return { held: 'held for a better hour' };
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  setGatedCallPort(undefined);
});

/** The call type gatedCallReply hands to placeOrHold for this objective. */
async function callTypeFor(objective: string) {
  const reply = await gatedCallReply({
    userId: 'u1',
    contactName: 'Linda',
    contactPhone: '+15555550142',
    objective,
  });
  expect(reply).toBe('held for a better hour'); // the gated path ran
  expect(placed).toHaveLength(1);
  return placed[0].callType;
}

describe('backgroundCall: unstated urgency (CALL_TYPE_STATED_URGENCY)', () => {
  it.each(["her car broke down, it's urgent", 'call her asap, the pipe burst'])(
    'flag on: "%s" is an emergency',
    async (objective) => {
      vi.stubEnv('CALL_TYPE_STATED_URGENCY', 'on');
      expect(await callTypeFor(objective)).toBe('emergency');
    }
  );

  it.each(['not urgent, just say hi', 'no emergency, just checking in'])(
    'flag on: "%s" is a personal call',
    async (objective) => {
      vi.stubEnv('CALL_TYPE_STATED_URGENCY', 'on');
      expect(await callTypeFor(objective)).toBe('personal');
    }
  );

  it.each([
    ["her car broke down, it's urgent", 'emergency'],
    ['not urgent, just say hi', 'emergency'], // main's substring bug, kept with the flag off
    ['say hi', 'personal'],
  ])('flag off: "%s" is %s, as on main', async (objective, type) => {
    expect(await callTypeFor(objective)).toBe(type);
  });
});
