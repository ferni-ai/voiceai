/**
 * Stands in for live-safety.ts in tests of the action gate's other rules (speaker,
 * confirmation, channel): no reader finds a hold, except a crisis read on a call a test
 * names in crisisCalls. A test file swaps it in with
 *   vi.mock('<path>/services/actions/live-safety.js', () => import('<path>/no-live-holds.js'));
 * The real readers are covered in live-safety.test.ts.
 */
import type { ActionSafetyState } from '../action-policy.js';

const UNVERIFIED: ActionSafetyState = { speakerVerified: false, actorKind: 'unverified' };

/** Calls with a crisis read on them; tests add ids and clear the set. */
export const crisisCalls = new Set<string>();

export async function liveSafetyState(
  _userId: string,
  sessionId: string | undefined,
  claimed: ActionSafetyState = UNVERIFIED
): Promise<ActionSafetyState> {
  await Promise.resolve(); // settles a tick later, as the real readers do
  const crisis = sessionId !== undefined && crisisCalls.has(sessionId);
  return crisis ? { ...claimed, activeCrisis: true } : claimed;
}
