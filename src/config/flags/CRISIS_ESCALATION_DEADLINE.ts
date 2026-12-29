import type { FlagSpec } from '../flag-spec.js';

// off | on (#3998): the reply gate's escalation, once the classifier's verdict is in, gets one overall deadline (ESCALATION_DEADLINE_MS, 2.5 s) over its easing steps (grounded release, who-read, the turn's other reads, adjudicator, lone-read after-check). Past it, the classifier's own decision stands with no easing step, so a caller in crisis hears the crisis line instead of silence; a verdict that never raised the read lets the held reply go. Never lower: it can only skip a step that eases. Off: the chain runs as long as its steps take. Read in agents/personas/crisis-escalation-deadline.ts.
export const CRISIS_ESCALATION_DEADLINE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#3998',
  context:
    'Turn on in dev after the crisis owner yes; promote when the CRISIS_GATE escalation_deadline log count and CRISIS_HOLD delayedMs p95 on dev show it fires rarely and only on slow chains.',
} as const satisfies FlagSpec;
