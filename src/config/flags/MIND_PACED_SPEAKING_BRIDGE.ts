import type { FlagSpec } from '../flag-spec.js';

// on: decouples continuous background CoT/tool formulation from streaming speech articulation (<400ms conversational turn latency) via Mind-Paced Speaking / ConvFill bridge coordinated with never-silent-tool-wait and cartesia-cascade (agents/cognition/dual-process/mind-paced-bridge.ts). Off: legacy cascade and tool-wait timing unchanged.
export const MIND_PACED_SPEAKING_BRIDGE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4921',
  context:
    'Keep if Mind-Paced Speaking bridge holds <400ms conversational turn latency with 0 dead-air stalls >500ms; else delete.',
} as const satisfies FlagSpec;
