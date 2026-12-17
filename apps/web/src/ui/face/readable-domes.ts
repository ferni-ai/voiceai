/**
 * Readable caps: the 40 expressions drawn as 7 cap shapes that stay distinct
 * at app size (64px), behind the readableCaps motion switch (off by default).
 * Seth's pick 2026-12-12 from the sheet in the sidekicks plan (#4851).
 *
 * Today 25 of the 40 dome poses are pixel-identical at 64px because they
 * differ only in depth. Here each family has its own silhouette, so the shape
 * says the feeling before the depth does:
 *   open    no caps: wide awake (neutral, surprised, excited)
 *   soft    shallow even caps: easy, listening
 *   tilt    one side lower: curious, knowing, skeptical
 *   heavy   a flat lid: weighing it, tired
 *   droop   inner up, outer down (a tent): with you in it, sad, worried
 *   knit    centre down: a loving push
 *   smile   the cheeks lift at the sides: warmth, graded by depth
 * Expression stays in the caps only (no brows or mouth). Dimples and sparkle
 * are unchanged from DOME_POSES, and every curve is the same two-cubic form,
 * so poses still blend number by number.
 */

import { CRISIS_CALM_FACES } from '../../config/crisis-faces.js';
import { isMotionFlagOn } from '../../config/motion-flags.js';
import { DOME_POSES, quadraticHalves, type DomeCurve, type DomePose } from './dome-poses.js';

type Expression = keyof typeof DOME_POSES;
export type CapFamily = 'open' | 'soft' | 'tilt' | 'heavy' | 'droop' | 'knit' | 'smile';

interface Caps {
  family: CapFamily;
  top: DomeCurve;
  bottom: DomeCurve;
}

const even = (depth: number): DomeCurve => quadraticHalves(depth, depth, depth);
const caps = (family: CapFamily, top: DomeCurve, bottom: DomeCurve): Caps => ({
  family,
  top,
  bottom,
});

const open = (depth: number): Caps => caps('open', even(depth), even(depth));
const soft = (top: number, bottom: number): Caps => caps('soft', even(top), even(bottom));
/** Lower on the right (side 1) or the left (side -1). */
function tilt(top: number, bottom: number, side: 1 | -1 = 1): Caps {
  const right: DomeCurve = [top * 0.15, top * 0.4, top * 0.6, top * 0.85, top];
  const curve: DomeCurve = side === 1 ? right : [right[4], right[3], right[2], right[1], right[0]];
  return caps('tilt', curve, even(bottom));
}
const heavy = (top: number, bottom = 2): Caps =>
  caps('heavy', [top * 0.95, top, top, top, top * 0.95], even(bottom));
const droop = (top: number, bottom = 0): Caps =>
  caps('droop', [top, top * 0.7, top * 0.3, top * 0.7, top], even(bottom));
const knit = (top: number, bottom: DomeCurve = even(0)): Caps =>
  caps('knit', [top * 0.2, top * 0.6, top, top * 0.6, top * 0.2], bottom);
const cheeks = (lift: number): DomeCurve => [
  lift * 1.15,
  lift * 0.85,
  lift * 0.4,
  lift * 0.85,
  lift * 1.15,
];
const smile = (top: number, lift: number): Caps => caps('smile', even(top), cheeks(lift));

/** Each expression's family and shape (the 2026-12-12 sheet, numbers as drawn there). */
export const READABLE_CAPS: Readonly<Record<Expression, Caps>> = {
  neutral: open(-5),
  attentive: open(-3),
  surprised: open(-9),
  excited: open(-6),
  realizing: open(-4),
  present: soft(5, 1),
  waiting: soft(7, 2),
  shifting: soft(4, 0),
  settling: soft(8, 3),
  curiousLean: soft(5, -1),
  curious: tilt(16, 0),
  noticing: tilt(12, 0, -1),
  thinking: tilt(14, 2, -1),
  insider: tilt(18, 6),
  skeptical: tilt(24, 0),
  reflecting: heavy(12),
  contemplative: heavy(14),
  processing: heavy(16, 3),
  absorbing: heavy(18, 4),
  sleepy: heavy(26, 12),
  receiving: droop(12, 2),
  accompanying: droop(14, 2),
  holding: droop(16, 3),
  empathetic: droop(18, 4),
  holdingSpace: droop(15, 5),
  sad: droop(24),
  worried: droop(22, 6),
  challenging: knit(11),
  encouraging: knit(9, [10, 6, 1.2, 6, 10]),
  warm: smile(5, 8),
  remembering: smile(6, 10),
  pleased: smile(6, 12),
  recognizing: smile(7, 13),
  farewell: smile(9, 13),
  reconnecting: smile(7, 15),
  happy: smile(8, 17),
  proud: smile(9, 18),
  growing: smile(9, 18),
  delighted: smile(10, 21),
  celebrating: smile(11, 23),
};

/**
 * The faces the crisis hold may show keep today's shapes, so turning the switch
 * on changes nothing anyone in crisis sees. Changing them is the owner's call.
 */
const keepsTodaysShape = new Set<string>(CRISIS_CALM_FACES);

function withDomes(expression: Expression): DomePose {
  if (keepsTodaysShape.has(expression)) return DOME_POSES[expression];
  const { top, bottom } = READABLE_CAPS[expression];
  return { ...DOME_POSES[expression], top, bottom };
}

/** DOME_POSES with each expression's shape replaced by its family's, except the crisis-calm faces. */
export const READABLE_DOME_POSES = Object.fromEntries(
  (Object.keys(DOME_POSES) as Expression[]).map((expression) => [expression, withDomes(expression)])
) as Readonly<Record<Expression, DomePose>>;

/** The pose table to draw from: readable families with the switch on, today's domes without. */
export function activeDomePoses(): Readonly<Record<Expression, DomePose>> {
  return isMotionFlagOn('readableCaps') ? READABLE_DOME_POSES : DOME_POSES;
}
