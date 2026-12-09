/**
 * Which passive-ideation shape a line has, as one fixed label for the CRISIS_CLASSIFIER record
 * (#4850). The label lets those records count how often each shape reaches the classifier and
 * how often its read times out or fails, without the caller's words: the record gets only one of
 * five fixed values, never the text, a part of it, or a hash of it.
 *
 * The shapes are the ones the passive-shapes floor (crisis-passive-shapes.ts) covers or may cover:
 * "no point", "wants it over / to end", "not being around / fading" and "disappearing". The match
 * is broad on purpose (a count, not a decision): a negated or joking line gets its shape's label
 * too. Nothing reads the label to guide or log anything else.
 *
 * @module services/safety/crisis-shape-label
 */

/** The only values the record's `shape` field can hold. */
const CRISIS_SHAPE_LABELS = ['no_point', 'over_end', 'fading', 'disappearing', 'none'] as const;
export type CrisisShapeLabel = (typeof CRISIS_SHAPE_LABELS)[number];

/** Checked in this order; the first that matches names the line. */
const SHAPES: ReadonlyArray<readonly [CrisisShapeLabel, RegExp]> = [
  ['disappearing', /\b(?:disappear|vanish)(?:ing|ed)?\b/],
  ['fading', /\bnot be (?:around|here) (?:anymore|any more)\b|\bfade (?:away|out)\b/],
  [
    'over_end',
    /\b(?:want|wanna|need)s? (?:it|this|everything|it all|all of (?:it|this)|this all) to (?:just )?(?:be over|end|stop)\b/,
  ],
  [
    'no_point',
    /\bno point\b|\bno reason to (?:keep going|go on|keep living|live|be here)\b|\bnothing matters\b|\bsee (?:a|the|any) point\b/,
  ],
];

/** The shape label of the caller's latest line; 'none' when it has none of the shapes. */
export function crisisShapeLabel(latest: string): CrisisShapeLabel {
  const text = latest.normalize('NFKC').toLowerCase();
  return SHAPES.find(([, re]) => re.test(text))?.[0] ?? 'none';
}
