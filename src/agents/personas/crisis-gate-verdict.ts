/**
 * How the crisis gate (crisis-gate.ts) folds the classifier's verdict into the pattern read,
 * and what stands in when there is no verdict to fold.
 */

import {
  resolveCrisisClassifierMode,
  type CrisisVerdict,
} from '../../services/safety/crisis-classifier.js';
import { withPassiveShapesFloor } from '../../services/safety/index.js';
import { applyClassifierVerdict, type CrisisDetectionResult } from '../safety/crisis-guard.js';

type GateEnv = Record<string, string | undefined>;
/** The classifier's verdict merged; with none (timed out or failed), CRISIS_PASSIVE_SHAPES_FLOOR's
 * read stands in for it (crisis-passive-shapes.ts). Any verdict, "none" included, is used as is. */
export const withVerdict = (
  d: CrisisDetectionResult,
  latest: string,
  env: GateEnv,
  v: CrisisVerdict | null
): CrisisDetectionResult =>
  v ? applyClassifierVerdict(d, v, env) : withPassiveShapesFloor(latest, d, env);
/** No live read this turn (classifier off, or in shadow, whose read never decides): as above. */
export const unread = (
  d: CrisisDetectionResult,
  latest: string,
  env: GateEnv
): CrisisDetectionResult =>
  resolveCrisisClassifierMode(env) === 'live' ? d : withVerdict(d, latest, env, null);
