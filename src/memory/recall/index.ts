/**
 * Lightweight recall sub-barrel for callers that need forget checks without
 * loading the full memory store / Redis adapter graph.
 *
 * @module memory/recall
 */

export { forgottenInProcess, forgottenTopicsOrNull, isForgotten } from './forget.js';
