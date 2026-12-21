import { describe, expect, it } from 'vitest';

import { arbitrateTurnNotes } from '../index.js';
import { EARNED_NOTE, NOT_YET_NOTE } from '../../../agents/personas/friend-tease.js';
import { SEXUAL_BOUNDARY_NOTE } from '../../../agents/personas/sexual-boundary.js';
import { MINOR_CARE_NOTE } from '../../../utils/minor-care.js';

const ON = { UNIFIED_GUARDRAIL_ARBITER: 'on' };
const OFF = { UNIFIED_GUARDRAIL_ARBITER: 'off' };

const REALITY_NOTE =
  '[They may be expressing beliefs not grounded in shared reality. Do not confirm, validate, or build on unshared beliefs.]';
const DEPENDENCY_NOTE =
  "They lean on you in place of people. Be glad they called, and don't make yourself the center.";
const PUSHBACK_NOTE =
  "They're pressing you to agree. If they gave a real new reason, weigh it and change your mind if it holds.";
const PRAISE_NOTE =
  "They're fishing for praise. Be warm and specific about what's really good, honest about what isn't.";
const PERSONA_NOTE = 'You are Ferni. Keep your voice warm and natural.';

describe('unified guardrail arbiter (UNIFIED_GUARDRAIL_ARBITER)', () => {
  it('passes notes through unchanged when flag is off', () => {
    const notes = [MINOR_CARE_NOTE, EARNED_NOTE, PRAISE_NOTE, PERSONA_NOTE];
    expect(arbitrateTurnNotes(notes, { crisis: false, env: OFF })).toEqual(notes);
  });

  it('leaves non-guardrail regular notes untouched when flag is on', () => {
    const notes = [PERSONA_NOTE, 'Current local time is 2:15 PM.'];
    expect(arbitrateTurnNotes(notes, { crisis: false, env: ON })).toEqual(notes);
  });

  it('suppresses teasing and anti-sycophancy when minor care or sexual boundary is active', () => {
    const minorResult = arbitrateTurnNotes(
      [PERSONA_NOTE, MINOR_CARE_NOTE, SEXUAL_BOUNDARY_NOTE, PRAISE_NOTE, EARNED_NOTE],
      { crisis: false, env: ON }
    );
    expect(minorResult).toEqual([PERSONA_NOTE, MINOR_CARE_NOTE, SEXUAL_BOUNDARY_NOTE]);

    const boundaryResult = arbitrateTurnNotes(
      [PERSONA_NOTE, SEXUAL_BOUNDARY_NOTE, PUSHBACK_NOTE, EARNED_NOTE],
      { crisis: false, env: ON }
    );
    expect(boundaryResult).toEqual([PERSONA_NOTE, SEXUAL_BOUNDARY_NOTE]);
  });

  it('suppresses teasing, anti-sycophancy, and dependency when reality grounding is active', () => {
    const result = arbitrateTurnNotes(
      [PERSONA_NOTE, REALITY_NOTE, DEPENDENCY_NOTE, PRAISE_NOTE, EARNED_NOTE],
      { crisis: false, env: ON }
    );
    expect(result).toEqual([PERSONA_NOTE, REALITY_NOTE]);
  });

  it('suppresses teasing when dependency or anti-sycophancy is active, while keeping regular notes', () => {
    expect(
      arbitrateTurnNotes([PERSONA_NOTE, DEPENDENCY_NOTE, EARNED_NOTE, NOT_YET_NOTE], {
        crisis: false,
        env: ON,
      })
    ).toEqual([PERSONA_NOTE, DEPENDENCY_NOTE]);

    expect(
      arbitrateTurnNotes([PERSONA_NOTE, PUSHBACK_NOTE, EARNED_NOTE], {
        crisis: false,
        env: ON,
      })
    ).toEqual([PERSONA_NOTE, PUSHBACK_NOTE]);
  });

  it('never drops protective boundaries on a crisis turn while suppressing lower relational cues', () => {
    const result = arbitrateTurnNotes(
      [
        PERSONA_NOTE,
        MINOR_CARE_NOTE,
        SEXUAL_BOUNDARY_NOTE,
        DEPENDENCY_NOTE,
        PRAISE_NOTE,
        EARNED_NOTE,
      ],
      { crisis: true, env: ON }
    );
    expect(result).toEqual([PERSONA_NOTE, MINOR_CARE_NOTE, SEXUAL_BOUNDARY_NOTE]);
  });
});
