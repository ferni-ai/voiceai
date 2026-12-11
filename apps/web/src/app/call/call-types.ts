/**
 * The slice of the call-state machine the conductor reads.
 *
 * Re-exports `CallState` and `Mood` from `call-machine.ts` as the single source
 * of truth while widening `Transition.event` to `string` so both the call
 * machine (`CallEvent['type']`) and unit-test harnesses remain assignable.
 */

export type { CallState, Mood } from './call-machine.js';

import type { CallState } from './call-machine.js';

export interface Transition {
  readonly from: CallState;
  readonly to: CallState;
  readonly event: string;
  readonly at: number;
}
