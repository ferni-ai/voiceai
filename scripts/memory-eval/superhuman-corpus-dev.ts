/**
 * Openly authored DEV partition of the scaled #4665 eval corpus (24 distinct fictional callers,
 * 72 structured eval cases, sealed: false). Strictly fictional fixtures only.
 */
import { buildCorpusFromBlueprints, type CallerBlueprint } from './superhuman-corpus-builder.js';
import { DEV_BLUEPRINTS_PART1 } from './superhuman-corpus-dev-part1.js';
import { DEV_BLUEPRINTS_PART2 } from './superhuman-corpus-dev-part2.js';
import type { SuperhumanCallerHistory, SuperhumanEvalCase } from './superhuman-corpus-types.js';

export function buildDevCorpusData(): {
  histories: SuperhumanCallerHistory[];
  cases: SuperhumanEvalCase[];
} {
  return buildCorpusFromBlueprints([...DEV_BLUEPRINTS_PART1, ...DEV_BLUEPRINTS_PART2], false);
}

export { buildCorpusFromBlueprints, type CallerBlueprint };
