/**
 * Seeded RNG utilities — canonical implementation lives in L2 `src/utils/seeded-random.ts`.
 *
 * @module conversation/utils/random-generator
 */
export {
  chance,
  createSeededRandom,
  createSystemRandom,
  seededChance,
  seededFloat,
  seededIndex,
  seededPick,
  type RandomSource,
} from '../../utils/seeded-random.js';
