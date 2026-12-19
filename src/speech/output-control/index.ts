/**
 * What the call wiring reads from speech output control. Import from here, not from the
 * modules inside (the architecture gate's orchestration-internal rule).
 *
 * @module speech/output-control
 */
export { pauseHoldHolding, updatePauseHoldEotHint } from './pause-hold.js';
export { attachFalseStartGuard } from './false-start-guard.js';
export { onPauseHoldReleased } from './pause-hold.js';
