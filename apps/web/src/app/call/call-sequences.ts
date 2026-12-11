/**
 * Runtime turn and handoff motion sequences merged with the design-system
 * sequences so the live conductor has definitions for every call state.
 *
 * @module app/call/call-sequences
 */

import { DURATION } from '../../config/animation-constants.js';
import { SEQUENCES, type Sequence } from '../../config/motion-sequences.js';

const RUNTIME_SEQUENCES: Readonly<Record<string, Sequence>> = {
  turn_thinking: {
    id: 'turn_thinking',
    name: 'Thinking glance',
    description: 'Ferni is considering his reply',
    trigger: 'agent_thinking',
    totalDuration: DURATION.MODERATE,
    interruptible: true,
    steps: [{ element: 'eyes', animation: 'glance', delay: 0, duration: DURATION.MODERATE }],
  },
  turn_user: {
    id: 'turn_user',
    name: 'Caller speaking',
    description: 'Ferni listens attentively while the caller speaks',
    trigger: 'user_speaking',
    totalDuration: DURATION.DELIBERATE,
    interruptible: true,
    steps: [
      { element: 'face', animation: 'expression', delay: 0, duration: 0, properties: { expression: 'attentive' } },
      { element: 'avatar', animation: 'lean', delay: 0, duration: DURATION.DELIBERATE, easing: 'springGentle', properties: { translateY: [0, -3] } },
    ],
  },
  handoff_out: {
    id: 'handoff_out',
    name: 'Handoff departing',
    description: 'Current persona steps back during a handoff',
    trigger: 'handoff_start',
    totalDuration: DURATION.DRAMATIC,
    interruptible: false,
    steps: [
      { element: 'face', animation: 'expression', delay: 0, duration: 0, properties: { expression: 'contemplative' } },
      { element: 'currentAvatar', animation: 'fade', delay: 0, duration: DURATION.MODERATE, easing: 'gentle', properties: { opacity: [1, 0.85] } },
      { element: 'transitionGlow', animation: 'colorShift', delay: 0, duration: DURATION.DRAMATIC, easing: 'gentle' },
    ],
  },
  handoff_in: {
    id: 'handoff_in',
    name: 'Handoff arriving',
    description: 'Incoming persona greets the caller',
    trigger: 'handoff_soft_open',
    totalDuration: DURATION.CELEBRATION,
    interruptible: false,
    steps: [
      { element: 'face', animation: 'expression', delay: 0, duration: 0, properties: { expression: 'happy' } },
      { element: 'newAvatar', animation: 'breatheIn', delay: 0, duration: DURATION.DRAMATIC, easing: 'springGentle', properties: { scale: [0.97, 1], opacity: [0.85, 1] } },
    ],
    sound: { track: 'persona.{nextPersonaId}', delay: DURATION.SLOW },
    haptic: { pattern: 'personaSignature', delay: DURATION.MODERATE },
  },
};

export const CALL_SEQUENCES: Readonly<Record<string, Sequence>> = {
  ...SEQUENCES,
  ...RUNTIME_SEQUENCES,
};
